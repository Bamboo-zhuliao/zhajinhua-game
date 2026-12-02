export type Suit = 'S' | 'H' | 'C' | 'D';

/** Rank values: 2..10, 11=J, 12=Q, 13=K, 14=A */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  suit: Suit;
  rank: Rank;
}

export enum HandCategory {
  HIGH_CARD = 1,
  PAIR = 2,
  STRAIGHT = 3,
  FLUSH = 4,
  STRAIGHT_FLUSH = 5,
  LEOPARD = 6,
}

export interface HandEvaluation {
  category: HandCategory;
  name: string;
  tiebreakers: number[];
  score: number;
  strength: number;
  isSpecial235: boolean;
}

export type BlindCompareMode = 'heads_up_only' | 'always' | 'never';
export type Rule235Mode = 'all_leopards' | 'aaa_only' | 'off';
export type A23Mode = 'lowest' | 'second_highest';
export type FirstActorMode = 'next_to_dealer' | 'last_winner';

export interface RuleConfig {
  ante: number;
  maxUnitMultiplier: number;
  maxRounds: number;
  minCompareRound: number;
  compareFeeMultiplier: 1 | 2;
  blindCompareMode: BlindCompareMode;
  rule235Mode: Rule235Mode;
  a23Mode: A23Mode;
  suitTieBreak: boolean;
  firstActorMode: FirstActorMode;
  revealWinnerOnFoldWin: boolean;
  rakePercent: number;
  turnTimeoutMs: number;
  maxSeats: number;
}

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  ante: 10,
  maxUnitMultiplier: 20,
  maxRounds: 20,
  minCompareRound: 2,
  compareFeeMultiplier: 2,
  blindCompareMode: 'heads_up_only',
  rule235Mode: 'all_leopards',
  a23Mode: 'lowest',
  suitTieBreak: false,
  firstActorMode: 'next_to_dealer',
  revealWinnerOnFoldWin: false,
  rakePercent: 0,
  turnTimeoutMs: 20000,
  maxSeats: 6,
};

/* =========================================================
   SKIN SYSTEM SCHEMA (PRE-RESERVED)
   ========================================================= */
export type SkinSlot =
  | 'table_felt'
  | 'card_back'
  | 'card_face'
  | 'avatar_frame'
  | 'chip_style'
  | 'win_fx';

export interface SkinItem {
  id: string;
  slot: SkinSlot;
  name: string;
  description: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  priceCurrency: CurrencyType;
  priceAmount: number;
  isDefault: boolean;
  enabled: boolean;
  assetManifest: Record<string, string>;
}

export type EquippedLoadout = Record<SkinSlot, string>;

/* =========================================================
   ECONOMY & LEDGER TYPES (PRE-RESERVED)
   ========================================================= */
export type CurrencyType = 'chips' | 'gems' | 'credits';

export type LedgerReason =
  | 'initial_grant'
  | 'hand_ante'
  | 'hand_bet'
  | 'hand_win'
  | 'hand_rake'
  | 'daily_checkin'
  | 'bankruptcy_relief'
  | 'ad_reward'
  | 'iap_purchase'
  | 'exchange_in'
  | 'exchange_out'
  | 'skin_purchase'
  | 'admin_adjust';

/* =========================================================
   TABLE / ENGINE / PROTOCOL TYPES
   ========================================================= */
export type TablePhase = 'idle' | 'playing' | 'showdown';

export type WinReason =
  | 'last_standing_fold'
  | 'last_standing_compare'
  | 'all_in_sweep'
  | 'showdown_max_rounds';

export type PlayerAction =
  | { type: 'look' }
  | { type: 'fold' }
  | { type: 'call' }
  | { type: 'raise'; newUnit: number }
  | { type: 'compare'; targetId: string }
  | { type: 'all_in_compare' }
  | { type: 'reveal_hand' };

export interface AvailableActions {
  canLook: boolean;
  canFold: boolean;
  canCall: boolean;
  callCost: number;
  canRaise: boolean;
  minRaiseUnit: number;
  maxRaiseUnit: number;
  raiseOptions: number[];
  canCompare: boolean;
  compareCost: number;
  compareTargetIds: string[];
  canAllInCompare: boolean;
  allInCost: number;
  canReveal: boolean;
}

export interface TablePlayerInput {
  id: string;
  name: string;
  isAI: boolean;
  avatarKey: string;
  chips: number;
  seatIndex: number;
  loadout?: EquippedLoadout;
}

export interface TablePlayerState {
  id: string;
  name: string;
  isAI: boolean;
  avatarKey: string;
  chips: number;
  seatIndex: number;
  loadout?: EquippedLoadout;
  cards: Card[];
  seen: boolean;
  folded: boolean;
  lostCompare: boolean;
  totalBet: number;
  lastAction: string;
}

export interface PublicPlayerState {
  id: string;
  name: string;
  isAI: boolean;
  avatarKey: string;
  chips: number;
  seatIndex: number;
  loadout?: EquippedLoadout;
  seen: boolean;
  folded: boolean;
  lostCompare: boolean;
  totalBet: number;
  lastAction: string;
  hasCards: boolean;
  cards: Card[] | null;
  handName: string | null;
  isWinner: boolean;
}

export interface PublicTableState {
  handId: number;
  phase: TablePhase;
  rules: RuleConfig;
  pot: number;
  currentUnit: number;
  maxUnit: number;
  round: number;
  dealerId: string | null;
  turnPlayerId: string | null;
  turnDeadlineTs: number | null;
  winReason: WinReason | null;
  winnerIds: string[];
  players: PublicPlayerState[];
  availableActions: AvailableActions | null;
}

export interface TableEvent {
  type:
    | 'hand_started'
    | 'player_looked'
    | 'player_folded'
    | 'player_called'
    | 'player_raised'
    | 'compare_result'
    | 'all_in_compare_step'
    | 'player_revealed'
    | 'hand_settled';
  payload: Record<string, unknown>;
}

export interface ChipDelta {
  playerId: string;
  delta: number;
  reason: LedgerReason;
}

export interface ActionResult {
  events: TableEvent[];
  chipDeltas: ChipDelta[];
  handFinished: boolean;
}

export interface RoomTierConfig {
  id: string;
  name: string;
  minChips: number;
  maxChips: number | null;
  rules: RuleConfig;
  aiFillEnabled: boolean;
  enabled: boolean;
}

/* =========================================================
   WEBSOCKET PROTOCOL MESSAGES
   ========================================================= */
export type WsClientMessage =
  | { type: 'quick_match'; tierId: string }
  | { type: 'create_room'; rules?: Partial<RuleConfig> }
  | { type: 'join_room'; roomId?: string; roomCode?: string }
  | { type: 'leave_room' }
  | { type: 'start_hand' }
  | { type: 'action'; action: PlayerAction }
  | { type: 'emote'; emoteId: string }
  | { type: 'ping'; ts: number };

export type WsServerMessage =
  | { type: 'connected'; userId: string }
  | { type: 'room_joined'; roomId: string; roomCode: string | null; mode: 'match' | 'friend'; tierId: string | null }
  | { type: 'room_left'; roomId: string; reason?: string }
  | { type: 'table_state'; roomId: string; state: PublicTableState }
  | { type: 'table_events'; roomId: string; events: TableEvent[] }
  | { type: 'chat_bubble'; roomId: string; playerId: string; text: string }
  | { type: 'emote'; roomId: string; playerId: string; emoteId: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; ts: number; serverTs: number };
