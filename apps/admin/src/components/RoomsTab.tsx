import React, { useCallback, useEffect, useState } from 'react';
import { AdminLiveRoom, adminApi } from '../services/adminApi';

export const RoomsTab: React.FC<{ onToast: (m: string) => void }> = ({ onToast }) => {
  const [rooms, setRooms] = useState<AdminLiveRoom[]>([]);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getRooms();
      setRooms(res.rooms);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载房间失败');
    }
  }, [onToast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(load, 4000);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  const handleCloseRoom = async (roomId: string) => {
    try {
      await adminApi.closeRoom(roomId);
      onToast(`已强制解散房间 ${roomId}`);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '解散失败');
    }
  };

  return (
    <div className="tab-section">
      <div className="section-head">
        <div>
          <h2>实时牌桌监控</h2>
          <p>查看当前内存中的所有活跃匹配场与好友房，可强制解散卡死牌桌</p>
        </div>
        <div className="toolbar">
          <label className="check-label">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            <span>4秒自动刷新</span>
          </label>
          <button type="button" className="btn btn-secondary" onClick={load}>
            立即刷新
          </button>
        </div>
      </div>

      {rooms.length === 0 ? (
        <div className="empty-box">当前暂无活跃牌桌</div>
      ) : (
        <div className="cards-grid">
          {rooms.map((r) => (
            <div key={r.roomId} className="panel room-card">
              <div className="room-top">
                <div>
                  <div className="cell-main">
                    {r.mode === 'friend' ? `好友房 #${r.roomCode}` : `匹配场 (${r.tierId})`}
                  </div>
                  <div className="cell-sub">{r.roomId}</div>
                </div>
                <span className={`pill ${r.phase === 'playing' ? 'amber' : 'emerald'}`}>
                  {r.phase === 'playing' ? `第 ${r.handId} 局进行中` : r.phase}
                </span>
              </div>

              <div className="room-stats">
                <span>底注: {r.ante}</span>
                <span>座位: {r.seatCount}</span>
                <span>真人: {r.humanCount}</span>
                <span>在线Socket: {r.connectedSockets}</span>
              </div>

              <div className="room-players">
                {r.players.map((p) => (
                  <span key={p.id} className={`pill ${p.isAI ? 'sky' : 'emerald'}`}>
                    [{p.seatIndex + 1}] {p.name}
                  </span>
                ))}
              </div>

              <button
                type="button"
                className="btn btn-danger"
                onClick={() => handleCloseRoom(r.roomId)}
              >
                强制解散该房间
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
