import { compareHands, createDeck, evaluateHand, resolveShowdownWinners } from './evaluator.js';
import {
  ActionResult,
  AvailableActions,
  ChipDelta,
  DEFAULT_RULE_CONFIG,
  PublicPlayerState,
  PublicTableState,
  RuleConfig,
  TableEvent,
  TablePlayerInput,
  TablePlayerState,
  WinReason,
} from './types.js';

export class ZhajinhuaEngine {
  private rules: RuleConfig;
  private handId = 0;
  private phase: 'idle' | 'playing' | 'showdown' = 'idle';
  private players: TablePlayerState[] = [];
  private pot = 0;
  private currentUnit = 0;
  private maxUnit = 0;
  private round = 0;
  private dealerIdx = 0;
  private turnIdx = 0;
  private lastDealerId: string | null = null;
  private lastWinnerId: string | null = null;
  private actedInRound = new Set<string>();
  private winReason: WinReason | null = null;
  private winnerIds: string[] = [];
  private revealedPlayerIds = new Set<string>();

  constructor(rules: Partial<RuleConfig> = {}) {
    this.rules = { ...DEFAULT_RULE_CONFIG, ...rules };
  }

  public getRules(): RuleConfig {
    return { ...this.rules };
  }

  public updateRules(rules: Partial<RuleConfig>): void {
    if (this.phase === 'playing') {
      throw new Error('Cannot update rules while a hand is in progress');
    }
    this.rules = { ...this.rules, ...rules };
  }

  public getPhase(): 'idle' | 'playing' | 'showdown' {
    return this.phase;
  }

  public getHandId(): number {
    return this.handId;
  }

  public getTurnPlayerId(): string | null {
    if (this.phase !== 'playing') return null;
    return this.players[this.turnIdx]?.id ?? null;
  }

  public getActivePlayers(): TablePlayerState[] {
    return this.players.filter((p) => !p.folded && !p.lostCompare);
  }

  public getPlayer(playerId: string): TablePlayerState | undefined {
    return this.players.find((p) => p.id === playerId);
  }

  public startHand(
    inputs: TablePlayerInput[],
    rng: () => number = Math.random,
  ): ActionResult {
    if (inputs.length < 2 || inputs.length > this.rules.maxSeats) {
      throw new Error(`Player count must be between 2 and ${this.rules.maxSeats}`);
    }

    const sortedInputs = [...inputs].sort((a, b) => a.seatIndex - b.seatIndex);
    for (const inp of sortedInputs) {
      if (inp.chips < this.rules.ante) {
        throw new Error(`Player ${inp.name} has insufficient chips (${inp.chips}) for ante (${this.rules.ante})`);
      }
    }

    this.handId += 1;
    this.phase = 'playing';
    this.pot = 0;
    this.currentUnit = this.rules.ante;
    this.maxUnit = this.rules.ante * this.rules.maxUnitMultiplier;
    this.round = 1;
    this.actedInRound.clear();
    this.winReason = null;
    this.winnerIds = [];
    this.revealedPlayerIds.clear();

    const deck = createDeck(rng);
    const chipDeltas: ChipDelta[] = [];

    this.players = sortedInputs.map((inp) => {
      const cards = [deck.pop()!, deck.pop()!, deck.pop()!];
      const remainingChips = inp.chips - this.rules.ante;
      this.pot += this.rules.ante;
      chipDeltas.push({
        playerId: inp.id,
        delta: -this.rules.ante,
        reason: 'hand_ante',
      });
      return {
        id: inp.id,
        name: inp.name,
        isAI: inp.isAI,
        avatarKey: inp.avatarKey,
        chips: remainingChips,
        seatIndex: inp.seatIndex,
        loadout: inp.loadout,
        cards,
        seen: false,
        folded: false,
        lostCompare: false,
        totalBet: this.rules.ante,
        lastAction: `底注 ${this.rules.ante}`,
      };
    });

    // Determine dealer clockwise
    if (this.lastDealerId) {
      const prevIdx = this.players.findIndex((p) => p.id === this.lastDealerId);
      this.dealerIdx = prevIdx >= 0 ? (prevIdx + 1) % this.players.length : 0;
    } else {
      this.dealerIdx = 0;
    }
    this.lastDealerId = this.players[this.dealerIdx].id;

    // Determine first actor
    if (this.rules.firstActorMode === 'last_winner' && this.lastWinnerId) {
      const winIdx = this.players.findIndex((p) => p.id === this.lastWinnerId);
      this.turnIdx = winIdx >= 0 ? winIdx : (this.dealerIdx + 1) % this.players.length;
    } else {
      this.turnIdx = (this.dealerIdx + 1) % this.players.length;
    }

    const events: TableEvent[] = [
      {
        type: 'hand_started',
        payload: {
          handId: this.handId,
          ante: this.rules.ante,
          dealerId: this.lastDealerId,
          firstTurnId: this.players[this.turnIdx].id,
          playerIds: this.players.map((p) => p.id),
        },
      },
    ];

    return { events, chipDeltas, handFinished: false };
  }

