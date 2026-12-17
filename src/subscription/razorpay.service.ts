import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import Razorpay from 'razorpay';

@Injectable()
export class RazorpayService {
  private client: Razorpay | null = null;

  constructor(private readonly config: ConfigService) {}

  private env(name: string): string {
    return (this.config.get<string>(name) || process.env[name] || '').trim();
  }

  keyId(): string {
    return this.env('RAZORPAY_KEY_ID');
  }

  private secret(): string {
    return this.env('RAZORPAY_KEY_SECRET');
  }

  webhookSecret(): string {
    return this.env('RAZORPAY_WEBHOOK_SECRET');
  }

  getClient(): Razorpay {
    if (this.client) return this.client;
    const key_id = this.keyId();
    const key_secret = this.secret();
    if (!key_id || !key_secret) {
      throw new ServiceUnavailableException('Razorpay is not configured on the server.');
    }
    this.client = new Razorpay({ key_id, key_secret });
    return this.client;
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    const expected = crypto
      .createHmac('sha256', this.secret())
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    return expected === signature;
  }

  verifySubscriptionSignature(paymentId: string, subscriptionId: string, signature: string): boolean {
    const expected = crypto
      .createHmac('sha256', this.secret())
      .update(`${paymentId}|${subscriptionId}`)
      .digest('hex');
    return expected === signature;
  }

  verifyWebhookSignature(rawBody: string | Buffer, signature: string): boolean {
    const secret = this.webhookSecret();
    if (!secret || !signature) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return expected === signature;
  }

  rupeesToPaise(rupees: string | number): number {
    return Math.round(Number(rupees) * 100);
  }
}
