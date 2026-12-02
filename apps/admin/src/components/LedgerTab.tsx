import React, { useCallback, useEffect, useState } from 'react';
import { AdminLedgerRow, adminApi } from '../services/adminApi';

const REASONS = [
  '',
  'initial_grant',
  'hand_ante',
  'hand_bet',
  'hand_win',
  'hand_rake',
  'daily_checkin',
  'bankruptcy_relief',
  'admin_adjust',
  'ad_reward',
  'iap_purchase',
];

export const LedgerTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [userId, setUserId] = useState('');
  const [reason, setReason] = useState('');
  const [entries, setEntries] = useState<AdminLedgerRow[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getLedger({
        userId: userId.trim() || undefined,
        reason: reason || undefined,
        limit: 100,
      });
      setEntries(res.entries);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载账本失败');
    }
  }, [userId, reason, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>筹码流水账本审计</h2>
          <p>所有筹码变动均带幂等键与变更前后快照，防并发刷币</p>
        </div>
        <div className="toolbar">
          <input
            type="text"
            className="input compact"
            placeholder="按用户 ID 筛选"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          />
          <select
            className="input compact"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {r || '全部流水类型'}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary" onClick={load}>
            查询
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>用户ID</th>
              <th>类型</th>
              <th>变动</th>
              <th>前 → 后余额</th>
              <th>关联参考</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="num">{e.id}</td>
                <td className="mono">{e.user_id}</td>
                <td>
                  <span className="pill sky">{e.reason}</span>
                </td>
                <td className={`num ${e.delta >= 0 ? 'pos' : 'neg'}`}>
                  {e.delta >= 0 ? `+${e.delta}` : e.delta}
                </td>
                <td className="num">
                  {e.balance_before} → {e.balance_after}
                </td>
                <td className="cell-sub">{e.ref_id || e.idempotency_key || '-'}</td>
                <td className="cell-sub">{new Date(e.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
