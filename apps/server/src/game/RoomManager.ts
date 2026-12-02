import crypto from 'node:crypto';
import { DEFAULT_RULE_CONFIG, RoomTierConfig, RuleConfig } from '@zhajinhua/game-core';
import { AppDatabase, normalizeRow, normalizeRows } from '../db/database.js';
import { EconomyService } from '../services/economy.js';
import { SkinService } from '../services/skins.js';
import { UserRecord } from '../services/auth.js';
import { ClientSocket, GameRoom } from './GameRoom.js';

interface TierDbRow {
  id: string;
  name: string;
  min_chips: number;
  max_chips: number | null;
  rules_json: string;
  ai_fill_enabled: number;
  enabled: number;
}

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  private userRoomMap = new Map<string, string>();
  private codeRoomMap = new Map<string, string>();

  constructor(
    private db: AppDatabase,
    private economy: EconomyService,
    private skins: SkinService,
    private defaultTurnTimeoutMs: number,
  ) {}

  public listTiers(includeDisabled = false): RoomTierConfig[] {
    const sql = includeDisabled
      ? 'SELECT * FROM room_tiers ORDER BY sort_order ASC'
      : 'SELECT * FROM room_tiers WHERE enabled = 1 ORDER BY sort_order ASC';
    const rows = normalizeRows<TierDbRow & Record<string, unknown>>(
      this.db.raw.prepare(sql).all(),
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      minChips: r.min_chips,
      maxChips: r.max_chips,
      rules: {
        ...DEFAULT_RULE_CONFIG,
        ...(JSON.parse(r.rules_json) as Partial<RuleConfig>),
        turnTimeoutMs: this.defaultTurnTimeoutMs,
      },
      aiFillEnabled: r.ai_fill_enabled === 1,
      enabled: r.enabled === 1,
    }));
  }

  public getTier(tierId: string): RoomTierConfig | null {
    const row = normalizeRow<TierDbRow & Record<string, unknown>>(
      this.db.raw.prepare('SELECT * FROM room_tiers WHERE id = ?').get(tierId),
    );
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      minChips: row.min_chips,
      maxChips: row.max_chips,
      rules: {
        ...DEFAULT_RULE_CONFIG,
        ...(JSON.parse(row.rules_json) as Partial<RuleConfig>),
        turnTimeoutMs: this.defaultTurnTimeoutMs,
      },
      aiFillEnabled: row.ai_fill_enabled === 1,
      enabled: row.enabled === 1,
    };
  }

  private removeRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.rooms.delete(roomId);
    if (room.roomCode) {
      this.codeRoomMap.delete(room.roomCode);
    }
    for (const [uid, rId] of this.userRoomMap.entries()) {
      if (rId === roomId) {
        this.userRoomMap.delete(uid);
      }
    }
  }

  public getRoomForUser(userId: string): GameRoom | null {
    const rId = this.userRoomMap.get(userId);
    if (!rId) return null;
    return this.rooms.get(rId) ?? null;
  }

  public quickMatch(user: UserRecord, tierId: string, ws: ClientSocket): GameRoom {
    const tier = this.getTier(tierId);
    if (!tier || !tier.enabled) {
      throw new Error('该场次暂未开放');
    }
    const chips = this.economy.getBalance(user.id, 'chips');
    if (chips < tier.minChips) {
      throw new Error(`进入 ${tier.name} 至少需要 ${tier.minChips} 筹码`);
    }
    if (tier.maxChips !== null && chips > tier.maxChips) {
      throw new Error(`当前筹码超出 ${tier.name} 上限 (${tier.maxChips})`);
    }

    // Reattach if user is already in a room
    const currentRoom = this.getRoomForUser(user.id);
    if (currentRoom) {
      if (currentRoom.mode === 'match' && currentRoom.tierId === tierId) {
        currentRoom.addOrReattachHuman(user, ws);
        return currentRoom;
      }
      currentRoom.leaveHuman(user.id);
      this.userRoomMap.delete(user.id);
    }

    // Find an existing match room for this tier with space
    let targetRoom: GameRoom | null = null;
    for (const room of this.rooms.values()) {
      if (room.mode === 'match' && room.tierId === tierId && room.canAcceptHuman()) {
        targetRoom = room;
        break;
      }
    }

    if (!targetRoom) {
      const roomId = `match_${tierId}_${crypto.randomUUID().slice(0, 8)}`;
      targetRoom = new GameRoom(
        {
          roomId,
          roomCode: null,
          mode: 'match',
          tierId,
          aiFillEnabled: tier.aiFillEnabled,
          ownerId: null,
          rules: tier.rules,
        },
        this.db,
        this.economy,
        this.skins,
        (id) => this.removeRoom(id),
      );
      this.rooms.set(roomId, targetRoom);
    }

    targetRoom.addOrReattachHuman(user, ws);
    this.userRoomMap.set(user.id, targetRoom.roomId);
    return targetRoom;
  }

  private generateRoomCode(): string {
    for (let i = 0; i < 20; i++) {
      const code = String(crypto.randomInt(100000, 999999));
      if (!this.codeRoomMap.has(code)) return code;
    }
    return String(Date.now()).slice(-6);
  }

  public createFriendRoomMetadata(
    ownerId: string,
    ruleOverrides: Partial<RuleConfig> = {},
  ): { roomId: string; roomCode: string; rules: RuleConfig } {
    const roomId = `friend_${crypto.randomUUID().slice(0, 8)}`;
    const roomCode = this.generateRoomCode();
    const rules: RuleConfig = {
      ...DEFAULT_RULE_CONFIG,
      ...ruleOverrides,
      turnTimeoutMs: ruleOverrides.turnTimeoutMs ?? this.defaultTurnTimeoutMs,
    };

    const room = new GameRoom(
      {
        roomId,
        roomCode,
        mode: 'friend',
        tierId: null,
        aiFillEnabled: false,
        ownerId,
        rules,
      },
      this.db,
      this.economy,
      this.skins,
      (id) => this.removeRoom(id),
    );
    this.rooms.set(roomId, room);
    this.codeRoomMap.set(roomCode, roomId);
    return { roomId, roomCode, rules };
  }

  public createAndJoinFriendRoom(
    user: UserRecord,
    ruleOverrides: Partial<RuleConfig> = {},
    ws: ClientSocket,
  ): GameRoom {
    const currentRoom = this.getRoomForUser(user.id);
    if (currentRoom) {
      currentRoom.leaveHuman(user.id);
      this.userRoomMap.delete(user.id);
    }
    const meta = this.createFriendRoomMetadata(user.id, ruleOverrides);
    const room = this.rooms.get(meta.roomId)!;
    room.addOrReattachHuman(user, ws);
    this.userRoomMap.set(user.id, room.roomId);
    return room;
  }

  public joinRoom(
    user: UserRecord,
    params: { roomId?: string; roomCode?: string },
    ws: ClientSocket,
  ): GameRoom {
    const resolvedId =
      params.roomId ?? (params.roomCode ? this.codeRoomMap.get(params.roomCode) : undefined);
    if (!resolvedId) {
      throw new Error('房间不存在或已解散');
    }
    const room = this.rooms.get(resolvedId);
    if (!room) {
      throw new Error('房间不存在或已解散');
    }

    const currentRoom = this.getRoomForUser(user.id);
    if (currentRoom && currentRoom.roomId !== room.roomId) {
      currentRoom.leaveHuman(user.id);
      this.userRoomMap.delete(user.id);
    }

    room.addOrReattachHuman(user, ws);
    this.userRoomMap.set(user.id, room.roomId);
    return room;
  }

  public leaveCurrentRoom(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room) return;
    room.leaveHuman(userId);
    this.userRoomMap.delete(userId);
  }

  public handleSocketDisconnect(userId: string, ws: ClientSocket): void {
    const room = this.getRoomForUser(userId);
    if (!room) return;
    room.handleSocketDisconnect(userId, ws);
  }

  public getRoomByCode(roomCode: string): GameRoom | null {
    const id = this.codeRoomMap.get(roomCode);
    if (!id) return null;
    return this.rooms.get(id) ?? null;
  }

  public listRoomSnapshots() {
    return Array.from(this.rooms.values()).map((r) => r.getAdminSnapshot());
  }

  public forceCloseRoom(roomId: string, reason = '管理员强制解散房间'): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    room.dispose(reason);
    return true;
  }

  public disposeAll(): void {
    for (const room of Array.from(this.rooms.values())) {
      room.dispose('服务器关闭');
    }
  }
}
