import React, { useCallback, useEffect, useState } from 'react';
import { AdminLogin } from './components/AdminLogin';
import { BotsTab } from './components/BotsTab';
import { ContentTab } from './components/ContentTab';
import { HandsTab } from './components/HandsTab';
import { LedgerTab } from './components/LedgerTab';
import { OverviewTab } from './components/OverviewTab';
import { RoomsTab } from './components/RoomsTab';
import { TiersTab } from './components/TiersTab';
import { UsersTab } from './components/UsersTab';
import {
  AdminUserProfile,
  adminApi,
  getAdminToken,
  setAdminToken,
} from './services/adminApi';

type TabKey =
  | 'overview'
  | 'users'
  | 'rooms'
  | 'ledger'
  | 'hands'
  | 'tiers'
  | 'bots'
  | 'content';

const NAV_ITEMS: Array<{ key: TabKey; icon: string; label: string }> = [
  { key: 'overview', icon: '📊', label: '运营概览' },
  { key: 'users', icon: '👥', label: '用户与筹码' },
  { key: 'rooms', icon: '🃏', label: '实时牌桌' },
  { key: 'ledger', icon: '📒', label: '流水账本' },
  { key: 'hands', icon: '🧾', label: '历史牌局' },
  { key: 'tiers', icon: '⚙️', label: '场次与规则' },
  { key: 'bots', icon: '🤖', label: 'AI 牌友' },
  { key: 'content', icon: '📢', label: '公告与皮肤' },
];

export const App: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [adminUser, setAdminUser] = useState<AdminUserProfile | null>(null);
  const [tab, setTab] = useState<TabKey>('overview');
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2600);
  }, []);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) {
      setBooting(false);
      return;
    }
    adminApi
      .me()
      .then((res) => {
        if (res.user.role === 'admin') {
          setAdminUser(res.user);
        } else {
          setAdminToken(null);
        }
      })
      .catch(() => {
        setAdminToken(null);
      })
      .finally(() => setBooting(false));
  }, []);

  const handleLogin = (token: string, user: AdminUserProfile) => {
    setAdminToken(token);
    setAdminUser(user);
    toast('已登录运营管理后台');
  };

  const handleLogout = () => {
    setAdminToken(null);
    setAdminUser(null);
  };

  if (booting) {
    return <div className="login-wrap">加载后台配置中…</div>;
  }

  return (
    <>
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
          </div>
        ))}
      </div>

      {!adminUser ? (
        <AdminLogin onSuccess={handleLogin} onToast={toast} />
      ) : (
        <div className="admin-shell">
          <aside className="sidebar">
            <div className="sidebar-brand">
              <div className="sidebar-brand-left">
                <div className="brand-badge">金</div>
                <div>
                  <div className="sidebar-title">黄金三张后台</div>
                  <div className="sidebar-sub">Operations Console</div>
                </div>
              </div>
            </div>

            <nav className="nav-list">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`nav-item ${tab === item.key ? 'active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="sidebar-foot">
              <span>{adminUser.nickname}</span>
              <button type="button" className="btn-xs danger" onClick={handleLogout}>
                退出
              </button>
            </div>
          </aside>

          <main className="main-content">
            {tab === 'overview' && <OverviewTab onToast={toast} />}
            {tab === 'users' && <UsersTab onToast={toast} />}
            {tab === 'rooms' && <RoomsTab onToast={toast} />}
            {tab === 'ledger' && <LedgerTab onToast={toast} />}
            {tab === 'hands' && <HandsTab onToast={toast} />}
            {tab === 'tiers' && <TiersTab onToast={toast} />}
            {tab === 'bots' && <BotsTab onToast={toast} />}
            {tab === 'content' && <ContentTab onToast={toast} />}
          </main>
        </div>
      )}
    </>
  );
};
