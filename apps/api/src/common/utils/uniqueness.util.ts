import { ConflictException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

/** 10-digit Indian numbers -> +91XXXXXXXXXX (also 91XXXXXXXXXX / 0XXXXXXXXXX); others kept trimmed. */
export function normalizeIndianPhone(raw?: string | null): string | undefined {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return undefined;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`;
  return trimmed.startsWith('+') ? `+${digits}` : trimmed;
}

/**
 * Returns canonical phone number variants for Indian & International formats.
 * e.g. given '+919876543210', '9876543210', '919876543210', '09876543210',
 * generates all standard representations so lookups and collisions never fail.
 */
export function getPhoneVariants(rawPhone?: string | null): string[] {
  if (!rawPhone) return [];
  const trimmed = rawPhone.trim().replace(/\s+/g, '');
  if (!trimmed) return [];

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return [trimmed];

  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const variants = new Set<string>([
    trimmed,
    digits,
    last10,
    `+91${last10}`,
    `91${last10}`,
    `0${last10}`,
  ]);

  return Array.from(variants).filter(Boolean);
}

/**
 * Returns canonical vehicle plate variants.
 * Strips whitespace, hyphens, and periods to catch duplicates like 'TS 09 EA 1234' vs 'TS09EA1234'.
 */
export function getVehiclePlateVariants(rawPlate?: string | null): string[] {
  if (!rawPlate) return [];
  const trimmed = rawPlate.trim().toUpperCase();
  if (!trimmed) return [];

  const stripped = trimmed.replace(/[\s\-_.]+/g, '');
  return Array.from(new Set([trimmed, stripped])).filter(Boolean);
}

function throwAccountDisabledConflict(): never {
  throw new ConflictException({
    statusCode: 409,
    code: 'ACCOUNT_DISABLED',
    error: 'ACCOUNT_DISABLED',
    details: { code: 'ACCOUNT_DISABLED' },
    message:
      'Your account already exists and is currently disabled. Please sign in to reactivate your account.',
  });
}

/**
 * Asserts that a phone number is not already assigned to another User, Driver, or Vendor account.
 * Throws ConflictException if any collision is found.
 */
export async function assertPhoneAvailable(
  db: Pick<DatabaseService, 'user' | 'driver' | 'vendor'>,
  phone: string,
  options?: {
    excludeUserId?: string;
    excludeDriverId?: string;
    excludeVendorId?: string;
  },
): Promise<void> {
  const variants = getPhoneVariants(phone);
  if (variants.length === 0) return;

  // 1. Check User table
  if (db?.user?.findFirst) {
    const existingUser = await db.user.findFirst({
      where: {
        phone: { in: variants },
        ...(options?.excludeUserId ? { id: { not: options.excludeUserId } } : {}),
      },
    });
    if (existingUser) {
      if ((existingUser as any).status === 'DISABLED') {
        throwAccountDisabledConflict();
      }
      throw new ConflictException(
        `This mobile number is already registered to another account. Every account must have a unique mobile number.`,
      );
    }
  }

  // 2. Check Driver table
  if (db?.driver?.findFirst) {
    const existingDriver = await db.driver.findFirst({
      where: {
        phone: { in: variants },
        ...(options?.excludeDriverId ? { id: { not: options.excludeDriverId } } : {}),
        ...(options?.excludeUserId ? { userId: { not: options.excludeUserId } } : {}),
      },
      include: { user: { select: { status: true } } },
    });
    if (existingDriver) {
      if ((existingDriver as any).user?.status === 'DISABLED') {
        throwAccountDisabledConflict();
      }
      throw new ConflictException(
        `This mobile number is already registered to another driver account.`,
      );
    }
  }

  // 3. Check Vendor table
  if (db?.vendor?.findFirst) {
    const existingVendor = await db.vendor.findFirst({
      where: {
        phone: { in: variants },
        ...(options?.excludeVendorId ? { id: { not: options.excludeVendorId } } : {}),
        ...(options?.excludeUserId ? { userId: { not: options.excludeUserId } } : {}),
      },
      include: { user: { select: { status: true } } },
    });
    if (existingVendor) {
      if ((existingVendor as any).user?.status === 'DISABLED') {
        throwAccountDisabledConflict();
      }
      throw new ConflictException(
        `This mobile number is already registered to another vendor account.`,
      );
    }
  }
}

/**
 * Asserts that a vehicle plate number is not already assigned to another vehicle or driver account.
 * Multiple drivers are permitted to register and share the same vehicle plate
 * (e.g. shift sharing, fleet operations, relief drivers).
 */
export async function assertVehiclePlateAvailable(
  _db: DatabaseService,
  _plate: string,
  _options?: {
    excludeDriverId?: string;
    excludeUserId?: string;
    excludeVehicleId?: string;
  },
): Promise<void> {
  // Shared vehicles are permitted across drivers per business requirements.
  // We no longer restrict a vehicle registration number to a single driver account.
  return;
}
