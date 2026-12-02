import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminOverview,
  MonetizationCapabilities,
  adminApi,
} from '../services/adminApi';

export const OverviewTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [caps, setCaps] = useState<MonetizationCapabilities | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, mon] = await Promise.all([
        adminApi.getOverview(),
        adminApi.getMonetizationStatus(),
      ]);
      setOverview(ov);
      setCaps(mon);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载概览失败');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = overview
    ? [
        { label: '注册真人玩家', value: overview.userCount, accent: 'sky' },
        { label: '当前实时在线', value: overview.onlineHumans, accent: 'emerald' },
        { label: '活跃牌桌数', value: overview.liveRoomCount, accent: 'amber' },
        { label: '今日完结对局', value: overview.handsToday, accent: 'emerald' },
        { label: '累计完结对局', value: overview.totalHands, accent: 'slate' },
        {
          label: '玩家流通总筹码',
          value: overview.totalPlayerChips.toLocaleString(),
          accent: 'amber',
        },
      ]
    : [];

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>运营数据概览</h2>
          <p>实时聚合用户规模、在线牌桌与虚拟经济流通总量</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
          {loading ? '刷新中…' : '刷新数据'}
        </button>
      </div>

      <div className="kpi-grid">
        {kpis.map((item) => (
          <div key={item.label} className={`kpi-card kpi-${item.accent}`}>
            <div className="kpi-label">{item.label}</div>
            <div className="kpi-value">{item.value}</div>
          </div>
        ))}
      </div>

      {caps && (
        <div className="panel">
          <h3>商业化与扩展模块状态（已预留网关接口）</h3>
          <div className="caps-grid">
            <div className="cap-item">
              <div className="cap-title">激励广告 (IAA)</div>
              <div className={`cap-badge ${caps.iaaEnabled ? 'on' : 'off'}`}>
                {caps.iaaEnabled ? `已启用 (${caps.iaaProvider})` : `预留待接入 (${caps.iaaProvider})`}
              </div>
            </div>
            <div className="cap-item">
              <div className="cap-title">应用内购 (IAP)</div>
              <div className={`cap-badge ${caps.iapEnabled ? 'on' : 'off'}`}>
                {caps.iapEnabled ? `已启用 (${caps.iapProvider})` : `预留待接入 (${caps.iapProvider})`}
              </div>
            </div>
            <div className="cap-item">
              <div className="cap-title">筹码/积分兑换网关</div>
              <div className={`cap-badge ${caps.exchangeEnabled ? 'on' : 'off'}`}>
                {caps.exchangeEnabled ? '已启用' : '已禁用（纯免费娱乐模式）'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
