import path from 'node:path';

export interface ServerConfig {
  port: number;
  host: string;
  dbPath: string;
  tokenSecret: string;
  adminUsername: string;
  adminPassword: string;
  turnTimeoutMs: number;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const defaultDb = path.resolve(process.cwd(), 'data', 'zhajinhua.db');
  return {
    port: Number(process.env.PORT ?? 3100),
    host: process.env.HOST ?? '0.0.0.0',
    dbPath: process.env.DB_PATH ?? defaultDb,
    tokenSecret: process.env.TOKEN_SECRET ?? 'dev-secret-change-me-in-production',
    adminUsername: process.env.ADMIN_USERNAME ?? 'admin',
    adminPassword: process.env.ADMIN_PASSWORD ?? 'admin123456',
    turnTimeoutMs: Number(process.env.TURN_TIMEOUT_MS ?? 20000),
    ...overrides,
  };
}
