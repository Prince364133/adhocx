import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface Msg91SendOtpResult {
  success: boolean;
  messageId: string;
  response?: any;
  simulated?: boolean;
  error?: string;
}

export interface Msg91FlowPayload {
  template_id: string;
  short_url?: string;
  sender?: string;
  recipients: Array<{
    mobiles: string;
    [key: string]: string | undefined;
  }>;
}

@Injectable()
export class Msg91Service {
  private readonly logger = new Logger(Msg91Service.name);

  private readonly flowUrl = 'https://control.msg91.com/api/v5/flow/';
  private readonly otpUrl = 'https://control.msg91.com/api/v5/otp';

  constructor(private readonly configService: ConfigService) {}

  /**
   * Normalize any phone input to E.164 without leading plus (e.g. 919876543210)
   * which is the strict requirement for MSG91 recipients.
   */
  public normalizePhone(rawPhone: string): string {
    const cleaned = rawPhone.replace(/[\s\-()+]/g, '');

    // 10-digit Indian standard mobile number -> prefix with 91
    if (cleaned.length === 10 && /^[6-9]\d{9}$/.test(cleaned)) {
      return `91${cleaned}`;
    }

    // 11-digit starting with 0 (e.g. 09876543210)
    if (cleaned.length === 11 && cleaned.startsWith('0')) {
      return `91${cleaned.substring(1)}`;
    }

    // Already 12 digits starting with 91 (e.g. 919876543210)
    if (cleaned.length === 12 && cleaned.startsWith('91')) {
      return cleaned;
    }

    // Return cleaned digits for other international codes
    return cleaned;
  }

  /**
   * Get current MSG91 AuthKey from environment or config
   */
  public getAuthKey(): string {
    return (
      this.configService.get<string>('MSG91_AUTH_KEY') ||
      process.env.MSG91_AUTH_KEY ||
      this.configService.get<string>('MSG091_AUTH_KEY') ||
      process.env.MSG091_AUTH_KEY ||
      ''
    ).trim();
  }

  /**
   * Get DLT / MSG91 Approved Sender ID (e.g. ADHOCX)
   */
  public getSenderId(): string {
    return (
      this.configService.get<string>('MSG91_SENDER_ID') ||
      process.env.MSG91_SENDER_ID ||
      ''
    ).trim();
  }

  /**
   * Check if MSG91 is enabled and configured with an AuthKey
   */
  public isConfigured(): boolean {
    // Never deliver real SMS from a test run, even if an AuthKey leaked into the environment.
    // Unit tests that MOCK fetch opt in with MSG91_SEND_IN_TEST=true to exercise the HTTP path.
    if (process.env.NODE_ENV === 'test' && process.env.MSG91_SEND_IN_TEST !== 'true') return false;
    const key = this.getAuthKey();
    const enabled =
      this.configService.get<string>('MSG91_ENABLED', 'true') !== 'false' &&
      process.env.MSG91_ENABLED !== 'false';

    return Boolean(key && key !== 'your_msg91_auth_key_here' && enabled);
  }

  /**
   * Get OTP Template ID from environment/config (MSG91_OTP_TEMPLATE_ID / TEMPLATE_ID).
   */
  public getOtpTemplateId(): string {
    return (
      this.configService.get<string>('MSG91_OTP_TEMPLATE_ID') ||
      process.env.MSG91_OTP_TEMPLATE_ID ||
      this.configService.get<string>('TEMPLATE_ID') ||
      process.env.TEMPLATE_ID ||
      ''
    ).trim();
  }

