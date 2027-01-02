import type { AppDataState } from '@/types/domain';
import { createDefaultAppState } from './migrationV1';

export interface ScopeToken {
  readonly scopeId: string;
  readonly epoch: number;
}

export interface SessionScopeState {
  readonly scopeId: string;
  readonly generation: number;
  readonly signingOut: boolean;
}

/**
 * Coordinates the active authenticated/guest scope and a monotonically increasing
 * generation across AuthContext, DataContext, Realtime/polling, and storage writes.
 * Synchronously blocks stale in-flight cache/outbox writes during sign-out or
 * account switching, and supports safe rollback if async sign-out fails.
 */
export class SessionGenerationController {
  private activeScopeId = 'guest';
  private generation = 0;
  private signingOut = false;
  private listeners = new Set<() => void>();

  get state(): SessionScopeState {
    return {
      scopeId: this.activeScopeId,
      generation: this.generation,
      signingOut: this.signingOut,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  setScope(nextScopeId: string): SessionScopeState {
    const normalized = nextScopeId || 'guest';
    if (normalized !== this.activeScopeId || this.signingOut) {
      this.activeScopeId = normalized;
      this.generation += 1;
      this.signingOut = false;
      this.emit();
    }
    return this.state;
  }

  beginSignOut(outgoingUserId: string | null): SessionScopeState {
    this.generation += 1;
    this.signingOut = true;
    if (outgoingUserId && outgoingUserId !== 'guest') {
      this.activeScopeId = outgoingUserId;
    }
    this.emit();
    return this.state;
  }

  cancelSignOut(restoredUserId: string | null): SessionScopeState {
    this.generation += 1;
    this.signingOut = false;
    this.activeScopeId = restoredUserId || 'guest';
    this.emit();
    return this.state;
  }

  completeSignOut(): SessionScopeState {
    this.generation += 1;
    this.signingOut = false;
    this.activeScopeId = 'guest';
    this.emit();
    return this.state;
  }

  capture(): SessionScopeState {
    return this.state;
  }

  canWriteCacheForUser(userId: string, token?: SessionScopeState): boolean {
    if (!userId || userId === 'guest') return false;
    if (this.signingOut) return false;
    if (token) {
      return (
        !token.signingOut &&
        token.scopeId === userId &&
        this.activeScopeId === userId &&
        token.generation === this.generation
      );
    }
    return this.activeScopeId === userId;
  }

  canWritePrefsForScope(scopeId: string, token?: SessionScopeState): boolean {
    if (!scopeId) return false;
    if (scopeId === 'guest') return true;
    return this.canWriteCacheForUser(scopeId, token);
  }
}

export const activeSessionGuard = new SessionGenerationController();

/**
 * Tracks the currently active profile scope ('guest' or Supabase user.id) and
 * a monotonically increasing epoch so any late async response started before
 * logout or account switch is strictly ignored.
 */
export class RequestScopeGuard {
  private activeScopeId: string;
  private epoch: number;

  constructor(initialScopeId: string) {
    this.activeScopeId = initialScopeId;
    this.epoch = 0;
  }

  get scopeId(): string {
    return this.activeScopeId;
  }

  get currentEpoch(): number {
    return this.epoch;
  }

  reset(nextScopeId: string): ScopeToken {
    if (nextScopeId !== this.activeScopeId) {
      this.activeScopeId = nextScopeId;
      this.epoch += 1;
    }
    return { scopeId: this.activeScopeId, epoch: this.epoch };
  }

  invalidate(): ScopeToken {
    this.epoch += 1;
    return { scopeId: this.activeScopeId, epoch: this.epoch };
  }

  capture(): ScopeToken {
    return { scopeId: this.activeScopeId, epoch: this.epoch };
  }

  isCurrent(token: ScopeToken): boolean {
    return token.scopeId === this.activeScopeId && token.epoch === this.epoch;
  }
}

/**
 * Creates a clean blank state for a signed-in user when no verified
 * same-account snapshot is available (e.g., initial cloud load failed or
 * immediately after switching accounts / logging out).
 */
export function createBlankAccountState(params: {
  userId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}): AppDataState {
  const base = createDefaultAppState();
  const displayName = params.name.trim() || 'PaisaBachao User';
  return {
    ...base,
    profile: {
      ...base.profile,
      id: params.userId,
      email: params.email,
      name: displayName,
      avatarUrl: params.avatarUrl,
      monthlyBudget: 0,
      monthlyBudgets: {},
    },
    localFamilyLabels: [displayName || 'Me'],
  };
}

/**
 * Verifies a cached AppDataState strictly belongs to the given signed-in user.
 */
export function isCacheOwnedByUser(
  cached: AppDataState | null | undefined,
  userId: string,
): cached is AppDataState {
  if (!cached || !userId || userId === 'guest') return false;
  return cached.profile?.id === userId;
}

/**
 * Resolves the fallback state after a cloud load failure.
 * Strictly reuses currentState ONLY when it is verified to belong to the exact
 * same signed-in userId; otherwise returns a blank account state so Guest or
 * previous-account expenses can never leak.
 */
export function buildCloudLoadFallbackState(params: {
  currentState: AppDataState;
  isVerifiedSameAccount: boolean;
  userId: string;
  email: string;
  fallbackName: string;
  fallbackAvatar: string | null;
}): AppDataState {
  const {
    currentState,
    isVerifiedSameAccount,
    userId,
    email,
    fallbackName,
    fallbackAvatar,
  } = params;

  if (isVerifiedSameAccount && currentState.profile?.id === userId && userId !== 'guest') {
    return {
      ...currentState,
      profile: {
        ...currentState.profile,
        id: userId,
        email: email || currentState.profile.email,
        name: fallbackName,
        avatarUrl: fallbackAvatar,
      },
    };
  }

  return createBlankAccountState({
    userId,
    email,
    name: fallbackName,
    avatarUrl: fallbackAvatar,
  });
}
