import React, { useState } from 'react';
import {
  AuthResponse,
  api,
  getApiBase,
  getCustomServerUrl,
  setCustomServerUrl,
} from '../services/api';

interface AuthScreenProps {
  onSuccess: (res: AuthResponse) => void;
  onToast: (msg: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onSuccess, onToast }) => {
  const [tab, setTab] = useState<'guest' | 'login' | 'register'>('guest');
  const [nickname, setNickname] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showServerCfg, setShowServerCfg] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => getCustomServerUrl());
  const [iconError, setIconError] = useState(false);

  const handleSaveServerUrl = () => {
    setCustomServerUrl(serverUrl);
    onToast(serverUrl.trim() ? `已切换服务器：${serverUrl.trim()}` : '已恢复默认同源服务器');
    setShowServerCfg(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      let res: AuthResponse;
      if (tab === 'guest') {
        res = await api.guestLogin(nickname.trim() || undefined);
      } else if (tab === 'login') {
        res = await api.login(username.trim(), password);
      } else {
        res = await api.register(username.trim(), password, nickname.trim() || undefined);
      }
      onSuccess(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-emblem">
            {!iconError ? (
              <img
                src="/assets/app-icon.png"
                alt="黄金三张"
                className="brand-icon-img"
                onError={() => setIconError(true)}
              />
            ) : (
              '金'
            )}
          </div>
          <div>
            <h1 className="brand-title">黄金三张 · 联机版</h1>
            <p className="brand-sub">PC Web / 手机 H5 / Android 跨端同桌实时博弈</p>
          </div>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${tab === 'guest' ? 'active' : ''}`}
            onClick={() => setTab('guest')}
          >
            游客试玩
          </button>
          <button
            type="button"
            className={`auth-tab ${tab === 'login' ? 'active' : ''}`}
            onClick={() => setTab('login')}
          >
            账号登录
          </button>
          <button
            type="button"
            className={`auth-tab ${tab === 'register' ? 'active' : ''}`}
            onClick={() => setTab('register')}
          >
            注册账号
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {tab !== 'login' && (
            <label className="field-label">
              <span>游戏昵称{tab === 'guest' ? '（可选）' : ''}</span>
              <input
                type="text"
                maxLength={16}
                placeholder={tab === 'guest' ? '留空自动生成牌友昵称' : '显示在牌桌上的昵称'}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="text-input"
              />
            </label>
          )}

          {tab !== 'guest' && (
            <>
              <label className="field-label">
                <span>用户名</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  placeholder="3-24位字母、数字或下划线"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="text-input"
                />
              </label>
              <label className="field-label">
                <span>密码</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  maxLength={64}
                  placeholder="至少 6 位密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="text-input"
                />
              </label>
            </>
          )}

          <button type="submit" disabled={loading} className="primary-cta">
            {loading
              ? '进入中…'
              : tab === 'guest'
                ? '一键游客试玩（送 2000 筹码）'
                : tab === 'login'
                  ? '登录并进入大厅'
                  : '注册并领取 2000 筹码'}
          </button>
        </form>

        <div className="auth-footer-note">
          纯虚拟筹码休闲娱乐，内置 5 位常驻 AI 牌友与实时好友约局
        </div>

        <div className="server-cfg-bar">
          <button
            type="button"
            className="server-cfg-toggle"
            onClick={() => setShowServerCfg((v) => !v)}
          >
            ⚙ 服务器地址{getApiBase() ? `（${getApiBase()}）` : '（默认同源）'}
          </button>
          {showServerCfg && (
            <div className="server-cfg-panel">
              <input
                type="url"
                placeholder="例如 http://172.20.10.14:3100 或 https://your-domain"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                className="text-input"
              />
              <div className="server-cfg-actions">
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setServerUrl('');
                    setCustomServerUrl('');
                    onToast('已恢复默认地址');
                    setShowServerCfg(false);
                  }}
                >
                  恢复默认
                </button>
                <button type="button" className="secondary-cta" onClick={handleSaveServerUrl}>
                  保存地址
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
