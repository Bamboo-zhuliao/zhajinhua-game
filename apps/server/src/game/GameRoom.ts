import crypto from 'node:crypto';
import {
  AIProfile,
  BUILTIN_AI_PROFILES,
  EquippedLoadout,
  PlayerAction,
  RuleConfig,
  TablePlayerInput,
  WsServerMessage,
  ZhajinhuaEngine,
  decideAIAction,
  pickRandomAILine,
} from '@zhajinhua/game-core';
import { AppDatabase, normalizeRow, normalizeRows } from '../db/database.js';
import { EconomyService } from '../services/economy.js';
import { SkinService } from '../services/skins.js';

export interface ClientSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface RoomSeat {
  id: string;
  name: string;
  isAI: boolean;
  avatarKey: string;
  seatIndex: number;
  loadout?: EquippedLoadout;
  aiProfile?: AIProfile;
}

export interface RoomOptions {
  roomId: string;
  roomCode: string | null;
  mode: 'match' | 'friend';
  tierId: string | null;
  aiFillEnabled: boolean;
  ownerId: string | null;
  rules: RuleConfig;
}

interface BotDbRow {
  id: string;
  enabled: number;
  auto_rebuy_threshold: number;
  auto_rebuy_amount: number;
}

function cryptoRng(): number {
  return crypto.randomInt(0, 1_000_000_000) / 1_000_000_000;
}

export class GameRoom {
  public readonly roomId: string;
  public readonly roomCode: string | null;
  public readonly mode: 'match' | 'friend';
  public readonly tierId: string | null;
  public readonly aiFillEnabled: boolean;
  public ownerId: string | null;
  public readonly createdAt: number;

  private engine: ZhajinhuaEngine;
  private seats: RoomSeat[] = [];
  private sockets = new Map<string, ClientSocket>();
  private turnTimer: NodeJS.Timeout | null = null;
  private aiTimer: NodeJS.Timeout | null = null;
  private turnDeadlineTs: number | null = null;
  private handUid = '';
  private handStartedAt = 0;
  private actionSeq = 0;
  private initialHandChips = new Map<string, number>();
  private disposed = false;

  constructor(
    options: RoomOptions,
    private db: AppDatabase,
    private economy: EconomyService,
    private skins: SkinService,
    private onEmptyOrClosed: (roomId: string) => void,
  ) {
    this.roomId = options.roomId;
    this.roomCode = options.roomCode;
    this.mode = options.mode;
    this.tierId = options.tierId;
    this.aiFillEnabled = options.aiFillEnabled;
    this.ownerId = options.ownerId;
    this.createdAt = Date.now();
    this.engine = new ZhajinhuaEngine(options.rules);
  }

  public getRules(): RuleConfig {
    return this.engine.getRules();
  }

  public getPhase(): 'idle' | 'playing' | 'showdown' {
    return this.engine.getPhase();
  }

  public getHumanCount(): number {
    return this.seats.filter((s) => !s.isAI).length;
  }

  public getSeatCount(): number {
    return this.seats.length;
  }

  public hasUser(userId: string): boolean {
    return this.seats.some((s) => s.id === userId);
  }

  public canAcceptHuman(): boolean {
    if (this.disposed) return false;
    const maxSeats = this.engine.getRules().maxSeats;
    if (this.seats.length < maxSeats) return true;
    // Can displace an AI bot only when not mid-hand
    if (this.engine.getPhase() !== 'playing' && this.seats.some((s) => s.isAI)) {
      return true;
    }
    return false;
  }

  private getNextFreeSeatIndex(): number {
    const used = new Set(this.seats.map((s) => s.seatIndex));
    const maxSeats = this.engine.getRules().maxSeats;
    for (let i = 0; i < maxSeats; i++) {
      if (!used.has(i)) return i;
    }
    return this.seats.length;
  }

