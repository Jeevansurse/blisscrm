import React, { useState } from 'react';

interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  bgColor?: string;
  className?: string;
}

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-[11px]',
  md: 'w-10 h-10 text-xs',
  lg: 'w-12 h-12 text-sm',
};

export function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  avatarUrl,
  size = 'sm',
  bgColor,
  className = '',
}) => {
  const [imgError, setImgError] = useState(false);
  const szClass = SIZE_CLASSES[size];

  if (avatarUrl && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        onError={() => setImgError(true)}
        className={`${szClass} rounded-full object-cover border border-zinc-200 bg-zinc-100 shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      className={`${szClass} rounded-full inline-flex items-center justify-center font-bold text-white shrink-0 ${
        bgColor ? '' : 'bg-amber-800'
      } ${className}`}
      style={bgColor ? { backgroundColor: bgColor } : undefined}
      aria-label={name}
    >
      {getInitials(name)}
    </span>
  );
};
