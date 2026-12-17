import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { DataSource } from 'typeorm';
import { shopHasOperationalAccess } from './subscription-access';

const ACCESS_ALLOWLIST = [
  '/api/v1/health',
  '/api/health',
  '/api/v1/auth',
  '/api/auth',
  '/api/v1/tenants',
  '/api/tenants',
  '/api/v1/plans',
  '/api/plans',
  '/api/v1/subscription',
  '/api/subscription',
  '/api/v1/payments',
  '/api/payments',
];

@Injectable()
export class SubscriptionAccessInterceptor implements NestInterceptor {
  constructor(private readonly dataSource: DataSource) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const req = context.switchToHttp().getRequest();
    const path: string = req.path || req.url || '';
    if (ACCESS_ALLOWLIST.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      return next.handle();
    }

    const tenantId = req.user?.tenantId != null ? String(req.user.tenantId) : null;
    if (!tenantId) return next.handle();

    try {
      const [tenant] = await this.dataSource.query(
        `SELECT status FROM tenants WHERE id = $1 LIMIT 1`,
        [tenantId],
      );
      const [subscription] = await this.dataSource.query(
        `SELECT s.status, s.trial_ends_at, s.current_period_end, p.grace_period_days
         FROM shop_subscriptions s
         LEFT JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.tenant_id = $1
         ORDER BY s.created_at DESC
         LIMIT 1`,
        [tenantId],
      );
      const access = shopHasOperationalAccess({
        tenantStatus: tenant?.status,
        subscription: subscription
          ? {
              status: subscription.status,
              trialEndsAt: subscription.trial_ends_at,
              currentPeriodEnd: subscription.current_period_end,
              gracePeriodDays: subscription.grace_period_days,
            }
          : null,
      });
      if (!access.allowed) {
        throw new ForbiddenException(access.reason);
      }
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      // Missing tables before migration must not take shops offline.
    }

    return next.handle();
  }
}