  public addOrReattachHuman(
    user: { id: string; nickname: string; avatar_key: string },
    ws: ClientSocket,
  ): void {
    if (this.disposed) {
      throw new Error('房间已关闭');
    }

    const existing = this.seats.find((s) => s.id === user.id);
    if (existing) {
      this.sockets.set(user.id, ws);
      this.sendToUser(user.id, {
        type: 'room_joined',
        roomId: this.roomId,
        roomCode: this.roomCode,
        mode: this.mode,
        tierId: this.tierId,
      });
      this.sendStateToUser(user.id);
      return;
    }

    const rules = this.engine.getRules();
    const balance = this.economy.getBalance(user.id, 'chips');
    if (balance < rules.ante) {
      throw new Error(`筹码不足 ${rules.ante}，无法进入房间`);
    }

    if (this.seats.length >= rules.maxSeats) {
      const botIdx = this.seats.findIndex((s) => s.isAI);
      if (botIdx >= 0 && this.engine.getPhase() !== 'playing') {
        this.seats.splice(botIdx, 1);
      } else {
        throw new Error('房间已满');
      }
    }

    const seat: RoomSeat = {
      id: user.id,
      name: user.nickname,
      isAI: false,
      avatarKey: user.avatar_key,
      seatIndex: this.getNextFreeSeatIndex(),
      loadout: this.skins.getUserLoadout(user.id),
    };

    this.seats.push(seat);
    this.sockets.set(user.id, ws);

    if (this.mode === 'match' && this.aiFillEnabled && this.engine.getPhase() !== 'playing') {
      this.backfillBots(Math.min(rules.maxSeats, 4));
    }

    this.sendToUser(user.id, {
      type: 'room_joined',
      roomId: this.roomId,
      roomCode: this.roomCode,
      mode: this.mode,
      tierId: this.tierId,
    });
    this.broadcastState();
  }

  public backfillBots(targetTotalSeats: number): void {
    const maxSeats = Math.min(this.engine.getRules().maxSeats, targetTotalSeats);
    if (this.seats.length >= maxSeats) return;

    const botRows = normalizeRows<BotDbRow & Record<string, unknown>>(
      this.db.raw.prepare('SELECT * FROM ai_bots WHERE enabled = 1').all(),
    );
    const enabledMap = new Map(botRows.map((b) => [b.id, b]));

    for (const profile of BUILTIN_AI_PROFILES) {
      if (this.seats.length >= maxSeats) break;
      if (this.seats.some((s) => s.id === profile.id)) continue;
      if (!enabledMap.has(profile.id)) continue;

      this.seats.push({
        id: profile.id,
        name: profile.name,
        isAI: true,
        avatarKey: profile.avatarKey,
        seatIndex: this.getNextFreeSeatIndex(),
        aiProfile: profile,
      });
    }
  }

  public handleSocketDisconnect(userId: string, ws: ClientSocket): void {
    const current = this.sockets.get(userId);
    if (current === ws) {
      this.sockets.delete(userId);
    }
    // If idle/showdown and no connected human sockets remain, remove idle human & clean up if empty
    if (this.engine.getPhase() !== 'playing') {
      if (this.sockets.size === 0) {
        this.dispose('房间空闲关闭');
      }
    }
  }

  public leaveHuman(userId: string): void {
    this.sockets.delete(userId);

    if (this.engine.getPhase() === 'playing') {
      const player = this.engine.getPlayer(userId);
      if (player && !player.folded && !player.lostCompare) {
        // Auto-fold if leaving mid-hand when it's their turn; otherwise mark fold on next turn or immediate
        if (this.engine.getTurnPlayerId() === userId) {
          this.handleAction(userId, { type: 'fold' });
        }
      }
    }

    if (this.engine.getPhase() !== 'playing') {
      this.seats = this.seats.filter((s) => s.id !== userId);
    }

    if (this.sockets.size === 0 && this.engine.getPhase() !== 'playing') {
      this.dispose('所有玩家已离开');
      return;
    }

    if (this.ownerId === userId) {
      const nextHuman = this.seats.find((s) => !s.isAI);
      this.ownerId = nextHuman?.id ?? null;
    }

    this.broadcastState();
  }

