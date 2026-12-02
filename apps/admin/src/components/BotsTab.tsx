import React, { useCallback, useEffect, useState } from 'react';
import { AdminBotRow, adminApi } from '../services/adminApi';

export const BotsTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [bots, setBots] = useState<AdminBotRow[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getBots();
      setBots(res.bots);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载 AI 配置失败');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateLocal = (id: string, patch: Partial<AdminBotRow>) => {
    setBots((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const handleSave = async (bot: AdminBotRow) => {
    try {
      await adminApi.updateBot(bot.id, {
        enabled: bot.enabled === 1,
        autoRebuyThreshold: Number(bot.auto_rebuy_threshold),
        autoRebuyAmount: Number(bot.auto_rebuy_amount),
      });
      onToast(`已更新 AI「${bot.name}」配置`);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>5 位常驻 AI 牌友管理</h2>
          <p>控制匹配场补位开关、自动补码阈值及实时战绩表现</p>
        </div>
      </div>

      <div className="cards-grid">
        {bots.map((b) => {
          const rate =
            b.hands_played > 0 ? Math.round((b.hands_won / b.hands_played) * 100) : 0;
          return (
            <div key={b.id} className="panel">
              <div className="room-top">
                <div>
                  <div className="cell-main">
                    {b.name} · <span className="gold">{b.title}</span>
                  </div>
                  <div className="cell-sub">{b.style_desc}</div>
                </div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={b.enabled === 1}
                    onChange={(e) => updateLocal(b.id, { enabled: e.target.checked ? 1 : 0 })}
                  />
                  <span>启用补位</span>
                </label>
              </div>

              <div className="room-stats">
                <span>筹码: 🪙 {b.chips}</span>
                <span>总对局: {b.hands_played}</span>
                <span>胜率: {rate}%</span>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span>自动补码触发线</span>
                  <input
                    type="number"
                    className="input"
                    value={b.auto_rebuy_threshold}
                    onChange={(e) =>
                      updateLocal(b.id, { auto_rebuy_threshold: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="field">
                  <span>每次补码额度</span>
                  <input
                    type="number"
                    className="input"
                    value={b.auto_rebuy_amount}
                    onChange={(e) =>
                      updateLocal(b.id, { auto_rebuy_amount: Number(e.target.value) })
                    }
                  />
                </label>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleSave(b)}
              >
                保存配置
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
