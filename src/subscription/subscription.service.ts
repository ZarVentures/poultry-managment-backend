import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { PaymentWebhookLog } from './entities/payment-webhook-log.entity';
import { ShopSubscription } from './entities/shop-subscription.entity';
import { SubscriptionPlan } from './entities/subscription-plan.entity';
import { PlansService } from './plans.service';
import { RazorpayService } from './razorpay.service';
import { shopHasOperationalAccess } from './subscription-access';
import { Tenant } from '../tenants/tenant.entity';

const OPEN_STATUSES = ['trialing', 'active', 'pending', 'past_due', 'halted'];

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    @InjectRepository(ShopSubscription)
    private readonly subscriptions: Repository<ShopSubscription>,
    @InjectRepository(PaymentTransaction)
    private readonly payments: Repository<PaymentTransaction>,
    @InjectRepository(PaymentWebhookLog)
    private readonly webhooks: Repository<PaymentWebhookLog>,
    @InjectRepository(Tenant)
    private readonly tenants: Repository<Tenant>,
    private readonly plansService: PlansService,
    private readonly razorpay: RazorpayService,
    private readonly dataSource: DataSource,
  ) {}

  private requireTenant(tenantId?: string | null) {
    if (!tenantId) throw new ForbiddenException('Create your business shop first.');
    return String(tenantId);
  }

  private amountPaise(plan: SubscriptionPlan, cycle: string) {
    if (cycle === 'yearly') return this.razorpay.rupeesToPaise(plan.yearlyPrice);
    return this.razorpay.rupeesToPaise(plan.price);
  }

  private periodEnd(cycle: string, from = new Date()) {
    const end = new Date(from);
    if (cycle === 'yearly') end.setFullYear(end.getFullYear() + 1);
    else if (cycle === 'one_time') end.setFullYear(end.getFullYear() + 10);
    else end.setMonth(end.getMonth() + 1);
    return end;
  }

  async current(tenantId?: string | null) {
    const tid = this.requireTenant(tenantId);
    const row = await this.subscriptions.findOne({
      where: { tenantId: tid },
      order: { createdAt: 'DESC' },
    });
    const tenant = await this.tenants.findOne({ where: { id: tid } });
    const access = shopHasOperationalAccess({
      tenantStatus: tenant?.status,
      subscription: row
        ? {
            status: row.status,
            trialEndsAt: row.trialEndsAt,
            currentPeriodEnd: row.currentPeriodEnd,
            gracePeriodDays: row.plan?.gracePeriodDays,
          }
        : null,
    });
    return {
      subscription: row || null,
      tenantStatus: tenant?.status || null,
      access,
    };
  }

  async history(tenantId?: string | null) {
    const tid = this.requireTenant(tenantId);
    return this.subscriptions.find({
      where: { tenantId: tid },
      order: { createdAt: 'DESC' },
    });
  }

  async paymentHistory(tenantId?: string | null) {
    const tid = this.requireTenant(tenantId);
    return this.payments.find({
      where: { tenantId: tid },
      order: { createdAt: 'DESC' },
    });
  }

  async checkout(tenantId: string | null | undefined, planId: string, billingCycle?: string) {
    const tid = this.requireTenant(tenantId);
    const plan = await this.plansService.getSellable(planId);
    const cycle = billingCycle || plan.billingCycle || 'monthly';
    const amount = this.amountPaise(plan, cycle);
    if (amount < 1 && plan.trialDays <= 0) {
      throw new BadRequestException('This plan has no payable price.');
    }

    const tenant = await this.tenants.findOne({ where: { id: tid } });
    if (!tenant) throw new NotFoundException('Shop not found.');
    if (['suspended', 'blocked', 'deleted'].includes(String(tenant.status || '').toLowerCase())) {
      throw new ForbiddenException('This shop cannot start a subscription in its current status.');
    }

    const client = this.razorpay.getClient();
    const notes = { tenantId: tid, planId: plan.id, billingCycle: cycle };

    return this.dataSource.transaction(async (manager) => {
      const open = await manager.findOne(ShopSubscription, {
        where: { tenantId: tid, status: In(OPEN_STATUSES) },
      });
      if (open && open.status !== 'pending') {
        throw new ConflictException('This shop already has an active subscription. Change plan instead.');
      }

      let subscription = open;
      if (!subscription) {
        subscription = manager.create(ShopSubscription, {
          tenantId: tid,
          planId: plan.id,
          status: 'pending',
          billingCycle: cycle,
        });
        subscription = await manager.save(subscription);
      } else {
        subscription.planId = plan.id;
        subscription.billingCycle = cycle;
        subscription = await manager.save(subscription);
      }

      if (cycle === 'one_time') {
        const order = await client.orders.create({
          amount,
          currency: plan.currency || 'INR',
          receipt: `sub_${subscription.id}`.slice(0, 40),
          notes,
        });
        await manager.save(PaymentTransaction, {
          tenantId: tid,
          subscriptionId: subscription.id,
          planId: plan.id,
          razorpayOrderId: String(order.id),
          amount,
          currency: plan.currency || 'INR',
          paymentStatus: 'created',
          transactionType: 'one_time',
        });
        return {
          mode: 'order',
          keyId: this.razorpay.keyId(),
          orderId: order.id,
          amount,
          currency: plan.currency || 'INR',
          subscriptionId: subscription.id,
          plan: this.plansService.toPublic(plan),
          name: tenant.name,
          email: tenant.email,
          phone: tenant.phone,
        };
      }

      const period = cycle === 'yearly' ? 'yearly' : 'monthly';
      const existingPlanId = period === 'yearly' ? plan.razorpayYearlyPlanId : plan.razorpayPlanId;
      let razorpayPlanId = existingPlanId;
      if (!razorpayPlanId) {
        const createdPlan = await client.plans.create({
          period,
          interval: plan.billingInterval || 1,
          item: {
            name: `${plan.name} (${period})`,
            amount,
            currency: plan.currency || 'INR',
            description: plan.description || plan.name,
          },
          notes: { planId: plan.id, slug: plan.slug },
        });
        razorpayPlanId = String(createdPlan.id);
        if (period === 'yearly') plan.razorpayYearlyPlanId = razorpayPlanId;
        else plan.razorpayPlanId = razorpayPlanId;
        await manager.save(plan);
      }

      const customer = await client.customers.create({
        name: tenant.name,
        email: tenant.email || undefined,
        contact: tenant.phone || undefined,
        notes,
        fail_existing: 0,
      } as any);

      const rzpSub = await client.subscriptions.create({
        plan_id: razorpayPlanId,
        customer_notify: 1,
        total_count: period === 'yearly' ? 10 : 120,
        quantity: 1,
        customer_id: String((customer as any).id),
        notes,
      } as any);

      subscription.razorpaySubscriptionId = String((rzpSub as any).id);
      subscription.razorpayCustomerId = String((customer as any).id);
      await manager.save(subscription);

      return {
        mode: 'subscription',
        keyId: this.razorpay.keyId(),
        subscriptionId: subscription.id,
        razorpaySubscriptionId: (rzpSub as any).id,
        amount,
        currency: plan.currency || 'INR',
        plan: this.plansService.toPublic(plan),
        name: tenant.name,
        email: tenant.email,
        phone: tenant.phone,
      };
    });
  }

  async verifyPayment(tenantId: string | null | undefined, body: {
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_subscription_id?: string;
    razorpay_signature?: string;
  }) {
    const tid = this.requireTenant(tenantId);
    const paymentId = String(body.razorpay_payment_id || '');
    const signature = String(body.razorpay_signature || '');
    if (!paymentId || !signature) {
      throw new BadRequestException('Payment details are incomplete.');
    }

    let verified = false;
    if (body.razorpay_order_id) {
      verified = this.razorpay.verifyPaymentSignature(body.razorpay_order_id, paymentId, signature);
    } else if (body.razorpay_subscription_id) {
      verified = this.razorpay.verifySubscriptionSignature(paymentId, body.razorpay_subscription_id, signature);
    }
    if (!verified) {
      throw new BadRequestException('Payment signature is invalid.');
    }

    let payment: any = { id: paymentId, status: 'captured', amount: 0, currency: 'INR', method: null };
    try {
      payment = await this.razorpay.getClient().payments.fetch(paymentId);
      const status = String(payment?.status || '');
      if (status && status !== 'captured' && status !== 'authorized') {
        throw new BadRequestException('Payment is not captured.');
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      const description = String((error as any)?.error?.description || (error as any)?.message || '');
      this.logger.warn(`Razorpay payment fetch skipped: ${description || 'unknown error'}`);
      // HMAC already matched. Some test accounts deny payments.fetch with Access Denied.
    }

    return this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(PaymentTransaction, {
        where: { razorpayPaymentId: paymentId },
      });
      if (existing && existing.paymentStatus === 'captured') {
        const subscription = await manager.findOne(ShopSubscription, {
          where: { id: existing.subscriptionId || undefined, tenantId: tid },
        });
        return { ok: true, duplicate: true, subscription };
      }

      let tx = existing;
      if (body.razorpay_order_id) {
        tx = await manager.findOne(PaymentTransaction, {
          where: { razorpayOrderId: body.razorpay_order_id, tenantId: tid },
        });
      }
      if (!tx) {
        const sub = await manager.findOne(ShopSubscription, {
          where: {
            tenantId: tid,
            razorpaySubscriptionId: body.razorpay_subscription_id || undefined,
          },
        });
        const planAmount = sub?.plan
          ? this.amountPaise(sub.plan, sub.billingCycle)
          : 0;
        tx = manager.create(PaymentTransaction, {
          tenantId: tid,
          subscriptionId: sub?.id || null,
          planId: sub?.planId || null,
          razorpayOrderId: body.razorpay_order_id || null,
          amount: Number((payment as any).amount || planAmount || 0),
          currency: String((payment as any).currency || 'INR').toUpperCase(),
          transactionType: body.razorpay_subscription_id ? 'subscription' : 'one_time',
        });
      }
      if (String(tx.tenantId) !== tid) {
        throw new ForbiddenException('This payment does not belong to your shop.');
      }

      tx.razorpayPaymentId = paymentId;
      tx.razorpaySignature = signature;
      tx.paymentStatus = 'captured';
      tx.paymentMethod = (payment as any).method || null;
      tx.amount = Number((payment as any).amount || tx.amount || 0);
      tx.paidAt = new Date();
      await manager.save(tx);

      const subscription = tx.subscriptionId
        ? await manager.findOne(ShopSubscription, { where: { id: tx.subscriptionId, tenantId: tid } })
        : null;
      if (subscription) {
        await this.activateSubscription(manager, subscription, 'active');
      }

      await this.mirrorLegacyPayment(manager, tx, 'captured');
      return { ok: true, subscription };
    });
  }

  async cancel(tenantId: string | null | undefined) {
    const tid = this.requireTenant(tenantId);
    const subscription = await this.subscriptions.findOne({
      where: { tenantId: tid, status: In(['trialing', 'active', 'past_due', 'halted', 'pending']) },
    });
    if (!subscription) throw new NotFoundException('No active subscription to cancel.');

    if (subscription.razorpaySubscriptionId) {
      try {
        await this.razorpay.getClient().subscriptions.cancel(subscription.razorpaySubscriptionId, false);
      } catch (error) {
        this.logger.warn(`Razorpay cancel failed: ${(error as Error).message}`);
      }
    }

    subscription.status = 'cancelled';
    subscription.cancelledAt = new Date();
    await this.subscriptions.save(subscription);
    await this.syncTenant(subscription.tenantId, subscription, 'cancelled');
    return subscription;
  }

  async changePlan(tenantId: string | null | undefined, planId: string, billingCycle?: string) {
    const tid = this.requireTenant(tenantId);
    const current = await this.subscriptions.findOne({
      where: { tenantId: tid, status: In(['trialing', 'active', 'past_due']) },
    });
    if (!current) throw new NotFoundException('No current subscription to change.');
    if (current.planId === planId && (!billingCycle || billingCycle === current.billingCycle)) {
      return current;
    }
    if (current.razorpaySubscriptionId) {
      try {
        await this.razorpay.getClient().subscriptions.cancel(current.razorpaySubscriptionId, false);
      } catch (error) {
        this.logger.warn(`Razorpay cancel on change-plan failed: ${(error as Error).message}`);
      }
    }
    current.status = 'cancelled';
    current.cancelledAt = new Date();
    await this.subscriptions.save(current);
    return this.checkout(tid, planId, billingCycle || current.billingCycle);
  }

  async handleWebhook(rawBody: Buffer | string, signature: string) {
    if (!this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw new ForbiddenException('Invalid webhook signature.');
    }
    const payload = JSON.parse(typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8'));
    const razorpayEventId = payload?.payload?.payment?.entity?.id
      ? `${payload.event}:${payload.payload.payment.entity.id}:${payload.created_at || ''}`
      : `${payload.event}:${payload.created_at}:${JSON.stringify(payload.payload || {}).slice(0, 40)}`;
    const id = String(payload.id || razorpayEventId);
    const eventType = String(payload.event || 'unknown');

    const inserted = await this.dataSource.query(
      `INSERT INTO payment_webhook_logs (event_id, event_type, payload, processing_status)
       VALUES ($1, $2, $3::jsonb, 'received')
       ON CONFLICT (event_id) DO NOTHING
       RETURNING id`,
      [id, eventType, JSON.stringify(payload)],
    );
    if (!inserted.length) {
      return { ok: true, duplicate: true };
    }

    try {
      await this.applyWebhookEvent(eventType, payload);
      await this.webhooks.update({ eventId: id }, { processingStatus: 'processed', processedAt: new Date() });
    } catch (error) {
      this.logger.error(`Webhook ${eventType} failed`, error as Error);
      await this.webhooks.update({ eventId: id }, { processingStatus: 'failed' });
      throw error;
    }
    return { ok: true };
  }

  private async applyWebhookEvent(eventType: string, payload: any) {
    const payment = payload?.payload?.payment?.entity;
    const subscription = payload?.payload?.subscription?.entity;

    if (eventType === 'payment.captured' && payment) {
      await this.markPayment(payment, 'captured', true);
    }
    if (eventType === 'payment.failed' && payment) {
      await this.markPayment(payment, 'failed', false);
    }
    if (subscription) {
      const row = await this.subscriptions.findOne({
        where: { razorpaySubscriptionId: String(subscription.id) },
      });
      if (!row) return;
      if (eventType === 'subscription.activated') {
        await this.activateSubscription(this.subscriptions.manager, row, 'active', subscription);
      }
      if (eventType === 'subscription.charged') {
        await this.activateSubscription(this.subscriptions.manager, row, 'active', subscription);
      }
      if (eventType === 'subscription.cancelled') {
        row.status = 'cancelled';
        row.cancelledAt = new Date();
        await this.subscriptions.save(row);
        await this.syncTenant(row.tenantId, row, 'cancelled');
      }
      if (eventType === 'subscription.halted') {
        row.status = 'halted';
        await this.subscriptions.save(row);
        await this.syncTenant(row.tenantId, row, 'past_due');
      }
      if (eventType === 'subscription.completed') {
        row.status = 'expired';
        await this.subscriptions.save(row);
        await this.syncTenant(row.tenantId, row, 'expired');
      }
    }
  }

  private async markPayment(payment: any, status: string, activate: boolean) {
    const paymentId = String(payment.id);
    const orderId = payment.order_id ? String(payment.order_id) : null;
    await this.dataSource.transaction(async (manager) => {
      let tx = await manager.findOne(PaymentTransaction, { where: { razorpayPaymentId: paymentId } });
      if (!tx && orderId) {
        tx = await manager.findOne(PaymentTransaction, { where: { razorpayOrderId: orderId } });
      }
      if (!tx) {
        const notes = payment.notes || {};
        tx = manager.create(PaymentTransaction, {
          tenantId: String(notes.tenantId || '0'),
          planId: notes.planId || null,
          razorpayOrderId: orderId,
          amount: Number(payment.amount || 0),
          currency: String(payment.currency || 'INR').toUpperCase(),
          transactionType: 'subscription',
        });
      }
      if (tx.tenantId === '0') return;
      tx.razorpayPaymentId = paymentId;
      tx.paymentStatus = status;
      tx.paymentMethod = payment.method || tx.paymentMethod;
      tx.amount = Number(payment.amount || tx.amount || 0);
      if (status === 'captured') tx.paidAt = new Date();
      await manager.save(tx);
      await this.mirrorLegacyPayment(manager, tx, status);
      if (activate && tx.subscriptionId) {
        const sub = await manager.findOne(ShopSubscription, { where: { id: tx.subscriptionId } });
        if (sub) await this.activateSubscription(manager, sub, 'active');
      }
    });
  }

  private async activateSubscription(manager: any, subscription: ShopSubscription, status: 'active' | 'trialing', razorpaySub?: any) {
    const plan = subscription.plan || await manager.findOne(SubscriptionPlan, { where: { id: subscription.planId } });
    const now = new Date();
    const trialDays = plan?.trialDays || 0;
    const start = razorpaySub?.current_start ? new Date(razorpaySub.current_start * 1000) : now;
    const end = razorpaySub?.current_end
      ? new Date(razorpaySub.current_end * 1000)
      : this.periodEnd(subscription.billingCycle, start);
    subscription.status = trialDays > 0 && !subscription.startDate ? 'trialing' : status;
    if (subscription.status === 'trialing') {
      subscription.trialEndsAt = new Date(now.getTime() + trialDays * 86400000);
    }
    subscription.startDate = subscription.startDate || start;
    subscription.currentPeriodStart = start;
    subscription.currentPeriodEnd = end;
    subscription.nextBillingDate = end;
    await manager.save(subscription);
    await this.syncTenant(subscription.tenantId, subscription, subscription.status);
  }

  private async syncTenant(tenantId: string, subscription: ShopSubscription, subscriptionStatus: string) {
    const plan = await this.dataSource.getRepository(SubscriptionPlan).findOne({ where: { id: subscription.planId } });
    await this.dataSource.query(
      `UPDATE tenants
       SET plan = COALESCE($2, plan),
           plan_id = $3,
           subscription_status = $4,
           trial_ends_at = $5,
           current_period_ends_at = $6,
           billing_period = $7,
           updated_at = NOW()
       WHERE id = $1
         AND status IS DISTINCT FROM 'suspended'
         AND status IS DISTINCT FROM 'blocked'
         AND status IS DISTINCT FROM 'deleted'`,
      [
        tenantId,
        plan?.slug || null,
        subscription.planId,
        subscriptionStatus,
        subscription.trialEndsAt,
        subscription.currentPeriodEnd,
        subscription.billingCycle,
      ],
    );
  }

  private async mirrorLegacyPayment(manager: any, tx: PaymentTransaction, status: string) {
    try {
      await manager.query(
        `INSERT INTO subscription_payments
           (tenant_id, plan, billing_period, amount_paise, currency, razorpay_order_id, razorpay_payment_id, status)
         SELECT $1, $2, $3, $4, $5, $6, $7, $8
         WHERE $7 IS NULL OR NOT EXISTS (
           SELECT 1 FROM subscription_payments WHERE razorpay_payment_id = $7
         )`,
        [
          tx.tenantId,
          null,
          'monthly',
          tx.amount,
          tx.currency,
          tx.razorpayOrderId,
          tx.razorpayPaymentId,
          status,
        ],
      );
    } catch {
      // unique index may be partial; ignore duplicate/legacy absence
    }
  }
}
