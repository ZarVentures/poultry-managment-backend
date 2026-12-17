import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

export class CheckoutDto {
  @IsUUID()
  planId!: string;

  @IsOptional()
  @IsIn(['monthly', 'yearly', 'one_time'])
  billingCycle?: 'monthly' | 'yearly' | 'one_time';
}

export class VerifyPaymentDto {
  @IsOptional()
  @IsString()
  razorpay_order_id?: string;

  @IsOptional()
  @IsString()
  razorpay_payment_id?: string;

  @IsOptional()
  @IsString()
  razorpay_subscription_id?: string;

  @IsOptional()
  @IsString()
  razorpay_signature?: string;
}

export class ChangePlanDto {
  @IsUUID()
  planId!: string;

  @IsOptional()
  @IsIn(['monthly', 'yearly', 'one_time'])
  billingCycle?: 'monthly' | 'yearly' | 'one_time';
}