  public startHand(requesterId: string): void {
    if (this.disposed) throw new Error('房间已关闭');
    if (this.engine.getPhase() === 'playing') {
      throw new Error('当前牌局尚未结束');
    }

    const rules = this.engine.getRules();
    if (this.mode === 'match' && this.aiFillEnabled) {
      this.backfillBots(Math.min(rules.maxSeats, 4));
    }

    // Remove disconnected humans before starting next hand
    this.seats = this.seats.filter((s) => s.isAI || this.sockets.has(s.id));

    if (this.seats.length < 2) {
      throw new Error('至少需要 2 位玩家才能开始发牌');
    }
    if (!this.seats.some((s) => s.id === requesterId)) {
      throw new Error('您不在当前牌桌中');
    }

    // Ensure AI bots have enough chips (auto-rebuy from DB config)
    for (const seat of this.seats) {
      if (seat.isAI) {
        const botCfg = normalizeRow<BotDbRow & Record<string, unknown>>(
          this.db.raw
            .prepare('SELECT id, auto_rebuy_threshold, auto_rebuy_amount FROM ai_bots WHERE id = ?')
            .get(seat.id),
        );
        const threshold = Math.max(rules.ante * 5, botCfg?.auto_rebuy_threshold ?? 200);
        const rebuyAmount = botCfg?.auto_rebuy_amount ?? 2000;
        const bal = this.economy.getBalance(seat.id, 'chips');
        if (bal < threshold) {
          this.economy.adjustBalance({
            userId: seat.id,
            currency: 'chips',
            delta: rebuyAmount,
            reason: 'admin_adjust',
            idempotencyKey: `bot_rebuy_${this.roomId}_${Date.now()}_${seat.id}`,
            refType: 'bot_rebuy',
            refId: this.roomId,
          });
        }
      }
    }

    const inputs: TablePlayerInput[] = this.seats.map((seat) => {
      const chips = this.economy.getBalance(seat.id, 'chips');
      return {
        id: seat.id,
        name: seat.name,
        isAI: seat.isAI,
        avatarKey: seat.avatarKey,
        chips,
        seatIndex: seat.seatIndex,
        loadout: seat.loadout,
      };
    });

    for (const inp of inputs) {
      if (inp.chips < rules.ante) {
        throw new Error(`${inp.name} 筹码不足底注 (${rules.ante})`);
      }
    }

    this.clearTimers();
    this.handUid = `${this.roomId}_${Date.now()}_${crypto.randomInt(1000, 9999)}`;
    this.handStartedAt = Date.now();
    this.actionSeq = 0;
    this.initialHandChips.clear();
    inputs.forEach((inp) => this.initialHandChips.set(inp.id, inp.chips));

    const result = this.engine.startHand(inputs, cryptoRng);
    for (const delta of result.chipDeltas) {
      this.economy.adjustBalance({
        userId: delta.playerId,
        currency: 'chips',
        delta: delta.delta,
        reason: delta.reason,
        idempotencyKey: `${this.handUid}_ante_${delta.playerId}`,
        refType: 'hand',
        refId: this.handUid,
      });
    }

    this.broadcastEvents(result.events);
    this.scheduleNextTurn();
  }

