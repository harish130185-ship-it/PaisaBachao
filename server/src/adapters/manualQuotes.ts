import type { PriceProviderAdapter, ProviderProductOffer, ProviderStatus } from './types.js';

export class ManualProviderAdapter implements PriceProviderAdapter {
  constructor(
    public readonly store: string,
    private readonly options: {
      supportsPinCode: boolean;
      requiresPartnerApproval: boolean;
      officialDocsUrl: string | null;
      message: string;
      mode?: 'manual_only' | 'affiliate_link_only';
    },
  ) {}

  getStatus(): ProviderStatus {
    return {
      store: this.store,
      mode: this.options.mode ?? 'manual_only',
      configured: this.store === 'Local shop',
      supportsPinCode: this.options.supportsPinCode,
      requiresPartnerApproval: this.options.requiresPartnerApproval,
      officialDocsUrl: this.options.officialDocsUrl,
      message: this.options.message,
    };
  }

  async searchProducts(_query: string, _pinCode?: string): Promise<ProviderProductOffer[]> {
    return [];
  }
}
