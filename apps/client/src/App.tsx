import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LOADOUT,
  EquippedLoadout,
  PlayerAction,
  PublicTableState,
  RuleConfig,
  SkinItem,
  TableEvent,
  WsServerMessage,
} from '@zhajinhua/game-core';
import { AuthScreen } from './components/AuthScreen';
import { LobbyView } from './components/LobbyView';
import { CompareClashInfo, TableView } from './components/TableView';
import {
  AuthResponse,
  ClientUser,
  ClientWallets,
  api,
  getStoredToken,
  setStoredToken,
} from './services/api';
import { applySkinLoadout } from './services/skins';
import { soundFx } from './services/sound';
import { WsConnectionStatus, wsClient } from './services/wsClient';

interface ToastItem {
  id: number;
  text: string;
}

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<ClientUser | null>(null);
  const [wallets, setWallets] = useState<ClientWallets>({ chips: 0, gems: 0, credits: 0 });
  const [loadout, setLoadout] = useState<EquippedLoadout>(DEFAULT_LOADOUT);
  const [skinCatalog, setSkinCatalog] = useState<SkinItem[]>([]);
  const [ownedSkinIds, setOwnedSkinIds] = useState<string[]>([]);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');

  const [roomInfo, setRoomInfo] = useState<{
    roomId: string;
    roomCode: string | null;
    mode: 'match' | 'friend';
    tierId: string | null;
  } | null>(null);
  const [tableState, setTableState] = useState<PublicTableState | null>(null);
  const [ticker, setTicker] = useState('点击“开始发牌”即可开局');
  const [bubbles, setBubbles] = useState<Record<string, { text: string; ts: number }>>({});
  const [emotes, setEmotes] = useState<Record<string, { emote: string; ts: number }>>({});
  const [compareClash, setCompareClash] = useState<CompareClashInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const tableStateRef = useRef<PublicTableState | null>(null);
  tableStateRef.current = tableState;
  const clashTimerRef = useRef<number | null>(null);

  const pushToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  }, []);

  const refreshProfile = useCallback(async () => {
    const [meRes, catalogRes, mySkinsRes] = await Promise.all([
      api.me(),
      api.getSkinCatalog(),
      api.getMySkins(),
    ]);
    setUser(meRes.user);
    setWallets(meRes.wallets);
    setLoadout(mySkinsRes.loadout);
    setSkinCatalog(catalogRes.items);
    setOwnedSkinIds(mySkinsRes.ownedIds);
    applySkinLoadout(catalogRes.items, mySkinsRes.loadout);
  }, []);

  // Restore session on boot
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    refreshProfile()
      .then(() => {
        wsClient.connect(token);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setBooting(false);
      });
  }, [refreshProfile]);

  const handleEvents = useCallback(
    (events: TableEvent[]) => {
      const players = tableStateRef.current?.players ?? [];
      const findP = (id: string) => players.find((p) => p.id === id);

      for (const ev of events) {
        if (ev.type === 'hand_started') {
          soundFx.play('deal');
          setBubbles({});
          setTicker(`新局开始！每人下底注 ${String(ev.payload.ante ?? '')}`);
        } else if (ev.type === 'player_looked') {
          soundFx.play('flip');
          const p = findP(String(ev.payload.playerId));
          setTicker(`${p?.name ?? '玩家'} 看了一眼底牌`);
        } else if (ev.type === 'player_folded') {
          soundFx.play('fold');
          const p = findP(String(ev.payload.playerId));
          setTicker(`${p?.name ?? '玩家'} 选择弃牌`);
        } else if (ev.type === 'player_called') {
          soundFx.play('chip');
          const p = findP(String(ev.payload.playerId));
          const amt = Number(ev.payload.amount ?? 0);
          setTicker(`${p?.name ?? '玩家'} ${ev.payload.seen ? '跟注' : '闷跟'} ${amt}`);
        } else if (ev.type === 'player_raised') {
          soundFx.play('raise');
          const p = findP(String(ev.payload.playerId));
          setTicker(
            `${p?.name ?? '玩家'} 加注 ${String(ev.payload.amount ?? 0)}（单注升至 ${String(ev.payload.newUnit ?? 0)}）`,
          );
        } else if (ev.type === 'compare_result' || ev.type === 'all_in_compare_step') {
          soundFx.play('compare');
          const initP = findP(String(ev.payload.initiatorId));
          const tgtP = findP(String(ev.payload.targetId));
          const winId = String(ev.payload.winnerId);
          const loseId = String(ev.payload.loserId);
          const winP = findP(winId);
          const loseP = findP(loseId);
          setTicker(`⚔️ ${winP?.name ?? '胜者'} 比牌击败了 ${loseP?.name ?? '败者'}`);
          if (initP && tgtP) {
            setCompareClash({
              left: { id: initP.id, name: initP.name, avatarKey: initP.avatarKey },
              right: { id: tgtP.id, name: tgtP.name, avatarKey: tgtP.avatarKey },
              winnerId: winId,
              loserId: loseId,
              isAllIn: ev.type === 'all_in_compare_step',
            });
            if (clashTimerRef.current) window.clearTimeout(clashTimerRef.current);
            clashTimerRef.current = window.setTimeout(() => {
              setCompareClash(null);
            }, 1450);
          }
        } else if (ev.type === 'hand_settled') {
          soundFx.play('win');
          const winnerIds = (ev.payload.winnerIds as string[]) ?? [];
          const names = winnerIds.map((id) => findP(id)?.name ?? id).join('、');
          setTicker(`🏆 ${names} 赢得底池 ${String(ev.payload.pot ?? 0)} 筹码！`);
          refreshProfile().catch(() => {});
        }
      }
    },
    [refreshProfile],
  );

  // Bind WebSocket listeners
  useEffect(() => {
    const unsubStatus = wsClient.onStatus(setWsStatus);
    const unsubMsg = wsClient.onMessage((msg: WsServerMessage) => {
      if (msg.type === 'room_joined') {
        setRoomInfo({
          roomId: msg.roomId,
          roomCode: msg.roomCode,
          mode: msg.mode,
          tierId: msg.tierId,
        });
        setTicker('已入座，点击下方“开始发牌”即可开局');
      } else if (msg.type === 'room_left') {
        setRoomInfo(null);
        setTableState(null);
        if (msg.reason && msg.reason !== '主动离开房间') {
          pushToast(msg.reason);
        }
        refreshProfile().catch(() => {});
      } else if (msg.type === 'table_state') {
        setTableState(msg.state);
      } else if (msg.type === 'table_events') {
        handleEvents(msg.events);
      } else if (msg.type === 'chat_bubble') {
        setBubbles((prev) => ({
          ...prev,
          [msg.playerId]: { text: msg.text, ts: Date.now() },
        }));
      } else if (msg.type === 'emote') {
        setEmotes((prev) => ({
          ...prev,
          [msg.playerId]: { emote: msg.emoteId, ts: Date.now() },
        }));
      } else if (msg.type === 'error') {
        pushToast(msg.message);
      }
    });
    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [handleEvents, pushToast, refreshProfile]);

  const handleAuthSuccess = async (res: AuthResponse) => {
    setStoredToken(res.token);
    setUser(res.user);
    setWallets(res.wallets);
    setLoadout(res.loadout);
    wsClient.connect(res.token);
    try {
      const [cat, mySkins] = await Promise.all([api.getSkinCatalog(), api.getMySkins()]);
      setSkinCatalog(cat.items);
      setOwnedSkinIds(mySkins.ownedIds);
      applySkinLoadout(cat.items, mySkins.loadout);
    } catch {
      // ignore non-critical skin fetch error
    }
  };

  const handleLogout = () => {
    wsClient.disconnect();
    setStoredToken(null);
    setUser(null);
    setRoomInfo(null);
    setTableState(null);
  };

  if (booting) {
    return (
      <div className="auth-page">
        <div className="toast-item">正在连接黄金三张服务器…</div>
      </div>
    );
  }

  return (
    <>
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="toast-item">
            {t.text}
          </div>
        ))}
      </div>

      {!user ? (
        <AuthScreen onSuccess={handleAuthSuccess} onToast={pushToast} />
      ) : roomInfo ? (
        <TableView
          viewerId={user.id}
          roomInfo={roomInfo}
          tableState={tableState}
          wsStatus={wsStatus}
          ticker={ticker}
          bubbles={bubbles}
          emotes={emotes}
          compareClash={compareClash}
          onAction={(action: PlayerAction) => wsClient.send({ type: 'action', action })}
          onStartHand={() => wsClient.send({ type: 'start_hand' })}
          onLeaveRoom={() => {
            wsClient.send({ type: 'leave_room' });
            setRoomInfo(null);
            setTableState(null);
            refreshProfile().catch(() => {});
          }}
          onSendEmote={(emoteId) => wsClient.send({ type: 'emote', emoteId })}
          onToast={pushToast}
        />
      ) : (
        <LobbyView
          user={user}
          wallets={wallets}
          loadout={loadout}
          skinCatalog={skinCatalog}
          ownedSkinIds={ownedSkinIds}
          wsStatus={wsStatus}
          onQuickMatch={(tierId) => wsClient.send({ type: 'quick_match', tierId })}
          onCreateFriendRoom={(rules: Partial<RuleConfig>) =>
            wsClient.send({ type: 'create_room', rules })
          }
          onJoinFriendRoom={(roomCode) => wsClient.send({ type: 'join_room', roomCode })}
          onRefreshProfile={refreshProfile}
          onLoadoutUpdated={(next) => {
            setLoadout(next);
            applySkinLoadout(skinCatalog, next);
          }}
          onUserUpgraded={setUser}
          onLogout={handleLogout}
          onToast={pushToast}
        />
      )}
    </>
  );
};
