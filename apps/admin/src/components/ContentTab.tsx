import React, { useCallback, useEffect, useState } from 'react';
import { SkinItem } from '@zhajinhua/game-core';
import { AdminAnnouncementRow, adminApi } from '../services/adminApi';

export const ContentTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [announcements, setAnnouncements] = useState<AdminAnnouncementRow[]>([]);
  const [skins, setSkins] = useState<SkinItem[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const load = useCallback(async () => {
    try {
      const [annRes, skinRes] = await Promise.all([
        adminApi.getAnnouncements(),
        adminApi.getSkins(),
      ]);
      setAnnouncements(annRes.announcements);
      setSkins(skinRes.skins);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载运营内容失败');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    try {
      await adminApi.createAnnouncement({
        title: title.trim(),
        content: content.trim(),
        active: true,
      });
      setTitle('');
      setContent('');
      onToast('公告已发布');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发布失败');
    }
  };

  const toggleAnn = async (a: AdminAnnouncementRow) => {
    try {
      await adminApi.updateAnnouncement(a.id, { active: a.active === 0 });
      onToast(a.active === 0 ? '公告已启用' : '公告已下线');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '操作失败');
    }
  };

  const deleteAnn = async (id: string) => {
    try {
      await adminApi.deleteAnnouncement(id);
      onToast('公告已删除');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const toggleSkin = async (s: SkinItem) => {
    try {
      await adminApi.updateSkin(s.id, { enabled: !s.enabled });
      onToast(`皮肤「${s.name}」已${s.enabled ? '下架' : '上架'}`);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '操作失败');
    }
  };

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>公告与皮肤目录管理</h2>
          <p>管理大厅实时公告，以及预留的 6 槽位皮肤商品目录</p>
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <h3>发布大厅公告</h3>
          <form onSubmit={handleCreateAnn} className="stack-form">
            <label className="field">
              <span>公告标题</span>
              <input
                type="text"
                required
                maxLength={60}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input"
                placeholder="例如：周末双倍签到福利"
              />
            </label>
            <label className="field">
              <span>公告内容</span>
              <textarea
                required
                maxLength={500}
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="input"
                placeholder="输入公告正文…"
              />
            </label>
            <button type="submit" className="btn btn-primary">
              立即发布
            </button>
          </form>

          <div className="ann-list">
            {announcements.map((a) => (
              <div key={a.id} className="ann-item">
                <div className="room-top">
                  <strong>{a.title}</strong>
                  <span className={`pill ${a.active ? 'emerald' : 'slate'}`}>
                    {a.active ? '展示中' : '已下线'}
                  </span>
                </div>
                <p className="muted">{a.content}</p>
                <div className="row-actions">
                  <button type="button" className="btn-xs" onClick={() => toggleAnn(a)}>
                    {a.active ? '下线' : '上线'}
                  </button>
                  <button
                    type="button"
                    className="btn-xs danger"
                    onClick={() => deleteAnn(a.id)}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel">
          <h3>皮肤配置目录（扩展预留）</h3>
          <p className="muted">可在「用户管理」中向测试玩家直接赠送皮肤，玩家在客户端即可切换实时生效。</p>
          <div className="ann-list">
            {skins.map((s) => (
              <div key={s.id} className="ann-item">
                <div className="room-top">
                  <div>
                    <strong>{s.name}</strong>{' '}
                    <span className="pill sky">{s.slot}</span>
                  </div>
                  <button
                    type="button"
                    className={`btn-xs ${s.enabled ? '' : 'danger'}`}
                    onClick={() => toggleSkin(s)}
                  >
                    {s.enabled ? '已上架' : '已下架'}
                  </button>
                </div>
                <div className="cell-sub">
                  {s.description} · 定价 {s.priceAmount} {s.priceCurrency}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
