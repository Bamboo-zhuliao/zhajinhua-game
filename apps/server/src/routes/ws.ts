import type { FastifyInstance } from 'fastify';
import { WsClientMessage, WsServerMessage } from '@zhajinhua/game-core';
import { AuthService } from '../services/auth.js';
import { ClientSocket } from '../game/GameRoom.js';
import { RoomManager } from '../game/RoomManager.js';

function sendWs(ws: ClientSocket, msg: WsServerMessage): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}

export function registerWsRoute(
  app: FastifyInstance,
  deps: { auth: AuthService; rooms: RoomManager },
): void {
  const { auth, rooms } = deps;

  app.get('/ws', { websocket: true }, (socket, req) => {
    const query = req.query as { token?: string };
    const token = query.token;
    if (!token) {
      sendWs(socket, { type: 'error', code: 'UNAUTHORIZED', message: '缺少登录凭证' });
      socket.close(4001, 'Unauthorized');
      return;
    }

    const payload = auth.verifyToken(token);
    if (!payload) {
      sendWs(socket, { type: 'error', code: 'INVALID_TOKEN', message: '登录凭证无效' });
      socket.close(4001, 'Invalid token');
      return;
    }

    const user = auth.getUserById(payload.sub);
    if (!user || user.banned) {
      sendWs(socket, { type: 'error', code: 'USER_FORBIDDEN', message: '账号不可用' });
      socket.close(4003, 'Forbidden');
      return;
    }

    sendWs(socket, { type: 'connected', userId: user.id });

    // Reattach automatically if user already has an active room
    const existingRoom = rooms.getRoomForUser(user.id);
    if (existingRoom) {
      existingRoom.addOrReattachHuman(user, socket);
    }

    socket.on('message', (rawData: unknown) => {
      let msg: WsClientMessage;
      try {
        msg = JSON.parse(String(rawData)) as WsClientMessage;
      } catch {
        sendWs(socket, { type: 'error', code: 'BAD_JSON', message: '消息格式错误' });
        return;
      }

      try {
        switch (msg.type) {
          case 'ping': {
            sendWs(socket, { type: 'pong', ts: msg.ts, serverTs: Date.now() });
            break;
          }
          case 'quick_match': {
            const freshUser = auth.getUserById(user.id)!;
            rooms.quickMatch(freshUser, msg.tierId, socket);
            break;
          }
          case 'create_room': {
            const freshUser = auth.getUserById(user.id)!;
            rooms.createAndJoinFriendRoom(freshUser, msg.rules ?? {}, socket);
            break;
          }
          case 'join_room': {
            const freshUser = auth.getUserById(user.id)!;
            rooms.joinRoom(freshUser, { roomId: msg.roomId, roomCode: msg.roomCode }, socket);
            break;
          }
          case 'leave_room': {
            rooms.leaveCurrentRoom(user.id);
            sendWs(socket, { type: 'room_left', roomId: '', reason: '主动离开房间' });
            break;
          }
          case 'start_hand': {
            const room = rooms.getRoomForUser(user.id);
            if (!room) {
              throw new Error('请先加入房间');
            }
            room.startHand(user.id);
            break;
          }
          case 'action': {
            const room = rooms.getRoomForUser(user.id);
            if (!room) {
              throw new Error('请先加入房间');
            }
            room.handleAction(user.id, msg.action);
            break;
          }
          case 'emote': {
            const room = rooms.getRoomForUser(user.id);
            if (room) {
              room.sendEmote(user.id, msg.emoteId);
            }
            break;
          }
          default:
            sendWs(socket, { type: 'error', code: 'UNKNOWN_MESSAGE', message: '未知消息类型' });
        }
      } catch (err) {
        sendWs(socket, {
          type: 'error',
          code: 'ACTION_FAILED',
          message: err instanceof Error ? err.message : '操作失败',
        });
      }
    });

    socket.on('close', () => {
      rooms.handleSocketDisconnect(user.id, socket);
    });
  });
}
