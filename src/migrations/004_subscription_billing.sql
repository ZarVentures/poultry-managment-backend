-- Canonical shared billing schema. Same file as Super Admin backend/migrations/004_subscription_billing.sql.
-- Apply with: node apply-subscription-billing-migration.js  (do not run against production without review)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan VARCHAR(50);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS plan_id UUID;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS current_period_ends_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS billing_period VARCHAR(20);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(50) NOT NULL UNIQUE,
  description TEXT,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  yearly_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
  billing_interval INT NOT NULL DEFAULT 1,
  trial_days INT NOT NULL DEFAULT 0,
  grace_period_days INT NOT NULL DEFAULT 0,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  razorpay_plan_id VARCHAR(80),
  razorpay_yearly_plan_id VARCHAR(80),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  is_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscription_plans_billing_cycle_chk
    CHECK (billing_cycle IN ('monthly', 'yearly', 'one_time')),
  CONSTRAINT subscription_plans_interval_chk CHECK (billing_interval >= 1)
);

CREATE INDEX IF NOT EXISTS subscription_plans_published_idx
  ON subscription_plans (is_published, is_active, display_order)
  WHERE is_archived = FALSE;

CREATE TABLE IF NOT EXISTS shop_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  razorpay_subscription_id VARCHAR(80),
  razorpay_customer_id VARCHAR(80),
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'monthly',
  start_date TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  next_billing_date TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT shop_subscriptions_status_chk CHECK (status IN (
    'trialing', 'active', 'pending', 'past_due', 'cancelled', 'expired', 'halted'
  ))
);

CREATE UNIQUE INDEX IF NOT EXISTS shop_subscriptions_razorpay_uidx
  ON shop_subscriptions (razorpay_subscription_id)
  WHERE razorpay_subscription_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS shop_subscriptions_one_open_idx
  ON shop_subscriptions (tenant_id)
  WHERE status IN ('trialing', 'active', 'pending', 'past_due', 'halted');

CREATE INDEX IF NOT EXISTS shop_subscriptions_tenant_idx
  ON shop_subscriptions (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id BIGINT NOT NULL REFERENCES tenants(id),
  subscription_id UUID REFERENCES shop_subscriptions(id),
  plan_id UUID REFERENCES subscription_plans(id),
  razorpay_order_id VARCHAR(80),
  razorpay_payment_id VARCHAR(80),
  razorpay_signature TEXT,
  amount INTEGER NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  payment_status VARCHAR(30) NOT NULL DEFAULT 'created',
  payment_method VARCHAR(50),
  transaction_type VARCHAR(30) NOT NULL DEFAULT 'subscription',
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payment_transactions_amount_chk CHECK (amount >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_payment_id_uidx
  ON payment_transactions (razorpay_payment_id)
  WHERE razorpay_payment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_order_id_uidx
  ON payment_transactions (razorpay_order_id)
  WHERE razorpay_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS payment_transactions_tenant_idx
  ON payment_transactions (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_webhook_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(80) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL,
  processing_status VARCHAR(30) NOT NULL DEFAULT 'received',
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payment_webhook_logs_type_idx
  ON payment_webhook_logs (event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id BIGSERIAL PRIMARY KEY,
  tenant_id BIGINT REFERENCES tenants(id),
  plan VARCHAR(50),
  billing_period VARCHAR(20),
  amount_paise INTEGER,
  currency VARCHAR(10) DEFAULT 'INR',
  razorpay_order_id VARCHAR(80),
  razorpay_payment_id VARCHAR(80),
  status VARCHAR(30) DEFAULT 'created',
  raw_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS subscription_payments_payment_id_uidx
  ON subscription_payments (razorpay_payment_id)
  WHERE razorpay_payment_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tenants_plan_id_fkey'
  ) THEN
    ALTER TABLE tenants
      ADD CONSTRAINT tenants_plan_id_fkey
      FOREIGN KEY (plan_id) REFERENCES subscription_plans(id);
  END IF;
END $$;
