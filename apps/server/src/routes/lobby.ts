import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppDatabase, normalizeRows } from '../db/database.js';
import { AuthService } from '../services/auth.js';
import { EconomyError, EconomyService } from '../services/economy.js';
import { RoomManager } from '../game/RoomManager.js';
import { requireAuthUser } from './helpers.js';

export function registerLobbyRoutes(
  app: FastifyInstance,
  deps: {
    db: AppDatabase;
    auth: AuthService;
    economy: EconomyService;
    rooms: RoomManager;
  },
): void {
  const { db, auth, economy, rooms } = deps;

  app.get('/api/lobby/tiers', async () => {
    return { tiers: rooms.listTiers(false) };
  });

  app.get('/api/lobby/announcements', async () => {
    const announcements = normalizeRows<Record<string, unknown>>(
      db.raw
        .prepare('SELECT id, title, content, created_at FROM announcements WHERE active = 1 ORDER BY created_at DESC LIMIT 10')
        .all(),
    );
    return { announcements };
  });

  app.post('/api/lobby/rooms', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;

    const schema = z
      .object({
        rules: z
          .object({
            ante: z.number().int().min(1).max(10000).optional(),
            maxUnitMultiplier: z.number().int().min(5).max(100).optional(),
            maxRounds: z.number().int().min(5).max(50).optional(),
            minCompareRound: z.number().int().min(1).max(5).optional(),
            compareFeeMultiplier: z.union([z.literal(1), z.literal(2)]).optional(),
            blindCompareMode: z.enum(['heads_up_only', 'always', 'never']).optional(),
            rule235Mode: z.enum(['all_leopards', 'aaa_only', 'off']).optional(),
            a23Mode: z.enum(['lowest', 'second_highest']).optional(),
            suitTieBreak: z.boolean().optional(),
            firstActorMode: z.enum(['next_to_dealer', 'last_winner']).optional(),
            revealWinnerOnFoldWin: z.boolean().optional(),
          })
          .optional(),
      })
      .optional();

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '房间规则参数非法' });
    }

    const meta = rooms.createFriendRoomMetadata(user.id, parsed.data?.rules ?? {});
    return meta;
  });

  app.get('/api/lobby/rooms/:code', async (req, reply) => {
    const { code } = req.params as { code: string };
    const room = rooms.getRoomByCode(code);
    if (!room) {
      return reply.code(404).send({ error: 'ROOM_NOT_FOUND', message: '未找到该房间号' });
    }
    return room.getAdminSnapshot();
  });

  app.get('/api/lobby/leaderboard', async () => {
    const rows = normalizeRows<Record<string, unknown>>(
      db.raw
        .prepare(
          `SELECT u.id, u.nickname, u.avatar_key, u.is_ai, w.balance AS chips,
                  s.hands_played, s.hands_won, s.biggest_pot, s.net_chips
           FROM users u
           JOIN wallets w ON w.user_id = u.id AND w.currency = 'chips'
           LEFT JOIN user_stats s ON s.user_id = u.id
           WHERE u.role = 'player' AND u.banned = 0
           ORDER BY w.balance DESC
           LIMIT 30`,
        )
        .all(),
    );
    return { leaderboard: rows };
  });

  app.get('/api/lobby/history', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    const rows = normalizeRows<Record<string, unknown>>(
      db.raw
        .prepare(
          `SELECT id, room_id, mode, tier_id, ante, pot, rake, win_reason, winner_ids_json, players_json, started_at, ended_at
           FROM hand_records
           WHERE players_json LIKE ?
           ORDER BY ended_at DESC
           LIMIT 30`,
        )
        .all(`%"id":"${user.id}"%`),
    );
    return { history: rows };
  });

  app.post('/api/lobby/checkin', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    try {
      return economy.claimDailyCheckin(user.id);
    } catch (err) {
      if (err instanceof EconomyError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/lobby/bankruptcy-relief', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    try {
      return economy.claimBankruptcyRelief(user.id);
    } catch (err) {
      if (err instanceof EconomyError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });
}
