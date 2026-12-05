export interface OperatorOfficialInfo {
  operator: 'Jio' | 'Airtel' | 'Vi' | 'BSNL';
  officialName: string;
  officialRechargeUrl: string;
  bbpsInfoUrl: string;
  apiStatusNote: string;
}

export interface ReferenceRechargePlan {
  id: string;
  operator: 'Jio' | 'Airtel' | 'Vi' | 'BSNL';
  price: number;
  validityDays: number;
  dailyData: string;
  totalData: string;
  callingBenefits: string;
  smsBenefits: string;
  officialUrl: string;
  dataSource: 'Curated manual reference';
  isVerifiedLive: false;
  lastVerified: string;
}

export const OPERATOR_DIRECTORY: OperatorOfficialInfo[] = [
  {
    operator: 'Jio',
    officialName: 'Reliance Jio',
    officialRechargeUrl: 'https://www.jio.com/selfcare/plans/mobility/prepaid-plans-home/',
    bbpsInfoUrl: 'https://www.bharat-connect.com',
    apiStatusNote:
      'No free open public Jio tariff API. Always confirm latest circle pricing on jio.com before recharging.',
  },
  {
    operator: 'Airtel',
    officialName: 'Bharti Airtel',
    officialRechargeUrl: 'https://www.airtel.in/recharge-online',
    bbpsInfoUrl: 'https://www.bharat-connect.com',
    apiStatusNote:
      'No free open public Airtel tariff API. Always confirm latest circle pricing on airtel.in before recharging.',
  },
  {
    operator: 'Vi',
    officialName: 'Vodafone Idea (Vi)',
    officialRechargeUrl: 'https://www.myvi.in/prepaid/best-prepaid-plans',
    bbpsInfoUrl: 'https://www.bharat-connect.com',
    apiStatusNote:
      'No free open public Vi tariff API. Always confirm latest circle pricing on myvi.in before recharging.',
  },
  {
    operator: 'BSNL',
    officialName: 'BSNL Mobile',
    officialRechargeUrl: 'https://portal2.bsnl.in/myportal/tariffs.do?PREPAID',
    bbpsInfoUrl: 'https://www.bharat-connect.com',
    apiStatusNote:
      'Circle-specific prepaid tariffs vary by state. Verify on BSNL official tariff portal before recharging.',
  },
];

// Clearly labeled manually maintained reference catalog (never presented as live API data)
export const CURATED_REFERENCE_PLANS: ReferenceRechargePlan[] = [
  {
    id: 'ref-jio-299',
    operator: 'Jio',
    price: 299,
    validityDays: 28,
    dailyData: '1.5 GB/day',
    totalData: '42 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://www.jio.com/selfcare/plans/mobility/prepaid-plans-home/',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
  {
    id: 'ref-jio-899',
    operator: 'Jio',
    price: 899,
    validityDays: 90,
    dailyData: '2 GB/day + 20 GB extra',
    totalData: '200 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://www.jio.com/selfcare/plans/mobility/prepaid-plans-home/',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
  {
    id: 'ref-airtel-349',
    operator: 'Airtel',
    price: 349,
    validityDays: 28,
    dailyData: '1.5 GB/day',
    totalData: '42 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://www.airtel.in/recharge-online',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
  {
    id: 'ref-airtel-859',
    operator: 'Airtel',
    price: 859,
    validityDays: 84,
    dailyData: '1.5 GB/day',
    totalData: '126 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://www.airtel.in/recharge-online',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
  {
    id: 'ref-vi-349',
    operator: 'Vi',
    price: 349,
    validityDays: 28,
    dailyData: '1.5 GB/day',
    totalData: '42 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://www.myvi.in/prepaid/best-prepaid-plans',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
  {
    id: 'ref-bsnl-199',
    operator: 'BSNL',
    price: 199,
    validityDays: 30,
    dailyData: '2 GB/day',
    totalData: '60 GB',
    callingBenefits: 'Unlimited Voice',
    smsBenefits: '100 SMS/day',
    officialUrl: 'https://portal2.bsnl.in/myportal/tariffs.do?PREPAID',
    dataSource: 'Curated manual reference',
    isVerifiedLive: false,
    lastVerified: '2026-12-01',
  },
];
