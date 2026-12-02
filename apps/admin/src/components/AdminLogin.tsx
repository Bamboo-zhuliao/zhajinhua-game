import React, { useState } from 'react';
import { AdminUserProfile, adminApi } from '../services/adminApi';

interface AdminLoginProps {
  onSuccess: (token: string, user: AdminUserProfile) => void;
  onToast: (msg: string) => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({ onSuccess, onToast }) => {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    try {
      const res = await adminApi.login(username.trim(), password);
      if (res.user.role !== 'admin') {
        onToast('该账号不是管理员，无权登录运营后台');
        return;
      }
      onSuccess(res.token, res.user);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '登录失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-badge">金</div>
          <div>
            <h1>黄金三张 · 运营管理后台</h1>
            <p>实时牌桌监控 · 筹码账本审计 · 场次与 AI 热配置</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="stack-form">
          <label className="field">
            <span>管理员账号</span>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="input"
            />
          </label>
          <label className="field">
            <span>管理员密码</span>
            <input
              type="password"
              required
              placeholder="默认开发密码: admin123456"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input"
            />
          </label>
          <button type="submit" disabled={loading} className="btn btn-primary">
            {loading ? '验证中…' : '登录后台'}
          </button>
        </form>

        <div className="login-hint">
          本地开发默认管理员：<code>admin</code> / <code>admin123456</code>（可通过环境变量覆盖）
        </div>
      </div>
    </div>
  );
};
