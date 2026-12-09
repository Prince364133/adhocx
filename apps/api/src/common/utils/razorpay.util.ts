import { BadRequestException, Logger } from '@nestjs/common';
import * as crypto from 'crypto';

export type RazorpayKeyMode = 'LIVE' | 'TEST' | 'MOCK' | 'MISSING';

export interface RazorpayResolvedConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  mode: RazorpayKeyMode;
  keyPrefix: string;
  isConfigured: boolean;
  isWebhookConfigured: boolean;
}

export interface RazorpayGatewayHealthReport {
  configured: boolean;
  webhookConfigured: boolean;
  mode: RazorpayKeyMode;
  keyPrefix: string;
  connected: boolean;
  httpStatus: number | null;
  requestId: string | null;
  diagnosis:
    | 'OK'
    | 'NOT_CONFIGURED'
    | 'MOCK_KEYS'
    | 'ACCESS_DENIED_ACCOUNT_OR_IP'
    | 'AUTH_FAILED'
    | 'GATEWAY_ERROR'
    | 'NETWORK_ERROR';
  hint: string;
}

export interface CreateRazorpayOrderParams {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string | number>;
  contextLabel?: string;
}

/**
 * Strips leading/trailing whitespace and matching single/double quotes copied
 * into `.env` files or CI secrets.
 */
