import { registerAs } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';

/** Per-process local-development secrets; production always requires explicit environment values. */
export const DEV_JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
export const DEV_JWT_REFRESH_SECRET = randomBytes(32).toString('hex');

const KNOWN_WEAK_SECRET_HASHES = new Set([
  '3871a3a7431cbb110f9b9970db03f18f62347c7af83573f2e40ef573698d09c6',
  '55e7adc78cc5ac116d928b623f0b40ee071bedaadd43f42a6a4a126c848c8802',
  'b948da2399a265ae878ab4fcf80d5695f656847c10c44892d0329ec49aa51c24',
  'c774cca2ffe498bd4036bd562d96a6fa385fc8b56fc232d4bfb8286494a48bb6',
]);

/**
 * Resolves a JWT signing secret. In production a missing, published or short secret stops the API
 * from booting: with a fallback, anyone who has read this repository could sign valid tokens.
 */
export function resolveJwtSecret(kind: 'access' | 'refresh', env: NodeJS.ProcessEnv = process.env): string {
  const value = kind === 'access' ? env.JWT_ACCESS_SECRET || env.JWT_SECRET : env.JWT_REFRESH_SECRET;
  if (env.NODE_ENV === 'production') {
    const name = kind === 'access' ? 'JWT_ACCESS_SECRET' : 'JWT_REFRESH_SECRET';
    if (!value) throw new Error(`${name} must be set in production`);
    const fingerprint = createHash('sha256').update(value).digest('hex');
    if (
      value === DEV_JWT_ACCESS_SECRET ||
      value === DEV_JWT_REFRESH_SECRET ||
      KNOWN_WEAK_SECRET_HASHES.has(fingerprint)
    ) {
      throw new Error(`${name} is a published development value; set a real secret`);
    }
    if (value.length < 32) throw new Error(`${name} must be at least 32 characters in production`);
    return value;
  }
  return value || (kind === 'access' ? DEV_JWT_ACCESS_SECRET : DEV_JWT_REFRESH_SECRET);
}

export default registerAs('auth', () => ({
  jwtAccessSecret: resolveJwtSecret('access'),
  jwtRefreshSecret: resolveJwtSecret('refresh'),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '7d',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '90d',
  otpExpirySeconds: parseInt(process.env.OTP_EXPIRY_SECONDS || '300', 10),
  otpResendDelaySeconds: parseInt(process.env.OTP_RESEND_DELAY_SECONDS || '30', 10),
}));
