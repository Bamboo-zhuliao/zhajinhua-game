import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PublicTableState, WsServerMessage } from '@zhajinhua/game-core';
import { createApp } from '../src/app.js';

class WsTestClient {
  public ws: WebSocket;
  private queue: WsServerMessage[] = [];
  private waiters: Array<(msg: WsServerMessage) => void> = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as WsServerMessage;
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(msg);
      } else {
        this.queue.push(msg);
      }
    });
  }

  public async waitForOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
  }

  public async nextMessage(timeoutMs = 3000): Promise<WsServerMessage> {
    if (this.queue.length > 0) {
      return this.queue.shift()!;
    }
    return await new Promise<WsServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(handler);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('Timed out waiting for WS message'));
      }, timeoutMs);
      const handler = (msg: WsServerMessage) => {
        clearTimeout(timer);
        resolve(msg);
      };
      this.waiters.push(handler);
    });
  }

  public async waitUntil<T extends WsServerMessage>(
    predicate: (msg: WsServerMessage) => msg is T,
    timeoutMs = 3000,
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const msg = await this.nextMessage(Math.max(50, deadline - Date.now()));
      if (predicate(msg)) return msg;
    }
    throw new Error('Timed out in waitUntil');
  }

  public send(payload: unknown): void {
    this.ws.send(JSON.stringify(payload));
  }

  public close(): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }
}

