import { ForbiddenException } from '@nestjs/common';

export interface FleetDriverLike {
  fleetId?: string | null;
  isFleetDriver?: boolean | null;
  role?: string | null;
  driverProfile?: {
    fleetId?: string | null;
    isFleetDriver?: boolean | null;
    role?: string | null;
  } | null;
}

export function isFleetDriverRecord(driver: FleetDriverLike | null | undefined): boolean {
  if (!driver) return false;
  if (driver.isFleetDriver === true) return true;
  if (driver.fleetId && String(driver.fleetId).trim().length > 0) return true;
  if (String(driver.role ?? '').trim().toUpperCase() === 'FLEET_DRIVER') return true;
  if (driver.driverProfile) {
    return isFleetDriverRecord(driver.driverProfile);
  }
  return false;
}

export function assertNotFleetDriverFinanceRestricted(
  driver: FleetDriverLike | null | undefined,
): void {
  if (isFleetDriverRecord(driver)) {
    throw new ForbiddenException({
      errorCode: 'FLEET_DRIVER_FINANCE_RESTRICTED',
      message: 'Financial details, wallet, rate cards, and payouts are managed by your fleet.',
    });
  }
}

const PRICING_KEYS = [
  'offeredRate',
  'offeredEarnings',
  'offeredPrice',
  'driverRate',
  'fare',
  'farePaise',
  'payoutPaise',
  'driverEarnings',
  'totalDriverEarnings',
  'netEarnings',
  'pricingSnapshot',
  'rate',
  'payoutAmount',
  'driverPayout',
  'driverPayoutPaise',
  'driverPayoutRupees',
  'rewardAmount',
] as const;

export function redactPricingFieldsForFleetDriver<T extends Record<string, any>>(payload: T): T {
  const out: Record<string, any> = { ...payload };
  for (const key of PRICING_KEYS) {
    delete out[key];
  }
  if (out.requirement && typeof out.requirement === 'object') {
    const reqCopy = { ...out.requirement };
    for (const key of ['ratePerVehicle', 'driverRate', 'driverEarnings', 'offeredRate', 'pricingSnapshot']) {
      delete reqCopy[key];
    }
    out.requirement = reqCopy;
  }
  return out as T;
}
