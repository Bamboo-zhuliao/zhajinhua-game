import { CurrencyType, LedgerReason } from '@zhajinhua/game-core';
import { AppDatabase, normalizeRow, normalizeRows } from '../db/database.js';

export interface WalletBalances {
  chips: number;
  gems: number;
  credits: number;
}

export interface LedgerEntry {
  id: number;
  idempotency_key: string | null;
  user_id: string;
  currency: CurrencyType;
  delta: number;
  balance_before: number;
  balance_after: number;
  reason: LedgerReason;
  ref_type: string | null;
  ref_id: string | null;
  meta_json: string | null;
  created_at: number;
}

export class EconomyError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode = 400,
  ) {
    super(message);
  }
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class EconomyService {
  constructor(private db: AppDatabase) {}

  public getWallets(userId: string): WalletBalances {
    const rows = normalizeRows<{ currency: CurrencyType; balance: number }>(
      this.db.raw
        .prepare('SELECT currency, balance FROM wallets WHERE user_id = ?')
        .all(userId),
    );
    const result: WalletBalances = { chips: 0, gems: 0, credits: 0 };
    for (const r of rows) {
      if (r.currency === 'chips' || r.currency === 'gems' || r.currency === 'credits') {
        result[r.currency] = r.balance;
      }
    }
    return result;
  }

  public getBalance(userId: string, currency: CurrencyType = 'chips'): number {
    const row = normalizeRow<{ balance: number }>(
      this.db.raw
        .prepare('SELECT balance FROM wallets WHERE user_id = ? AND currency = ?')
        .get(userId, currency),
    );
    return row?.balance ?? 0;
  }

  public adjustBalance(params: {
    userId: string;
    currency: CurrencyType;
    delta: number;
    reason: LedgerReason;
    idempotencyKey?: string;
    refType?: string;
    refId?: string;
    meta?: Record<string, unknown>;
    allowNegative?: boolean;
  }): { balanceBefore: number; balanceAfter: number; deduplicated: boolean } {
    const {
      userId,
      currency,
      delta,
      reason,
      idempotencyKey,
      refType,
      refId,
      meta,
      allowNegative = false,
    } = params;

    return this.db.runInTransaction(() => {
      if (idempotencyKey) {
        const existing = normalizeRow<{ balance_before: number; balance_after: number }>(
          this.db.raw
            .prepare(
              'SELECT balance_before, balance_after FROM ledger_transactions WHERE idempotency_key = ?',
            )
            .get(idempotencyKey),
        );
        if (existing) {
          return {
            balanceBefore: existing.balance_before,
            balanceAfter: existing.balance_after,
            deduplicated: true,
          };
        }
      }

      const now = Date.now();
      this.db.raw
        .prepare(
          `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, ?, 0, ?)`,
        )
        .run(userId, currency, now);

      const wallet = normalizeRow<{ balance: number }>(
        this.db.raw
          .prepare('SELECT balance FROM wallets WHERE user_id = ? AND currency = ?')
          .get(userId, currency),
      );
      const balanceBefore = wallet?.balance ?? 0;
      const balanceAfter = balanceBefore + delta;

      if (!allowNegative && balanceAfter < 0) {
        throw new EconomyError(
          'INSUFFICIENT_BALANCE',
          `余额不足：当前 ${balanceBefore}，需要 ${Math.abs(delta)}`,
          400,
        );
      }

      this.db.raw
        .prepare('UPDATE wallets SET balance = ?, updated_at = ? WHERE user_id = ? AND currency = ?')
        .run(balanceAfter, now, userId, currency);

      this.db.raw
        .prepare(
          `INSERT INTO ledger_transactions
           (idempotency_key, user_id, currency, delta, balance_before, balance_after, reason, ref_type, ref_id, meta_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          idempotencyKey ?? null,
          userId,
          currency,
          delta,
          balanceBefore,
          balanceAfter,
          reason,
          refType ?? null,
          refId ?? null,
          meta ? JSON.stringify(meta) : null,
          now,
        );

      return { balanceBefore, balanceAfter, deduplicated: false };
    });
  }

  public listLedger(filters: {
    userId?: string;
    reason?: string;
    limit?: number;
    offset?: number;
  }): LedgerEntry[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (filters.userId) {
      clauses.push('user_id = ?');
      params.push(filters.userId);
    }
    if (filters.reason) {
      clauses.push('reason = ?');
      params.push(filters.reason);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
    const offset = Math.max(0, filters.offset ?? 0);
    params.push(limit, offset);

    return normalizeRows<LedgerEntry & Record<string, unknown>>(
      this.db.raw
        .prepare(
          `SELECT * FROM ledger_transactions ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
        )
        .all(...params),
    );
  }

  public claimDailyCheckin(userId: string): {
    rewardChips: number;
    streak: number;
    balance: number;
  } {
    const today = getTodayDateString();
    return this.db.runInTransaction(() => {
      const user = normalizeRow<{
        last_checkin_date: string | null;
        checkin_streak: number;
      }>(
        this.db.raw
          .prepare('SELECT last_checkin_date, checkin_streak FROM users WHERE id = ?')
          .get(userId),
      );
      if (!user) {
        throw new EconomyError('USER_NOT_FOUND', '用户不存在', 404);
      }
      if (user.last_checkin_date === today) {
        throw new EconomyError('ALREADY_CHECKED_IN', '今日已签到，明天再来吧', 400);
      }

      const nextStreak = Math.min(7, (user.checkin_streak || 0) + 1);
      const rewardChips = 300 + nextStreak * 100;

      this.db.raw
        .prepare('UPDATE users SET last_checkin_date = ?, checkin_streak = ? WHERE id = ?')
        .run(today, nextStreak, userId);

      const res = this.adjustBalance({
        userId,
        currency: 'chips',
        delta: rewardChips,
        reason: 'daily_checkin',
        idempotencyKey: `checkin_${userId}_${today}`,
        meta: { streak: nextStreak },
      });

      return {
        rewardChips,
        streak: nextStreak,
        balance: res.balanceAfter,
      };
    });
  }

  public claimBankruptcyRelief(userId: string): {
    rewardChips: number;
    remainingToday: number;
    balance: number;
  } {
    const today = getTodayDateString();
    const MAX_DAILY_RELIEF = 3;
    const THRESHOLD = 200;
    const RELIEF_AMOUNT = 1500;

    return this.db.runInTransaction(() => {
      const user = normalizeRow<{
        last_relief_date: string | null;
        daily_relief_count: number;
      }>(
        this.db.raw
          .prepare('SELECT last_relief_date, daily_relief_count FROM users WHERE id = ?')
          .get(userId),
      );
      if (!user) {
        throw new EconomyError('USER_NOT_FOUND', '用户不存在', 404);
      }

      const currentBalance = this.getBalance(userId, 'chips');
      if (currentBalance >= THRESHOLD) {
        throw new EconomyError(
          'RELIEF_NOT_ELIGIBLE',
          `筹码低于 ${THRESHOLD} 时才能领取破产补助`,
          400,
        );
      }

      const usedToday = user.last_relief_date === today ? user.daily_relief_count : 0;
      if (usedToday >= MAX_DAILY_RELIEF) {
        throw new EconomyError('RELIEF_LIMIT_REACHED', '今日破产补助次数已用完', 400);
      }

      const nextCount = usedToday + 1;
      this.db.raw
        .prepare('UPDATE users SET last_relief_date = ?, daily_relief_count = ? WHERE id = ?')
        .run(today, nextCount, userId);

      const res = this.adjustBalance({
        userId,
        currency: 'chips',
        delta: RELIEF_AMOUNT,
        reason: 'bankruptcy_relief',
        idempotencyKey: `relief_${userId}_${today}_${nextCount}`,
        meta: { count: nextCount },
      });

      return {
        rewardChips: RELIEF_AMOUNT,
        remainingToday: MAX_DAILY_RELIEF - nextCount,
        balance: res.balanceAfter,
      };
    });
  }
}
