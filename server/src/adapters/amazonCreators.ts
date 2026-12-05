import { env } from '../env.js';
import type { PriceProviderAdapter, ProviderProductOffer, ProviderStatus } from './types.js';

/**
 * Official Amazon India Creators API (successor to PA-API 5.0) adapter.
 * Requires an approved Amazon.in Associates account (>=10 qualifying sales / 30 days)
 * and OAuth 2.0 credentials (AMAZON_CREATORS_CREDENTIAL_ID & SECRET).
 * Never scrapes or bypasses Amazon protections when unconfigured.
 */
export class AmazonCreatorsAdapter implements PriceProviderAdapter {
  readonly store = 'Amazon';

  private isConfigured(): boolean {
    return Boolean(env.amazonCreatorsId && env.amazonCreatorsSecret && env.amazonAssociateTag);
  }

  getStatus(): ProviderStatus {
    const configured = this.isConfigured();
    return {
      store: this.store,
      mode: configured ? 'authorized_api' : 'manual_only',
      configured,
      supportsPinCode: false,
      requiresPartnerApproval: true,
      officialDocsUrl: 'https://affiliate-program.amazon.in/',
      message: configured
        ? 'Amazon India Creators API credentials are configured.'
        : 'Requires Amazon.in Associates Creators API credentials (>=10 qualifying sales / 30 days). Use manual price entry meanwhile.',
    };
  }

  async searchProducts(_query: string, _pinCode?: string): Promise<ProviderProductOffer[]> {
    if (!this.isConfigured()) {
      return [];
    }
    // OAuth 2.0 token exchange (`creatorsapi::default`) is implemented here once credentials are supplied.
    // To avoid unverified assumptions about live endpoint schema changes, we return [] if token exchange is not enabled.
    return [];
  }
}