  public handleAction(playerId: string, action: PlayerAction): void {
    if (this.disposed) return;

    const result = this.engine.applyAction(playerId, action);
    this.actionSeq += 1;

    for (const delta of result.chipDeltas) {
      this.economy.adjustBalance({
        userId: delta.playerId,
        currency: 'chips',
        delta: delta.delta,
        reason: delta.reason,
        idempotencyKey: `${this.handUid}_act_${this.actionSeq}_${delta.playerId}_${delta.reason}`,
        refType: 'hand',
        refId: this.handUid,
      });
    }

    // Trigger AI speech bubbles for flavor
    const seat = this.seats.find((s) => s.id === playerId);
    if (seat?.isAI && seat.aiProfile) {
      if (action.type === 'look') {
        this.broadcastBubble(playerId, pickRandomAILine(seat.aiProfile, 'look', cryptoRng));
      } else if (action.type === 'call') {
        const p = this.engine.getPlayer(playerId);
        this.broadcastBubble(
          playerId,
          pickRandomAILine(seat.aiProfile, p?.seen ? 'call' : 'blind', cryptoRng),
        );
      } else if (action.type === 'raise') {
        this.broadcastBubble(playerId, pickRandomAILine(seat.aiProfile, 'raise', cryptoRng));
      } else if (action.type === 'fold') {
        this.broadcastBubble(playerId, pickRandomAILine(seat.aiProfile, 'fold', cryptoRng));
      } else if (action.type === 'compare' || action.type === 'all_in_compare') {
        this.broadcastBubble(playerId, pickRandomAILine(seat.aiProfile, 'compare', cryptoRng));
      }
    }

    this.broadcastEvents(result.events);

    if (result.handFinished) {
      this.clearTimers();
      this.turnDeadlineTs = null;
      this.recordCompletedHand(result.events);

      // AI winner speech bubble
      const settled = result.events.find((e) => e.type === 'hand_settled');
      const winnerIds = (settled?.payload.winnerIds as string[] | undefined) ?? [];
      for (const wId of winnerIds) {
        const wSeat = this.seats.find((s) => s.id === wId);
        if (wSeat?.isAI && wSeat.aiProfile) {
          this.broadcastBubble(wId, pickRandomAILine(wSeat.aiProfile, 'win', cryptoRng));
        }
      }

      this.broadcastState();
      return;
    }

    // If the action was 'look' by an AI, keep AI turn moving naturally
    if (action.type === 'look' && seat?.isAI) {
      this.broadcastState();
      this.scheduleAITurn(playerId, 500);
      return;
    }

    // If human clicked 'look', just refresh state without resetting turn timer
    if (action.type === 'look') {
      this.broadcastState();
      return;
    }

    this.scheduleNextTurn();
  }

  private scheduleNextTurn(): void {
    this.clearTimers();
    if (this.engine.getPhase() !== 'playing') {
      this.turnDeadlineTs = null;
      this.broadcastState();
      return;
    }

    const turnId = this.engine.getTurnPlayerId();
    if (!turnId) return;

    const seat = this.seats.find((s) => s.id === turnId);
    const rules = this.engine.getRules();
    this.turnDeadlineTs = Date.now() + rules.turnTimeoutMs;
    this.broadcastState();

    if (seat?.isAI) {
      const delay = 600 + crypto.randomInt(0, 600);
      this.scheduleAITurn(turnId, delay);
    } else {
      // Human turn timeout -> auto fold (or auto-fold on disconnect)
      const timeoutMs = rules.turnTimeoutMs;
      this.turnTimer = setTimeout(() => {
        if (this.disposed || this.engine.getPhase() !== 'playing') return;
        if (this.engine.getTurnPlayerId() === turnId) {
          try {
            this.handleAction(turnId, { type: 'fold' });
          } catch {
            // ignore if state already transitioned
          }
        }
      }, timeoutMs);
    }
  }

  private scheduleAITurn(aiId: string, delayMs: number): void {
    if (this.aiTimer) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
    this.aiTimer = setTimeout(() => {
      this.aiTimer = null;
      if (this.disposed || this.engine.getPhase() !== 'playing') return;
      if (this.engine.getTurnPlayerId() !== aiId) return;
      const seat = this.seats.find((s) => s.id === aiId);
      if (!seat?.aiProfile) return;
      try {
        const action = decideAIAction(this.engine, aiId, seat.aiProfile, cryptoRng);
        this.handleAction(aiId, action);
      } catch {
        try {
          this.handleAction(aiId, { type: 'fold' });
        } catch {
          // ignore
        }
      }
    }, delayMs);
  }

