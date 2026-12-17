import { Controller, Get, Headers, Post, RawBodyRequest, Req, Request, UseGuards } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { SubscriptionService } from './subscription.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly subscriptions: SubscriptionService) {}

  @Get('history')
  @UseGuards(JwtAuthGuard)
  history(@Request() req: any) {
    return this.subscriptions.paymentHistory(req.user?.tenantId);
  }

  @Public()
  @Post('razorpay/webhook')
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string,
  ) {
    const raw = req.rawBody;
    if (!raw) {
      return { ok: false, error: 'missing_raw_body' };
    }
    return this.subscriptions.handleWebhook(raw, signature || '');
  }
}
