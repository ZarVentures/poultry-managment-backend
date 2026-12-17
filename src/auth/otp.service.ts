import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { OtpSession } from './otp.entity';

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);
  private readonly airtelSmsUrl = 'https://iqsms.airtel.in/api/v1/send-prepaid-sms';

  constructor(
    @InjectRepository(OtpSession)
    private readonly otpRepository: Repository<OtpSession>,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Generates a 6-digit OTP, stores its hash, and enforces a 60-second cooldown.
   */
  async generateSecureOtp(phoneNumber: string, purpose = 'login'): Promise<string> {
    const existingSession = await this.otpRepository.findOne({
      where: { phoneNumber, purpose },
      order: { createdAt: 'DESC' },
    });

    if (existingSession) {
      const timeSinceLastRequest = Date.now() - existingSession.lastRequestedAt.getTime();
      const cooldownMs = 60 * 1000; // 60 seconds

      if (timeSinceLastRequest < cooldownMs) {
        const waitTime = Math.ceil((cooldownMs - timeSinceLastRequest) / 1000);
        throw new BadRequestException(`Please wait ${waitTime} seconds before requesting a new OTP.`);
      }
    }

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    if (existingSession && !existingSession.isUsed && existingSession.expiresAt > new Date()) {
      // If we have an active session, update it to avoid spamming the database
      existingSession.otpHash = otpHash;
      existingSession.expiresAt = expiresAt;
      existingSession.lastRequestedAt = new Date();
      existingSession.attempts = 0;
      await this.otpRepository.save(existingSession);
    } else {
      const newSession = this.otpRepository.create({
        phoneNumber,
        purpose,
        otpHash,
        expiresAt,
      });
      await this.otpRepository.save(newSession);
    }

    return otp;
  }

  /**
   * Abstracted method to send the OTP via SMS provider.
   */
  async sendOtpSms(phoneNumber: string, otp: string): Promise<void> {
    const provider = this.configService.get<string>('OTP_PROVIDER', 'dev');

    if (provider === 'dev') {
      // DEV MODE: Log the OTP to the console instead of sending real SMS
      this.logger.log(`\n=========================================\nDEV MODE: Mock SMS to ${phoneNumber}\nYour OTP is: ${otp}\n=========================================`);
      return;
    }

    if (provider !== 'airtel') {
      throw new InternalServerErrorException(`Unsupported OTP provider: ${provider}`);
    }

    const configValue = (name: string): string => {
      const value = this.configService.get<string>(name)?.trim();
      if (!value) {
        this.logger.error(`Missing required SMS configuration: ${name}`);
        throw new InternalServerErrorException('SMS provider is not configured.');
      }
      return value;
    };

    const template =
      this.configService.get<string>('AIRTEL_SMS_MESSAGE')?.trim() ||
      'Your Poultry Sathi verification OTP is {otp}. It is valid for 5 minutes. Please do not share this OTP with anyone. - ZAR SOLUTIONS';
    const subAccountId = this.configService.get<string>('AIRTEL_SMS_SUB_ACCOUNT_ID')?.trim();
    const payload = {
      customerId: configValue('AIRTEL_SMS_CUSTOMER_ID'),
      destinationAddress: [this.airtelDestination(phoneNumber)],
      dltTemplateId: configValue('AIRTEL_SMS_DLT_TEMPLATE_ID'),
      entityId: configValue('AIRTEL_SMS_ENTITY_ID'),
      message: template.split('{otp}').join(otp),
      messageRequestId: randomUUID(),
      messageType: this.configService.get<string>('AIRTEL_SMS_MESSAGE_TYPE')?.trim() || 'SERVICE_IMPLICIT',
      metaData: {
        ...(subAccountId ? { subAccountId } : {}),
        mdrCategory: configValue('AIRTEL_SMS_MDR_CATEGORY'),
      },
      sourceAddress: configValue('AIRTEL_SMS_SOURCE_ADDRESS'),
    };
    const username = this.configService.get<string>('AIRTEL_SMS_USERNAME')?.trim();
    const password = this.configService.get<string>('AIRTEL_SMS_PASSWORD')?.trim();
    let auth: string;

    if (username || password) {
      if (!username || !password) {
        this.logger.error('Both Airtel SMS username and password must be configured.');
        throw new InternalServerErrorException('SMS provider is not configured.');
      }
      auth = Buffer.from(`${username}:${password}`).toString('base64');
    } else {
      auth = configValue('AIRTEL_SMS_AUTH');
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await axios.post(this.airtelSmsUrl, payload, {
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            Authorization: `Basic ${auth}`,
          },
          timeout: 15000,
        });
        this.assertAirtelAccepted(response.data);
        return;
      } catch (error) {
        if (error instanceof ServiceUnavailableException || error instanceof InternalServerErrorException) {
          throw error;
        }
        lastError = error;
        const retryable = axios.isAxiosError(error) && !error.response && attempt < 2;
        if (!retryable) break;
        this.logger.warn('Airtel SMS connection failed. Retrying once.');
      }
    }

    const status = axios.isAxiosError(lastError) ? lastError.response?.status : undefined;
    const detail = this.airtelErrorDetail(lastError);
    this.logger.error(
      `Airtel SMS request failed${status ? ` (HTTP ${status})` : ''}${detail ? `: ${detail}` : ''}.`,
    );
    throw new ServiceUnavailableException('SMS delivery failed. Please try again later.');
  }

  /** Domestic Airtel delivery expects the last 10 digits, without +91 or a leading 0. */
  private airtelDestination(phoneNumber: string): string {
    const digits = phoneNumber.replace(/\D/g, '');
    const local = digits.slice(-10);
    if (!/^[6-9]\d{9}$/.test(local)) {
      this.logger.error('OTP destination is not a 10-digit Indian mobile number.');
      throw new InternalServerErrorException('SMS provider is not configured.');
    }
    return local;
  }

  private assertAirtelAccepted(data: unknown): void {
    const body = (data ?? {}) as { errorMessage?: string; incorrectNum?: string[]; messageRequestId?: string };
    const invalid = Array.isArray(body.incorrectNum) ? body.incorrectNum.length > 0 : false;
    if (body.errorMessage || invalid) {
      this.logger.error(
        `Airtel SMS rejected${body.errorMessage ? `: ${body.errorMessage}` : ': invalid destination'}.`,
      );
      throw new ServiceUnavailableException('SMS delivery failed. Please try again later.');
    }
    this.logger.log(`Airtel SMS accepted. requestId=${body.messageRequestId || 'unknown'}`);
  }

  private airtelErrorDetail(error: unknown): string {
    if (error instanceof ServiceUnavailableException || error instanceof InternalServerErrorException) {
      return '';
    }
    if (!axios.isAxiosError(error)) return '';
    const data = error.response?.data as { errorMessage?: string; displayMessage?: string } | undefined;
    return data?.errorMessage || data?.displayMessage || '';
  }

  /**
   * Abstracted method to send the OTP via email provider.
   */
  async sendOtpEmail(email: string, otp: string): Promise<void> {
    const provider = this.configService.get<string>('OTP_PROVIDER', 'dev');

    if (provider === 'dev') {
      this.logger.log(
        `\n=========================================\nDEV MODE: Mock email to ${email}\nYour OTP is: ${otp}\n=========================================`,
      );
      return;
    }

    this.logger.log(`Sending OTP email to ${email} using provider: ${provider}`);
  }

  /**
   * Verifies the OTP, checks expiry, and increments attempts.
   */
  async verifyOtp(phoneNumber: string, otp: string, purpose = 'login'): Promise<boolean> {
    const session = await this.otpRepository.findOne({
      where: { phoneNumber, purpose },
      order: { createdAt: 'DESC' },
    });

    if (!session) {
      throw new BadRequestException('No OTP request found for this phone number.');
    }

    if (session.isUsed) {
      throw new BadRequestException('This OTP has already been used.');
    }

    if (session.expiresAt < new Date()) {
      throw new BadRequestException('OTP has expired. Please request a new one.');
    }

    if (session.attempts >= 3) {
      throw new BadRequestException('Too many incorrect attempts. Please request a new OTP.');
    }

    const isMatch = await bcrypt.compare(otp, session.otpHash);

    if (!isMatch) {
      session.attempts += 1;
      await this.otpRepository.save(session);
      throw new BadRequestException(`Incorrect OTP. You have ${3 - session.attempts} attempts remaining.`);
    }

    // Mark as used
    session.isUsed = true;
    await this.otpRepository.save(session);

    return true;
  }
}
