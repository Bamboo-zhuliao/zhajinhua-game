import { RoomTierConfig, RuleConfig, SkinItem } from '@zhajinhua/game-core';

const ADMIN_TOKEN_KEY = 'zjh_admin_token_v1';

export interface AdminUserProfile {
  id: string;
  username: string | null;
  nickname: string;
  role: 'player' | 'admin';
}

export interface AdminOverview {
  userCount: number;
  totalPlayerChips: number;
  totalHands: number;
  handsToday: number;
  liveRoomCount: number;
  onlineHumans: number;
}

export interface AdminUserRow {
  id: string;
  username: string | null;
  nickname: string;
  role: 'player' | 'admin';
  is_guest: number;
  is_ai: number;
  banned: number;
  ban_reason: string | null;
  created_at: number;
  last_login_at: number;
  chips: number;
  hands_played: number;
  hands_won: number;
  net_chips: number;
}

export interface AdminLedgerRow {
  id: number;
  idempotency_key: string | null;
  user_id: string;
  currency: string;
  delta: number;
  balance_before: number;
  balance_after: number;
  reason: string;
  ref_type: string | null;
  ref_id: string | null;
  meta_json: string | null;
  created_at: number;
}

export interface AdminLiveRoom {
  roomId: string;
  roomCode: string | null;
  mode: 'match' | 'friend';
  tierId: string | null;
  phase: 'idle' | 'playing' | 'showdown';
  handId: number;
  seatCount: number;
  humanCount: number;
  connectedSockets: number;
  ante: number;
  createdAt: number;
  players: Array<{ id: string; name: string; isAI: boolean; seatIndex: number }>;
}

export interface AdminBotRow {
  id: string;
  name: string;
  title: string;
  style_desc: string;
  avatar_key: string;
  traits_json: string;
  enabled: number;
  auto_rebuy_threshold: number;
  auto_rebuy_amount: number;
  chips: number;
  hands_played: number;
  hands_won: number;
}

export interface AdminHandRow {
  id: string;
  room_id: string;
  mode: string;
  tier_id: string | null;
  ante: number;
  pot: number;
  rake: number;
  win_reason: string;
  winner_ids_json: string;
  players_json: string;
  started_at: number;
  ended_at: number;
}

export interface AdminAnnouncementRow {
  id: string;
  title: string;
  content: string;
  active: number;
  created_at: number;
}

export interface MonetizationCapabilities {
  iaaEnabled: boolean;
  iaaProvider: string;
  iapEnabled: boolean;
  iapProvider: string;
  exchangeEnabled: boolean;
}

export function getAdminToken(): string | null {
  try {
    return window.localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.message ?? data.error ?? `请求失败 (${res.status})`));
  }
  return data as T;
}

export const adminApi = {
  login(username: string, password: string): Promise<{ token: string; user: AdminUserProfile }> {
    return req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  me(): Promise<{ user: AdminUserProfile }> {
    return req('/api/auth/me');
  },
  getOverview(): Promise<AdminOverview> {
    return req('/api/admin/overview');
  },
  getMonetizationStatus(): Promise<MonetizationCapabilities> {
    return req('/api/monetization/status');
  },
  getUsers(q?: string): Promise<{ users: AdminUserRow[] }> {
    const qs = q ? `?q=${encodeURIComponent(q)}&limit=100` : '?limit=100';
    return req(`/api/admin/users${qs}`);
  },
  adjustChips(userId: string, delta: number, note: string): Promise<{ balanceBefore: number; balanceAfter: number }> {
    return req(`/api/admin/users/${encodeURIComponent(userId)}/adjust-chips`, {
      method: 'POST',
      body: JSON.stringify({ delta, note }),
    });
  },
  setBan(userId: string, banned: boolean, reason?: string): Promise<{ ok: boolean }> {
    return req(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
      method: 'POST',
      body: JSON.stringify({ banned, reason }),
    });
  },
  grantSkin(userId: string, skinId: string): Promise<{ ok: boolean }> {
    return req(`/api/admin/users/${encodeURIComponent(userId)}/grant-skin`, {
      method: 'POST',
      body: JSON.stringify({ skinId }),
    });
  },
  getRooms(): Promise<{ rooms: AdminLiveRoom[] }> {
    return req('/api/admin/rooms');
  },
  closeRoom(roomId: string): Promise<{ ok: boolean }> {
    return req(`/api/admin/rooms/${encodeURIComponent(roomId)}/close`, {
      method: 'POST',
    });
  },
  getLedger(filters: { userId?: string; reason?: string; limit?: number }): Promise<{ entries: AdminLedgerRow[] }> {
    const params = new URLSearchParams();
    if (filters.userId) params.set('userId', filters.userId);
    if (filters.reason) params.set('reason', filters.reason);
    params.set('limit', String(filters.limit ?? 80));
    return req(`/api/admin/ledger?${params.toString()}`);
  },
  getHands(limit = 50): Promise<{ hands: AdminHandRow[] }> {
    return req(`/api/admin/hands?limit=${limit}`);
  },
  getTiers(): Promise<{ tiers: RoomTierConfig[] }> {
    return req('/api/admin/tiers');
  },
  updateTier(
    id: string,
    payload: {
      name?: string;
      minChips?: number;
      maxChips?: number | null;
      aiFillEnabled?: boolean;
      enabled?: boolean;
      rules?: Partial<RuleConfig>;
    },
  ): Promise<{ tier: RoomTierConfig }> {
    return req(`/api/admin/tiers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getBots(): Promise<{ bots: AdminBotRow[] }> {
    return req('/api/admin/bots');
  },
  updateBot(
    id: string,
    payload: { enabled?: boolean; autoRebuyThreshold?: number; autoRebuyAmount?: number },
  ): Promise<{ ok: boolean }> {
    return req(`/api/admin/bots/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getAnnouncements(): Promise<{ announcements: AdminAnnouncementRow[] }> {
    return req('/api/admin/announcements');
  },
  createAnnouncement(payload: { title: string; content: string; active: boolean }): Promise<{ id: string }> {
    return req('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAnnouncement(
    id: string,
    payload: { title?: string; content?: string; active?: boolean },
  ): Promise<{ ok: boolean }> {
    return req(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteAnnouncement(id: string): Promise<{ ok: boolean }> {
    return req(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  getSkins(): Promise<{ skins: SkinItem[] }> {
    return req('/api/admin/skins');
  },
  updateSkin(id: string, payload: { enabled?: boolean; priceAmount?: number }): Promise<{ ok: boolean }> {
    return req(`/api/admin/skins/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
};
