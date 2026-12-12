import { AmazonCreatorsAdapter } from './amazonCreators.js';
import { ManualProviderAdapter } from './manualQuotes.js';
import type { PriceProviderAdapter, ProviderProductOffer, ProviderStatus } from './types.js';

export const providerAdapters: PriceProviderAdapter[] = [
  new AmazonCreatorsAdapter(),
  new ManualProviderAdapter('Flipkart', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://affiliate.flipkart.com/',
    message:
      'Flipkart direct affiliate registrations are restricted/paused for new accounts; manual quote entry enabled.',
  }),
  new ManualProviderAdapter('Blinkit', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://blinkit.com/',
    message:
      'Hyperlocal dark-store pricing requires authorized partner/commercial feed; enter verified PIN-code quotes manually.',
  }),
  new ManualProviderAdapter('Zepto', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://www.zeptonow.com/',
    message:
      'No open public consumer pricing API; enter verified PIN-code quotes manually.',
  }),
  new ManualProviderAdapter('Swiggy Instamart', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://www.swiggy.com/instamart',
    message:
      'No open public consumer pricing API; enter verified PIN-code quotes manually.',
  }),
  new ManualProviderAdapter('BigBasket', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://www.bigbasket.com/',
    message:
      'Affiliate link networks available, but no open live price feed; enter verified PIN-code quotes manually.',
  }),
  new ManualProviderAdapter('JioMart', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://www.jiomart.com/',
    message:
      'No open public consumer pricing API; enter verified PIN-code quotes manually.',
  }),
  new ManualProviderAdapter('DMart', {
    supportsPinCode: true,
    requiresPartnerApproval: true,
    officialDocsUrl: 'https://www.dmart.in/',
    message:
      'No open public consumer pricing API; enter verified store/DMart Ready quotes manually.',
  }),
  new ManualProviderAdapter('Local shop', {
    supportsPinCode: true,
    requiresPartnerApproval: false,
    officialDocsUrl: null,
    message:
      'Local kirana, mandi & neighbourhood store price entry is active.',
  }),
];

export function getAllProviderStatuses(): ProviderStatus[] {
  return providerAdapters.map((adapter) => adapter.getStatus());
}

export async function searchAuthorizedProviders(
  query: string,
  pinCode?: string,
): Promise<{ statuses: ProviderStatus[]; liveOffers: ProviderProductOffer[] }> {
  const statuses = getAllProviderStatuses();
  const settled = await Promise.all(
    providerAdapters.map((adapter) => adapter.searchProducts(query, pinCode).catch(() => [])),
  );
  return {
    statuses,
    liveOffers: settled.flat(),
  };
}
