import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'payment_transactions' })
export class PaymentTransaction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tenant_id', type: 'bigint' })
  tenantId!: string;

  @Column({ name: 'subscription_id', type: 'uuid', nullable: true })
  subscriptionId?: string | null;

  @Column({ name: 'plan_id', type: 'uuid', nullable: true })
  planId?: string | null;

  @Column({ name: 'razorpay_order_id', type: 'varchar', length: 80, nullable: true })
  razorpayOrderId?: string | null;

  @Column({ name: 'razorpay_payment_id', type: 'varchar', length: 80, nullable: true })
  razorpayPaymentId?: string | null;

  @Column({ name: 'razorpay_signature', type: 'text', nullable: true })
  razorpaySignature?: string | null;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ type: 'varchar', length: 10, default: 'INR' })
  currency!: string;

  @Column({ name: 'payment_status', type: 'varchar', length: 30, default: 'created' })
  paymentStatus!: string;

  @Column({ name: 'payment_method', type: 'varchar', length: 50, nullable: true })
  paymentMethod?: string | null;

  @Column({ name: 'transaction_type', type: 'varchar', length: 30, default: 'subscription' })
  transactionType!: string;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt?: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
