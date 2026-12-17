import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shopHasOperationalAccess } from './subscription-access'

const now = new Date('2026-06-01T00:00:00Z')

test('admin suspend and block always win', () => {
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'suspended',
    subscription: { status: 'active', currentPeriodEnd: '2026-12-01' },
    now,
  }).allowed, false)
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'blocked',
    subscription: { status: 'trialing', trialEndsAt: '2026-12-01' },
    now,
  }).allowed, false)
})

test('shops without a subscription keep access', () => {
  assert.equal(shopHasOperationalAccess({ tenantStatus: 'active', subscription: null, now }).allowed, true)
})

test('pending checkout does not lock the shop', () => {
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'active',
    subscription: { status: 'pending' },
    now,
  }).allowed, true)
})

test('trial and grace allow access until they lapse', () => {
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'active',
    subscription: { status: 'trialing', trialEndsAt: '2026-06-10', gracePeriodDays: 0 },
    now,
  }).allowed, true)
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'active',
    subscription: { status: 'trialing', trialEndsAt: '2026-05-01', gracePeriodDays: 7 },
    now,
  }).allowed, false)
})

test('expired period after grace is denied', () => {
  assert.equal(shopHasOperationalAccess({
    tenantStatus: 'active',
    subscription: { status: 'active', currentPeriodEnd: '2026-04-01', gracePeriodDays: 7 },
    now,
  }).allowed, false)
})