  private recordCompletedHand(events: Array<{ type: string; payload: Record<string, unknown> }>): void {
    const settled = events.find((e) => e.type === 'hand_settled');
    if (!settled) return;

    const pot = Number(settled.payload.pot ?? 0);
    const rake = Number(settled.payload.rake ?? 0);
    const winReason = String(settled.payload.winReason ?? 'last_standing_fold');
    const winnerIds = (settled.payload.winnerIds as string[]) ?? [];
    const payouts = (settled.payload.payouts as Record<string, number>) ?? {};
    const now = Date.now();
    const rules = this.engine.getRules();

    const playerSummaries = this.seats.map((s) => {
      const p = this.engine.getPlayer(s.id);
      const startChips = this.initialHandChips.get(s.id) ?? (p?.chips ?? 0);
      const endChips = p?.chips ?? startChips;
      return {
        id: s.id,
        name: s.name,
        isAI: s.isAI,
        totalBet: p?.totalBet ?? 0,
        payout: payouts[s.id] ?? 0,
        net: endChips - startChips,
      };
    });

    this.db.runInTransaction(() => {
      this.db.raw
        .prepare(
          `INSERT INTO hand_records
           (id, room_id, mode, tier_id, ante, pot, rake, win_reason, winner_ids_json, players_json, started_at, ended_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          this.handUid,
          this.roomId,
          this.mode,
          this.tierId,
          rules.ante,
          pot,
          rake,
          winReason,
          JSON.stringify(winnerIds),
          JSON.stringify(playerSummaries),
          this.handStartedAt,
          now,
        );

      for (const ps of playerSummaries) {
        const won = winnerIds.includes(ps.id) ? 1 : 0;
        const winPot = won ? pot : 0;
        this.db.raw
          .prepare(
            `INSERT INTO user_stats (user_id, hands_played, hands_won, biggest_pot, net_chips, updated_at)
             VALUES (?, 1, ?, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               hands_played = hands_played + 1,
               hands_won = hands_won + excluded.hands_won,
               biggest_pot = MAX(biggest_pot, excluded.biggest_pot),
               net_chips = net_chips + excluded.net_chips,
               updated_at = excluded.updated_at`,
          )
          .run(ps.id, won, winPot, ps.net, now);
      }
    });
  }

  public sendEmote(userId: string, emoteId: string): void {
    if (!this.hasUser(userId)) return;
    this.broadcast({
      type: 'emote',
      roomId: this.roomId,
      playerId: userId,
      emoteId,
    });
  }

  private broadcastBubble(playerId: string, text: string): void {
    if (!text) return;
    this.broadcast({
      type: 'chat_bubble',
      roomId: this.roomId,
      playerId,
      text,
    });
  }

  private broadcastEvents(events: Array<{ type: any; payload: Record<string, unknown> }>): void {
    if (events.length === 0) return;
    this.broadcast({
      type: 'table_events',
      roomId: this.roomId,
      events,
    });
  }

  private sendStateToUser(userId: string): void {
    const state = this.engine.getPublicStateForViewer(userId, this.turnDeadlineTs);
    // In idle phase before first hand, show seated players preview
    if (state.phase === 'idle' && state.players.length === 0) {
      state.players = this.seats.map((s) => ({
        id: s.id,
        name: s.name,
        isAI: s.isAI,
        avatarKey: s.avatarKey,
        chips: this.economy.getBalance(s.id, 'chips'),
        seatIndex: s.seatIndex,
        loadout: s.loadout,
        seen: false,
        folded: false,
        lostCompare: false,
        totalBet: 0,
        lastAction: '',
        hasCards: false,
        cards: null,
        handName: null,
        isWinner: false,
      }));
    }
    this.sendToUser(userId, {
      type: 'table_state',
      roomId: this.roomId,
      state,
    });
  }

  private broadcastState(): void {
    for (const userId of this.sockets.keys()) {
      this.sendStateToUser(userId);
    }
  }

  private sendToUser(userId: string, msg: WsServerMessage): void {
    const ws = this.sockets.get(userId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }

  private broadcast(msg: WsServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.sockets.values()) {
      if (ws.readyState === 1) {
        ws.send(raw);
      }
    }
  }

  private clearTimers(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    if (this.aiTimer) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  public getAdminSnapshot() {
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      mode: this.mode,
      tierId: this.tierId,
      phase: this.engine.getPhase(),
      handId: this.engine.getHandId(),
      seatCount: this.seats.length,
      humanCount: this.getHumanCount(),
      connectedSockets: this.sockets.size,
      ante: this.engine.getRules().ante,
      createdAt: this.createdAt,
      players: this.seats.map((s) => ({
        id: s.id,
        name: s.name,
        isAI: s.isAI,
        seatIndex: s.seatIndex,
      })),
    };
  }

  public dispose(reason = '房间已关闭'): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimers();
    this.broadcast({
      type: 'room_left',
      roomId: this.roomId,
      reason,
    });
    this.sockets.clear();
    this.onEmptyOrClosed(this.roomId);
  }
}
