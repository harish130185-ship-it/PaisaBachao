import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useBranding } from '@/context/BrandingContext';
import { loadAppLockConfig, verifyAppPin, type AppLockConfig } from '@/lib/appLock';

export const AppLockGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { brand } = useBranding();
  const [config, setConfig] = useState<AppLockConfig | null>(() => loadAppLockConfig());
  const [locked, setLocked] = useState<boolean>(() => Boolean(loadAppLockConfig()));
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [hiddenAt, setHiddenAt] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = loadAppLockConfig();
      setConfig(next);
      if (!next) setLocked(false);
    };
    window.addEventListener('paisabachao-applock-updated', sync);

    const onVis = () => {
      const current = loadAppLockConfig();
      if (!current?.enabled) return;
      if (document.visibilityState === 'hidden') {
        setHiddenAt(Date.now());
      } else if (document.visibilityState === 'visible' && hiddenAt !== null) {
        const elapsedMs = Date.now() - hiddenAt;
        if (elapsedMs >= current.autoLockMinutes * 60_000) {
          setLocked(true);
          setPin('');
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('paisabachao-applock-updated', sync);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [hiddenAt]);

  if (!locked || !config) return <>{children}</>;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const ok = await verifyAppPin(pin.trim(), config);
    if (ok) {
      setLocked(false);
      setPin('');
    } else {
      setError('Incorrect PIN. Please try again.');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[var(--pb-bg)] p-4">
      <form onSubmit={(e) => void handleUnlock(e)} className="pb-card w-full max-w-sm p-6 space-y-4 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]">
          <Lock className="h-7 w-7" />
        </div>
        <div>
          <h1 className="text-xl font-extrabold">{brand.appName} Locked</h1>
          <p className="mt-1 text-xs text-[var(--pb-text-secondary)]">
            Enter your 4–6 digit PIN to continue.
          </p>
        </div>
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="••••"
          aria-label="App PIN"
          className="pb-input text-center text-2xl font-extrabold tracking-[0.4em]"
        />
        {error ? <p className="text-xs font-bold text-[#C2413B]">{error}</p> : null}
        <button type="submit" disabled={pin.length < 4} className="pb-btn-primary w-full">
          Unlock
        </button>
      </form>
    </div>
  );
};
