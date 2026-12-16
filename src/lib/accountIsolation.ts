import type { AppDataState } from '@/types/domain';
import { createDefaultAppState } from './migrationV1';

export interface ScopeToken {
  readonly scopeId: string;
  readonly epoch: number;
}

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
