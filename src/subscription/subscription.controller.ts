import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ChangePlanDto, CheckoutDto, VerifyPaymentDto } from './dto/checkout.dto';
import { SubscriptionService } from './subscription.service';

@Controller('subscription')
@UseGuards(JwtAuthGuard)
export class SubscriptionController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Get('current')
  current(@Request() req: any) {
    return this.subscriptions.current(req.user?.tenantId);
  }

  @Get('history')
  history(@Request() req: any) {
    return this.subscriptions.history(req.user?.tenantId);
  }

  @Post('checkout')
  checkout(@Request() req: any, @Body() body: CheckoutDto) {
    return this.subscriptions.checkout(req.user?.tenantId, body.planId, body.billingCycle);
  }

  @Post('verify-payment')
  verify(@Request() req: any, @Body() body: VerifyPaymentDto) {
    return this.subscriptions.verifyPayment(req.user?.tenantId, body);
  }

  @Post('cancel')
  cancel(@Request() req: any) {
    return this.subscriptions.cancel(req.user?.tenantId);
  }

  @Post('change-plan')
  changePlan(@Request() req: any, @Body() body: ChangePlanDto) {
    return this.subscriptions.changePlan(req.user?.tenantId, body.planId, body.billingCycle);
  }
}
