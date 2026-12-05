export type ProviderMode = 'authorized_api' | 'affiliate_link_only' | 'manual_only';

export interface ProviderStatus {
  store: string;
  mode: ProviderMode;
  configured: boolean;
  supportsPinCode: boolean;
  requiresPartnerApproval: boolean;
  officialDocsUrl: string | null;
  message: string;
}

export interface ProviderProductOffer {
  store: string;
  title: string;
  price: number;
  packLabel: string;
  pricePerUnitLabel: string;
  deliveryFee: number;
  platformFee: number;
  minOrderAmount: number;
  discountAmount: number;
  inStock: boolean;
  pinCode: string | null;
  productUrl: string | null;
  dataSource: string;
  isVerifiedLive: boolean;
  lastUpdated: string;
}

export interface PriceProviderAdapter {
  readonly store: string;
  getStatus(): ProviderStatus;
  searchProducts(query: string, pinCode?: string): Promise<ProviderProductOffer[]>;
}
