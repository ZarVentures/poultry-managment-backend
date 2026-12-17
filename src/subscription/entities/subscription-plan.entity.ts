import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type BillingCycle = 'monthly' | 'yearly' | 'one_time';

@Entity({ name: 'subscription_plans' })
export class SubscriptionPlan {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  slug!: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, default: 0 })
  price!: string;

  @Column({ name: 'yearly_price', type: 'numeric', precision: 12, scale: 2, default: 0 })
  yearlyPrice!: string;

  @Column({ type: 'varchar', length: 10, default: 'INR' })
  currency!: string;

  @Column({ name: 'billing_cycle', type: 'varchar', length: 20, default: 'monthly' })
  billingCycle!: BillingCycle;

  @Column({ name: 'billing_interval', type: 'int', default: 1 })
  billingInterval!: number;

  @Column({ name: 'trial_days', type: 'int', default: 0 })
  trialDays!: number;

  @Column({ name: 'grace_period_days', type: 'int', default: 0 })
  gracePeriodDays!: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  features!: unknown[];

  @Column({ type: 'jsonb', default: () => "'{}'" })
  limits!: Record<string, unknown>;

  @Column({ name: 'razorpay_plan_id', type: 'varchar', length: 80, nullable: true })
  razorpayPlanId?: string | null;

  @Column({ name: 'razorpay_yearly_plan_id', type: 'varchar', length: 80, nullable: true })
  razorpayYearlyPlanId?: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'is_published', type: 'boolean', default: false })
  isPublished!: boolean;

  @Column({ name: 'is_archived', type: 'boolean', default: false })
  isArchived!: boolean;

  @Column({ name: 'is_recommended', type: 'boolean', default: false })
  isRecommended!: boolean;

  @Column({ name: 'display_order', type: 'int', default: 0 })
  displayOrder!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