  public getCallCost(player: TablePlayerState): number {
    return player.seen ? this.currentUnit * 2 : this.currentUnit;
  }

  public getCompareCost(player: TablePlayerState): number {
    return this.getCallCost(player) * this.rules.compareFeeMultiplier;
  }

  private canComparePair(
    initiator: TablePlayerState,
    target: TablePlayerState,
    activeCount: number,
  ): boolean {
    if (target.id === initiator.id || target.folded || target.lostCompare) {
      return false;
    }
    switch (this.rules.blindCompareMode) {
      case 'always':
        return true;
      case 'never':
        return initiator.seen && target.seen;
      case 'heads_up_only':
        if (activeCount <= 2) return true;
        return initiator.seen && target.seen;
    }
  }

  public getAvailableActions(playerId: string): AvailableActions {
    const empty: AvailableActions = {
      canLook: false,
      canFold: false,
      canCall: false,
      callCost: 0,
      canRaise: false,
      minRaiseUnit: 0,
      maxRaiseUnit: 0,
      raiseOptions: [],
      canCompare: false,
      compareCost: 0,
      compareTargetIds: [],
      canAllInCompare: false,
      allInCost: 0,
      canReveal: false,
    };

    if (this.phase === 'showdown') {
      const canReveal =
        this.winReason === 'last_standing_fold' &&
        this.winnerIds.includes(playerId) &&
        !this.revealedPlayerIds.has(playerId);
      return { ...empty, canReveal };
    }

    if (this.phase !== 'playing') return empty;

    const player = this.getPlayer(playerId);
    if (!player || player.folded || player.lostCompare) return empty;

    const canLook = !player.seen;
    const isMyTurn = this.players[this.turnIdx]?.id === playerId;
    if (!isMyTurn) {
      return { ...empty, canLook };
    }

    const active = this.getActivePlayers();
    const callCost = this.getCallCost(player);
    const canCall = player.chips >= callCost;
    const canAllInCompare = player.chips < callCost;

    const mult = player.seen ? 2 : 1;
    const candidateUnits = Array.from(
      new Set([
        Math.min(this.maxUnit, this.currentUnit + this.rules.ante),
        Math.min(this.maxUnit, this.currentUnit + this.rules.ante * 2),
        Math.min(this.maxUnit, this.currentUnit + this.rules.ante * 5),
        this.maxUnit,
      ]),
    )
      .filter((u) => u > this.currentUnit && u * mult <= player.chips)
      .sort((a, b) => a - b);

    const canRaise = candidateUnits.length > 0;
    const compareCost = this.getCompareCost(player);
    const compareTargetIds =
      this.round >= this.rules.minCompareRound && player.chips >= compareCost
        ? active
            .filter((target) => this.canComparePair(player, target, active.length))
            .map((target) => target.id)
        : [];

    return {
      canLook,
      canFold: true,
      canCall,
      callCost,
      canRaise,
      minRaiseUnit: candidateUnits[0] ?? 0,
      maxRaiseUnit: candidateUnits[candidateUnits.length - 1] ?? 0,
      raiseOptions: candidateUnits,
      canCompare: compareTargetIds.length > 0,
      compareCost,
      compareTargetIds,
      canAllInCompare,
      allInCost: canAllInCompare ? player.chips : 0,
      canReveal: false,
    };
  }

