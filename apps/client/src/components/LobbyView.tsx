import React, { useEffect, useState } from 'react';
import {
  EquippedLoadout,
  RoomTierConfig,
  RuleConfig,
  SkinItem,
} from '@zhajinhua/game-core';
import {
  AnnouncementItem,
  ClientUser,
  ClientWallets,
  HandHistoryItem,
  LeaderboardEntry,
  api,
} from '../services/api';
import { soundFx } from '../services/sound';
import { WsConnectionStatus } from '../services/wsClient';
import { PlayerAvatar } from './Avatars';

interface LobbyViewProps {
  user: ClientUser;
  wallets: ClientWallets;
  loadout: EquippedLoadout;
  skinCatalog: SkinItem[];
  ownedSkinIds: string[];
  wsStatus: WsConnectionStatus;
  onQuickMatch: (tierId: string) => void;
  onCreateFriendRoom: (rules: Partial<RuleConfig>) => void;
  onJoinFriendRoom: (roomCode: string) => void;
  onRefreshProfile: () => Promise<void>;
  onLoadoutUpdated: (next: EquippedLoadout) => void;
  onUserUpgraded: (user: ClientUser) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  user,
  wallets,
  loadout,
  skinCatalog,
  ownedSkinIds,
  wsStatus,
  onQuickMatch,
  onCreateFriendRoom,
  onJoinFriendRoom,
  onRefreshProfile,
  onLoadoutUpdated,
  onUserUpgraded,
  onLogout,
  onToast,
}) => {
  const [tiers, setTiers] = useState<RoomTierConfig[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [joinCode, setJoinCode] = useState('');

  // Friend room custom rule state
  const [ante, setAnte] = useState<number>(10);
  const [rule235Mode, setRule235Mode] = useState<RuleConfig['rule235Mode']>('all_leopards');
  const [compareFeeMultiplier, setCompareFeeMultiplier] = useState<1 | 2>(2);
  const [blindCompareMode, setBlindCompareMode] =
    useState<RuleConfig['blindCompareMode']>('heads_up_only');
  const [a23Mode, setA23Mode] = useState<RuleConfig['a23Mode']>('lowest');

  // Modals
  const [modal, setModal] = useState<
    null | 'leaderboard' | 'history' | 'skins' | 'rules' | 'upgrade'
  >(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [history, setHistory] = useState<HandHistoryItem[]>([]);
  const [muted, setMuted] = useState(soundFx.muted);

  // Guest upgrade form
  const [upUser, setUpUser] = useState('');
  const [upPass, setUpPass] = useState('');
  const [upNick, setUpNick] = useState(user.nickname);

  useEffect(() => {
    api
      .getTiers()
      .then((res) => setTiers(res.tiers))
      .catch(() => {});
    api
      .getAnnouncements()
      .then((res) => setAnnouncements(res.announcements))
      .catch(() => {});
  }, []);

  const handleCheckin = async () => {
    try {
      const res = await api.claimCheckin();
      soundFx.play('win');
      onToast(`签到成功！连续 ${res.streak} 天，获赠 ${res.rewardChips} 筹码`);
      await onRefreshProfile();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '签到失败');
    }
  };

  const handleRelief = async () => {
    try {
      const res = await api.claimBankruptcyRelief();
      soundFx.play('chip');
      onToast(`已领取破产补助 ${res.rewardChips} 筹码（今日剩余 ${res.remainingToday} 次）`);
      await onRefreshProfile();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '无法领取补助');
    }
  };

  const openLeaderboard = async () => {
    setModal('leaderboard');
    try {
      const res = await api.getLeaderboard();
      setLeaderboard(res.leaderboard);
    } catch {
      onToast('加载排行榜失败');
    }
  };

  const openHistory = async () => {
    setModal('history');
    try {
      const res = await api.getHistory();
      setHistory(res.history);
    } catch {
      onToast('加载战绩失败');
    }
  };

  const handleEquipSkin = async (skinId: string) => {
    try {
      const res = await api.equipSkin(skinId);
      onLoadoutUpdated(res.loadout);
      onToast('皮肤已切换');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '切换失败');
    }
  };

  const handleUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.upgradeGuest(upUser.trim(), upPass, upNick.trim() || undefined);
      onUserUpgraded(res.user);
      setModal(null);
      onToast('账号绑定成功，筹码与战绩已保留！');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '绑定失败');
    }
  };

  const toggleSound = () => {
    const next = !muted;
    soundFx.setMuted(next);
    setMuted(next);
    onToast(next ? '已静音' : '音效已开启');
  };

  return (
    <div className="lobby-page">
      <header className="lobby-header">
        <div className="lobby-user-box">
          <div className="lobby-avatar">
            <PlayerAvatar avatarKey={user.avatar_key} />
          </div>
          <div className="lobby-user-meta">
            <div className="lobby-user-row">
              <span className="lobby-nickname">{user.nickname}</span>
              {user.is_guest === 1 && (
                <button
                  type="button"
                  className="guest-upgrade-pill"
                  onClick={() => {
                    setUpNick(user.nickname);
                    setModal('upgrade');
                  }}
                >
                  游客 · 绑定账号
                </button>
              )}
            </div>
            <div className="lobby-wallet-row">
              <span className="wallet-pill">🪙 {wallets.chips}</span>
              <span className="ws-pill" data-status={wsStatus}>
                {wsStatus === 'connected' ? '● 联机在线' : wsStatus === 'connecting' ? '○ 连接中' : '✕ 未连接'}
              </span>
            </div>
          </div>
        </div>

        <div className="lobby-header-actions">
          <button type="button" className="icon-btn" onClick={toggleSound} title="切换音效">
            {muted ? '🔇' : '🔊'}
          </button>
          <button type="button" className="chip-btn" onClick={() => setModal('skins')}>
            皮肤
          </button>
          <button type="button" className="chip-btn" onClick={() => setModal('rules')}>
            规则
          </button>
          <button type="button" className="chip-btn danger" onClick={onLogout}>
            退出
          </button>
        </div>
      </header>

      <main className="lobby-main">
        {announcements.length > 0 && (
          <div className="announcement-bar">
            <span className="ann-tag">公告</span>
            <span className="ann-text">
              <strong>{announcements[0].title}：</strong>
              {announcements[0].content}
            </span>
          </div>
        )}

        {/* Retention / Utility Actions */}
        <section className="utility-strip">
          <button type="button" className="util-card" onClick={handleCheckin}>
            <span className="util-icon">📅</span>
            <div>
              <div className="util-title">每日签到</div>
              <div className="util-sub">连续 {user.checkin_streak || 0} 天</div>
            </div>
          </button>
          <button
            type="button"
            className={`util-card ${wallets.chips < 200 ? 'highlight-pulse' : ''}`}
            onClick={handleRelief}
          >
            <span className="util-icon">🛟</span>
            <div>
              <div className="util-title">破产补助</div>
              <div className="util-sub">低于200可领</div>
            </div>
          </button>
          <button type="button" className="util-card" onClick={openLeaderboard}>
            <span className="util-icon">🏆</span>
            <div>
              <div className="util-title">财富排行</div>
              <div className="util-sub">真人 + 5位AI</div>
            </div>
          </button>
          <button type="button" className="util-card" onClick={openHistory}>
            <span className="util-icon">📜</span>
            <div>
              <div className="util-title">对局记录</div>
              <div className="util-sub">最近 30 局</div>
            </div>
          </button>
        </section>

        <div className="lobby-grid">
          {/* Matchmaking Tiers */}
          <section className="lobby-panel">
            <div className="panel-head">
              <h2>金币匹配场</h2>
              <span className="panel-hint">真人优先同桌 · 5位常驻AI补位</span>
            </div>
            <div className="tiers-list">
              {tiers.map((tier) => {
                const eligible = wallets.chips >= tier.minChips;
                return (
                  <div key={tier.id} className="tier-card">
                    <div className="tier-info">
                      <div className="tier-name-row">
                        <span className="tier-name">{tier.name}</span>
                        {tier.aiFillEnabled && <span className="tier-tag">AI补位</span>}
                      </div>
                      <div className="tier-meta">
                        底注 {tier.rules.ante} · 准入 {tier.minChips} ·{' '}
                        {tier.rules.compareFeeMultiplier}倍比牌
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!eligible || wsStatus !== 'connected'}
                      className="tier-play-btn"
                      onClick={() => onQuickMatch(tier.id)}
                    >
                      {eligible ? '快速开始' : `需${tier.minChips}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Private Friend Rooms */}
          <section className="lobby-panel">
            <div className="panel-head">
              <h2>好友约局房</h2>
              <span className="panel-hint">PC / 手机跨端输入 6 位房号同桌</span>
            </div>

            <div className="join-code-row">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="输入 6 位房间号"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="text-input"
              />
              <button
                type="button"
                disabled={joinCode.length !== 6 || wsStatus !== 'connected'}
                className="secondary-cta"
                onClick={() => onJoinFriendRoom(joinCode)}
              >
                加入房间
              </button>
            </div>

            <div className="friend-rules-box">
              <div className="friend-rule-row">
                <span>底注</span>
                <div className="seg-group">
                  {[10, 20, 50, 100].map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`seg-btn ${ante === v ? 'active' : ''}`}
                      onClick={() => setAnte(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="friend-rule-row">
                <span>235吃豹子</span>
                <div className="seg-group">
                  {[
                    { k: 'all_leopards', label: '吃所有豹子' },
                    { k: 'aaa_only', label: '仅吃AAA' },
                    { k: 'off', label: '关闭' },
                  ].map((opt) => (
                    <button
                      key={opt.k}
                      type="button"
                      className={`seg-btn ${rule235Mode === opt.k ? 'active' : ''}`}
                      onClick={() => setRule235Mode(opt.k as RuleConfig['rule235Mode'])}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="friend-rule-row">
                <span>比牌费用</span>
                <div className="seg-group">
                  <button
                    type="button"
                    className={`seg-btn ${compareFeeMultiplier === 2 ? 'active' : ''}`}
                    onClick={() => setCompareFeeMultiplier(2)}
                  >
                    2倍跟注
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${compareFeeMultiplier === 1 ? 'active' : ''}`}
                    onClick={() => setCompareFeeMultiplier(1)}
                  >
                    1倍跟注
                  </button>
                </div>
              </div>

              <div className="friend-rule-row">
                <span>闷牌比牌</span>
                <div className="seg-group">
                  <button
                    type="button"
                    className={`seg-btn ${blindCompareMode === 'heads_up_only' ? 'active' : ''}`}
                    onClick={() => setBlindCompareMode('heads_up_only')}
                  >
                    仅2人决胜阶段
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${blindCompareMode === 'never' ? 'active' : ''}`}
                    onClick={() => setBlindCompareMode('never')}
                  >
                    禁止闷比
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${blindCompareMode === 'always' ? 'active' : ''}`}
                    onClick={() => setBlindCompareMode('always')}
                  >
                    随时可比
                  </button>
                </div>
              </div>

              <div className="friend-rule-row">
                <span>A23顺子</span>
                <div className="seg-group">
                  <button
                    type="button"
                    className={`seg-btn ${a23Mode === 'lowest' ? 'active' : ''}`}
                    onClick={() => setA23Mode('lowest')}
                  >
                    最小顺子
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${a23Mode === 'second_highest' ? 'active' : ''}`}
                    onClick={() => setA23Mode('second_highest')}
                  >
                    第二大顺子
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={wsStatus !== 'connected'}
                className="primary-cta"
                onClick={() =>
                  onCreateFriendRoom({
                    ante,
                    rule235Mode,
                    compareFeeMultiplier,
                    blindCompareMode,
                    a23Mode,
                  })
                }
              >
                创建好友房并邀请好友
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Modals */}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {modal === 'leaderboard'
                  ? '财富与胜率榜'
                  : modal === 'history'
                    ? '最近对局记录'
                    : modal === 'skins'
                      ? '皮肤与主题（扩展架构预览）'
                      : modal === 'upgrade'
                        ? '游客账号转正绑定'
                        : '黄金三张 · 联机规则说明'}
              </h3>
              <button type="button" className="close-btn" onClick={() => setModal(null)}>
                ✕
              </button>
            </div>

            <div className="modal-body">
              {modal === 'leaderboard' && (
                <div className="list-stack">
                  {leaderboard.map((row, idx) => {
                    const rate =
                      row.hands_played > 0
                        ? Math.round((row.hands_won / row.hands_played) * 100)
                        : 0;
                    return (
                      <div key={row.id} className="rank-row">
                        <span className="rank-idx">#{idx + 1}</span>
                        <div className="rank-avatar">
                          <PlayerAvatar avatarKey={row.avatar_key} />
                        </div>
                        <div className="rank-info">
                          <div className="rank-name">
                            {row.nickname}{' '}
                            {row.is_ai === 1 && <span className="mini-badge">AI</span>}
                          </div>
                          <div className="rank-sub">
                            {row.hands_played}局 · 胜率 {rate}% · 最大底池 {row.biggest_pot}
                          </div>
                        </div>
                        <div className="rank-chips">🪙 {row.chips}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {modal === 'history' && (
                <div className="list-stack">
                  {history.length === 0 && (
                    <div className="empty-hint">暂无历史对局记录，快去打一局吧！</div>
                  )}
                  {history.map((item) => {
                    const players = JSON.parse(item.players_json) as Array<{
                      id: string;
                      name: string;
                      net: number;
                    }>;
                    const me = players.find((p) => p.id === user.id);
                    const net = me?.net ?? 0;
                    return (
                      <div key={item.id} className="history-row">
                        <div>
                          <div className="history-title">
                            {item.mode === 'friend' ? '好友房' : '匹配场'} · 底注 {item.ante} · 底池{' '}
                            {item.pot}
                          </div>
                          <div className="history-sub">
                            {new Date(item.ended_at).toLocaleString()}
                          </div>
                        </div>
                        <div className={`history-net ${net >= 0 ? 'pos' : 'neg'}`}>
                          {net >= 0 ? `+${net}` : net}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {modal === 'skins' && (
                <div className="list-stack">
                  <p className="muted-note">
                    皮肤系统架构已预留：切换桌布/牌背将实时驱动桌面主题变量（当前展示默认皮肤与预留扩展项）。
                  </p>
                  {skinCatalog.map((skin) => {
                    const owned = ownedSkinIds.includes(skin.id);
                    const equipped = loadout[skin.slot] === skin.id;
                    return (
                      <div key={skin.id} className="skin-row">
                        <div>
                          <div className="skin-name">
                            {skin.name} <span className="mini-badge">{skin.slot}</span>
                          </div>
                          <div className="skin-desc">{skin.description}</div>
                        </div>
                        {equipped ? (
                          <span className="equipped-pill">使用中</span>
                        ) : owned ? (
                          <button
                            type="button"
                            className="chip-btn"
                            onClick={() => handleEquipSkin(skin.id)}
                          >
                            穿戴
                          </button>
                        ) : (
                          <span className="locked-pill">预留扩展</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {modal === 'upgrade' && (
                <form onSubmit={handleUpgrade} className="auth-form">
                  <label className="field-label">
                    <span>新用户名</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={upUser}
                      onChange={(e) => setUpUser(e.target.value)}
                      className="text-input"
                    />
                  </label>
                  <label className="field-label">
                    <span>登录密码</span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={upPass}
                      onChange={(e) => setUpPass(e.target.value)}
                      className="text-input"
                    />
                  </label>
                  <label className="field-label">
                    <span>昵称</span>
                    <input
                      type="text"
                      maxLength={16}
                      value={upNick}
                      onChange={(e) => setUpNick(e.target.value)}
                      className="text-input"
                    />
                  </label>
                  <button type="submit" className="primary-cta">
                    确认绑定账号
                  </button>
                </form>
              )}

              {modal === 'rules' && (
                <div className="rules-prose">
                  <h4>1. 牌型大小（从大到小）</h4>
                  <p>豹子 &gt; 顺金 &gt; 金花 &gt; 顺子 &gt; 对子 &gt; 单张（QKA 为最大顺子，A23 默认最小顺子）。</p>
                  <p>开启“235吃豹子”时，非同花色 2-3-5 在与豹子比牌时获胜，输给其他非豹子牌型。</p>
                  <h4>2. 闷牌与比牌规则</h4>
                  <p>• 闷牌跟注/加注为 1 倍单注，看牌后需支付 2 倍单注。</p>
                  <p>• <strong>第 2 轮起</strong>可发起比牌，标准比牌收费为<strong>2 倍当前跟注额</strong>，牌型完全相同由发起方判负。</p>
                  <p>• <strong>闷牌比牌限制</strong>：场上超过 2 人时，闷牌方不允许主动比牌，也不允许被比牌；<strong>仅在最后 2 人定输赢阶段</strong>允许闷牌方主动比牌或被比牌。</p>
                  <h4>3. 孤注一掷与开牌</h4>
                  <p>• 轮到行动且剩余筹码不足当前跟注额时，可选择<strong>孤注一掷</strong>：押上全部剩余筹码，按顺时针依次与所有存活对手比牌。</p>
                  <p>• 全员弃牌获胜默认不亮牌（赢家可点击主动亮牌）；达到 20 轮封顶时自动摊牌结算。</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
