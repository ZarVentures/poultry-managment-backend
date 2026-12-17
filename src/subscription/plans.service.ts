import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SubscriptionPlan } from './entities/subscription-plan.entity';

@Injectable()
export class PlansService {
  constructor(
    @InjectRepository(SubscriptionPlan)
    private readonly plans: Repository<SubscriptionPlan>,
  ) {}

  toPublic(plan: SubscriptionPlan) {
    const features = Array.isArray(plan.features) ? plan.features : [];
    const limits = plan.limits && typeof plan.limits === 'object' ? plan.limits : {};
    return {
      id: plan.id,
      name: plan.name,
      slug: plan.slug,
      description: plan.description,
      price: Number(plan.price),
      yearlyPrice: Number(plan.yearlyPrice),
      currency: plan.currency,
      billingCycle: plan.billingCycle,
      billingInterval: plan.billingInterval,
      trialDays: plan.trialDays,
      gracePeriodDays: plan.gracePeriodDays,
      features,
      limits,
      isRecommended: plan.isRecommended,
      displayOrder: plan.displayOrder,
    };
  }

  async listPublished() {
    const rows = await this.plans.find({
      where: { isPublished: true, isActive: true, isArchived: false },
      order: { displayOrder: 'ASC', createdAt: 'ASC' },
    });
    return rows.map((plan) => this.toPublic(plan));
  }

  async getPublished(id: string) {
    const plan = await this.plans.findOne({
      where: { id, isPublished: true, isActive: true, isArchived: false },
    });
    if (!plan) throw new NotFoundException('That plan is not available.');
    return this.toPublic(plan);
  }

  async getSellable(id: string) {
    const plan = await this.plans.findOne({
      where: { id, isPublished: true, isActive: true, isArchived: false },
    });
    if (!plan) throw new NotFoundException('That plan is not available.');
    return plan;
  }
}
