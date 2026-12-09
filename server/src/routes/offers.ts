import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseServerConfigured } from '../env.js';

export const offersRouter = Router();

export interface PublicOfferRecord {
  id: string;
  title: string;
  category: 'Shopping' | 'Grocery' | 'Recharge' | 'Bank' | 'Coupon' | 'Gift Card';
  merchant: string;
  couponCode: string | null;
  description: string;
  terms: string;
  sourceUrl: string;
  expiryDate: string | null;
  lastVerifiedDate: string;
  isSponsored: boolean;
}

const OFFICIAL_PORTAL_GUIDES: PublicOfferRecord[] = [
  {
    id: 'guide-amazon-coupons',
    title: 'Amazon India Official Coupons Hub',
    category: 'Coupon',
    merchant: 'Amazon India',
    couponCode: null,
    description: 'Check category & grocery clip-on coupons directly on Amazon.in.',
    terms: 'Eligibility, validity, and minimum spend vary by product and seller on amazon.in.',
    sourceUrl: 'https://www.amazon.in/coupons',
    expiryDate: null,
    lastVerifiedDate: '2026-12-05',
    isSponsored: false,
  },
  {
    id: 'guide-flipkart-offers',
    title: 'Flipkart Bank & Payment Offers Hub',
    category: 'Bank',
    merchant: 'Flipkart',
    couponCode: null,
    description: 'Review active debit/credit card and UPI bank offers directly on Flipkart.',
    terms: 'Subject to participating bank terms, card BIN eligibility, and instant discount caps.',
    sourceUrl: 'https://www.flipkart.com/offers-store',
    expiryDate: null,
    lastVerifiedDate: '2026-12-05',
    isSponsored: false,
  },
  {
    id: 'guide-npci-upi',
    title: 'Official Bharat Connect (BBPS) Billers Directory',
    category: 'Recharge',
    merchant: 'Bharat Connect',
    couponCode: null,
    description: 'Verify authorized bill payment channels for electricity, gas, telecom, and DTH.',
    terms: 'Convenience fees or cashback depend on your bank/UPI app.',
    sourceUrl: 'https://www.bharat-connect.com',
    expiryDate: null,
    lastVerifiedDate: '2026-12-05',
    isSponsored: false,
  },
];

offersRouter.get('/public', async (_req, res) => {
  const todayIso = new Date().toLocaleDateString('en-CA');
  let dbOffers: PublicOfferRecord[] = [];

  if (isSupabaseServerConfigured()) {
    try {
      const client = createClient(env.supabaseUrl, env.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await client
        .from('offers')
        .select('*')
        .eq('is_public', true)
        .order('last_verified_date', { ascending: false });

      if (data) {
        dbOffers = data
          .filter((row) => !row.expiry_date || row.expiry_date >= todayIso)
          .map((row) => ({
            id: row.id,
            title: row.title,
            category: row.category,
            merchant: row.merchant,
            couponCode: row.coupon_code ?? null,
            description: row.description ?? '',
            terms: row.terms ?? '',
            sourceUrl: row.source_url ?? '',
            expiryDate: row.expiry_date ?? null,
            lastVerifiedDate: row.last_verified_date,
            isSponsored: Boolean(row.is_sponsored),
          }));
      }
    } catch {
      // Fallback to official hubs below
    }
  }

  const combined = [...dbOffers, ...OFFICIAL_PORTAL_GUIDES].filter(
    (offer) => !offer.expiryDate || offer.expiryDate >= todayIso,
  );

  res.json({
    asOfDate: todayIso,
    offers: combined,
  });
});
