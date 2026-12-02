import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AuthError, AuthService } from '../services/auth.js';
import { EconomyService } from '../services/economy.js';
import { SkinService } from '../services/skins.js';
import { requireAuthUser } from './helpers.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: {
    auth: AuthService;
    economy: EconomyService;
    skins: SkinService;
  },
): void {
  const { auth, economy, skins } = deps;

  app.post('/api/auth/guest', async (req, reply) => {
    const schema = z.object({ nickname: z.string().max(20).optional() }).optional();
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '参数格式错误' });
    }
    const { user, token } = auth.createGuest(parsed.data?.nickname);
    return {
      token,
      user,
      wallets: economy.getWallets(user.id),
      loadout: skins.getUserLoadout(user.id),
    };
  });

  app.post('/api/auth/register', async (req, reply) => {
    const schema = z.object({
      username: z.string().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/),
      password: z.string().min(6).max(64),
      nickname: z.string().min(1).max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: '用户名需为3-24位字母/数字/下划线，密码至少6位',
      });
    }
    try {
      const { user, token } = auth.register(
        parsed.data.username,
        parsed.data.password,
        parsed.data.nickname,
      );
      return {
        token,
        user,
        wallets: economy.getWallets(user.id),
        loadout: skins.getUserLoadout(user.id),
      };
    } catch (err) {
      if (err instanceof AuthError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/auth/login', async (req, reply) => {
    const schema = z.object({
      username: z.string().min(1),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '请输入用户名和密码' });
    }
    try {
      const { user, token } = auth.login(parsed.data.username, parsed.data.password);
      return {
        token,
        user,
        wallets: economy.getWallets(user.id),
        loadout: skins.getUserLoadout(user.id),
      };
    } catch (err) {
      if (err instanceof AuthError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.post('/api/auth/upgrade-guest', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    const schema = z.object({
      username: z.string().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/),
      password: z.string().min(6).max(64),
      nickname: z.string().min(1).max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'VALIDATION_ERROR',
        message: '用户名需为3-24位字母/数字/下划线，密码至少6位',
      });
    }
    try {
      const updated = auth.upgradeGuest(
        user.id,
        parsed.data.username,
        parsed.data.password,
        parsed.data.nickname,
      );
      return { user: updated };
    } catch (err) {
      if (err instanceof AuthError) {
        return reply.code(err.statusCode).send({ error: err.code, message: err.message });
      }
      throw err;
    }
  });

  app.get('/api/auth/me', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    return {
      user,
      wallets: economy.getWallets(user.id),
      loadout: skins.getUserLoadout(user.id),
    };
  });
}
