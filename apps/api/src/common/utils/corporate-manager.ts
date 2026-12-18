import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@adhocx/contracts';

export function normalizeCorporateManagerRole(role: unknown): string | undefined {
  const normalized = String(role ?? '').trim().toUpperCase();
  if (!normalized) return undefined;
  return ['MANAGER', 'CORP_MANAGER'].includes(normalized) ? UserRole.CORPORATE_MANAGER : normalized;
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

export function corporateManagerOfficeScope(
  user?: { role?: unknown; corporateOfficeIds?: unknown } | null,
  fallback?: string[] | null,
): string[] | null {
  if (!isCorporateManagerRole(user?.role)) return fallback ?? null;
  const officeIds = Array.isArray(user?.corporateOfficeIds)
    ? user.corporateOfficeIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  return officeIds.length > 0 ? officeIds : fallback ?? null;
}