  /**
   * Send OTP via MSG91 Flow API.
   * Matches DLT template `OTP_ADHOCX` with variable `##num##`.
   */
  async sendOtp(rawPhone: string, otp: string): Promise<Msg91SendOtpResult> {
    const mobile = this.normalizePhone(rawPhone);
    const authKey = this.getAuthKey();
    const templateId = this.getOtpTemplateId();
    const sender = this.getSenderId();
    const isProd = process.env.NODE_ENV === 'production';

    // 1. Fallback to simulation if AuthKey is not yet configured
    if (!this.isConfigured()) {
      this.logger.warn(
        `⚠️ [MSG91 SIMULATED] AuthKey not set or MSG91 disabled. Simulating SMS dispatch to: ${mobile} | OTP: ${otp} | Template: ${templateId}`,
      );
      return {
        success: true,
        messageId: `msg91_sim_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        simulated: true,
      };
    }

    // 2. Dispatch real SMS via MSG91 Flow API
    const isTest = process.env.NODE_ENV === 'test';
    const payload: Msg91FlowPayload = {
      template_id: templateId,
      short_url: '0',
      ...(sender ? { sender } : {}),
      recipients: [
        {
          mobiles: mobile,
          num: otp, // matches template ##num##
          otp,      // fallback alias
          code: otp, // fallback alias
        },
      ],
    };

    try {
      this.logger.log(
        `📤 [MSG91 SENDING] Dispatching OTP SMS to: ${mobile} using template: ${templateId}`,
      );

      const response = await fetch(this.flowUrl, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const responseData: any = await response.json().catch(() => null);

      // Trigger dedicated MSG91 high-priority OTP route as well to guarantee immediate cellular carrier delivery
      if (!isTest) {
        try {
          const otpEndpoint = `${this.otpUrl}?template_id=${encodeURIComponent(templateId)}&mobile=${encodeURIComponent(mobile)}&otp=${encodeURIComponent(otp)}&otp_expiry=10`;
          await fetch(otpEndpoint, {
            method: 'POST',
            headers: {
              authkey: authKey,
              'content-type': 'application/json',
              accept: 'application/json',
            },
            body: JSON.stringify({ otp, num: otp }),
          }).catch(() => null);
        } catch (_) {}
      }

      if (response.ok && responseData?.type !== 'error') {
        const messageId =
          responseData?.message ||
          `msg91_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        this.logger.log(
          `✅ [MSG91 SENT] OTP SMS delivered successfully to ${mobile} | MsgID: ${messageId}`,
        );

        return {
          success: true,
          messageId,
          response: responseData,
          simulated: false,
        };
      }

      // Handle MSG91 error response (e.g. IP whitelist rejection, unapproved template, insufficient balance)
      const errorMsg =
        responseData?.message ||
        `MSG91 HTTP ${response.status}: ${response.statusText}`;

      this.logger.error(
        `❌ [MSG91 DISPATCH FAILED] To: ${mobile} | Status: ${response.status} | Error: ${JSON.stringify(responseData || errorMsg)}`,
      );

      // In non-production or test environments, always log the OTP code to allow developer login
      if (!isProd) {
        this.logger.warn(
          `📱 [MSG91 DEV FALLBACK] Mobile: ${mobile} | Generated OTP: ${otp} (Use this code to test login)`,
        );
      }

      return {
        success: false,
        messageId: `msg91_err_${Date.now()}`,
        response: responseData,
        error: typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg),
        simulated: false,
      };
    } catch (err: any) {
      this.logger.error(
        `❌ [MSG91 EXCEPTION] Failed to connect to MSG91 API: ${err.message}`,
      );

      if (!isProd) {
        this.logger.warn(
          `📱 [MSG91 DEV FALLBACK] Mobile: ${mobile} | Generated OTP: ${otp} (Use this code to test login)`,
        );
      }

      return {
        success: false,
        messageId: `msg91_exc_${Date.now()}`,
        error: err.message,
        simulated: false,
      };
    }
  }

  /**
   * Get the DLT-approved MSG91 flow template ID used for SOS emergency
   * alerts to employee emergency contacts (MSG91_SOS_TEMPLATE_ID).
   * Falls back to the configured SMS/OTP template (MSG91_OTP_TEMPLATE_ID)
   * when no separate SOS template ID is configured so live sends stay active.
   */
  public getSosTemplateId(): string {
    const explicit = (
      this.configService.get<string>('MSG91_SOS_TEMPLATE_ID') ||
      process.env.MSG91_SOS_TEMPLATE_ID ||
      ''
    ).trim();
    return explicit || this.getOtpTemplateId();
  }

  /**
   * Send an arbitrary approved MSG91 flow template to a single recipient.
   * `variables` are injected as template variables (##var## placeholders).
   * Falls back to a simulated success when MSG91 is not configured so SOS
   * flows never break in dev/test environments.
   */
  async sendTemplateSms(
    rawPhone: string,
    templateId: string,
    variables: Record<string, string> = {},
  ): Promise<Msg91SendOtpResult> {
    const mobile = this.normalizePhone(rawPhone);
    const authKey = this.getAuthKey();
    const sender = this.getSenderId();
    const cleanTemplateId = (templateId || '').trim();

    if (!this.isConfigured() || !cleanTemplateId) {
      this.logger.warn(
        `⚠️ [MSG91 SIMULATED] Template SMS to: ${mobile} | Template: ${cleanTemplateId || 'UNSET'} | Vars: ${JSON.stringify(variables)}`,
      );
      return {
        success: true,
        messageId: `msg91_sim_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        simulated: true,
      };
    }

    const payload: Msg91FlowPayload = {
      template_id: cleanTemplateId,
      short_url: '0',
      ...(sender ? { sender } : {}),
      recipients: [
        {
          mobiles: mobile,
          ...variables,
        },
      ],
    };

    try {
      this.logger.log(
        `📤 [MSG91 SENDING] Template SMS to: ${mobile} using template: ${cleanTemplateId}`,
      );

      const response = await fetch(this.flowUrl, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const responseData: any = await response.json().catch(() => null);

      if (response.ok && responseData?.type !== 'error') {
        const messageId =
          responseData?.message ||
          `msg91_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        this.logger.log(
          `✅ [MSG91 SENT] Template SMS delivered to ${mobile} | MsgID: ${messageId}`,
        );

        return {
          success: true,
          messageId,
          response: responseData,
          simulated: false,
        };
      }

      const errorMsg =
        responseData?.message ||
        `MSG91 HTTP ${response.status}: ${response.statusText}`;

      this.logger.error(
        `❌ [MSG91 TEMPLATE DISPATCH FAILED] To: ${mobile} | Status: ${response.status} | Error: ${JSON.stringify(responseData || errorMsg)}`,
      );

      return {
        success: false,
        messageId: `msg91_err_${Date.now()}`,
        response: responseData,
        error: typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg),
        simulated: false,
      };
    } catch (err: any) {
      this.logger.error(
        `❌ [MSG91 TEMPLATE EXCEPTION] Failed to connect to MSG91 API: ${err.message}`,
      );
      return {
        success: false,
        messageId: `msg91_exc_${Date.now()}`,
        error: err.message,
        simulated: false,
      };
    }
  }

  /**
   * Convenience wrapper for SOS emergency alerts to a contact's phone.
   * Variables expected by the approved SOS DLT template (##var## style):
   *   name            - emergency contact's name
   *   employee_name   - employee who triggered the SOS
   *   employee_phone  - employee's registered phone
   *   location        - Google Maps URL of the alert coordinates
   *   time            - human-readable alert timestamp
   *   alert_id        - SOS alert identifier
   */
  async sendSosAlertSms(
    rawPhone: string,
    vars: {
      name: string;
      employeeName: string;
      employeePhone: string;
      location: string;
      time: string;
      alertId: string;
    },
  ): Promise<Msg91SendOtpResult> {
    const templateId = this.getSosTemplateId();
    const otpTemplateId = this.getOtpTemplateId();
    const templateVars: Record<string, string> = {
      name: vars.name,
      employee_name: vars.employeeName,
      employee_phone: vars.employeePhone,
      location: vars.location,
      time: vars.time,
      alert_id: vars.alertId,
    };

    // When reusing the existing SMS/OTP template, also populate its num/otp/code placeholders
    // with a concise 30-char DLT-safe SOS summary so variable substitution never renders blank.
    if (templateId && otpTemplateId && templateId === otpTemplateId) {
      const sosSummary = `SOS ${vars.employeePhone || vars.alertId}`.trim().slice(0, 30);
      templateVars.num = sosSummary;
      templateVars.otp = sosSummary;
      templateVars.code = sosSummary;
    }

    return this.sendTemplateSms(rawPhone, templateId, templateVars);
  }

}
