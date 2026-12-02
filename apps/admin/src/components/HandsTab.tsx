import React, { useCallback, useEffect, useState } from 'react';
import { AdminHandRow, adminApi } from '../services/adminApi';

export const HandsTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [hands, setHands] = useState<AdminHandRow[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getHands(80);
      setHands(res.hands);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载牌局记录失败');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>历史牌局审计</h2>
          <p>每局结算后的底池、台费、结算原因及各座位净输赢快照</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load}>
          刷新记录
        </button>
      </div>

      {hands.length === 0 ? (
        <div className="empty-box">暂无已完结的历史牌局</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>房间 / 模式</th>
                <th>底注 / 底池 / 抽水</th>
                <th>结束方式</th>
                <th>参与玩家及净输赢</th>
                <th>结算时间</th>
              </tr>
            </thead>
            <tbody>
              {hands.map((h) => {
                const players = JSON.parse(h.players_json) as Array<{
                  id: string;
                  name: string;
                  isAI: boolean;
                  net: number;
                }>;
                return (
                  <tr key={h.id}>
                    <td>
                      <div className="cell-main">
                        {h.mode === 'friend' ? '好友房' : `匹配场 (${h.tier_id ?? '-'})`}
                      </div>
                      <div className="cell-sub">{h.room_id}</div>
                    </td>
                    <td className="num">
                      底注 {h.ante} · <strong className="gold">底池 {h.pot}</strong>
                      {h.rake > 0 ? ` · 抽水 ${h.rake}` : ''}
                    </td>
                    <td>
                      <span className="pill sky">{h.win_reason}</span>
                    </td>
                    <td>
                      <div className="room-players">
                        {players.map((p) => (
                          <span
                            key={p.id}
                            className={`pill ${p.net >= 0 ? 'emerald' : 'rose'}`}
                          >
                            {p.name}: {p.net >= 0 ? `+${p.net}` : p.net}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="cell-sub">{new Date(h.ended_at).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
