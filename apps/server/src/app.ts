import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { ServerConfig, loadConfig } from './config.js';
import { createDatabase } from './db/database.js';
import { AuthService } from './services/auth.js';
import { EconomyService } from './services/economy.js';
import { SkinService } from './services/skins.js';
import { MonetizationGateway } from './services/monetization.js';
import { RoomManager } from './game/RoomManager.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerLobbyRoutes } from './routes/lobby.js';
import { registerSkinRoutes } from './routes/skins.js';
import { registerMonetizationRoutes } from './routes/monetization.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerWsRoute } from './routes/ws.js';
import { registerStaticRoutes } from './routes/static.js';

export async function createApp(overrides: Partial<ServerConfig> = {}) {
  const config = loadConfig(overrides);
  const db = createDatabase(config.dbPath, {
    username: config.adminUsername,
    password: config.adminPassword,
  });

  const auth = new AuthService(db, config.tokenSecret);
  const economy = new EconomyService(db);
  const skins = new SkinService(db);
  const monetization = new MonetizationGateway();
  const roomManager = new RoomManager(db, economy, skins, config.turnTimeoutMs);

  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  await app.register(websocket);

  app.get('/health', async () => ({
    ok: true,
    timestamp: Date.now(),
    liveRooms: roomManager.listRoomSnapshots().length,
  }));

  registerAuthRoutes(app, { auth, economy, skins });
  registerLobbyRoutes(app, { db, auth, economy, rooms: roomManager });
  registerSkinRoutes(app, { auth, skins });
  registerMonetizationRoutes(app, { auth, economy, monetization });
  registerAdminRoutes(app, { db, auth, economy, rooms: roomManager });
  registerWsRoute(app, { auth, rooms: roomManager });
  registerStaticRoutes(app);

  const close = async () => {
    roomManager.disposeAll();
    await app.close();
    db.close();
  };

  return { app, config, db, auth, economy, skins, roomManager, close };
}
