import React, { useEffect, useState } from 'react';
import { User } from 'lucide-react';

export function isSafeAvatarUrl(raw?: string | null): raw is string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface UserAvatarProps {
  /** Unique account identifier ('guest' or Supabase user.id) to prevent stale image flashes across account switches. */
  accountKey: string;
  isGuest: boolean;
  displayName: string;
  avatarUrl?: string | null;
  sizeClass?: string;
  iconClass?: string;
  textClass?: string;
}

/**
 * Circular profile avatar for header and profile menu.
 * - Signed-in users with a valid HTTPS avatar URL see their real profile photo (referrerPolicy="no-referrer").
 * - Missing or failed images cleanly fall back to account initials.
 * - Guest Mode always renders a generic User icon (never a stale account photo or initial).
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  accountKey,
  isGuest,
  displayName,
  avatarUrl,
  sizeClass = 'h-8 w-8',
  iconClass = 'h-4 w-4',
  textClass = 'text-xs',
}) => {
  const safeUrl = !isGuest && isSafeAvatarUrl(avatarUrl) ? avatarUrl.trim() : null;
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const imageKey = safeUrl ? `${accountKey}:${safeUrl}` : null;

  useEffect(() => {
    setFailedKey(null);
  }, [accountKey, safeUrl]);

  if (isGuest) {
    return (
      <span
        aria-hidden="true"
        className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)] ring-1 ring-[var(--pb-border)]`}
      >
        <User className={iconClass} />
      </span>
    );
  }

  if (safeUrl && imageKey && failedKey !== imageKey) {
    return (
      <img
        key={imageKey}
        src={safeUrl}
        alt={`${displayName || 'User'} profile photo`}
        referrerPolicy="no-referrer"
        onError={() => setFailedKey(imageKey)}
        className={`${sizeClass} shrink-0 rounded-full object-cover ring-1 ring-[var(--pb-border)]`}
      />
    );
  }

  const initial = (displayName || 'P').trim().charAt(0).toUpperCase() || 'P';
  return (
    <span
      aria-hidden="true"
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full bg-[var(--pb-primary)] ${textClass} font-extrabold text-[var(--pb-on-primary)]`}
    >
      {initial}
    </span>
  );
};
