import React, { useCallback, useEffect, useState } from 'react';
import { RoomTierConfig, RuleConfig } from '@zhajinhua/game-core';
import { adminApi } from '../services/adminApi';

export const TiersTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [tiers, setTiers] = useState<RoomTierConfig[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getTiers();
      setTiers(res.tiers);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载场次配置失败');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateField = (id: string, patch: Partial<RoomTierConfig>) => {
    setTiers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const updateRule = (id: string, patch: Partial<RuleConfig>) => {
    setTiers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, rules: { ...t.rules, ...patch } } : t)),
    );
  };

  const handleSave = async (tier: RoomTierConfig) => {
    setSavingId(tier.id);
    try {
      await adminApi.updateTier(tier.id, {
        name: tier.name,
        minChips: Number(tier.minChips),
        maxChips: tier.maxChips === null ? null : Number(tier.maxChips),
        aiFillEnabled: tier.aiFillEnabled,
        enabled: tier.enabled,
        rules: tier.rules,
      });
      onToast(`已热更新场次「${tier.name}」（新开房间立即生效）`);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>场次与规则热配置</h2>
          <p>无需重启服务器，实时调整匹配场门槛、底注、235、闷牌比牌与台费比例</p>
        </div>
      </div>

      <div className="cards-grid">
        {tiers.map((t) => (
          <div key={t.id} className="panel">
            <div className="room-top">
              <strong>{t.id}</strong>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={t.enabled}
                  onChange={(e) => updateField(t.id, { enabled: e.target.checked })}
                />
                <span>开放入场</span>
              </label>
            </div>

            <div className="form-grid">
              <label className="field">
                <span>场次名称</span>
                <input
                  type="text"
                  className="input"
                  value={t.name}
                  onChange={(e) => updateField(t.id, { name: e.target.value })}
                />
              </label>

              <label className="field">
                <span>最低准入筹码</span>
                <input
                  type="number"
                  className="input"
                  value={t.minChips}
                  onChange={(e) => updateField(t.id, { minChips: Number(e.target.value) })}
                />
              </label>

              <label className="field">
                <span>底注 (Ante)</span>
                <input
                  type="number"
                  className="input"
                  value={t.rules.ante}
                  onChange={(e) => updateRule(t.id, { ante: Number(e.target.value) })}
                />
              </label>

              <label className="field">
                <span>单注封顶倍数</span>
                <input
                  type="number"
                  className="input"
                  value={t.rules.maxUnitMultiplier}
                  onChange={(e) =>
                    updateRule(t.id, { maxUnitMultiplier: Number(e.target.value) })
                  }
                />
              </label>

              <label className="field">
                <span>最多轮数</span>
                <input
                  type="number"
                  className="input"
                  value={t.rules.maxRounds}
                  onChange={(e) => updateRule(t.id, { maxRounds: Number(e.target.value) })}
                />
              </label>

              <label className="field">
                <span>比牌费用倍率</span>
                <select
                  className="input"
                  value={t.rules.compareFeeMultiplier}
                  onChange={(e) =>
                    updateRule(t.id, { compareFeeMultiplier: Number(e.target.value) as 1 | 2 })
                  }
                >
                  <option value={2}>2 倍跟注额</option>
                  <option value={1}>1 倍跟注额</option>
                </select>
              </label>

              <label className="field">
                <span>闷牌比牌规则</span>
                <select
                  className="input"
                  value={t.rules.blindCompareMode}
                  onChange={(e) =>
                    updateRule(t.id, {
                      blindCompareMode: e.target.value as RuleConfig['blindCompareMode'],
                    })
                  }
                >
                  <option value="heads_up_only">仅最后2人阶段允许</option>
                  <option value="never">全程禁止闷比</option>
                  <option value="always">随时允许</option>
                </select>
              </label>

              <label className="field">
                <span>235吃豹子</span>
                <select
                  className="input"
                  value={t.rules.rule235Mode}
                  onChange={(e) =>
                    updateRule(t.id, {
                      rule235Mode: e.target.value as RuleConfig['rule235Mode'],
                    })
                  }
                >
                  <option value="all_leopards">吃所有豹子</option>
                  <option value="aaa_only">仅吃 AAA</option>
                  <option value="off">关闭</option>
                </select>
              </label>

              <label className="field">
                <span>A23 顺子大小</span>
                <select
                  className="input"
                  value={t.rules.a23Mode}
                  onChange={(e) =>
                    updateRule(t.id, { a23Mode: e.target.value as RuleConfig['a23Mode'] })
                  }
                >
                  <option value="lowest">最小顺子</option>
                  <option value="second_highest">第二大顺子</option>
                </select>
              </label>

              <label className="field">
                <span>底池台费 (%)</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  className="input"
                  value={t.rules.rakePercent}
                  onChange={(e) => updateRule(t.id, { rakePercent: Number(e.target.value) })}
                />
              </label>
            </div>

            <label className="check-label">
              <input
                type="checkbox"
                checked={t.aiFillEnabled}
                onChange={(e) => updateField(t.id, { aiFillEnabled: e.target.checked })}
              />
              <span>允许常驻 AI 自动补位</span>
            </label>

            <button
              type="button"
              disabled={savingId === t.id}
              className="btn btn-primary"
              onClick={() => handleSave(t)}
            >
              {savingId === t.id ? '保存中…' : '保存并热更新'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
