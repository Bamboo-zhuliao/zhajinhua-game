import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  BUILTIN_AI_PROFILES,
  DEFAULT_RULE_CONFIG,
  DEFAULT_SKINS,
  RoomTierConfig,
} from '@zhajinhua/game-core';

export interface AppDatabase {
  raw: DatabaseSync;
  runInTransaction: <T>(fn: () => T) => T;
  close: () => void;
}

export function hashPasswordWithSalt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPasswordWithSalt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

/**
 * Normalizes node:sqlite null-prototype row objects into standard JS objects.
 */
export function normalizeRow<T extends Record<string, unknown>>(row: unknown): T | undefined {
  if (!row || typeof row !== 'object') return undefined;
  return { ...(row as Record<string, unknown>) } as T;
}

export function normalizeRows<T extends Record<string, unknown>>(rows: unknown[]): T[] {
  return rows.map((r) => ({ ...(r as Record<string, unknown>) }) as T);
}

export const DEFAULT_TIERS: RoomTierConfig[] = [
  {
    id: 'tier_novice',
    name: '新手体验场',
    minChips: 100,
    maxChips: null,
    aiFillEnabled: true,
    enabled: true,
    rules: {
      ...DEFAULT_RULE_CONFIG,
      ante: 10,
      maxUnitMultiplier: 20,
      compareFeeMultiplier: 2,
      blindCompareMode: 'heads_up_only',
    },
  },
  {
    id: 'tier_advanced',
    name: '进阶博弈场',
    minChips: 1000,
    maxChips: null,
    aiFillEnabled: true,
    enabled: true,
    rules: {
      ...DEFAULT_RULE_CONFIG,
      ante: 50,
      maxUnitMultiplier: 20,
      compareFeeMultiplier: 2,
      blindCompareMode: 'heads_up_only',
    },
  },
  {
    id: 'tier_master',
    name: '大师至尊场',
    minChips: 5000,
    maxChips: null,
    aiFillEnabled: true,
    enabled: true,
    rules: {
      ...DEFAULT_RULE_CONFIG,
      ante: 200,
      maxUnitMultiplier: 25,
      compareFeeMultiplier: 2,
      blindCompareMode: 'heads_up_only',
    },
  },
];

