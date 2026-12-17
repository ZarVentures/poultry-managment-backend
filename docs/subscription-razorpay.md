# Subscription & Razorpay (shared database)

Poultry Sathi and Super Admin share one PostgreSQL database. Super Admin owns plan CRUD. Poultry Sathi owns checkout, signature verification, and webhooks.

Do **not** run `apply-subscription-billing-migration.js` or `npm run db:migrate --prefix backend` against production without review.

## Environment

Poultry Sathi backend (`.env`):

```
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
```

Super Admin backend (`backend/.env`): same Razorpay keys plus existing `FRONTEND_ORIGIN`. Key secret is never sent to either frontend. Poultry Sathi Checkout uses the `keyId` returned by `POST /subscription/checkout`.

Poultry Sathi frontend (optional fallback only):

```
NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_...
```

## Migrations

- Super Admin: `backend/migrations/004_subscription_billing.sql` (applied by `npm run db:migrate --prefix backend`)
- Poultry Sathi: `src/migrations/004_subscription_billing.sql` (applied by `node apply-subscription-billing-migration.js`)

Both files create the same tables: `subscription_plans`, `shop_subscriptions`, `payment_transactions`, `payment_webhook_logs`. They also add nullable billing columns on `tenants` and keep `subscription_payments` for console compatibility.

## Super Admin APIs (session cookie, `/api/v1`)

| Method | Path |
| --- | --- |
| GET/POST | `/plans` and `/admin/plans` |
| GET/PATCH | `/plans/:id` |
| PATCH | `/plans/:id/status` |
| PATCH | `/plans/:id/publish` |
| DELETE | `/plans/:id` (archives) |
| GET | `/admin/subscriptions`, `/admin/subscriptions/:id` |
| GET | `/payments`, `/admin/payments` |

Unpublished or inactive plans are hidden from Poultry Sathi `GET /plans`.

## Poultry Sathi APIs (`API_PREFIX`, default `/api/v1`)

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/plans`, `/plans/:id` | public, published only |
| GET | `/subscription/current`, `/subscription/history` | JWT + tenant |
| POST | `/subscription/checkout` | JWT + tenant |
| POST | `/subscription/verify-payment` | JWT + tenant |
| POST | `/subscription/cancel` | JWT + tenant |
| POST | `/subscription/change-plan` | JWT + tenant |
| GET | `/payments/history` | JWT + tenant |
| POST | `/payments/razorpay/webhook` | Razorpay signature |

Tenant isolation: subscription and payment queries always filter by `req.user.tenantId`.

## Webhook

Point Razorpay (test mode first) at:

`POST https://<poultry-sathi-host>/<API_PREFIX>/payments/razorpay/webhook`

Handled events: `payment.captured`, `payment.failed`, `subscription.activated`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `subscription.completed`. Duplicate `event_id` rows are ignored.

## Access control

Manual Super Admin `suspended` / `blocked` always wins. A `pending` checkout does not lock the shop. Shops with no `shop_subscriptions` row keep existing access.

## Tests

```
# Poultry Sathi
npx ts-node --transpile-only src/subscription/subscription-access.test.ts

# Super Admin
npm test --prefix backend
```
