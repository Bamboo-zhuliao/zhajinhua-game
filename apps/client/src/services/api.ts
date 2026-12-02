import {
  EquippedLoadout,
  RoomTierConfig,
  SkinItem,
} from '@zhajinhua/game-core';

const TOKEN_KEY = 'zjh_auth_token_v1';
const SERVER_URL_KEY = 'zjh_server_url_v1';

export interface ClientUser {
  id: string;
  username: string | null;
  nickname: string;
  avatar_key: string;
  role: 'player' | 'admin';
  is_guest: number;
  checkin_streak: number;
}

export interface ClientWallets {
  chips: number;
  gems: number;
  credits: number;
}

export interface AuthResponse {
  token: string;
  user: ClientUser;
  wallets: ClientWallets;
  loadout: EquippedLoadout;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  created_at: number;
}

export interface LeaderboardEntry {
  id: string;
  nickname: string;
  avatar_key: string;
  is_ai: number;
  chips: number;
  hands_played: number;
  hands_won: number;
  biggest_pot: number;
  net_chips: number;
}

export interface HandHistoryItem {
  id: string;
  room_id: string;
  mode: string;
  tier_id: string | null;
  ante: number;
  pot: number;
  win_reason: string;
  winner_ids_json: string;
  players_json: string;
  started_at: number;
  ended_at: number;
}

export function getCustomServerUrl(): string {
  try {
    return window.localStorage.getItem(SERVER_URL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCustomServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      window.localStorage.setItem(SERVER_URL_KEY, clean);
    } else {
      window.localStorage.removeItem(SERVER_URL_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getApiBase(): string {
  const custom = getCustomServerUrl();
  if (custom) return custom;
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE;
  return envBase ? envBase.replace(/\/+$/, '') : '';
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(init.body ? { 'content-type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(data.message ?? data.error ?? `请求失败 (${res.status})`));
  }
  return data as T;
}

export const api = {
  guestLogin(nickname?: string): Promise<AuthResponse> {
    return request('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify(nickname ? { nickname } : {}),
    });
  },
  register(username: string, password: string, nickname?: string): Promise<AuthResponse> {
    return request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, ...(nickname ? { nickname } : {}) }),
    });
  },
  login(username: string, password: string): Promise<AuthResponse> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  upgradeGuest(username: string, password: string, nickname?: string): Promise<{ user: ClientUser }> {
    return request('/api/auth/upgrade-guest', {
      method: 'POST',
      body: JSON.stringify({ username, password, ...(nickname ? { nickname } : {}) }),
    });
  },
  me(): Promise<Omit<AuthResponse, 'token'>> {
    return request('/api/auth/me');
  },
  getTiers(): Promise<{ tiers: RoomTierConfig[] }> {
    return request('/api/lobby/tiers');
  },
  getAnnouncements(): Promise<{ announcements: AnnouncementItem[] }> {
    return request('/api/lobby/announcements');
  },
  getLeaderboard(): Promise<{ leaderboard: LeaderboardEntry[] }> {
    return request('/api/lobby/leaderboard');
  },
  getHistory(): Promise<{ history: HandHistoryItem[] }> {
    return request('/api/lobby/history');
  },
  claimCheckin(): Promise<{ rewardChips: number; streak: number; balance: number }> {
    return request('/api/lobby/checkin', { method: 'POST' });
  },
  claimBankruptcyRelief(): Promise<{ rewardChips: number; remainingToday: number; balance: number }> {
    return request('/api/lobby/bankruptcy-relief', { method: 'POST' });
  },
  getSkinCatalog(): Promise<{ items: SkinItem[] }> {
    return request('/api/skins/catalog');
  },
  getMySkins(): Promise<{ ownedIds: string[]; loadout: EquippedLoadout }> {
    return request('/api/skins/me');
  },
  equipSkin(skinId: string): Promise<{ loadout: EquippedLoadout }> {
    return request('/api/skins/equip', {
      method: 'POST',
      body: JSON.stringify({ skinId }),
    });
  },
  getMonetizationStatus(): Promise<{
    iaaEnabled: boolean;
    iapEnabled: boolean;
    exchangeEnabled: boolean;
  }> {
    return request('/api/monetization/status');
  },
};
