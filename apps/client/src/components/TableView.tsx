import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PlayerAction,
  PublicPlayerState,
  PublicTableState,
} from '@zhajinhua/game-core';
import { soundFx } from '../services/sound';
import { WsConnectionStatus } from '../services/wsClient';
import { PlayerAvatar } from './Avatars';
import { HumanCards, MiniCards } from './Cards';

export interface CompareClashInfo {
  left: { id: string; name: string; avatarKey: string };
  right: { id: string; name: string; avatarKey: string };
  winnerId: string;
  loserId: string;
  isAllIn?: boolean;
}

interface TableViewProps {
  viewerId: string;
  roomInfo: {
    roomId: string;
    roomCode: string | null;
    mode: 'match' | 'friend';
    tierId: string | null;
  };
  tableState: PublicTableState | null;
  wsStatus: WsConnectionStatus;
  ticker: string;
  bubbles: Record<string, { text: string; ts: number }>;
  emotes: Record<string, { emote: string; ts: number }>;
  compareClash: CompareClashInfo | null;
  onAction: (action: PlayerAction) => void;
  onStartHand: () => void;
  onLeaveRoom: () => void;
  onSendEmote: (emoteId: string) => void;
  onToast: (msg: string) => void;
}

const SLOT_MAPPING: Record<number, number[]> = {
  1: [3],
  2: [2, 4],
  3: [1, 3, 5],
  4: [1, 2, 4, 5],
  5: [1, 2, 3, 4, 5],
};

const QUICK_EMOTES = ['👍', '😎', '🤣', '🔥', '💸'];