  public applyAction(
    playerId: string,
    action:
      | { type: 'look' }
      | { type: 'fold' }
      | { type: 'call' }
      | { type: 'raise'; newUnit: number }
      | { type: 'compare'; targetId: string }
      | { type: 'all_in_compare' }
      | { type: 'reveal_hand' },
  ): ActionResult {
    const events: TableEvent[] = [];
    const chipDeltas: ChipDelta[] = [];
    const available = this.getAvailableActions(playerId);
    const player = this.getPlayer(playerId);

    if (!player) {
      throw new Error(`Player ${playerId} not found at table`);
    }

    if (action.type === 'reveal_hand') {
      if (!available.canReveal) {
        throw new Error('Player cannot reveal hand right now');
      }
      this.revealedPlayerIds.add(playerId);
      events.push({
        type: 'player_revealed',
        payload: { playerId },
      });
      return { events, chipDeltas, handFinished: false };
    }

    if (this.phase !== 'playing') {
      throw new Error(`Cannot perform ${action.type} during phase ${this.phase}`);
    }

    if (action.type === 'look') {
      if (!available.canLook) {
        throw new Error('Player cannot look at cards right now');
      }
      player.seen = true;
      player.lastAction = '已看牌';
      events.push({
        type: 'player_looked',
        payload: { playerId },
      });
      return { events, chipDeltas, handFinished: false };
    }

    // All remaining actions require it to be this player's turn
    if (this.players[this.turnIdx]?.id !== playerId) {
      throw new Error(`Not player ${playerId}'s turn`);
    }

    if (action.type === 'fold') {
      player.folded = true;
      player.lastAction = '已弃牌';
      events.push({
        type: 'player_folded',
        payload: { playerId },
      });
      const active = this.getActivePlayers();
      if (active.length <= 1) {
        this.settleSingleWinner(active[0], 'last_standing_fold', events, chipDeltas);
        return { events, chipDeltas, handFinished: true };
      }
      const finished = this.advanceTurnOrShowdown(events, chipDeltas);
      return { events, chipDeltas, handFinished: finished };
    }

    if (action.type === 'call') {
      if (!available.canCall) {
        throw new Error('Insufficient chips to call; use all_in_compare or fold');
      }
      const cost = available.callCost;
      player.chips -= cost;
      player.totalBet += cost;
      this.pot += cost;
      player.lastAction = `${player.seen ? '跟注' : '闷跟'} ${cost}`;
      chipDeltas.push({ playerId, delta: -cost, reason: 'hand_bet' });
      this.actedInRound.add(playerId);
      events.push({
        type: 'player_called',
        payload: { playerId, amount: cost, seen: player.seen },
      });
      const finished = this.advanceTurnOrShowdown(events, chipDeltas);
      return { events, chipDeltas, handFinished: finished };
    }

    if (action.type === 'raise') {
      if (!available.canRaise) {
        throw new Error('Player cannot raise right now');
      }
      const mult = player.seen ? 2 : 1;
      const newUnit = action.newUnit;
      const cost = newUnit * mult;
      if (
        newUnit <= this.currentUnit ||
        newUnit > this.maxUnit ||
        cost > player.chips
      ) {
        throw new Error(`Invalid raise unit ${newUnit}`);
      }
      this.currentUnit = newUnit;
      player.chips -= cost;
      player.totalBet += cost;
      this.pot += cost;
      player.lastAction = `加注 ${cost}`;
      chipDeltas.push({ playerId, delta: -cost, reason: 'hand_bet' });
      this.actedInRound.add(playerId);
      events.push({
        type: 'player_raised',
        payload: { playerId, amount: cost, newUnit: this.currentUnit },
      });
      const finished = this.advanceTurnOrShowdown(events, chipDeltas);
      return { events, chipDeltas, handFinished: finished };
    }

    if (action.type === 'compare') {
      if (!available.canCompare || !available.compareTargetIds.includes(action.targetId)) {
        throw new Error(`Compare against ${action.targetId} is not permitted`);
      }
      const target = this.getPlayer(action.targetId)!;
      const cost = available.compareCost;
      player.chips -= cost;
      player.totalBet += cost;
      this.pot += cost;
      chipDeltas.push({ playerId, delta: -cost, reason: 'hand_bet' });

      const diff = compareHands(player.cards, target.cards, this.rules);
      const initiatorWins = diff > 0;
      const winner = initiatorWins ? player : target;
      const loser = initiatorWins ? target : player;
      loser.lostCompare = true;
      loser.lastAction = '比牌败';
      winner.lastAction = '比牌胜';

      this.actedInRound.add(playerId);
      events.push({
        type: 'compare_result',
        payload: {
          initiatorId: player.id,
          targetId: target.id,
          winnerId: winner.id,
          loserId: loser.id,
          cost,
        },
      });

      const active = this.getActivePlayers();
      if (active.length <= 1) {
        this.settleSingleWinner(active[0], 'last_standing_compare', events, chipDeltas);
        return { events, chipDeltas, handFinished: true };
      }
      const finished = this.advanceTurnOrShowdown(events, chipDeltas);
      return { events, chipDeltas, handFinished: finished };
    }

    if (action.type === 'all_in_compare') {
      if (!available.canAllInCompare) {
        throw new Error('Player can afford normal call and cannot all_in_compare');
      }
      const allInCost = player.chips;
      player.chips = 0;
      player.totalBet += allInCost;
      this.pot += allInCost;
      if (allInCost > 0) {
        chipDeltas.push({ playerId, delta: -allInCost, reason: 'hand_bet' });
      }
      player.lastAction = `孤注一掷 ${allInCost}`;

      // Iterate opponents clockwise from turnIdx
      const opponents: TablePlayerState[] = [];
      for (let offset = 1; offset < this.players.length; offset++) {
        const idx = (this.turnIdx + offset) % this.players.length;
        const p = this.players[idx];
        if (!p.folded && !p.lostCompare && p.id !== player.id) {
          opponents.push(p);
        }
      }

      for (const opp of opponents) {
        const diff = compareHands(player.cards, opp.cards, this.rules);
        const initiatorWins = diff > 0;
        const stepWinner = initiatorWins ? player : opp;
        const stepLoser = initiatorWins ? opp : player;
        stepLoser.lostCompare = true;
        stepLoser.lastAction = stepLoser.id === player.id ? '孤注一掷败' : '比牌败';

        events.push({
          type: 'all_in_compare_step',
          payload: {
            initiatorId: player.id,
            targetId: opp.id,
            winnerId: stepWinner.id,
            loserId: stepLoser.id,
          },
        });

        if (!initiatorWins) {
          break;
        }
      }

      this.actedInRound.add(playerId);

      const remaining = this.getActivePlayers();
      if (!player.lostCompare && remaining.length === 1 && remaining[0].id === player.id) {
        this.settleSingleWinner(player, 'all_in_sweep', events, chipDeltas);
        return { events, chipDeltas, handFinished: true };
      }
      if (remaining.length <= 1) {
        this.settleSingleWinner(remaining[0], 'last_standing_compare', events, chipDeltas);
        return { events, chipDeltas, handFinished: true };
      }
      const finished = this.advanceTurnOrShowdown(events, chipDeltas);
      return { events, chipDeltas, handFinished: finished };
    }

    throw new Error('Unhandled action type');
  }

