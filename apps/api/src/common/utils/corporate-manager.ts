import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';

export function normalizeCorporateManagerRole(role: unknown): string | undefined {
  const normalized = String(role ?? '').trim().toUpperCase();
  if (!normalized) return undefined;
  return normalized === 'CORP_MANAGER' ? UserRole.CORPORATE_MANAGER : normalized;
}

export function isCorporateManagerRole(role: unknown): boolean {
  return normalizeCorporateManagerRole(role) === UserRole.CORPORATE_MANAGER;
}

export function corporateManagerUserId(user?: {
  role?: unknown;
  id?: unknown;
  sub?: unknown;
} | null): string | undefined {
  if (!isCorporateManagerRole(user?.role)) return undefined;

  const userId = user?.id || user?.sub;
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new ForbiddenException('Authenticated corporate manager identity is missing');
  }
  return userId;
}
