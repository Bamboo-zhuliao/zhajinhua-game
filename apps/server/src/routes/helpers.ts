import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthService, UserRecord } from '../services/auth.js';

export function extractBearerToken(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  const parts = auth.split(' ');
  if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
    return parts[1];
  }
  return null;
}

export function requireAuthUser(
  req: FastifyRequest,
  reply: FastifyReply,
  authService: AuthService,
): UserRecord | null {
  const token = extractBearerToken(req);
  if (!token) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: '请先登录' });
    return null;
  }
  const payload = authService.verifyToken(token);
  if (!payload) {
    reply.code(401).send({ error: 'INVALID_TOKEN', message: '登录凭证已失效，请重新登录' });
    return null;
  }
  const user = authService.getUserById(payload.sub);
  if (!user) {
    reply.code(401).send({ error: 'USER_NOT_FOUND', message: '用户不存在' });
    return null;
  }
  if (user.banned) {
    reply.code(403).send({ error: 'USER_BANNED', message: user.ban_reason || '账号已被封禁' });
    return null;
  }
  return user;
}

export function requireAdminUser(
  req: FastifyRequest,
  reply: FastifyReply,
  authService: AuthService,
): UserRecord | null {
  const user = requireAuthUser(req, reply, authService);
  if (!user) return null;
  if (user.role !== 'admin') {
    reply.code(403).send({ error: 'FORBIDDEN', message: '需要管理员权限' });
    return null;
  }
  return user;
}
