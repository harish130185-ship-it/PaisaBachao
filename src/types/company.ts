import type { BrandConfig, BrandingMode } from '@/config/branding';
import type { BrandThemeId } from '@/config/themes';
import type { LanguageCode } from '@/types/domain';

export type CompanyStatus = 'draft' | 'active' | 'suspended' | 'archived';

export type CompanyMemberRole = 'company_admin' | 'employee';

export type CompanyMemberStatus = 'invited' | 'active' | 'suspended' | 'left';

export type PlatformAdminRole = 'super_admin' | 'platform_admin';

export type SubscriptionPlan = 'trial' | 'basic' | 'professional' | 'enterprise';

export type BillingCycle = 'monthly' | 'yearly';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'expired' | 'canceled';

export type CompanyInvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export const COMPANY_FEATURE_KEYS = [
  'voice_entry',
  'advanced_reports',
  'custom_branding',
  'company_notices',
  'company_offers',
  'employee_benefits',
  'saving_challenges',
  'custom_domain',
  'advertisement_free',
  'corporate_dashboard',
] as const;

export type KnownCompanyFeatureKey = (typeof COMPANY_FEATURE_KEYS)[number];
/** Open union so future feature flags require no schema or breaking type changes. */
export type CompanyFeatureKey = KnownCompanyFeatureKey | (string & {});

export interface CompanyRecord {
  id: string;
  companyCode: string;
  companyName: string;
  displayName: string;
  legalName: string | null;
  industry: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  timezone: string;
  defaultLanguage: LanguageCode;
  status: CompanyStatus;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyBrandingRecord {
  companyId: string;
  appName: string;
  displayName: string;
  logoUrl: string | null;
  appIconUrl: string | null;
  tagline: string | null;
  welcomeMessage: string | null;
  themeId: BrandThemeId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  brandingMode: BrandingMode;
  showPoweredBy: boolean;
  supportEmail: string | null;
  supportPhone: string | null;
  updatedAt: string;
}

export interface CompanyMemberRecord {
  id: string;
  companyId: string;
  userId: string;
  employeeCode: string | null;
  role: CompanyMemberRole;
  status: CompanyMemberStatus;
  joinedAt: string | null;
  leftAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanySubscriptionRecord {
  id: string;
  companyId: string;
  plan: SubscriptionPlan;
  billingCycle: BillingCycle;
  employeeLimit: number;
  startDate: string;
  expiryDate: string | null;
  trialEndDate: string | null;
  subscriptionStatus: SubscriptionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyFeatureRecord {
  id: string;
  companyId: string;
  featureKey: CompanyFeatureKey;
  isEnabled: boolean;
  config: Record<string, unknown>;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Safe client-facing projection: never includes invitation_token_hash or raw tokens. */
export interface CompanyInvitationSummary {
  id: string;
  companyId: string;
  invitedEmail: string;
  invitedRole: CompanyMemberRole;
  employeeCode: string | null;
  expiresAt: string;
  status: CompanyInvitationStatus;
  invitedBy: string | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CompanyAuditEntityType =
  | 'company'
  | 'company_branding'
  | 'company_members'
  | 'company_subscriptions'
  | 'company_features'
  | 'company_invitations'
  | 'platform_admins';

export interface CompanyAuditLogRecord {
  id: string;
  companyId: string | null;
  actorUserId: string | null;
  actorRole: 'platform_admin' | 'company_admin' | 'employee' | 'system' | 'service_role';
  action: string;
  entityType: CompanyAuditEntityType;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ActiveCompanyMembershipSummary {
  companyId: string;
  companyCode: string;
  displayName: string;
  role: CompanyMemberRole;
  status: CompanyMemberStatus;
  joinedAt: string | null;
  subscriptionActive: boolean;
  enabledFeatures: CompanyFeatureKey[];
}

export interface VerifiedCompanyBrandingRpcPayload {
  companyId: string;
  companyCode: string;
  companyName: string;
  displayName: string;
  appName: string;
  logoUrl: string | null;
  appIconUrl: string | null;
  tagline: string | null;
  welcomeMessage: string | null;
  themeId: BrandThemeId;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  brandingMode: BrandingMode;
  showPoweredBy: boolean;
  supportEmail: string | null;
  supportPhone: string | null;
  websiteUrl: string | null;
  defaultLanguage: LanguageCode;
  companyStatus: CompanyStatus;
  subscriptionActive: boolean;
  customBrandingEnabled: boolean;
}

export interface CreateInvitationResult {
  invitationId: string;
  /** Returned ONCE to authorized issuer for delivery; never stored in DB. */
  token: string;
  invitedRole: CompanyMemberRole;
  expiresAt: string;
}

export interface CompanySelfService {
  getMyMemberships: () => Promise<ActiveCompanyMembershipSummary[]>;
  getMyActiveBranding: (companyId?: string | null) => Promise<BrandConfig | null>;
  acceptInvitation: (rawToken: string) => Promise<{
    companyId: string;
    role: CompanyMemberRole;
    status: 'active';
  }>;
  leaveCompany: (companyId: string) => Promise<{ status: 'left' | 'not_a_member' }>;
}

export interface CompanyAdminService {
  getCompany: (companyId: string) => Promise<CompanyRecord | null>;
  updateCompanyBranding: (
    companyId: string,
    patch: Partial<Omit<CompanyBrandingRecord, 'companyId' | 'updatedAt'>>,
  ) => Promise<CompanyBrandingRecord>;
  listMembers: (companyId: string) => Promise<CompanyMemberRecord[]>;
  updateEmployeeStatus: (
    memberId: string,
    status: Extract<CompanyMemberStatus, 'active' | 'suspended' | 'left'>,
  ) => Promise<CompanyMemberRecord>;
  createInvitation: (params: {
    companyId: string;
    invitedEmail: string;
    employeeCode?: string | null;
    expiresInHours?: number;
  }) => Promise<CreateInvitationResult>;
  listInvitations: (companyId: string) => Promise<CompanyInvitationSummary[]>;
  revokeInvitation: (invitationId: string) => Promise<{ invitationId: string; status: 'revoked' }>;
  listAuditLogs: (companyId: string) => Promise<CompanyAuditLogRecord[]>;
}