export function createDatabase(
  dbPath: string,
  adminCredentials: { username: string; password: string },
): AppDatabase {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      password_hash TEXT,
      nickname TEXT NOT NULL,
      avatar_key TEXT NOT NULL DEFAULT 'human_default',
      role TEXT NOT NULL DEFAULT 'player', -- 'player' | 'admin'
      is_guest INTEGER NOT NULL DEFAULT 1,
      is_ai INTEGER NOT NULL DEFAULT 0,
      banned INTEGER NOT NULL DEFAULT 0,
      ban_reason TEXT,
      last_checkin_date TEXT,
      checkin_streak INTEGER NOT NULL DEFAULT 0,
      last_relief_date TEXT,
      daily_relief_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT NOT NULL,
      currency TEXT NOT NULL, -- 'chips' | 'gems' | 'credits'
      balance INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, currency),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ledger_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      idempotency_key TEXT UNIQUE,
      user_id TEXT NOT NULL,
      currency TEXT NOT NULL,
      delta INTEGER NOT NULL,
      balance_before INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ref_type TEXT,
      ref_id TEXT,
      meta_json TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ledger_user_time ON ledger_transactions(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_stats (
      user_id TEXT PRIMARY KEY,
      hands_played INTEGER NOT NULL DEFAULT 0,
      hands_won INTEGER NOT NULL DEFAULT 0,
      biggest_pot INTEGER NOT NULL DEFAULT 0,
      net_chips INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      style_desc TEXT NOT NULL,
      avatar_key TEXT NOT NULL,
      traits_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      auto_rebuy_threshold INTEGER NOT NULL DEFAULT 200,
      auto_rebuy_amount INTEGER NOT NULL DEFAULT 2000
    );

    CREATE TABLE IF NOT EXISTS room_tiers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      min_chips INTEGER NOT NULL,
      max_chips INTEGER,
      rules_json TEXT NOT NULL,
      ai_fill_enabled INTEGER NOT NULL DEFAULT 1,
      enabled INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS hand_records (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      tier_id TEXT,
      ante INTEGER NOT NULL,
      pot INTEGER NOT NULL,
      rake INTEGER NOT NULL,
      win_reason TEXT NOT NULL,
      winner_ids_json TEXT NOT NULL,
      players_json TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hands_ended_at ON hand_records(ended_at DESC);

    CREATE TABLE IF NOT EXISTS skins_catalog (
      id TEXT PRIMARY KEY,
      slot TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      rarity TEXT NOT NULL,
      price_currency TEXT NOT NULL,
      price_amount INTEGER NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      asset_manifest_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_inventory (
      user_id TEXT NOT NULL,
      skin_id TEXT NOT NULL,
      acquired_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, skin_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (skin_id) REFERENCES skins_catalog(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_loadout (
      user_id TEXT NOT NULL,
      slot TEXT NOT NULL,
      skin_id TEXT NOT NULL,
      PRIMARY KEY (user_id, slot),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (skin_id) REFERENCES skins_catalog(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
  `);

  let txDepth = 0;
  const runInTransaction = <T>(fn: () => T): T => {
    const isOuter = txDepth === 0;
    const spName = `sp_${txDepth}`;
    txDepth += 1;
    db.exec(isOuter ? 'BEGIN IMMEDIATE;' : `SAVEPOINT ${spName};`);
    try {
      const result = fn();
      db.exec(isOuter ? 'COMMIT;' : `RELEASE SAVEPOINT ${spName};`);
      return result;
    } catch (err) {
      try {
        db.exec(isOuter ? 'ROLLBACK;' : `ROLLBACK TO SAVEPOINT ${spName}; RELEASE SAVEPOINT ${spName};`);
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  };

  // Seed default initial data idempotently
  const now = Date.now();
  runInTransaction(() => {
    // 1. Admin account
    const existingAdmin = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(adminCredentials.username);
    if (!existingAdmin) {
      const adminId = 'admin_root';
      db.prepare(
        `INSERT INTO users (id, username, password_hash, nickname, avatar_key, role, is_guest, is_ai, created_at, last_login_at)
         VALUES (?, ?, ?, ?, 'admin', 'admin', 0, 0, ?, ?)`,
      ).run(
        adminId,
        adminCredentials.username,
        hashPasswordWithSalt(adminCredentials.password),
        '系统管理员',
        now,
        now,
      );
      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'chips', 100000, ?)`,
      ).run(adminId, now);
      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'gems', 0, ?)`,
      ).run(adminId, now);
      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'credits', 0, ?)`,
      ).run(adminId, now);
      db.prepare(
        `INSERT OR IGNORE INTO user_stats (user_id, updated_at) VALUES (?, ?)`,
      ).run(adminId, now);
    }

    // 2. Permanent 5 AI bots
    for (const bot of BUILTIN_AI_PROFILES) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, username, nickname, avatar_key, role, is_guest, is_ai, created_at, last_login_at)
         VALUES (?, ?, ?, ?, 'player', 0, 1, ?, ?)`,
      ).run(bot.id, bot.id, bot.name, bot.avatarKey, now, now);

      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'chips', 2000, ?)`,
      ).run(bot.id, now);
      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'gems', 0, ?)`,
      ).run(bot.id, now);
      db.prepare(
        `INSERT OR IGNORE INTO wallets (user_id, currency, balance, updated_at) VALUES (?, 'credits', 0, ?)`,
      ).run(bot.id, now);
      db.prepare(
        `INSERT OR IGNORE INTO user_stats (user_id, updated_at) VALUES (?, ?)`,
      ).run(bot.id, now);

      db.prepare(
        `INSERT OR IGNORE INTO ai_bots (id, name, title, style_desc, avatar_key, traits_json, enabled, auto_rebuy_threshold, auto_rebuy_amount)
         VALUES (?, ?, ?, ?, ?, ?, 1, 200, 2000)`,
      ).run(
        bot.id,
        bot.name,
        bot.title,
        bot.styleDesc,
        bot.avatarKey,
        JSON.stringify(bot.traits),
      );
    }

    // 3. Default room tiers
    DEFAULT_TIERS.forEach((tier, idx) => {
      db.prepare(
        `INSERT OR IGNORE INTO room_tiers (id, name, min_chips, max_chips, rules_json, ai_fill_enabled, enabled, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        tier.id,
        tier.name,
        tier.minChips,
        tier.maxChips,
        JSON.stringify(tier.rules),
        tier.aiFillEnabled ? 1 : 0,
        tier.enabled ? 1 : 0,
        idx,
      );
    });

    // 4. Default skins catalog
    for (const skin of DEFAULT_SKINS) {
      db.prepare(
        `INSERT OR IGNORE INTO skins_catalog (id, slot, name, description, rarity, price_currency, price_amount, is_default, enabled, asset_manifest_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        skin.id,
        skin.slot,
        skin.name,
        skin.description,
        skin.rarity,
        skin.priceCurrency,
        skin.priceAmount,
        skin.isDefault ? 1 : 0,
        skin.enabled ? 1 : 0,
        JSON.stringify(skin.assetManifest),
      );
    }

    // 5. Initial welcome announcement
    db.prepare(
      `INSERT OR IGNORE INTO announcements (id, title, content, active, created_at)
       VALUES ('ann_welcome', '欢迎来到黄金三张', '当前为私域内测版本，纯虚拟筹码娱乐，严禁任何形式真钱交易。祝您游戏愉快！', 1, ?)`,
    ).run(now);
  });

  return {
    raw: db,
    runInTransaction,
    close: () => {
      db.close();
    },
  };
}