export const TableView: React.FC<TableViewProps> = ({
  viewerId,
  roomInfo,
  tableState,
  wsStatus,
  ticker,
  bubbles,
  emotes,
  compareClash,
  onAction,
  onStartHand,
  onLeaveRoom,
  onSendEmote,
  onToast,
}) => {
  const [selectingCompare, setSelectingCompare] = useState(false);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [muted, setMuted] = useState(soundFx.muted);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [potBumpKey, setPotBumpKey] = useState(0);
  const [flyingChips, setFlyingChips] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const prevPotRef = useRef<number>(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  // Trigger flying chip & pot bounce whenever pot increases
  useEffect(() => {
    const pot = tableState?.pot ?? 0;
    if (pot > prevPotRef.current) {
      setPotBumpKey((k) => k + 1);
      const chipId = Date.now() + Math.random();
      const fromX = Math.round((Math.random() - 0.5) * 90);
      const fromY = Math.random() > 0.4 ? -52 : 56;
      setFlyingChips((prev) => [...prev.slice(-4), { id: chipId, x: fromX, y: fromY }]);
      window.setTimeout(() => {
        setFlyingChips((prev) => prev.filter((c) => c.id !== chipId));
      }, 500);
    }
    prevPotRef.current = pot;
  }, [tableState?.pot]);

  // Reset UI overlays when turn changes or phase ends
  useEffect(() => {
    setSelectingCompare(false);
    setRaiseOpen(false);
  }, [tableState?.turnPlayerId, tableState?.phase, tableState?.handId]);

  const { me, slotMap } = useMemo(() => {
    const emptySlots: Record<number, PublicPlayerState | null> = {
      1: null,
      2: null,
      3: null,
      4: null,
      5: null,
    };
    if (!tableState || tableState.players.length === 0) {
      return { me: null as PublicPlayerState | null, slotMap: emptySlots };
    }

    const sorted = [...tableState.players].sort((a, b) => a.seatIndex - b.seatIndex);
    const myIdx = sorted.findIndex((p) => p.id === viewerId);
    const self = myIdx >= 0 ? sorted[myIdx] : sorted[0];
    const start = myIdx >= 0 ? myIdx : 0;

    const others: PublicPlayerState[] = [];
    for (let i = 1; i < sorted.length; i++) {
      others.push(sorted[(start + i) % sorted.length]);
    }

    const chosen = SLOT_MAPPING[Math.min(5, others.length)] ?? [];
    chosen.forEach((slotNum, idx) => {
      emptySlots[slotNum] = others[idx] ?? null;
    });

    return { me: self, slotMap: emptySlots };
  }, [tableState, viewerId]);

  const avail = tableState?.availableActions ?? null;
  const phase = tableState?.phase ?? 'idle';
  const isPlaying = phase === 'playing';
  const isMyTurn = Boolean(isPlaying && tableState?.turnPlayerId === viewerId);
  const activeCount = useMemo(
    () =>
      (tableState?.players ?? []).filter((p) => !p.folded && !p.lostCompare).length,
    [tableState],
  );

  const remainSec =
    isPlaying && tableState?.turnDeadlineTs
      ? Math.max(0, Math.ceil((tableState.turnDeadlineTs - nowTs) / 1000))
      : null;

  const copyRoomCode = () => {
    if (!roomInfo.roomCode) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(roomInfo.roomCode)
        .then(() => onToast(`已复制房间号 ${roomInfo.roomCode}`))
        .catch(() => onToast(`房间号：${roomInfo.roomCode}`));
    } else {
      onToast(`房间号：${roomInfo.roomCode}`);
    }
  };

  const toggleSound = () => {
    const next = !muted;
    soundFx.setMuted(next);
    setMuted(next);
    onToast(next ? '已静音' : '音效已开启');
  };

  const handleCompareButton = () => {
    if (!avail?.canCompare) return;
    setRaiseOpen(false);
    if (avail.compareTargetIds.length === 1) {
      soundFx.vibrate([20, 30, 25]);
      onAction({ type: 'compare', targetId: avail.compareTargetIds[0] });
    } else {
      soundFx.vibrate(10);
      setSelectingCompare((prev) => !prev);
    }
  };

  const getCompareSubtext = (): string => {
    if (!tableState || !me) return '第2轮起';
    if (tableState.round < tableState.rules.minCompareRound) {
      return `第${tableState.rules.minCompareRound}轮起`;
    }
    if (avail?.canCompare) {
      return `${avail.compareCost}`;
    }
    if (!me.seen && tableState.rules.blindCompareMode === 'heads_up_only' && activeCount > 2) {
      return '闷牌需2人';
    }
    if (!me.seen && tableState.rules.blindCompareMode === 'never') {
      return '需先看牌';
    }
    if (
      me.seen &&
      tableState.rules.blindCompareMode === 'heads_up_only' &&
      activeCount > 2 &&
      (avail?.compareTargetIds.length ?? 0) === 0
    ) {
      return '无看牌对手';
    }
    return '筹码不足';
  };

  const renderSeat = (slotNum: number) => {
    const player = slotMap[slotNum];
    if (!player) {
      return <div className="seat-card seat-empty">空位</div>;
    }

    const isTurn = isPlaying && tableState?.turnPlayerId === player.id;
    const isDealer = phase !== 'idle' && tableState?.dealerId === player.id;
    const isOut = player.folded || player.lostCompare;
    const isTargetable =
      selectingCompare &&
      isMyTurn &&
      Boolean(avail?.compareTargetIds.includes(player.id));

    const bubble = bubbles[player.id];
    const showBubble = bubble && nowTs - bubble.ts < 3500;
    const emote = emotes[player.id];
    const showEmote = emote && nowTs - emote.ts < 2500;
    const isTopRow = slotNum === 2 || slotNum === 3 || slotNum === 4;

    let badgeText = '就绪';
    let badgeClass = 'badge-idle';
    if (player.isWinner) {
      badgeText = '赢家 🏆';
      badgeClass = 'badge-win';
    } else if (player.folded) {
      badgeText = '弃牌';
      badgeClass = 'badge-out';
    } else if (player.lostCompare) {
      badgeText = '比牌败';
      badgeClass = 'badge-lost';
    } else if (isPlaying) {
      badgeText = player.seen ? '已看牌' : '闷牌';
      badgeClass = player.seen ? 'badge-seen' : 'badge-blind';
    }

    return (
      <div
        className={`seat-card ${isTurn ? 'turn-active' : ''} ${
          player.isWinner ? 'seat-winner' : ''
        } ${isTargetable ? 'compare-target' : ''}`}
        onClick={() => {
          if (isTargetable) {
            setSelectingCompare(false);
            soundFx.vibrate([20, 30, 25]);
            onAction({ type: 'compare', targetId: player.id });
          }
        }}
      >
        {showBubble && (
          <div
            className={`speech-bubble ${isTopRow ? 'bubble-below' : 'bubble-above'} slot-${slotNum}`}
          >
            <div className="speech-bubble-inner">{bubble.text}</div>
          </div>
        )}

        {showEmote && <div className="floating-emote">{emote.emote}</div>}
        {isDealer && <span className="dealer-tag">庄</span>}

        <div className={isOut ? 'seat-dimmed' : ''}>
          <div className="seat-head">
            <div className="seat-avatar">
              <PlayerAvatar avatarKey={player.avatarKey} />
            </div>
            <div className="seat-identity">
              <div className="seat-name-line">
                <span className="seat-name">{player.name}</span>
                {player.isAI && <span className="ai-mini-tag">AI</span>}
              </div>
              <div className="seat-chips">🪙{player.chips}</div>
            </div>
          </div>

          <div className="seat-status-row">
            <span className={`seat-badge ${badgeClass}`}>{badgeText}</span>
            <span className="seat-action">{player.lastAction}</span>
          </div>

          {player.hasCards && (
            <MiniCards hasCards={player.hasCards} cards={player.cards} />
          )}

          {player.handName && <div className="seat-hand-name">{player.handName}</div>}

          {isTurn && remainSec !== null && (
            <div className="seat-timer">{remainSec}s</div>
          )}

          {isTargetable && <div className="compare-pick-hint">👆 点击比牌</div>}
        </div>
      </div>
    );
  };

  const ruleTag = tableState
    ? tableState.rules.rule235Mode === 'all_leopards'
      ? '235吃豹子'
      : tableState.rules.rule235Mode === 'aaa_only'
        ? '235吃AAA'
        : '标准235关'
    : '标准规则';

  return (
    <div className="table-page">
      {/* Compact Header */}
      <header className="table-header">
        <div className="table-header-left">
          <button type="button" className="chip-btn" onClick={onLeaveRoom}>
            ← 大厅
          </button>
          <div className="table-room-meta">
            <div className="table-room-title">
              <span className="mode-pill">
                {roomInfo.mode === 'friend' ? '好友房' : '匹配场'}
              </span>
              {roomInfo.roomCode && (
                <button
                  type="button"
                  className="room-code-pill"
                  onClick={copyRoomCode}
                  title="点击复制房号"
                >
                  房号 {roomInfo.roomCode} 📋
                </button>
              )}
            </div>
            <div className="table-room-sub">
              <span className="ws-dot" data-status={wsStatus} />
              <span>
                {wsStatus === 'connected' ? '实时同步' : '重连中…'} ·{' '}
                {tableState?.players.length ?? 0}人桌
              </span>
            </div>
          </div>
        </div>

        <div className="table-header-right">
          <div className="quick-emotes">
            {QUICK_EMOTES.map((em) => (
              <button
                key={em}
                type="button"
                className="emote-btn"
                onClick={() => onSendEmote(em)}
              >
                {em}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" onClick={toggleSound}>
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      {/* Main Felt Arena */}
      <main className="table-arena">
        <div className="poker-table">
          {/* Top Row: Slots 2, 3, 4 */}
          <div className="table-top-row">
            <div className="seat-slot">{renderSeat(2)}</div>
            <div className="seat-slot slot-center">{renderSeat(3)}</div>
            <div className="seat-slot">{renderSeat(4)}</div>
          </div>

          {/* Middle Row: Slot 1, Pot Center, Slot 5 */}
          <div className="table-mid-row">
            <div className="seat-slot slot-left">{renderSeat(1)}</div>

            <div className="pot-center">
              <div className="pot-meta-line">
                <span>
                  {phase === 'playing'
                    ? `第 ${tableState?.round ?? 1}/${tableState?.rules.maxRounds ?? 20} 轮`
                    : phase === 'showdown'
                      ? '本局结算'
                      : '等待开局'}
                </span>
                <span>•</span>
                <span>{ruleTag}</span>
              </div>
              <div className="pot-amount-row">
                <span className="pot-label">底池</span>
                <span key={potBumpKey} className={`pot-value ${potBumpKey > 0 ? 'pot-bump' : ''}`}>
                  {tableState?.pot ?? 0}
                </span>
              </div>
              <div className="pot-unit-pill">
                底注 {tableState?.rules.ante ?? 10} · 闷{' '}
                {tableState?.currentUnit ?? 10} / 看{' '}
                {(tableState?.currentUnit ?? 10) * 2}
              </div>
              <div className="pot-ticker">{ticker}</div>
              {phase === 'showdown' && (tableState?.winnerIds.length ?? 0) > 0 && (
                <div className="win-celebration-pill">
                  🎉{' '}
                  {tableState!.winnerIds
                    .map((id) => tableState!.players.find((p) => p.id === id)?.name ?? id)
                    .join('、')}{' '}
                  赢下 {tableState!.pot} 筹码
                </div>
              )}
              <div className="chip-flight-layer" aria-hidden="true">
                {flyingChips.map((chip) => (
                  <div
                    key={chip.id}
                    className="flying-chip"
                    style={
                      {
                        '--from-x': `${chip.x}px`,
                        '--from-y': `${chip.y}px`,
                      } as React.CSSProperties
                    }
                  >
                    ¥
                  </div>
                ))}
              </div>
            </div>

            <div className="seat-slot slot-right">{renderSeat(5)}</div>
          </div>

          {/* Bottom Inside Table: Current Player */}
          <div className="table-bottom-area">
            {selectingCompare && (
              <div className="compare-banner">
                <span>👆 请点击桌上一位对手比牌</span>
                <button
                  type="button"
                  className="banner-cancel"
                  onClick={() => setSelectingCompare(false)}
                >
                  取消
                </button>
              </div>
            )}

            <HumanCards
              hasCards={Boolean(me?.hasCards)}
              cards={me?.cards ?? null}
              handName={me?.handName ?? null}
              canClickLook={Boolean(avail?.canLook && isPlaying)}
              onLook={() => {
                soundFx.vibrate([12, 24, 12]);
                onAction({ type: 'look' });
              }}
            />

            {me && (
              <div className={`human-pill ${isMyTurn ? 'turn-active' : ''}`}>
                <div className="human-pill-avatar">
                  <PlayerAvatar avatarKey={me.avatarKey} />
                </div>
                {phase !== 'idle' && tableState?.dealerId === me.id && (
                  <span className="human-dealer-badge">庄</span>
                )}
                <span className="human-pill-name">{me.name}</span>
                <span
                  className={`human-status-pill ${
                    me.isWinner
                      ? 'win'
                      : isMyTurn
                        ? 'turn'
                        : me.folded || me.lostCompare
                          ? 'out'
                          : 'ok'
                  }`}
                >
                  {me.isWinner
                    ? '赢家 🏆'
                    : me.folded
                      ? '已弃牌'
                      : me.lostCompare
                        ? '比牌败'
                        : isMyTurn
                          ? `轮到你 ${remainSec !== null ? `(${remainSec}s)` : ''}`
                          : isPlaying
                            ? me.seen
                              ? '已看牌'
                              : '闷牌'
                            : '就绪'}
                </span>
                <span className="human-chips">🪙 {me.chips}</span>
                {emotes[me.id] && nowTs - emotes[me.id].ts < 2500 && (
                  <span className="human-emote-pop">{emotes[me.id].emote}</span>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Bottom Action Dock */}
      <footer className="action-dock">
        {raiseOpen && avail?.canRaise && (
          <div className="raise-popover">
            <div className="raise-pop-head">
              <span>选择加注额度（当前单注 {tableState?.currentUnit}）</span>
              <button
                type="button"
                className="close-btn small"
                onClick={() => setRaiseOpen(false)}
              >
                ✕
              </button>
            </div>
            <div className="raise-grid">
              {avail.raiseOptions.map((unit) => {
                const pay = me?.seen ? unit * 2 : unit;
                const isMax = unit === tableState?.maxUnit;
                return (
                  <button
                    key={unit}
                    type="button"
                    className="raise-opt-btn"
                    onClick={() => {
                      setRaiseOpen(false);
                      soundFx.vibrate([18, 28, 22]);
                      onAction({ type: 'raise', newUnit: unit });
                    }}
                  >
                    <div className="raise-opt-unit">
                      {isMax ? '封顶' : `单注 ${unit}`}
                    </div>
                    <div className="raise-opt-cost">付 {pay}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="dock-inner">
          {!isPlaying ? (
            <div className="idle-bar">
              <button
                type="button"
                disabled={wsStatus !== 'connected' || (tableState?.players.length ?? 0) < 2}
                className="deal-btn"
                onClick={onStartHand}
              >
                <span>🃏</span>
                <span>
                  {(tableState?.players.length ?? 0) < 2
                    ? '等待好友入座 (至少2人)'
                    : phase === 'showdown'
                      ? '再来一局'
                      : '开始发牌'}
                </span>
              </button>
              {avail?.canReveal && (
                <button
                  type="button"
                  className="reveal-btn"
                  onClick={() => onAction({ type: 'reveal_hand' })}
                >
                  亮牌炫耀
                </button>
              )}
            </div>
          ) : (
            <div className="play-bar">
              <button
                type="button"
                disabled={!avail?.canFold}
                className="act-btn act-fold"
                onClick={() => {
                  soundFx.vibrate(10);
                  onAction({ type: 'fold' });
                }}
              >
                <span>弃牌</span>
                <small>放弃</small>
              </button>

              <button
                type="button"
                disabled={!avail?.canLook}
                className="act-btn act-look"
                onClick={() => {
                  soundFx.vibrate([12, 24, 12]);
                  onAction({ type: 'look' });
                }}
              >
                <span>看牌</span>
                <small>{me?.seen ? '已看' : '翻倍注'}</small>
              </button>

              {avail?.canAllInCompare ? (
                <button
                  type="button"
                  className="act-btn act-allin"
                  onClick={() => {
                    soundFx.vibrate([25, 35, 35]);
                    onAction({ type: 'all_in_compare' });
                  }}
                >
                  <span>孤注一掷</span>
                  <small>全押 {avail.allInCost}</small>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!avail?.canCall}
                  className="act-btn act-call"
                  onClick={() => {
                    soundFx.vibrate(16);
                    onAction({ type: 'call' });
                  }}
                >
                  <span>{me?.seen ? '跟注' : '闷跟'}</span>
                  <small>{avail?.canCall ? avail.callCost : '-'}</small>
                </button>
              )}

              <button
                type="button"
                disabled={!avail?.canRaise}
                className={`act-btn act-raise ${raiseOpen ? 'ring-on' : ''}`}
                onClick={() => {
                  setSelectingCompare(false);
                  setRaiseOpen((v) => !v);
                }}
              >
                <span>加注</span>
                <small>{avail?.canRaise ? '抬高' : '不可加'}</small>
              </button>

              <button
                type="button"
                disabled={!avail?.canCompare}
                className="act-btn act-compare"
                onClick={handleCompareButton}
              >
                <span>{selectingCompare ? '取消' : '比牌'}</span>
                <small>{getCompareSubtext()}</small>
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* Compare Clash Overlay */}
      {compareClash && (
        <div className="compare-overlay">
          <div className="compare-modal">
            <div className="compare-title">
              {compareClash.isAllIn ? '🔥 孤注一掷比牌' : '⚔️ 牌面比拼'}
            </div>
            <div className="compare-vs-row">
              <div
                className={`compare-side ${
                  compareClash.winnerId === compareClash.left.id ? 'win' : 'lose'
                }`}
              >
                <div className="cmp-avatar">
                  <PlayerAvatar avatarKey={compareClash.left.avatarKey} />
                </div>
                <div className="cmp-name">{compareClash.left.name}</div>
                <div className="cmp-res">
                  {compareClash.winnerId === compareClash.left.id ? '胜出 ✓' : '淘汰 ✕'}
                </div>
              </div>
              <div className="compare-vs">VS</div>
              <div
                className={`compare-side ${
                  compareClash.winnerId === compareClash.right.id ? 'win' : 'lose'
                }`}
              >
                <div className="cmp-avatar">
                  <PlayerAvatar avatarKey={compareClash.right.avatarKey} />
                </div>
                <div className="cmp-name">{compareClash.right.name}</div>
                <div className="cmp-res">
                  {compareClash.winnerId === compareClash.right.id ? '胜出 ✓' : '淘汰 ✕'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