  private advanceTurnOrShowdown(
    events: TableEvent[],
    chipDeltas: ChipDelta[],
  ): boolean {
    const active = this.getActivePlayers();
    if (active.length <= 1) {
      this.settleSingleWinner(active[0], 'last_standing_fold', events, chipDeltas);
      return true;
    }

    // Check if every remaining active player has acted in this round
    const roundComplete = active.every((p) => this.actedInRound.has(p.id));
    if (roundComplete) {
      this.round += 1;
      this.actedInRound.clear();
      if (this.round > this.rules.maxRounds) {
        this.settleByShowdown('showdown_max_rounds', events, chipDeltas);
        return true;
      }
    }

    // Move turnIdx clockwise to next active player
    let next = (this.turnIdx + 1) % this.players.length;
    for (let i = 0; i < this.players.length; i++) {
      const candidate = this.players[next];
      if (!candidate.folded && !candidate.lostCompare) {
        this.turnIdx = next;
        break;
      }
      next = (next + 1) % this.players.length;
    }

    return false;
  }

  private computeRakeAndPayout(winnerCount: number): {
    rake: number;
    distributable: number;
    share: number;
    remainder: number;
  } {
    const rake =
      this.rules.rakePercent > 0
        ? Math.floor((this.pot * this.rules.rakePercent) / 100)
        : 0;
    const distributable = Math.max(0, this.pot - rake);
    const share = Math.floor(distributable / winnerCount);
    const remainder = distributable - share * winnerCount;
    return { rake, distributable, share, remainder };
  }

