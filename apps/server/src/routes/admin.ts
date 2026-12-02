import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppDatabase, normalizeRow, normalizeRows } from '../db/database.js';
import { AuthService } from '../services/auth.js';
import { EconomyError, EconomyService } from '../services/economy.js';
import { RoomManager } from '../game/RoomManager.js';
import { requireAdminUser } from './helpers.js';

export function registerAdminRoutes(
  app: FastifyInstance,
  deps: {
    db: AppDatabase;
    auth: AuthService;
    economy: EconomyService;
    rooms: RoomManager;
  },
): void {
  const { db, auth, economy, rooms } = deps;

  app.get('/api/admin/overview', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;

    const userCount = normalizeRow<{ cnt: number }>(
      db.raw.prepare("SELECT COUNT(*) AS cnt FROM users WHERE is_ai = 0 AND role = 'player'").get(),
    )?.cnt ?? 0;
    const totalChips = normalizeRow<{ total: number }>(
      db.raw
        .prepare(
          `SELECT COALESCE(SUM(w.balance), 0) AS total
           FROM wallets w JOIN users u ON u.id = w.user_id
           WHERE w.currency = 'chips' AND u.is_ai = 0 AND u.role = 'player'`,
        )
        .get(),
    )?.total ?? 0;
    const totalHands = normalizeRow<{ cnt: number }>(
      db.raw.prepare('SELECT COUNT(*) AS cnt FROM hand_records').get(),
    )?.cnt ?? 0;

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const handsToday = normalizeRow<{ cnt: number }>(
      db.raw
        .prepare('SELECT COUNT(*) AS cnt FROM hand_records WHERE ended_at >= ?')
        .get(startOfToday.getTime()),
    )?.cnt ?? 0;

    const liveRooms = rooms.listRoomSnapshots();
    return {
      userCount,
      totalPlayerChips: totalChips,
      totalHands,
      handsToday,
      liveRoomCount: liveRooms.length,
      onlineHumans: liveRooms.reduce((sum, r) => sum + r.connectedSockets, 0),
    };
  });

  app.get('/api/admin/users', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const q = (req.query as { q?: string; limit?: string }).q?.trim();
    const limit = Math.min(100, Math.max(1, Number((req.query as { limit?: string }).limit ?? 50)));

    const where = q ? 'WHERE (u.nickname LIKE ? OR u.username LIKE ? OR u.id = ?)' : '';
    const params: Array<string | number> = q ? [`%${q}%`, `%${q}%`, q, limit] : [limit];

    const users = normalizeRows<Record<string, unknown>>(
      db.raw
        .prepare(
          `SELECT u.id, u.username, u.nickname, u.role, u.is_guest, u.is_ai, u.banned, u.ban_reason,
                  u.created_at, u.last_login_at,
                  COALESCE(w.balance, 0) AS chips,
                  COALESCE(s.hands_played, 0) AS hands_played,
                  COALESCE(s.hands_won, 0) AS hands_won,
                  COALESCE(s.net_chips, 0) AS net_chips
           FROM users u
           LEFT JOIN wallets w ON w.user_id = u.id AND w.currency = 'chips'
           LEFT JOIN user_stats s ON s.user_id = u.id
           ${where}
           ORDER BY u.created_at DESC
           LIMIT ?`,
        )
        .all(...params),
    );
    return { users };
  });

  app.post('/api/admin/users/:id/adjust-chips', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const { id } = req.params as { id: string };
    const schema = z.object({
      delta: z.number().int().refine((n) => n !== 0, '调整金额不能为0'),
      note: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '调整金额参数非法' });
    }
    const target = auth.getUserById(id);
    if (!target) {
      return reply.code(404).send({ error: 'USER_NOT_FOUND', message: '用户不存在' });
    }
    try {
      const res = economy.adjustBalance({
        userId: id,
        currency: 'chips',
        delta: parsed.data.delta,
        reason: 'admin_adjust',
        refType: 'admin',
        refId: admin.id,
        meta: { note: parsed.data.note ?? '' },
      });
      return res;
    } catch (err) {
      if (err instanceof EconomyError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/admin/users/:id/ban', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const { id } = req.params as { id: string };
    const schema = z.object({
      banned: z.boolean(),
      reason: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '参数非法' });
    }
    db.raw
      .prepare('UPDATE users SET banned = ?, ban_reason = ? WHERE id = ?')
      .run(parsed.data.banned ? 1 : 0, parsed.data.banned ? (parsed.data.reason ?? '违规封禁') : null, id);
    return { ok: true };
  });

  app.get('/api/admin/ledger', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const query = req.query as { userId?: string; reason?: string; limit?: string; offset?: string };
    const entries = economy.listLedger({
      userId: query.userId,
      reason: query.reason,
      limit: query.limit ? Number(query.limit) : 50,
      offset: query.offset ? Number(query.offset) : 0,
    });
    return { entries };
  });

  app.get('/api/admin/rooms', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    return { rooms: rooms.listRoomSnapshots() };
  });

  app.post('/api/admin/rooms/:roomId/close', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const { roomId } = req.params as { roomId: string };
    const closed = rooms.forceCloseRoom(roomId);
    if (!closed) {
      return reply.code(404).send({ error: 'ROOM_NOT_FOUND', message: '房间不存在' });
    }
    return { ok: true };
  });

  app.get('/api/admin/tiers', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    return { tiers: rooms.listTiers(true) };
  });

  app.patch('/api/admin/tiers/:id', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const { id } = req.params as { id: string };
    const existing = rooms.getTier(id);
    if (!existing) {
      return reply.code(404).send({ error: 'TIER_NOT_FOUND', message: '场次不存在' });
    }

    const schema = z.object({
      name: z.string().min(1).max(30).optional(),
      minChips: z.number().int().min(0).optional(),
      maxChips: z.number().int().min(0).nullable().optional(),
      aiFillEnabled: z.boolean().optional(),
      enabled: z.boolean().optional(),
      rules: z.record(z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '场次配置格式错误' });
    }

    const nextRules = parsed.data.rules
      ? { ...existing.rules, ...parsed.data.rules }
      : existing.rules;

    db.raw
      .prepare(
        `UPDATE room_tiers
         SET name = ?, min_chips = ?, max_chips = ?, rules_json = ?, ai_fill_enabled = ?, enabled = ?
         WHERE id = ?`,
      )
      .run(
        parsed.data.name ?? existing.name,
        parsed.data.minChips ?? existing.minChips,
        parsed.data.maxChips !== undefined ? parsed.data.maxChips : existing.maxChips,
        JSON.stringify(nextRules),
        (parsed.data.aiFillEnabled ?? existing.aiFillEnabled) ? 1 : 0,
        (parsed.data.enabled ?? existing.enabled) ? 1 : 0,
        id,
      );

    return { tier: rooms.getTier(id) };
  });

  app.get('/api/admin/bots', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const bots = normalizeRows<Record<string, unknown>>(
      db.raw
        .prepare(
          `SELECT b.*, w.balance AS chips, s.hands_played, s.hands_won
           FROM ai_bots b
           LEFT JOIN wallets w ON w.user_id = b.id AND w.currency = 'chips'
           LEFT JOIN user_stats s ON s.user_id = b.id`,
        )
        .all(),
    );
    return { bots };
  });

  app.patch('/api/admin/bots/:id', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const { id } = req.params as { id: string };
    const existing = normalizeRow<{
      enabled: number;
      auto_rebuy_threshold: number;
      auto_rebuy_amount: number;
    }>(
      db.raw.prepare('SELECT * FROM ai_bots WHERE id = ?').get(id),
    );
    if (!existing) {
      return reply.code(404).send({ error: 'BOT_NOT_FOUND', message: 'AI 角色不存在' });
    }
    const schema = z.object({
      enabled: z.boolean().optional(),
      autoRebuyThreshold: z.number().int().min(0).optional(),
      autoRebuyAmount: z.number().int().min(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '参数错误' });
    }
    db.raw
      .prepare(
        `UPDATE ai_bots SET enabled = ?, auto_rebuy_threshold = ?, auto_rebuy_amount = ? WHERE id = ?`,
      )
      .run(
        parsed.data.enabled !== undefined ? (parsed.data.enabled ? 1 : 0) : existing.enabled,
        parsed.data.autoRebuyThreshold ?? existing.auto_rebuy_threshold,
        parsed.data.autoRebuyAmount ?? existing.auto_rebuy_amount,
        id,
      );
    return { ok: true };
  });

  app.get('/api/admin/announcements', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const items = normalizeRows<Record<string, unknown>>(
      db.raw.prepare('SELECT * FROM announcements ORDER BY created_at DESC').all(),
    );
    return { announcements: items };
  });

  app.post('/api/admin/announcements', async (req, reply) => {
    const admin = requireAdminUser(req, reply, auth);
    if (!admin) return;
    const schema = z.object({
      title: z.string().min(1).max(60),
      content: z.string().min(1).max(500),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '公告内容格式错误' });
    }
    const id = `ann_${crypto.randomUUID().slice(0, 8)}`;
    db.raw
      .prepare('INSERT INTO announcements (id, title, content, active, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, parsed.data.title, parsed.data.content, (parsed.data.active ?? true) ? 1 : 0, Date.now());
    return { id };
  });
}
