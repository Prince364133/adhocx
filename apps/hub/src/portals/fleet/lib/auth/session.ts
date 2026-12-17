import type { FleetAuthUserDto } from '@adhocx/contracts';
import {
  clearPortalSession,
  getPortalToken,
  getPortalUser,
  setPortalSession,
} from '../../../../lib/auth/hubSession';

export function getFleetToken(): string | null {
  return getPortalToken('fleet');
}

export function getStoredFleetUser(): FleetAuthUserDto | null {
  return getPortalUser('fleet') as unknown as FleetAuthUserDto | null;
}

export function setFleetSession(accessToken: string, user: FleetAuthUserDto): void {
  setPortalSession('fleet', accessToken, user as unknown as Record<string, unknown> & { id: string; role: string });
}

export function clearFleetSession(): void {
  clearPortalSession('fleet');
}
