import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, FastifyReply } from 'fastify';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function sendStaticFile(reply: FastifyReply, filePath: string): FastifyReply {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  if (ext === '.html') {
    reply.header('cache-control', 'no-cache');
  } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
    reply.header('cache-control', 'public, max-age=31536000, immutable');
  }
  reply.header('content-type', contentType);
  return reply.send(fs.readFileSync(filePath));
}

function resolveSafePath(rootDir: string, reqRelPath: string): string | null {
  const cleanRel = reqRelPath.replace(/^\/+/, '');
  const full = path.resolve(rootDir, cleanRel);
  const rel = path.relative(rootDir, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return full;
}

function serveSpa(distDir: string, urlSubPath: string, reply: FastifyReply): FastifyReply {
  const indexHtml = path.join(distDir, 'index.html');
  const candidate = resolveSafePath(distDir, urlSubPath);
  if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return sendStaticFile(reply, candidate);
  }
  return sendStaticFile(reply, indexHtml);
}

/**
 * Serves built SPAs (`apps/client/dist` at `/` and `apps/admin/dist` at `/admin/`)
 * when present, enabling single-process production deployment with zero extra dependencies.
 */
export function registerStaticRoutes(app: FastifyInstance): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(currentDir, '..', '..', '..', '..');
  const clientDist = path.join(repoRoot, 'apps', 'client', 'dist');
  const adminDist = path.join(repoRoot, 'apps', 'admin', 'dist');

  const hasClient = fs.existsSync(path.join(clientDist, 'index.html'));
  const hasAdmin = fs.existsSync(path.join(adminDist, 'index.html'));

  if (!hasClient && !hasAdmin) {
    return;
  }

  if (hasAdmin) {
    app.get('/admin', async (_req, reply) => reply.redirect('/admin/'));
    app.get('/admin/*', async (req, reply) => {
      const urlPath = req.url.split('?')[0];
      const subPath = urlPath.replace(/^\/admin\/?/, '');
      return serveSpa(adminDist, subPath || 'index.html', reply);
    });
  }

  if (hasClient) {
    app.get('/', async (_req, reply) => serveSpa(clientDist, 'index.html', reply));
    app.get('/*', async (req, reply) => {
      const urlPath = req.url.split('?')[0];
      if (
        urlPath === '/health' ||
        urlPath === '/ws' ||
        urlPath.startsWith('/api/') ||
        urlPath === '/admin' ||
        urlPath.startsWith('/admin/')
      ) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: '接口不存在' });
      }
      return serveSpa(clientDist, urlPath, reply);
    });
  }
}
