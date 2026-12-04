export type TierKey = 'vip' | 'premium' | 'enclosure' | 'standard' | 'general' | 'ga'

export const TIERS: Record<TierKey, { label: string; color: string }> = {
  vip: { label: 'Platinum', color: 'var(--tier-vip)' },
  premium: { label: 'Premium', color: 'var(--tier-premium)' },
  enclosure: { label: 'Enclosure', color: 'var(--tier-enclosure)' },
  standard: { label: 'Standard', color: 'var(--tier-standard)' },
  general: { label: 'General', color: 'var(--tier-general)' },
  ga: { label: 'Standing', color: 'var(--tier-ga)' },
}

export const TIER_ORDER: TierKey[] = ['vip', 'premium', 'enclosure', 'standard', 'general', 'ga']
