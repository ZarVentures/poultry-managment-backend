import { Body, Controller, Get, Post, Request, UseGuards, Param, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AdminLoginDto, LoginDto, PhonePasswordLoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import {
  ForgotEmailPasswordDto,
  ForgotPhonePasswordDto,
  ResetEmailPasswordDto,
  ResetPhonePasswordDto,
} from './dto/reset-password.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import {
  SendOtpDto,
  VerifyOtpDto,
  RegisterSendOtpDto,
  RegisterVerifyOtpDto,
  EmailSendOtpDto,
  EmailVerifyOtpDto,
} from './dto/otp.dto';
import { DeleteAccountDto, RecoverSendOtpDto, RecoverVerifyOtpDto, RestoreAccountDto } from './dto/account.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // ── Legacy email/password login (kept for backward compat) ────────────────
  @Post('login')
  async login(@Body() body: LoginDto) {
    const user = await this.authService.validateUser(body.email, body.password);
    return this.authService.login(user);
  }

  @Post('login/phone-password')
  async loginPhonePassword(@Body() body: PhonePasswordLoginDto) {
    const user = await this.authService.validatePhonePassword(body.phoneNumber, body.password);
    return this.authService.login(user);
  }

  @Post('admin/login')
  async adminLogin(@Body() body: AdminLoginDto) {
    const user = await this.authService.validateAdminPhonePassword(body.phoneNumber, body.password);
    return this.authService.login(user);
  }

  @Get('password')
  @UseGuards(JwtAuthGuard)
  async passwordStatus(@Request() req: any) {
    return this.authService.getPasswordStatus(req.user.userId);
  }

  @Post('password')
  @UseGuards(JwtAuthGuard)
  async setPassword(@Request() req: any, @Body() body: SetPasswordDto) {
    return this.authService.setPassword(req.user.userId, body.password, body.currentPassword);
  }

  @Post('password/forgot/phone')
  async forgotPasswordPhone(@Body() body: ForgotPhonePasswordDto) {
    return this.authService.forgotPasswordPhone(body.phoneNumber);
  }

  @Post('password/reset/phone')
  async resetPasswordPhone(@Body() body: ResetPhonePasswordDto) {
    return this.authService.resetPasswordPhone(body.phoneNumber, body.otp, body.password);
  }

  @Post('password/forgot/email')
  async forgotPasswordEmail(@Body() body: ForgotEmailPasswordDto) {
    return this.authService.forgotPasswordEmail(body.email);
  }

  @Post('password/reset/email')
  async resetPasswordEmail(@Body() body: ResetEmailPasswordDto) {
    return this.authService.resetPasswordEmail(body.email, body.otp, body.password);
  }

  // ── Phone + OTP: Login ────────────────────────────────────────────────────
  @Post('login/send-otp')
  async loginSendOtp(@Body() body: SendOtpDto) {
    return this.authService.loginSendOtp(body.phoneNumber);
  }

  @Post('login/verify-otp')
  async loginVerifyOtp(@Body() body: VerifyOtpDto) {
    return this.authService.loginVerifyOtp(body.phoneNumber, body.otp);
  }

  @Post('login/email/send-otp')
  async loginSendEmailOtp(@Body() body: EmailSendOtpDto) {
    return this.authService.loginSendEmailOtp(body.email);
  }

  @Post('login/email/verify-otp')
  async loginVerifyEmailOtp(@Body() body: EmailVerifyOtpDto) {
    return this.authService.loginVerifyEmailOtp(body.email, body.otp);
  }

  // ── Phone + OTP: Registration ─────────────────────────────────────────────
  @Post('register/send-otp')
  async registerSendOtp(@Body() body: RegisterSendOtpDto) {
    return this.authService.registerSendOtp(body.name, body.phoneNumber);
  }

  @Post('register/verify-otp')
  async registerVerifyOtp(@Body() body: RegisterVerifyOtpDto) {
    return this.authService.registerVerifyOtp(body.name, body.phoneNumber, body.otp, body.password);
  }

  private clientIp(req: any): string | undefined {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim();
    return req.ip;
  }

  @Post('account/delete/send-otp')
  @UseGuards(JwtAuthGuard)
  async sendDeleteOtp(@Request() req: any) {
    return this.authService.sendDeleteOtp(req.user.userId, this.clientIp(req));
  }

  @Post('account/delete')
  @UseGuards(JwtAuthGuard)
  async deleteAccount(@Request() req: any, @Body() body: DeleteAccountDto) {
    return this.authService.deleteAccount(req.user.userId, body, {
      ip: this.clientIp(req),
      userAgent: req.headers?.['user-agent'],
    });
  }

  @Post('account/recover/send-otp')
  async recoverSendOtp(@Request() req: any, @Body() body: RecoverSendOtpDto) {
    return this.authService.recoverSendOtp(body, this.clientIp(req));
  }

  @Post('account/recover/verify-otp')
  async recoverVerifyOtp(@Request() req: any, @Body() body: RecoverVerifyOtpDto) {
    return this.authService.recoverVerifyOtp(body, this.clientIp(req));
  }

  @Post('account/recover/restore')
  async restoreAccount(@Request() req: any, @Body() body: RestoreAccountDto) {
    return this.authService.restoreAccount(body, {
      ip: this.clientIp(req),
      userAgent: req.headers?.['user-agent'],
    });
  }

  // ── Profile ───────────────────────────────────────────────────────────────
  @Get('profile')
  @UseGuards(JwtAuthGuard)
  async getProfile(@Request() req: any) {
    return {
      userId: req.user.userId,
      email: req.user.email,
      phone: req.user.phone,
      role: req.user.role,
      tenantId: req.user.tenantId ?? null,
    };
  }

  // ── 2FA endpoints (unchanged) ──────────────────────────────────────────────

  @Post('2fa/generate')
  @UseGuards(JwtAuthGuard)
  async generate2FA(@Request() req: any) {
    return this.authService.generate2FASecret(req.user.userId);
  }

  @Post('2fa/turn-on')
  @UseGuards(JwtAuthGuard)
  async turnOn2FA(@Request() req: any, @Body('code') code: string) {
    return this.authService.turnOn2FA(req.user.userId, code);
  }

  @Post('2fa/authenticate')
  async authenticate2FA(@Body('tempToken') tempToken: string, @Body('code') code: string) {
    return this.authService.authenticate2FA(tempToken, code);
  }

  @Post('2fa/turn-off')
  @UseGuards(JwtAuthGuard)
  async turnOff2FA(@Request() req: any, @Body('code') code: string) {
    await this.authService.turnOff2FA(req.user.userId, code);
    return { message: '2FA disabled successfully' };
  }

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  async get2FAStatus(@Request() req: any) {
    const user = await this.authService['usersService'].findOne(req.user.userId);
    return { isTwoFactorEnabled: user.isTwoFactorEnabled };
  }

  @Post('2fa/admin-reset/:userId')
  @UseGuards(JwtAuthGuard)
  async adminReset2FA(@Request() req: any, @Param('userId') userId: string) {
    if (req.user.role !== 'admin') throw new UnauthorizedException('Admin access required');
    await this.authService['usersService'].disableTwoFactor(userId);
    return { message: `2FA has been reset for user ${userId}.` };
  }
}
