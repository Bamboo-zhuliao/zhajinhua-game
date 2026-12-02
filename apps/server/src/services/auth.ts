import crypto from 'node:crypto';
import {
  AppDatabase,
  hashPasswordWithSalt,
  normalizeRow,
  verifyPasswordWithSalt,
} from '../db/database.js';

export interface AuthTokenPayload {
  sub: string;
  role: 'player' | 'admin';
  exp: number;
}

export interface UserRecord {
  id: string;
  username: string | null;
  nickname: string;
  avatar_key: string;
  role: 'player' | 'admin';
  is_guest: number;
  is_ai: number;
  banned: number;
  ban_reason: string | null;
  last_checkin_date: string | null;
  checkin_streak: number;
  last_relief_date: string | null;
  daily_relief_count: number;
  created_at: number;
  last_login_at: number;
}

export class AuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode = 400,
  ) {
    super(message);
  }
}

export class AuthService {
  constructor(
    private db: AppDatabase,
    private tokenSecret: string,
  ) {}

  public signToken(userId: string, role: 'player' | 'admin', ttlMs = 7 * 24 * 3600 * 1000): string {
    const payload: AuthTokenPayload = {
      sub: userId,
      role,
      exp: Date.now() + ttlMs,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.tokenSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  public verifyToken(token: string): AuthTokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto
      .createHmac('sha256', this.tokenSecret)
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthTokenPayload;
      if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public getUserById(userId: string): UserRecord | null {
    const row = this.db.raw
      .prepare(
        `SELECT id, username, nickname, avatar_key, role, is_guest, is_ai, banned, ban_reason,
                last_checkin_date, checkin_streak, last_relief_date, daily_relief_count,
                created_at, last_login_at
         FROM users WHERE id = ?`,
      )
      .get(userId);
    return normalizeRow<UserRecord & Record<string, unknown>>(row) ?? null;
  }

  private initializeNewPlayer(
    userId: string,
    username: string | null,
    passwordHash: string | null,
    nickname: string,
    isGuest: boolean,
  ): UserRecord {
    const now = Date.now();
    const initialChips = 2000;

    this.db.runInTransaction(() => {
      this.db.raw
        .prepare(
          `INSERT INTO users (id, username, password_hash, nickname, avatar_key, role, is_guest, is_ai, created_at, last_login_at)
           VALUES (?, ?, ?, ?, 'human_default', 'player', ?, 0, ?, ?)`,
        )
        .run(userId, username, passwordHash, nickname, isGuest ? 1 : 0, now, now);

      this.db.raw
        .prepare(`INSERT INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'chips', ?, ?)`)
        .run(userId, initialChips, now);
      this.db.raw
        .prepare(`INSERT INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'gems', 0, ?)`)
        .run(userId, now);
      this.db.raw
        .prepare(`INSERT INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'credits', 0, ?)`)
        .run(userId, now);

      this.db.raw
        .prepare(
          `INSERT INTO ledger_transactions (idempotency_key, user_id, currency, delta, balance_before, balance_after, reason, created_at)
           VALUES (?, ?, 'chips', ?, 0, ?, 'initial_grant', ?)`,
        )
        .run(`init_${userId}`, userId, initialChips, initialChips, now);

      this.db.raw
        .prepare(`INSERT INTO user_stats (user_id, updated_at) VALUES (?, ?)`)
        .run(userId, now);
    });

    return this.getUserById(userId)!;
  }

  public createGuest(nickname?: string): { user: UserRecord; token: string } {
    const id = `u_${crypto.randomUUID().slice(0, 12)}`;
    const cleanName = (nickname ?? '').trim() || `牌友${id.slice(-4).toUpperCase()}`;
    const user = this.initializeNewPlayer(id, null, null, cleanName, true);
    const token = this.signToken(user.id, user.role);
    return { user, token };
  }

  public register(
    username: string,
    password: string,
    nickname?: string,
  ): { user: UserRecord; token: string } {
    const cleanUsername = username.trim().toLowerCase();
    const existing = this.db.raw
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(cleanUsername);
    if (existing) {
      throw new AuthError('USERNAME_TAKEN', '该用户名已被注册', 409);
    }
    const id = `u_${crypto.randomUUID().slice(0, 12)}`;
    const cleanNickname = (nickname ?? '').trim() || cleanUsername;
    const user = this.initializeNewPlayer(
      id,
      cleanUsername,
      hashPasswordWithSalt(password),
      cleanNickname,
      false,
    );
    const token = this.signToken(user.id, user.role);
    return { user, token };
  }

  public login(username: string, password: string): { user: UserRecord; token: string } {
    const cleanUsername = username.trim().toLowerCase();
    const row = normalizeRow<{ id: string; password_hash: string | null; role: 'player' | 'admin'; banned: number; ban_reason: string | null }>(
      this.db.raw
        .prepare('SELECT id, password_hash, role, banned, ban_reason FROM users WHERE username = ?')
        .get(cleanUsername),
    );
    if (!row || !row.password_hash || !verifyPasswordWithSalt(password, row.password_hash)) {
      throw new AuthError('INVALID_CREDENTIALS', '用户名或密码错误', 401);
    }
    if (row.banned) {
      throw new AuthError('USER_BANNED', row.ban_reason || '账号已被封禁', 403);
    }

    this.db.raw
      .prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
      .run(Date.now(), row.id);

    const user = this.getUserById(row.id)!;
    const token = this.signToken(user.id, user.role);
    return { user, token };
  }

  public upgradeGuest(
    userId: string,
    username: string,
    password: string,
    nickname?: string,
  ): UserRecord {
    const user = this.getUserById(userId);
    if (!user) {
      throw new AuthError('USER_NOT_FOUND', '用户不存在', 404);
    }
    if (!user.is_guest) {
      throw new AuthError('ALREADY_REGISTERED', '当前账号已完成绑定', 400);
    }
    const cleanUsername = username.trim().toLowerCase();
    const existing = this.db.raw
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(cleanUsername);
    if (existing) {
      throw new AuthError('USERNAME_TAKEN', '该用户名已被占用', 409);
    }

    const cleanNickname = (nickname ?? '').trim() || user.nickname;
    this.db.raw
      .prepare(
        `UPDATE users SET username = ?, password_hash = ?, nickname = ?, is_guest = 0 WHERE id = ?`,
      )
      .run(cleanUsername, hashPasswordWithSalt(password), cleanNickname, userId);

    return this.getUserById(userId)!;
  }
}