export function normalizeEnvSecret(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  const unquoted = trimmed.replace(/^(['"])(.*)\1$/, '$2');
  return unquoted.trim();
}

/**
 * Resolves and normalizes Razorpay credentials from environment variables.
 */
export function resolveRazorpayConfig(): RazorpayResolvedConfig {
  const keyId = normalizeEnvSecret(process.env.RAZORPAY_KEY_ID);
  const keySecret = normalizeEnvSecret(process.env.RAZORPAY_KEY_SECRET);
  const webhookSecret =
    normalizeEnvSecret(process.env.RAZORPAY_WEBHOOK_SECRET) ||
    normalizeEnvSecret(process.env.PAYMENT_WEBHOOK_SECRET);

  let mode: RazorpayKeyMode = 'MISSING';
  if (keyId.includes('Mock') || keyId.includes('AdhocXMock')) {
    mode = 'MOCK';
  } else if (keyId.startsWith('rzp_live_')) {
    mode = 'LIVE';
  } else if (keyId.startsWith('rzp_test_')) {
    mode = 'TEST';
  } else if (keyId.length > 0) {
    mode = 'TEST';
  }

  const keyPrefix = keyId.length > 13 ? `${keyId.slice(0, 13)}...` : keyId;
  const isConfigured = Boolean(keyId && keySecret && mode !== 'MOCK');

  return {
    keyId,
    keySecret,
    webhookSecret,
    mode,
    keyPrefix,
    isConfigured,
    isWebhookConfigured: Boolean(webhookSecret),
  };
}

/**
 * Constant-time HMAC-SHA256 verification for Razorpay Checkout `orderId|paymentId`.
 */
export function verifyRazorpayPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  rawSecret: string,
): boolean {
  const secret = normalizeEnvSecret(rawSecret);
  if (!secret || !orderId || !paymentId || !signature) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = Buffer.from(signature.trim(), 'hex');
    return (
      expectedBuf.length === actualBuf.length &&
      expectedBuf.length > 0 &&
      crypto.timingSafeEqual(expectedBuf, actualBuf)
    );
  } catch {
    return false;
  }
}

export function interpretRazorpayError(
  status: number,
  rawBody: string,
  mode: RazorpayKeyMode,
): {
  code?: string;
  description?: string;
  reason?: string;
  diagnosis: RazorpayGatewayHealthReport['diagnosis'];
  userMessage: string;
  hint: string;
} {
  let code: string | undefined;
  let description: string | undefined;
  let reason: string | undefined;

  try {
    const parsed = JSON.parse(rawBody);
    const errObj = parsed?.error ?? parsed;
    if (errObj && typeof errObj === 'object') {
      code = typeof errObj.code === 'string' ? errObj.code.trim() : undefined;
      description = typeof errObj.description === 'string' ? errObj.description.trim() : undefined;
      reason = typeof errObj.reason === 'string' ? errObj.reason.trim() : undefined;
    }
  } catch {
    // rawBody was not JSON
  }

  const descLower = (description || rawBody || '').toLowerCase();

  if (status === 401 || descLower.includes('authentication failed')) {
    return {
      code,
      description,
      reason,
      diagnosis: 'AUTH_FAILED',
      userMessage:
        'Payment gateway authentication failed. Please contact support to verify payment credentials.',
      hint: `Razorpay rejected Basic Auth in ${mode} mode. Verify RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET match an active key pair in Razorpay Dashboard -> Account & Settings -> API Keys.`,
    };
  }

  if (
    descLower.includes('access denied') ||
    descLower.includes('ip_not_allowed') ||
    status === 403
  ) {
    return {
      code,
      description,
      reason,
      diagnosis: 'ACCESS_DENIED_ACCOUNT_OR_IP',
      userMessage:
        'Payment gateway access is currently restricted by Razorpay. Please check Razorpay Dashboard Live activation, KYC status, or server IP whitelist.',
      hint: `Razorpay recognized the ${mode} key but denied API access (HTTP ${status}: ${code ?? 'BAD_REQUEST_ERROR'}). Check in Razorpay Dashboard: (1) Account & Settings -> IP Whitelist / Security allowlist for the EC2 outbound IP, (2) Live Mode activation / KYC / compliance holds, and (3) whether this API key is active and permitted for Orders.`,
    };
  }

  const cleanDescription =
    description && description.toLowerCase() !== 'na' && description.toLowerCase() !== 'undefined'
      ? description
      : 'Unable to initiate payment with Razorpay right now. Please try again shortly.';

  return {
    code,
    description,
    reason,
    diagnosis: 'GATEWAY_ERROR',
    userMessage: cleanDescription,
    hint: `Razorpay returned HTTP ${status} (${code ?? 'UNKNOWN'}): ${description || rawBody}`,
  };
}

/**
 * Creates a Razorpay Order (`POST /v1/orders`) with normalized credentials,
 * request timeout, full server diagnostics, and clean user-facing errors.
 */
export async function createRazorpayOrder(
  params: CreateRazorpayOrderParams,
  logger: Logger,
): Promise<{ orderId: string; keyId: string; rzpData: any }> {
  const cfg = resolveRazorpayConfig();
  if (!cfg.isConfigured) {
    throw new BadRequestException(
      'Razorpay API keys (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET) are not configured in the server environment. Please configure your live/test Razorpay API credentials in .env to initiate payments.',
    );
  }

  const contextLabel = params.contextLabel || 'order';

  try {
    const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(params.amountInr * 100), // in paise
        currency: 'INR',
        receipt: params.receipt,
        ...(params.notes ? { notes: params.notes } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const errText = await res.text();
      const requestId = res.headers?.get?.('x-razorpay-request-id') ?? null;
      const interpreted = interpretRazorpayError(res.status, errText, cfg.mode);
      logger.error(
        `Razorpay ${contextLabel} failed [status=${res.status}, mode=${cfg.mode}, keyPrefix=${cfg.keyPrefix}, requestId=${requestId ?? 'none'}, diagnosis=${interpreted.diagnosis}]: ${errText} | Hint: ${interpreted.hint}`,
      );
      throw new BadRequestException(interpreted.userMessage);
    }

    const rzpData = (await res.json()) as any;
    const orderId = rzpData?.id;
    if (!orderId || typeof orderId !== 'string') {
      logger.error(
        `Razorpay ${contextLabel} returned 2xx without order id [mode=${cfg.mode}, keyPrefix=${cfg.keyPrefix}]`,
      );
      throw new BadRequestException('Payment gateway did not return an order reference. Please try again.');
    }

    return {
      orderId,
      keyId: cfg.keyId,
      rzpData,
    };
  } catch (err: any) {
    if (err instanceof BadRequestException) {
      throw err;
    }
    logger.error(
      `Razorpay ${contextLabel} network exception [mode=${cfg.mode}, keyPrefix=${cfg.keyPrefix}]: ${err?.message || err}`,
    );
    throw new BadRequestException(
      `Could not connect to Razorpay payment gateway: ${err?.message || 'Network timeout'}`,
    );
  }
}

/**
 * Runs a safe read-only `GET /v1/orders?count=1` probe against Razorpay
 * from the active server container to verify key validity, mode, and IP/account access.
 */
export async function checkRazorpayGatewayHealth(
  logger?: Logger,
): Promise<RazorpayGatewayHealthReport> {
  const cfg = resolveRazorpayConfig();

  if (cfg.mode === 'MOCK') {
    return {
      configured: false,
      webhookConfigured: cfg.isWebhookConfigured,
      mode: 'MOCK',
      keyPrefix: cfg.keyPrefix,
      connected: false,
      httpStatus: null,
      requestId: null,
      diagnosis: 'MOCK_KEYS',
      hint: 'Mock Razorpay keys are set. Configure live or test keys in GitHub Secrets / .env.',
    };
  }

  if (!cfg.isConfigured) {
    return {
      configured: false,
      webhookConfigured: cfg.isWebhookConfigured,
      mode: 'MISSING',
      keyPrefix: cfg.keyPrefix,
      connected: false,
      httpStatus: null,
      requestId: null,
      diagnosis: 'NOT_CONFIGURED',
      hint: 'RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is missing on the server.',
    };
  }

  try {
    const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders?count=1', {
      method: 'GET',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });
    const requestId = res.headers?.get?.('x-razorpay-request-id') ?? null;

    if (res.ok) {
      return {
        configured: true,
        webhookConfigured: cfg.isWebhookConfigured,
        mode: cfg.mode,
        keyPrefix: cfg.keyPrefix,
        connected: true,
        httpStatus: res.status,
        requestId,
        diagnosis: 'OK',
        hint: `Razorpay ${cfg.mode} Orders API is reachable and authorized.`,
      };
    }

    const errText = await res.text();
    const interpreted = interpretRazorpayError(res.status, errText, cfg.mode);
    logger?.warn(
      `Razorpay health probe failed [status=${res.status}, diagnosis=${interpreted.diagnosis}]: ${interpreted.hint}`,
    );

    return {
      configured: true,
      webhookConfigured: cfg.isWebhookConfigured,
      mode: cfg.mode,
      keyPrefix: cfg.keyPrefix,
      connected: false,
      httpStatus: res.status,
      requestId,
      diagnosis: interpreted.diagnosis,
      hint: interpreted.hint,
    };
  } catch (err: any) {
    return {
      configured: true,
      webhookConfigured: cfg.isWebhookConfigured,
      mode: cfg.mode,
      keyPrefix: cfg.keyPrefix,
      connected: false,
      httpStatus: null,
      requestId: null,
      diagnosis: 'NETWORK_ERROR',
      hint: `Outbound HTTPS connection to api.razorpay.com failed: ${err?.message || err}`,
    };
  }
}
