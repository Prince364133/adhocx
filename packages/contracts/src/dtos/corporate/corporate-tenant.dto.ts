import { CorporateTenantStatus, CorporateGender, CorporateRole } from '../../enums';

export interface CreateCorporateTenantDto {
  code: string;
  name: string;
  legalEntityName: string;
  gstin?: string;
  cin?: string;
  industry?: string;
  website?: string;
  registeredAddress?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  country?: string;
  primaryContactName?: string;
  primaryContactEmail?: string;
  primaryContactPhone?: string;
  createPortalAdmin?: boolean;
  portalAdminPassword?: string;
  billingAddress?: string;
  billingSameAsRegistered?: boolean;
  officeName?: string;
  officeLatitude?: number;
  officeLongitude?: number;
}

export interface OnboardCorporateOfficeInputDto {
  code: string;
  name: string;
  addressText: string;
  latitude?: number;
  longitude?: number;
}

export interface OnboardCorporateAdminInputDto {
  fullName: string;
  email: string;
  phone: string;
  password?: string;
  corporateRole?: CorporateRole;
}

export interface OnboardCorporatePolicyInputDto {
  cancelCutoffHours?: number;
  maxRideMinutes?: number;
  defaultVehicleCategory?: string;
  defaultCapacity?: number;
  officeRadiusKm?: number;
  maxRouteDistanceKm?: number;
  maxDetourRatio?: number;
  routingPreference?: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL';
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  escalationLeadMinutes?: number;
  officeArrivalBufferMinutes?: number;
  stopDwellMinutes?: number;
  approachLeadMinutes?: number;
  dispatchWindowMinutes?: number;
  dispatchRetryIntervalMinutes?: number;
  searchRadiusKm?: number;
  nightShiftStart?: string;
  nightShiftEnd?: string;
}

export interface OnboardCorporateShiftInputDto {
  name: string;
  loginTime: string;
  logoutTime: string;
  weekdays?: number[];
  isOvernight?: boolean;
}

export interface OnboardCorporateCompanyDto {
  code: string;
  name: string;
  legalEntityName: string;
  gstin?: string;
  status?: CorporateTenantStatus;
  office: OnboardCorporateOfficeInputDto;
  adminUser: OnboardCorporateAdminInputDto;
  policy?: OnboardCorporatePolicyInputDto;
  shiftTemplate?: OnboardCorporateShiftInputDto;
}

export interface UpdateCorporateTenantDto extends Partial<Omit<CreateCorporateTenantDto, 'code' | 'createPortalAdmin' | 'portalAdminPassword'>> {
  status?: CorporateTenantStatus;
  logoUrl?: string | null;
}

export interface UpdateCorporateTenantProfileDto {
  name: string;
  legalEntityName: string;
  gstin?: string | null;
  industry?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  registeredAddress?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  country?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  primaryContactPhone?: string | null;
  cin?: string | null;
  registeredBusinessAddress?: string | null;
  billingAddress?: string | null;
  billingSameAsRegistered?: boolean;
}

export interface CreateCorporateOfficeDto {
  code: string;
  name: string;
  addressText: string;
  latitude: number;
  longitude: number;
  city?: string;
  state?: string;
  pinCode?: string;
  country?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  isActive?: boolean;
}

export interface UpdateCorporateOfficeDto extends Partial<CreateCorporateOfficeDto> {}

export interface CreateCorporateTransportZoneDto {
  officeId: string;
  code: string;
  name: string;
  description?: string;
  serviceArea: string;
  pickupLocations?: string[];
  dropLocations?: string[];
  isActive?: boolean;
}

export interface UpdateCorporateTransportZoneDto extends Partial<CreateCorporateTransportZoneDto> {
  officeId?: string;
}

export interface CreateCorporateEmployeeDto {
  officeId?: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  temporaryPassword?: string;
  gender?: CorporateGender;
  managerUserId?: string;
  department?: string;
  costCenter?: string;
  homeAddress: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
}

export interface UpdateCorporateEmployeeDto {
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  gender?: CorporateGender;
  officeId?: string;
  department?: string;
  costCenter?: string;
  homeAddress?: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
  isActive?: boolean;
  managerUserId?: string | null;
}

export interface SetEmployeeManagerAccessDto {
  /** Corporate role to grant (CORP_SUPER_ADMIN, HR, TRANSPORT, FINANCE, SAFETY, READ_ONLY).
   *  Pass null to remove manager access and return the login to EMPLOYEE. */
  corporateRole?: string | null;
  /** Office scope for the granted role; empty/omitted = all offices of the tenant. */
  officeIds?: string[];
}

export interface CreateEmployeeLocationDto {
  addressText: string;
  landmark?: string;
  latitude: number;
  longitude: number;
  isDefault?: boolean;
}
