import React from 'react';

interface AvatarConfig {
  bg: string;
  shirt: string;
  skin: string;
  hair: string;
  accessory: 'none' | 'glasses' | 'shades' | 'headband' | 'earrings' | 'cap' | 'crown';
}

const AVATAR_PRESETS: Record<string, AvatarConfig> = {
  ai_zhou: { bg: '#1e293b', shirt: '#334155', skin: '#f1c29b', hair: '#64748b', accessory: 'glasses' },
  ai_huo: { bg: '#431407', shirt: '#ea580c', skin: '#eab68c', hair: '#1c1917', accessory: 'headband' },
  ai_fox: { bg: '#4a044e', shirt: '#be185d', skin: '#f8d5bd', hair: '#3b0764', accessory: 'earrings' },
  ai_lin: { bg: '#0c4a6e', shirt: '#0369a1', skin: '#f3cfb3', hair: '#1e293b', accessory: 'shades' },
  ai_qi: { bg: '#2e1065', shirt: '#7e22ce', skin: '#f5cba7', hair: '#27272a', accessory: 'cap' },
  human_default: { bg: '#064e3b', shirt: '#059669', skin: '#f3cfb3', hair: '#1e293b', accessory: 'none' },
  admin: { bg: '#312e81', shirt: '#4f46e5', skin: '#f3cfb3', hair: '#0f172a', accessory: 'crown' },
};

export const PlayerAvatar: React.FC<{ avatarKey: string; className?: string }> = ({
  avatarKey,
  className = 'avatar-svg',
}) => {
  const cfg = AVATAR_PRESETS[avatarKey] ?? AVATAR_PRESETS.human_default;
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" fill={cfg.bg} />
      <path d="M7 40 C7 30 13 27 20 27 C27 27 33 30 33 40 Z" fill={cfg.shirt} />
      <circle cx="20" cy="18" r="9" fill={cfg.skin} />
      <path d="M11 16 C11 9 29 9 29 16 C26 12 14 12 11 16 Z" fill={cfg.hair} />
      <circle cx="16.5" cy="18.5" r="1.1" fill="#0f172a" />
      <circle cx="23.5" cy="18.5" r="1.1" fill="#0f172a" />
      <path
        d="M17 22.5 Q20 24.8 23 22.5"
        stroke="#7c2d12"
        strokeWidth="1.2"
        fill="none"
        strokeLinecap="round"
      />
      {cfg.accessory === 'glasses' && (
        <>
          <rect x="12" y="16" width="7" height="5" rx="1.5" fill="none" stroke="#1e293b" strokeWidth="1.4" />
          <rect x="21" y="16" width="7" height="5" rx="1.5" fill="none" stroke="#1e293b" strokeWidth="1.4" />
          <line x1="19" y1="18.5" x2="21" y2="18.5" stroke="#1e293b" strokeWidth="1.4" />
        </>
      )}
      {cfg.accessory === 'shades' && (
        <>
          <rect x="11" y="16" width="8" height="5" rx="1.5" fill="#0f172a" />
          <rect x="21" y="16" width="8" height="5" rx="1.5" fill="#0f172a" />
          <line x1="19" y1="18" x2="21" y2="18" stroke="#0f172a" strokeWidth="1.5" />
        </>
      )}
      {cfg.accessory === 'headband' && (
        <path d="M11 14 Q20 11 29 14" stroke="#ef4444" strokeWidth="2.5" fill="none" />
      )}
      {cfg.accessory === 'earrings' && (
        <>
          <circle cx="10.5" cy="21" r="1.5" fill="#f5c85b" />
          <circle cx="29.5" cy="21" r="1.5" fill="#f5c85b" />
        </>
      )}
      {cfg.accessory === 'cap' && (
        <>
          <path d="M10 14 Q20 6 30 14 Z" fill="#0ea5e9" />
          <rect x="9" y="13" width="22" height="2.4" rx="1" fill="#0284c7" />
        </>
      )}
      {cfg.accessory === 'crown' && (
        <path d="M13 12 L15 7 L20 10 L25 7 L27 12 Z" fill="#f5c85b" />
      )}
    </svg>
  );
};
