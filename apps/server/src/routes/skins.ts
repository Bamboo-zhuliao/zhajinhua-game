import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AuthService } from '../services/auth.js';
import { SkinService } from '../services/skins.js';
import { requireAuthUser } from './helpers.js';

export function registerSkinRoutes(
  app: FastifyInstance,
  deps: { auth: AuthService; skins: SkinService },
): void {
  const { auth, skins } = deps;

  app.get('/api/skins/catalog', async () => {
    return { items: skins.listCatalog() };
  });

  app.get('/api/skins/me', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    return {
      ownedIds: skins.getUserOwnedIds(user.id),
      loadout: skins.getUserLoadout(user.id),
    };
  });

  app.post('/api/skins/equip', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;
    const schema = z.object({ skinId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '缺少皮肤ID' });
    }
    try {
      const loadout = skins.equipSkin(user.id, parsed.data.skinId);
      return { loadout };
    } catch (err) {
      return reply.code(400).send({
        error: 'EQUIP_FAILED',
        message: err instanceof Error ? err.message : '装备失败',
      });
    }
  });
}