describe('Zhajinhua Authoritative Server', () => {
  let ctx: Awaited<ReturnType<typeof createApp>>;
  let baseUrl = '';
  let wsBaseUrl = '';

  beforeAll(async () => {
    ctx = await createApp({
      dbPath: ':memory:',
      port: 0,
      host: '127.0.0.1',
      turnTimeoutMs: 5000,
    });
    const address = await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    baseUrl = address;
    wsBaseUrl = address.replace('http://', 'ws://');
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('supports guest creation, registration, login, and guest upgrade', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: '测试游客' }),
    });
    expect(guestRes.status).toBe(200);
    const guestBody = (await guestRes.json()) as any;
    expect(guestBody.user.nickname).toBe('测试游客');
    expect(guestBody.wallets.chips).toBe(2000);

    const upgradeRes = await fetch(`${baseUrl}/api/auth/upgrade-guest`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestBody.token}`,
      },
      body: JSON.stringify({ username: 'player_one', password: 'secret123', nickname: '正式一号' }),
    });
    expect(upgradeRes.status).toBe(200);
    const upgraded = (await upgradeRes.json()) as any;
    expect(upgraded.user.is_guest).toBe(0);
    expect(upgraded.user.nickname).toBe('正式一号');

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'player_one', password: 'secret123' }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as any;
    expect(loginBody.user.id).toBe(guestBody.user.id);
  });

  it('enforces atomic ledger, idempotency, checkin, and bankruptcy relief', async () => {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'ledger_tester', password: 'password123' }),
    });
    const { token, user } = (await reg.json()) as any;

    // Idempotent deduction
    const first = ctx.economy.adjustBalance({
      userId: user.id,
      currency: 'chips',
      delta: -500,
      reason: 'hand_bet',
      idempotencyKey: 'idem_test_1',
    });
    const second = ctx.economy.adjustBalance({
      userId: user.id,
      currency: 'chips',
      delta: -500,
      reason: 'hand_bet',
      idempotencyKey: 'idem_test_1',
    });
    expect(first.balanceAfter).toBe(1500);
    expect(second.deduplicated).toBe(true);
    expect(ctx.economy.getBalance(user.id, 'chips')).toBe(1500);

    // Reject overdraft
    expect(() =>
      ctx.economy.adjustBalance({
        userId: user.id,
        currency: 'chips',
        delta: -9999,
        reason: 'hand_bet',
      }),
    ).toThrow();

    // Daily checkin succeeds once, rejects second attempt
    const checkin1 = await fetch(`${baseUrl}/api/lobby/checkin`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(checkin1.status).toBe(200);
    const checkinBody = (await checkin1.json()) as any;
    expect(checkinBody.rewardChips).toBe(400);
    expect(checkinBody.balance).toBe(1900);

    const checkin2 = await fetch(`${baseUrl}/api/lobby/checkin`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(checkin2.status).toBe(400);

    // Bankruptcy relief rejected when >= 200, succeeds when < 200
    const reliefFail = await fetch(`${baseUrl}/api/lobby/bankruptcy-relief`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(reliefFail.status).toBe(400);

    ctx.economy.adjustBalance({
      userId: user.id,
      currency: 'chips',
      delta: -1850,
      reason: 'admin_adjust',
    });
    expect(ctx.economy.getBalance(user.id, 'chips')).toBe(50);

    const reliefOk = await fetch(`${baseUrl}/api/lobby/bankruptcy-relief`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(reliefOk.status).toBe(200);
    const reliefBody = (await reliefOk.json()) as any;
    expect(reliefBody.balance).toBe(1550);
  });

  it('guards admin endpoints and supports chip adjustment & tier hot-updates', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    const guest = (await guestRes.json()) as any;

    const forbidden = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { authorization: `Bearer ${guest.token}` },
    });
    expect(forbidden.status).toBe(403);

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: ctx.config.adminUsername,
        password: ctx.config.adminPassword,
      }),
    });
    expect(adminLogin.status).toBe(200);
    const { token: adminToken } = (await adminLogin.json()) as any;

    const adjRes = await fetch(`${baseUrl}/api/admin/users/${guest.user.id}/adjust-chips`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ delta: 500, note: '内测补贴' }),
    });
    expect(adjRes.status).toBe(200);
    expect(ctx.economy.getBalance(guest.user.id, 'chips')).toBe(2500);

    const tierRes = await fetch(`${baseUrl}/api/admin/tiers/tier_novice`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ minChips: 50 }),
    });
    expect(tierRes.status).toBe(200);
    const tierBody = (await tierRes.json()) as any;
    expect(tierBody.tier.minChips).toBe(50);
  });

  it('validates skin equip permissions and monetization capability status', async () => {
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    const { token } = (await guestRes.json()) as any;

    const equipDefault = await fetch(`${baseUrl}/api/skins/equip`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ skinId: 'felt_classic_emerald' }),
    });
    expect(equipDefault.status).toBe(200);

    const equipUnowned = await fetch(`${baseUrl}/api/skins/equip`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ skinId: 'felt_midnight_obsidian' }),
    });
    expect(equipUnowned.status).toBe(400);

    const monRes = await fetch(`${baseUrl}/api/monetization/status`);
    expect(monRes.status).toBe(200);
    const monBody = (await monRes.json()) as any;
    expect(monBody.iaaEnabled).toBe(false);
    expect(monBody.iapEnabled).toBe(false);
    expect(monBody.exchangeEnabled).toBe(false);
  });

  it('plays an authoritative multiplayer WebSocket hand with anti-cheat card sanitization', async () => {
    const p1Res = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: '房主甲' }),
    });
    const p1 = (await p1Res.json()) as any;

    const p2Res = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: '牌友乙' }),
    });
    const p2 = (await p2Res.json()) as any;

    const ws1 = new WsTestClient(`${wsBaseUrl}/ws?token=${encodeURIComponent(p1.token)}`);
    const ws2 = new WsTestClient(`${wsBaseUrl}/ws?token=${encodeURIComponent(p2.token)}`);

    try {
      await Promise.all([ws1.waitForOpen(), ws2.waitForOpen()]);
      await ws1.waitUntil((m): m is Extract<WsServerMessage, { type: 'connected' }> => m.type === 'connected');
      await ws2.waitUntil((m): m is Extract<WsServerMessage, { type: 'connected' }> => m.type === 'connected');

      // Player 1 creates friend room
      ws1.send({ type: 'create_room', rules: { ante: 20 } });
      const joined1 = await ws1.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'room_joined' }> => m.type === 'room_joined',
      );
      expect(joined1.roomCode).toBeTruthy();

      // Player 2 joins via roomCode
      ws2.send({ type: 'join_room', roomCode: joined1.roomCode! });
      await ws2.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'room_joined' }> => m.type === 'room_joined',
      );

      // Player 1 starts hand
      ws1.send({ type: 'start_hand' });

      const state1Start = await ws1.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' && m.state.phase === 'playing',
      );
      const state2Start = await ws2.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' && m.state.phase === 'playing',
      );

      // Neither player sees cards while blind
      const s1: PublicTableState = state1Start.state;
      const s2: PublicTableState = state2Start.state;
      expect(s1.pot).toBe(40);
      expect(s1.players.every((pl) => pl.cards === null)).toBe(true);
      expect(s2.players.every((pl) => pl.cards === null)).toBe(true);

      // First actor is p2 (next to dealer p1)
      expect(s2.turnPlayerId).toBe(p2.user.id);

      // Player 2 looks at cards -> sees own cards, Player 1 still sees null for Player 2
      ws2.send({ type: 'action', action: { type: 'look' } });
      const state2Seen = await ws2.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' &&
          m.state.players.some((pl) => pl.id === p2.user.id && pl.seen),
      );
      const state1AfterP2Look = await ws1.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' &&
          m.state.players.some((pl) => pl.id === p2.user.id && pl.seen),
      );
      expect(state2Seen.state.players.find((pl) => pl.id === p2.user.id)?.cards).toHaveLength(3);
      expect(state1AfterP2Look.state.players.find((pl) => pl.id === p2.user.id)?.cards).toBeNull();

      // Player 2 calls (seen => 2 * 20 = 40)
      ws2.send({ type: 'action', action: { type: 'call' } });
      await ws1.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' && m.state.turnPlayerId === p1.user.id,
      );

      // Player 1 folds -> Player 2 wins 80 pot!
      ws1.send({ type: 'action', action: { type: 'fold' } });
      const settled1 = await ws1.waitUntil(
        (m): m is Extract<WsServerMessage, { type: 'table_state' }> =>
          m.type === 'table_state' && m.state.phase === 'showdown',
      );
      expect(settled1.state.winnerIds).toEqual([p2.user.id]);
      expect(settled1.state.pot).toBe(80);

      // Ledger balances persisted accurately: p1 lost 20 (1980), p2 won 60 net (2020)
      expect(ctx.economy.getBalance(p1.user.id, 'chips')).toBe(1980);
      expect(ctx.economy.getBalance(p2.user.id, 'chips')).toBe(2020);
    } finally {
      ws1.close();
      ws2.close();
    }
  });

  it('supports admin hand audit, announcement lifecycle, and skin gifting', async () => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: ctx.config.adminUsername,
        password: ctx.config.adminPassword,
      }),
    });
    const { token: adminToken } = (await adminLogin.json()) as any;

    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    const guest = (await guestRes.json()) as any;

    // Grant skin and let guest equip it
    const grantRes = await fetch(`${baseUrl}/api/admin/users/${guest.user.id}/grant-skin`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ skinId: 'felt_midnight_obsidian' }),
    });
    expect(grantRes.status).toBe(200);

    const equipRes = await fetch(`${baseUrl}/api/skins/equip`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ skinId: 'felt_midnight_obsidian' }),
    });
    expect(equipRes.status).toBe(200);
    const equipBody = (await equipRes.json()) as any;
    expect(equipBody.loadout.table_felt).toBe('felt_midnight_obsidian');

    // Admin hands audit contains the hand played in previous test
    const handsRes = await fetch(`${baseUrl}/api/admin/hands`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(handsRes.status).toBe(200);
    const handsBody = (await handsRes.json()) as any;
    expect(handsBody.hands.length).toBeGreaterThanOrEqual(1);

    // Announcement create -> patch -> delete
    const annCreate = await fetch(`${baseUrl}/api/admin/announcements`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ title: '停服维护', content: '今晚 23:00 维护 5 分钟', active: true }),
    });
    expect(annCreate.status).toBe(200);
    const { id: annId } = (await annCreate.json()) as any;

    const annPatch = await fetch(`${baseUrl}/api/admin/announcements/${annId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ active: false }),
    });
    expect(annPatch.status).toBe(200);

    const annDel = await fetch(`${baseUrl}/api/admin/announcements/${annId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(annDel.status).toBe(200);
  });
});
