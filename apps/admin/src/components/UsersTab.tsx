import React, { useCallback, useEffect, useState } from 'react';
import { SkinItem } from '@zhajinhua/game-core';
import { AdminUserRow, adminApi } from '../services/adminApi';

export const UsersTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'human' | 'ai'>('all');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [skins, setSkins] = useState<SkinItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState<AdminUserRow | null>(null);
  const [deltaStr, setDeltaStr] = useState('1000');
  const [note, setNote] = useState('内测福利发放');

  const [giftTarget, setGiftTarget] = useState<AdminUserRow | null>(null);
  const [giftSkinId, setGiftSkinId] = useState('');

  const load = useCallback(
    async (qText?: string) => {
      setLoading(true);
      try {
        const [uRes, sRes] = await Promise.all([
          adminApi.getUsers(qText),
          adminApi.getSkins(),
        ]);
        setUsers(uRes.users);
        setSkins(sRes.skins);
        if (!giftSkinId && sRes.skins.length > 0) {
          const nonDefault = sRes.skins.find((s) => !s.isDefault) ?? sRes.skins[0];
          setGiftSkinId(nonDefault.id);
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '加载用户失败');
      } finally {
        setLoading(false);
      }
    },
    [giftSkinId, onToast],
  );

  useEffect(() => {
    load();
  }, [load]);

  const filtered = users.filter((u) => {
    if (filterType === 'human') return u.is_ai === 0 && u.role === 'player';
    if (filterType === 'ai') return u.is_ai === 1;
    return true;
  });

  const submitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = Number(deltaStr);
    if (!Number.isInteger(delta) || delta === 0) {
      onToast('请输入非零整数筹码数');
      return;
    }
    try {
      const res = await adminApi.adjustChips(adjustTarget.id, delta, note);
      onToast(
        `已为 ${adjustTarget.nickname} 调账 ${delta > 0 ? `+${delta}` : delta}，余额 ${res.balanceAfter}`,
      );
      setAdjustTarget(null);
      load(query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '调账失败');
    }
  };

  const submitGiftSkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!giftTarget || !giftSkinId) return;
    try {
      await adminApi.grantSkin(giftTarget.id, giftSkinId);
      onToast(`已向 ${giftTarget.nickname} 发放皮肤`);
      setGiftTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发放失败');
    }
  };

  const toggleBan = async (u: AdminUserRow) => {
    try {
      await adminApi.setBan(u.id, u.banned === 0, u.banned === 0 ? '管理员手动封禁' : undefined);
      onToast(u.banned === 0 ? `已封禁 ${u.nickname}` : `已解封 ${u.nickname}`);
      load(query);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '操作失败');
    }
  };

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>用户与玩家管理</h2>
          <p>支持查看战绩、精准账本调筹码、赠送皮肤与封禁踢出</p>
        </div>
        <div className="toolbar">
          <input
            type="text"
            className="input compact"
            placeholder="搜索昵称 / 用户名 / ID"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="btn btn-secondary" onClick={() => load(query)}>
            {loading ? '搜索中…' : '搜索'}
          </button>
          <select
            className="input compact"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | 'human' | 'ai')}
          >
            <option value="all">全部账号</option>
            <option value="human">仅真人玩家</option>
            <option value="ai">仅 AI 牌友</option>
          </select>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>昵称 / ID</th>
              <th>身份</th>
              <th>筹码</th>
              <th>局数 / 胜率</th>
              <th>累计净输赢</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((u) => {
              const rate =
                u.hands_played > 0 ? Math.round((u.hands_won / u.hands_played) * 100) : 0;
              return (
                <tr key={u.id}>
                  <td>
                    <div className="cell-main">{u.nickname}</div>
                    <div className="cell-sub">
                      {u.username ? `@${u.username} · ` : ''}
                      {u.id}
                    </div>
                  </td>
                  <td>
                    {u.role === 'admin' ? (
                      <span className="pill purple">管理员</span>
                    ) : u.is_ai === 1 ? (
                      <span className="pill sky">常驻AI</span>
                    ) : u.is_guest === 1 ? (
                      <span className="pill amber">游客</span>
                    ) : (
                      <span className="pill emerald">正式玩家</span>
                    )}
                  </td>
                  <td className="num gold">🪙 {u.chips}</td>
                  <td className="num">
                    {u.hands_played} 局 / {rate}%
                  </td>
                  <td className={`num ${u.net_chips >= 0 ? 'pos' : 'neg'}`}>
                    {u.net_chips >= 0 ? `+${u.net_chips}` : u.net_chips}
                  </td>
                  <td>
                    {u.banned ? (
                      <span className="pill rose">已封禁</span>
                    ) : (
                      <span className="pill emerald">正常</span>
                    )}
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn-xs"
                        onClick={() => {
                          setAdjustTarget(u);
                          setDeltaStr('1000');
                        }}
                      >
                        调筹码
                      </button>
                      {u.is_ai === 0 && (
                        <button
                          type="button"
                          className="btn-xs"
                          onClick={() => setGiftTarget(u)}
                        >
                          送皮肤
                        </button>
                      )}
                      {u.role !== 'admin' && u.is_ai === 0 && (
                        <button
                          type="button"
                          className={`btn-xs ${u.banned ? '' : 'danger'}`}
                          onClick={() => toggleBan(u)}
                        >
                          {u.banned ? '解封' : '封禁'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {adjustTarget && (
        <div className="modal-backdrop" onClick={() => setAdjustTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>调整筹码 · {adjustTarget.nickname}</h3>
            <p className="muted">当前余额：{adjustTarget.chips}（正数为增加，负数为扣除，记入流水账本）</p>
            <form onSubmit={submitAdjust} className="stack-form">
              <label className="field">
                <span>变动额度</span>
                <input
                  type="number"
                  required
                  value={deltaStr}
                  onChange={(e) => setDeltaStr(e.target.value)}
                  className="input"
                />
              </label>
              <label className="field">
                <span>备注说明</span>
                <input
                  type="text"
                  maxLength={100}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="input"
                />
              </label>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setAdjustTarget(null)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  确认入账
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {giftTarget && (
        <div className="modal-backdrop" onClick={() => setGiftTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>赠送皮肤 · {giftTarget.nickname}</h3>
            <form onSubmit={submitGiftSkin} className="stack-form">
              <label className="field">
                <span>选择皮肤</span>
                <select
                  className="input"
                  value={giftSkinId}
                  onChange={(e) => setGiftSkinId(e.target.value)}
                >
                  {skins.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.slot}) {s.isDefault ? '[默认]' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setGiftTarget(null)}>
                  取消
                </button>
                <button type="submit" className="btn btn-primary">
                  确认发放
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
