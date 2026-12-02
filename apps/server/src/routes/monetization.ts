import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AuthService } from '../services/auth.js';
import { EconomyService } from '../services/economy.js';
import { MonetizationGateway } from '../services/monetization.js';
import { requireAuthUser } from './helpers.js';

export function registerMonetizationRoutes(
  app: FastifyInstance,
  deps: {
    auth: AuthService;
    economy: EconomyService;
    monetization: MonetizationGateway;
  },
): void {
  const { auth, economy, monetization } = deps;

  app.get('/api/monetization/status', async () => {
    return monetization.getCapabilities();
  });

  app.post('/api/monetization/ad-reward', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;

    const schema = z.object({
      placementId: z.string().min(1),
      token: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '参数无效' });
    }

    if (!monetization.adProvider.enabled) {
      return reply.code(501).send({
        error: 'IAA_NOT_ENABLED',
        message: '激励广告模块已预留接口，当前私域测试阶段暂未接入广告SDK',
      });
    }

    const res = await monetization.adProvider.verifyRewardedAd(
      user.id,
      parsed.data.placementId,
      parsed.data.token,
    );
    if (!res.verified) {
      return reply.code(400).send({ error: 'AD_VERIFY_FAILED', message: '广告校验失败' });
    }

    const adj = economy.adjustBalance({
      userId: user.id,
      currency: res.rewardCurrency,
      delta: res.rewardAmount,
      reason: 'ad_reward',
      idempotencyKey: `ad_${user.id}_${parsed.data.token}`,
      refType: res.provider,
      refId: parsed.data.placementId,
    });
    return { granted: res.rewardAmount, currency: res.rewardCurrency, balance: adj.balanceAfter };
  });

  app.post('/api/monetization/iap-verify', async (req, reply) => {
    const user = requireAuthUser(req, reply, auth);
    if (!user) return;

    const schema = z.object({
      productId: z.string().min(1),
      receipt: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'VALIDATION_ERROR', message: '参数无效' });
    }

    if (!monetization.paymentProvider.enabled) {
      return reply.code(501).send({
        error: 'IAP_NOT_ENABLED',
        message: '内购充值模块已预留接口，当前为纯免费虚拟筹码版本',
      });
    }

    const res = await monetization.paymentProvider.verifyReceipt(
      user.id,
      parsed.data.productId,
      parsed.data.receipt,
    );
    if (!res.verified) {
      return reply.code(400).send({ error: 'IAP_VERIFY_FAILED', message: '支付凭证校验失败' });
    }

    const adj = economy.adjustBalance({
      userId: user.id,
      currency: res.grantCurrency,
      delta: res.grantAmount,
      reason: 'iap_purchase',
      idempotencyKey: `iap_${res.provider}_${parsed.data.receipt}`,
      refType: res.provider,
      refId: res.productId,
    });
    return { granted: res.grantAmount, currency: res.grantCurrency, balance: adj.balanceAfter };
  });
}
