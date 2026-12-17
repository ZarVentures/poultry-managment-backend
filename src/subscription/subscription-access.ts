export type SubscriptionAccessStatus =
  | 'trialing'
  | 'active'
  | 'pending'
  | 'past_due'
  | 'cancelled'
  | 'expired'
  | 'halted';

export interface SubscriptionAccessRecord {
  status: SubscriptionAccessStatus | string;
  trialEndsAt?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  gracePeriodDays?: number | null;
}

function asDate(value?: Date | string | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86400000);
}

/**
 * Manual Super Admin shop status always wins.
 * Pending checkout must not lock a shop.
 * Shops with no subscription row keep existing access.
 */
export function shopHasOperationalAccess(input: {
  tenantStatus?: string | null;
  subscription: SubscriptionAccessRecord | null;
  now?: Date;
}): { allowed: boolean; reason: string } {
  const now = input.now || new Date();
  const tenantStatus = String(input.tenantStatus || '').toLowerCase();

  if (tenantStatus === 'suspended') {
    return { allowed: false, reason: 'This shop is suspended by the administrator.' };
  }
  if (tenantStatus === 'blocked') {
    return { allowed: false, reason: 'This shop is blocked by the administrator.' };
  }
  if (tenantStatus === 'deleted' || tenantStatus === 'churned') {
    return { allowed: false, reason: 'This shop is no longer active.' };
  }

  const subscription = input.subscription;
  if (!subscription) {
    return { allowed: true, reason: 'no_subscription' };
  }

  const status = String(subscription.status || '').toLowerCase();
  const graceDays = Number(subscription.gracePeriodDays || 0);
  const trialEnd = asDate(subscription.trialEndsAt);
  const periodEnd = asDate(subscription.currentPeriodEnd);

  if (status === 'pending') {
    return { allowed: true, reason: 'payment_pending' };
  }

  if (status === 'trialing') {
    if (trialEnd && now > addDays(trialEnd, graceDays)) {
      return { allowed: false, reason: 'trial_expired' };
    }
    return { allowed: true, reason: 'trialing' };
  }

  if (status === 'active' || status === 'past_due' || status === 'cancelled') {
    if (periodEnd && now > addDays(periodEnd, graceDays)) {
      return { allowed: false, reason: 'subscription_expired' };
    }
    return { allowed: true, reason: status };
  }

  if (status === 'halted' || status === 'expired') {
    if (periodEnd && now <= addDays(periodEnd, graceDays)) {
      return { allowed: true, reason: 'grace' };
    }
    return { allowed: false, reason: status };
  }

  return { allowed: true, reason: 'unknown_status_allowed' };
}
