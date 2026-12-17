import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/tenant.entity';
import { PaymentTransaction } from './entities/payment-transaction.entity';
import { PaymentWebhookLog } from './entities/payment-webhook-log.entity';
import { ShopSubscription } from './entities/shop-subscription.entity';
import { SubscriptionPlan } from './entities/subscription-plan.entity';
import { PaymentsController } from './payments.controller';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { RazorpayService } from './razorpay.service';
import { SubscriptionAccessInterceptor } from './subscription-access.interceptor';
import { SubscriptionController } from './subscription.controller';
import { SubscriptionService } from './subscription.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SubscriptionPlan,
      ShopSubscription,
      PaymentTransaction,
      PaymentWebhookLog,
      Tenant,
    ]),
  ],
  controllers: [PlansController, SubscriptionController, PaymentsController],
  providers: [
    PlansService,
    RazorpayService,
    SubscriptionService,
    {
      provide: APP_INTERCEPTOR,
      useClass: SubscriptionAccessInterceptor,
    },
  ],
  exports: [PlansService, SubscriptionService, RazorpayService],
})
export class SubscriptionModule {}