  private settleSingleWinner(
    winner: TablePlayerState,
    reason: WinReason,
    events: TableEvent[],
    chipDeltas: ChipDelta[],
  ): void {
    this.phase = 'showdown';
    this.winReason = reason;
    this.winnerIds = [winner.id];
    this.lastWinnerId = winner.id;

    if (reason !== 'last_standing_fold' || this.rules.revealWinnerOnFoldWin) {
      this.players.forEach((p) => {
        if (!p.folded) this.revealedPlayerIds.add(p.id);
      });
    }

    const { rake, distributable } = this.computeRakeAndPayout(1);
    winner.chips += distributable;
    chipDeltas.push({
      playerId: winner.id,
      delta: distributable,
      reason: 'hand_win',
    });

    events.push({
      type: 'hand_settled',
      payload: {
        handId: this.handId,
        winReason: reason,
        winnerIds: [winner.id],
        pot: this.pot,
        rake,
        payouts: { [winner.id]: distributable },
      },
    });
  }

  private settleByShowdown(
    reason: WinReason,
    events: TableEvent[],
    chipDeltas: ChipDelta[],
  ): void {
    this.phase = 'showdown';
    this.winReason = reason;
    const active = this.getActivePlayers();
    const winnerIds = resolveShowdownWinners(
      active.map((p) => ({ id: p.id, cards: p.cards })),
      this.rules,
    );
    this.winnerIds = winnerIds;
    this.lastWinnerId = winnerIds[0] ?? null;

    this.players.forEach((p) => {
      if (!p.folded) this.revealedPlayerIds.add(p.id);
    });

    const { rake, share, remainder } = this.computeRakeAndPayout(winnerIds.length);
    let rem = remainder;
    const payouts: Record<string, number> = {};

    for (const wId of winnerIds) {
      const winner = this.getPlayer(wId)!;
      const gain = share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
      winner.chips += gain;
      payouts[wId] = gain;
      chipDeltas.push({
        playerId: wId,
        delta: gain,
        reason: 'hand_win',
      });
    }

    events.push({
      type: 'hand_settled',
      payload: {
        handId: this.handId,
        winReason: reason,
        winnerIds,
        pot: this.pot,
        rake,
        payouts,
      },
    });
  }

  public getPublicStateForViewer(
    viewerId: string | null,
    turnDeadlineTs: number | null = null,
  ): PublicTableState {
    const publicPlayers: PublicPlayerState[] = this.players.map((p) => {
      let revealCards = false;
      if (p.cards.length === 3) {
        if (this.phase === 'playing') {
          revealCards = p.id === viewerId && p.seen;
        } else if (this.phase === 'showdown') {
          revealCards =
            this.revealedPlayerIds.has(p.id) ||
            (p.id === viewerId && p.seen);
        }
      }

      const ev = revealCards ? evaluateHand(p.cards, this.rules) : null;

      return {
        id: p.id,
        name: p.name,
        isAI: p.isAI,
        avatarKey: p.avatarKey,
        chips: p.chips,
        seatIndex: p.seatIndex,
        loadout: p.loadout,
        seen: p.seen,
        folded: p.folded,
        lostCompare: p.lostCompare,
        totalBet: p.totalBet,
        lastAction: p.lastAction,
        hasCards: p.cards.length === 3,
        cards: revealCards ? [...p.cards] : null,
        handName: ev ? ev.name : null,
        isWinner: this.winnerIds.includes(p.id),
      };
    });

    return {
      handId: this.handId,
      phase: this.phase,
      rules: { ...this.rules },
      pot: this.pot,
      currentUnit: this.currentUnit,
      maxUnit: this.maxUnit,
      round: this.round,
      dealerId:
        this.phase !== 'idle' ? (this.players[this.dealerIdx]?.id ?? null) : null,
      turnPlayerId: this.getTurnPlayerId(),
      turnDeadlineTs: this.phase === 'playing' ? turnDeadlineTs : null,
      winReason: this.winReason,
      winnerIds: [...this.winnerIds],
      players: publicPlayers,
      availableActions: viewerId ? this.getAvailableActions(viewerId) : null,
    };
  }
}
