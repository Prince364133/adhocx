/**
 * Response shapes of the corporate API, taken from the controllers / services under
 * apps/api/src/domains/corporate. Only the fields the portal renders are typed.
 * Money is integer paise serialised as a string.
 */

export type Direction = 'LOGIN' | 'LOGOUT';
export type GpsState = 'LIVE' | 'STALE' | 'OFFLINE';

export interface Paginated<T> {
  items: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface AuthUser {
  id: string;
  role: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  corporateTenantId?: string | null;
  corporateRole?: string | null;
  corporateOfficeIds?: string[];
  corporateEmployeeId?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  user: AuthUser;
}

export interface OtpRequestResponse {
  requestId: string;
  expiresAt: string;
  retryAfterSeconds: number;
  message?: string;
}

export interface Office {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  addressText: string;
  address?: string;
  city?: string;
  state?: string;
  pinCode?: string | null;
  pincode?: string;
  country?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  isActive?: boolean;
  geofenceRadiusMeters?: number;
  employeeCount?: number;
  latitude: string;
  longitude: string;
  _count?: { employees: number; routes: number };
}

export interface Tenant {
  id: string;
  code: string;
  name: string;
  legalEntityName?: string;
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
  status: string;
  offices?: Office[];
  _count?: {
    employees: number;
    routes: number;
    rosters: number;
    invoices: number;
  };
}

export interface CorporateRoutePolicy {
  tenantId: string;
  version: number | null;
  effectiveFrom: string | null;
  source: 'TENANT_POLICY' | 'DEFAULT';
  cancelCutoffHours: number;
  maxRideMinutes: number;
  defaultVehicleCategory: string;
  defaultCapacity: number;
  officeRadiusKm: number;
  maxRouteDistanceKm: number;
  maxDetourRatio: number;
  routingPreference: 'TRAFFIC_UNAWARE' | 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL';
  avoidTolls: boolean;
  avoidHighways: boolean;
  escalationLeadMinutes: number;
  officeArrivalBufferMinutes: number;
  stopDwellMinutes: number;
  approachLeadMinutes: number;
  dispatchWindowMinutes: number;
  dispatchRetryIntervalMinutes: number;
  searchRadiusKm: number;
  nightShiftStart: string;
  nightShiftEnd: string;
}

export type CreateCorporateRoutePolicyInput = Partial<
  Omit<CorporateRoutePolicy, 'tenantId' | 'version' | 'effectiveFrom' | 'source'>
> & { effectiveFrom?: string };

export interface CorporateVehicleCategory {
  vehicleType: string;
  maxSeats: number;
}

// ── Analytics ──────────────────────────────────────────────────────────────

export interface AnalyticsFilterEcho {
  tenantId: string;
  officeId: string | null;
  from: string;
  to: string;
  direction: Direction | null;
  shiftTime: string | null;
  timezone: string;
}

export interface Dashboard {
  asOf: string;
  filter: AnalyticsFilterEcho;
  trips: { total: number; byStatus: Record<string, number> };
  employeesServed: number;
  requests: {
    total: number;
    byStatus: Record<string, number>;
    cancelled: number;
    noShows: number;
    unserved: number;
  };
  punctuality: {
    graceMinutes: number;
    boardedStops: number;
    measuredStops: number;
    excludedNoArrival: number;
    onTimePickups: number;
    latePickups: number;
    onTimePct: number | null;
    avgDelayMinutes: number | null;
  };
  seatUtilisation: {
    completedRoutes: number;
    assignedSeats: number;
    capacitySeats: number;
    pct: number | null;
  };
  safety: { sosAlerts: number; byStatus: Record<string, number> };
}

export interface AttendanceRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  officeId: string;
  department: string | null;
  scheduledRides: number;
  boarded: number;
  noShows: number;
  cancellations: number;
  lateDays: number;
}

export interface AttendancePage {
  asOf: string;
  filter: AnalyticsFilterEcho;
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  items: AttendanceRow[];
}

// ── Employees ──────────────────────────────────────────────────────────────

export interface EmployeeLocation {
  id: string;
  addressText: string;
  landmark: string | null;
  latitude: string;
  longitude: string;
  isDefault: boolean;
  createdAt: string;
}

export interface EmployeePortalUser {
  role: string;
  corporateRole?: string | null;
  corporateOfficeIds?: string[] | null;
}

export interface Employee {
  id: string;
  tenantId: string;
  officeId: string;
  userId?: string | null;
  managerUserId?: string | null;
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  department: string | null;
  costCenter: string | null;
  isActive: boolean;
  status?: string;
  shiftSchedule?: string;
  createdAt: string;
  updatedAt: string;
  office?: { id: string; name: string; code: string } | null;
  user?: EmployeePortalUser | null;
  locations?: EmployeeLocation[];
  _count?: { transportRequests: number };
}

export interface DeleteEmployeeResult {
  id?: string;
  deleted: boolean;
  deactivated: boolean;
  message?: string;
  reason?: string;
}

export interface NoShowReactivationRequest {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  explanation: string;
  submittedAt: string;
  reviewedAt: string | null;
  managerNotes: string | null;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    phoneNumber: string;
    department: string | null;
    office: { name: string };
    routeStops: Array<{
      id: string;
      plannedEta: string;
      updatedAt: string;
      noShowReason: string | null;
      route: { shiftDate: string; direction: Direction };
    }>;
  };
}

export interface StopSummary {
  id: string;
  routeId: string;
  stopSequence: number;
  stopType?: string;
  plannedEta?: string;
  actualArrivalTime?: string | null;
  actualDepartureTime?: string | null;
  status: string;
  noShowReason?: string | null;
}

export interface EmployeeRequest {
  id: string;
  rosterId: string | null;
  scheduledDate: string;
  shiftTime: string;
  direction: Direction;
  status: string;
  routeStop: StopSummary | null;
}

export interface EmployeeRequestsResponse {
  employeeId: string;
  limit: number;
  items: EmployeeRequest[];
}

export interface CorporateManagerRequest {
  id: string;
  tenantId: string;
  employeeId: string;
  type: 'ID_UNBLOCK' | 'ADDRESS_CHANGE' | 'MANUAL_TRIP';
  status: 'PENDING' | 'PROCESSING' | 'APPROVED' | 'REJECTED';
  requestedAddress: string | null;
  pickupAddress: string | null;
  dropoffAddress: string | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
  reason: string | null;
  submittedById: string;
  reviewedById: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
  employee: Pick<Employee, 'id' | 'employeeCode' | 'fullName' | 'email' | 'phoneNumber'> & {
    isActive?: boolean;
    accessBlockedByNoShows?: boolean;
    locations?: Array<{ addressText: string; isDefault: boolean; createdAt: string }>;
    routeStops?: Array<{
      id: string;
      status: string;
      plannedEta: string;
      stopType: string;
    }>;
  };
}

export interface CorporateTenantPolicy {
  tenantId: string;
  version: number | null;
  effectiveFrom: string | null;
  source: 'TENANT_POLICY' | 'DEFAULT';
  cancelCutoffHours: number;
  defaultVehicleCategory: string;
  defaultCapacity: number;
  escalationLeadMinutes: number;
  officeArrivalBufferMinutes: number;
  stopDwellMinutes: number;
  approachLeadMinutes: number;
  dispatchWindowMinutes: number;
  dispatchRetryIntervalMinutes: number;
  // Route optimization settings
  pickupRadiusKm: number;
  maxRouteDistanceKm: number;
  maxDetourMinutes: number;
  avoidTolls: boolean;
  avoidHighways: boolean;
  considerTraffic: boolean;
}

export interface VehicleCategory {
  vehicleType: string;
  maxSeats: number;
}

export type CorporateEmployee = Employee;
export type CorporateRoute = RouteListItem;
export type CorporateRouteStop = RouteStop;
export type CorporateTenant = Tenant;
export type CorporateAnalyticsOverview = any;

export interface CostCenter {
  id?: string;
  code: string;
  name: string;
  department?: string;
  budget?: number;
  spent?: number;
}

export interface Department {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  departmentHead?: string | null;
  officeId?: string | null;
  description?: string | null;
  isActive: boolean;
  office?: { id: string; code: string; name: string } | null;
  _count?: { employees: number };
}

export interface TransportZone {
  id: string;
  tenantId: string;
  officeId: string;
  code: string;
  name: string;
  description?: string | null;
  serviceArea: string;
  pickupLocations: string[];
  dropLocations: string[];
  isActive: boolean;
  office?: { id: string; code: string; name: string; isActive?: boolean } | null;
}

export interface SafetyIncident {
  id: string;
  tenantId?: string;
  routeId?: string;
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
  title?: string;
  description?: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  resolvedAt?: string | null;
  resolutionNotes?: string | null;
  employee?: {
    id: string;
    fullName: string;
    employeeCode: string;
    phone?: string;
  } | null;
  driver?: {
    id: string;
    fullName: string;
    phone?: string;
  } | null;
  vehicle?: {
    registrationNumber: string;
  } | null;
}

// ── Rosters & scheduling ───────────────────────────────────────────────────

export interface RosterValidationError {
  rowNumber: number;
  field: string;
  invalidValue: unknown;
  message: string;
}

export interface RosterValidationResult {
  isValid: boolean;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  loginRequestsCount: number;
  logoutRequestsCount: number;
  errors: RosterValidationError[];
}

export interface RosterUploadResult {
  rosterId: string;
  tenantId: string;
  officeId: string;
  rosterDate: string;
  version?: number;
  status?: string;
  totalEmployeesProcessed: number;
  loginRequestsCreated?: number;
  logoutRequestsCreated?: number;
  duplicateRequestsSkipped?: number;
  entriesCreated?: number;
}

export interface Roster {
  id: string;
  tenantId: string;
  officeId: string;
  rosterDate: string;
  shiftTime: string;
  direction: Direction;
  status: string;
  passengerCount: number;
  version: number;
  approvedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  office?: { id: string; code: string; name: string; addressText?: string };
  _count?: { requests: number };
}

export interface RosterRequest {
  id: string;
  employeeId: string;
  scheduledDate: string;
  shiftTime: string;
  direction: Direction;
  status: string;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    email?: string;
    phoneNumber?: string;
    gender?: string;
    department?: string | null;
  };
  routeStop?: StopSummary | null;
}

export interface ShiftTemplate {
  id: string;
  name: string;
  loginTime: string;
  logoutTime: string;
  weekdays?: number[];
  employeeIds?: string[];
  managerUserId?: string | null;
  isOvernight: boolean;
  isActive: boolean;
  status?: string;
}

export interface ShiftCreationProgressEvent {
  step: 'shift' | 'routes' | 'complete';
  status: 'in_progress' | 'completed' | 'failed';
  message?: string;
}

export interface ShiftAssignmentImportIssue {
  row: number;
  employeeId?: string;
  email?: string;
  errors: string[];
}

export interface ShiftAssignmentImportResult {
  shiftId: string;
  totalRows: number;
  processedCount: number;
  addedCount: number;
  addedEmployeeIds: string[];
  duplicateRows: ShiftAssignmentImportIssue[];
  invalidRows: ShiftAssignmentImportIssue[];
}

export interface Holiday {
  id: string;
  officeId: string | null;
  holidayDate: string;
  name: string;
  office?: { id: string; name: string } | null;
}

// ── Routes & tracking ──────────────────────────────────────────────────────

export interface RouteListItem {
  id: string;
  tenantId: string;
  officeId: string;
  shiftDate: string;
  shiftTime: string;
  direction: Direction;
  vehicleCategory: string;
  maxCapacity: number;
  assignedPassengerCount: number;
  targetPickup1Time: string;
  targetOfficeArrivalTime: string;
  estDistanceMeters: number;
  estDurationSeconds: number;
  status: string;
  driverId?: string | null;
  vehicleId?: string | null;
  dispatchStatus?: string;
  dispatchAttempts?: number;
  dispatchWindowStartedAt?: string | null;
  lastDispatchAttemptAt?: string | null;
  dispatchFailureReason?: string | null;
  atRisk?: boolean;
  isEnabled?: boolean;
  disabledAt?: string | null;
  disabledReason?: string | null;
  officeArrivalAlertSentAt?: string | null;
  routeCode?: string;
  routeNumber?: string;
  vehiclePlate?: string;
  vehicleRegistration?: string;
  driverName?: string;
  driverPhone?: string;
  stopsCount?: number;
  plannedDurationMinutes?: number;
  plannedStartTime?: string | null;
  plannedEndTime?: string | null;
  actualStartTime?: string | null;
  tenant?: { id: string; code: string; name: string; legalEntityName?: string };
  office?: { id: string; code: string; name: string; addressText?: string; latitude?: number; longitude?: number };
  driver?: { id: string; fullName: string | null; name?: string | null; phone: string | null; rating?: number | null } | null;
  vehicle?: { id: string; registrationNumber: string; licensePlate?: string | null; model: string | null; vehicleType: string | null; capacity?: number | null } | null;
  stops?: RouteStop[];
  totalDistanceMeters?: number;
  _count?: { stops: number };
}

export interface RouteStop extends StopSummary {
  stopType: string;
  plannedEta: string;
  latitude: string | number;
  longitude: string | number;
  sequence?: number;
  locationName?: string;
  address?: string;
  addressText?: string | null;
  employeeName?: string | null;
  employeePhone?: string | null;
  dwellBufferSeconds?: number | null;
  plannedTime?: string;
  noShowReason?: string | null;
  reason?: string | null;
  updatedAt?: string | null;
  actualDepartureTime?: string | null;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    gender?: string;
    phoneNumber?: string;
    department?: string | null;
    managerUserId?: string | null;
  } | null;
  transportRequest?: { id: string; status: string } | null;
}

export interface RouteDirectionLeg {
  legIndex: number;
  fromStopId: string;
  fromSequence: number;
  fromType: string;
  fromLabel: string;
  fromAddress: string;
  fromLat: number;
  fromLng: number;
  fromPhone?: string | null;
  toStopId: string;
  toSequence: number;
  toType: string;
  toLabel: string;
  toAddress: string;
  toLat: number;
  toLng: number;
  toPhone?: string | null;
  dwellBufferSeconds: number;
  trafficDurationSeconds: number;
  trafficDurationMinutes: number;
  distanceMeters: number;
  distanceKm: number;
  plannedArrivalAtFrom?: string;
  plannedDepartFrom?: string;
  estimatedArrivalAtTo?: string;
}

export interface RouteDirectionsResult {
  routeId: string;
  trafficSource: 'GOOGLE_MAPS_LIVE_TRAFFIC' | 'ROAD_FACTOR_ESTIMATE';
  isRealRoad: boolean;
  totalDurationSeconds: number;
  totalDurationMinutes: number;
  totalDwellSeconds: number;
  totalTravelWithWaitMinutes: number;
  totalDistanceMeters: number;
  totalDistanceKm: number;
  encodedPolyline: string;
  decodedPath: Array<{ lat: number; lng: number }>;
  legs: RouteDirectionLeg[];
  refreshedAt: string;
}

export interface RouteDetail extends RouteListItem {
  office?: { id: string; code: string; name: string; addressText?: string; latitude?: number; longitude?: number };
  stops: RouteStop[];
  directions?: RouteDirectionsResult;
}

export interface RouteTracking {
  routeId: string;
  routeStatus: string;
  gpsState: GpsState;
  lastFixAgeSec: number | null;
  isLive: boolean;
  position: {
    lat: number;
    lng: number;
    speedKph: number | null;
    heading: number | null;
    accuracyM: number | null;
    recordedAt: string;
  } | null;
  source: 'CACHE' | 'HISTORY' | 'NONE';
  asOf: string;
}

export interface TimelineItem {
  kind: 'TRIP_EVENT' | 'ASSIGNMENT';
  id: string;
  at: string;
  type: string;
  stopId?: string | null;
  actorRole?: string | null;
  payload?: unknown;
}

export interface RouteTimeline {
  routeId: string;
  items: TimelineItem[];
  truncated: boolean;
}

// ── Safety & support ───────────────────────────────────────────────────────

export type CorporateSosStatus =
  | 'NEW'
  | 'ACTIVE'
  | 'ACKNOWLEDGED'
  | 'INVESTIGATING'
  | 'ESCALATED'
  | 'RESPONDED'
  | 'RESOLVED'
  | 'FALSE_ALARM';

export const OPEN_SOS_STATUSES: readonly CorporateSosStatus[] = [
  'NEW',
  'ACTIVE',
  'ACKNOWLEDGED',
  'INVESTIGATING',
  'ESCALATED',
  'RESPONDED',
];

export interface SosAlert {
  id: string;
  routeId: string;
  stopId: string | null;
  triggeredByRole: string;
  latitude: string;
  longitude: string;
  status: string;
  escalationLevel: number;
  autoEscalated: boolean;
  acknowledgedAt: string | null;
  escalatedAt: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
  createdAt: string;
  route?: {
    id: string;
    direction: Direction;
    shiftDate: string;
    shiftTime: string;
    driver?: {
      id: string;
      fullName: string | null;
      phone: string | null;
    } | null;
    office?: { id: string; name: string } | null;
  } | null;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  tenantId: string;
  employeeId: string | null;
  routeId: string | null;
  stopId?: string | null;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  assignedTeam?: string | null;
  assignedToUserId?: string | null;
  raisedByUserId?: string | null;
  resolvedByUserId?: string | null;
  corporateMessagesReadAt?: string | null;
  adminMessagesReadAt?: string | null;
  unreadForCorporate?: boolean;
  unreadForAdmin?: boolean;
  adminNotes?: string | null;
  employee?: {
    id: string;
    fullName: string;
    employeeCode?: string;
    phoneNumber?: string;
    phone?: string;
    email?: string;
  } | null;
  tenant?: {
    id: string;
    name: string;
    code?: string;
  } | null;
  assignedToUser?: {
    id: string;
    fullName: string;
    email?: string;
    role?: string;
  } | null;
  raisedByUser?: {
    id: string;
    fullName: string;
    email?: string;
    role?: string;
  } | null;
  resolvedByUser?: {
    id: string;
    fullName: string;
    email?: string;
    role?: string;
  } | null;
  driver?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    vehiclePlate?: string | null;
  } | null;
  route?: {
    id: string;
    shiftDate?: string;
    shiftTime?: string;
    direction?: string;
    status?: string;
    vehicleCategory?: string;
    office?: {
      id: string;
      name: string;
      code?: string;
      addressText?: string;
    } | null;
    vehicle?: {
      id: string;
      registrationNumber?: string | null;
      make?: string | null;
      model?: string | null;
    } | null;
    driver?: {
      id: string;
      name?: string;
      fullName?: string;
      phone?: string | null;
      email?: string | null;
      vehiclePlate?: string | null;
    } | null;
  } | null;
  stop?: {
    id: string;
    routeId: string;
    stopSequence: number;
    stopType: string;
    employeeId?: string | null;
    addressText?: string | null;
    employeeName?: string | null;
    employeePhone?: string | null;
    plannedEta?: string | null;
    actualArrivalTime?: string | null;
    actualDepartureTime?: string | null;
    status: string;
    employee?: {
      id: string;
      fullName: string;
      employeeCode?: string;
      phoneNumber?: string;
      email?: string;
    } | null;
  } | null;
  comments?: Array<{
    id: string;
    message: string;
    userId: string;
    visibility: 'PUBLIC' | 'INTERNAL';
    createdAt: string;
  }>;
  activities?: Array<{
    id: string;
    action?: string;
    description: string;
    visibility: 'PUBLIC' | 'INTERNAL';
    performedBy?: string;
    previousValue?: string | null;
    newValue?: string | null;
    createdAt: string;
  }>;
  attachments?: Array<{
    id: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    url: string;
    createdAt: string;
  }>;
  resolutionNotes: string | null;
  slaMinutes: number;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CorporateTicketMessage {
  id: string;
  ticketId: string;
  senderId: string;
  senderRole: string;
  senderName?: string | null;
  message: string;
  isInternal: boolean;
  createdAt: string;
}

export interface CorporateTicketActivity {
  id: string;
  action: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

// ── Billing ────────────────────────────────────────────────────────────────

export interface Invoice {
  id: string;
  invoiceNumber: string;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  subtotalPaise: string;
  gstPaise: string;
  totalAmountPaise: string;
  status: string;
  createdAt: string;
  _count?: { lines: number };
}

export interface InvoiceLine {
  id: string;
  routeId: string | null;
  requirementId?: string | null;
  lineType: string;
  billableDistanceMeters: number;
  amountPaise: string;
  rateCardVersion: number | null;
  noShowCount: number;
  noShowPaise: string | null;
  route?: {
    id: string;
    shiftDate: string;
    shiftTime: string;
    direction: Direction;
    estDistanceMeters: number;
    assignedPassengerCount: number;
  } | null;
}

export interface InvoiceDetail extends Invoice {
  lines: InvoiceLine[];
}

export interface InvoiceDispute {
  id: string;
  invoiceId: string;
  invoiceLineId: string | null;
  reason: string;
  claimedAmountPaise: string;
  approvedAmountPaise: string | null;
  status: string;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  creditNote?: CreditNote | null;
}

export interface CreditNote {
  id: string;
  invoiceId: string;
  disputeId: string;
  creditNoteNumber: string;
  subtotalPaise: string;
  gstPaise: string;
  totalPaise: string;
  reason: string;
  issuedAt: string;
}

export interface CorporateRateCard {
  id: string;
  vehicleCategory: string;
  version: number;
  baseFarePaise: string;
  baseDistanceMeters: number;
  perKmPaise: string;
  perExtraStopPaise: string;
  perHourPaise: string | null;
  minimumPaise: string;
  noShowPaise: string;
  cancellationPaise: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  status?: string;
  retiredAt: string | null;
  inEffect?: boolean;
}

// ── Users ──────────────────────────────────────────────────────────────────

export interface CorporateUser {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  status: string;
  corporateTenantId: string;
  corporateRole: string | null;
  corporateOfficeIds: string[];
  createdAt: string;
}

// ── Operational Exceptions ──────────────────────────────────────────────────

export interface ExceptionItem {
  id: string;
  type: 'Delayed' | 'Unassigned' | 'GPS Stale' | 'Route Deviation' | 'Safety Alert';
  target: string;
  details: string;
  office: string;
  duration: string;
  status: 'Open' | 'In Review' | 'Escalated' | 'Resolved';
  action: 'View' | 'Assign' | 'Track' | 'Resolve' | 'Locate';
}

export interface ExceptionsSummary {
  delayedPickups: number;
  unassignedTrips: number;
  gpsStaleCount: number;
  routeDeviations: number;
  safetyAlerts: number;
}

export interface ExceptionsResponse {
  summary: ExceptionsSummary;
  items: ExceptionItem[];
  trend: Array<{
    day: string;
    delayed: number;
    unassigned: number;
    gpsStale: number;
    deviation: number;
    safety: number;
  }>;
}

// ── Bookings & Requests Queue ───────────────────────────────────────────────

export interface BookingRequestItem {
  id: string;
  rosterId: string | null;
  scheduledDate: string;
  shiftTime: string;
  direction: Direction;
  status: string;
  modificationReason?: string | null;
  cancellationReason?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  employee?: {
    id: string;
    employeeCode: string;
    fullName: string;
    email: string;
    phoneNumber: string;
    department?: string | null;
  };
  routeStop?: {
    id: string;
    routeId: string;
    stopSequence: number;
    status: string;
    plannedEta: string;
    actualArrivalTime: string | null;
  } | null;
  roster?: {
    id: string;
    rosterDate: string;
    office?: { id: string; name: string; code: string } | null;
  } | null;
}

export interface BookingQueueResponse {
  items: BookingRequestItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// ── Geofences & Gates ───────────────────────────────────────────────────────

export interface OfficeGeofenceDetails {
  office: {
    id: string;
    code: string;
    name: string;
    addressText: string;
  };
  geofence: {
    radiusMeters: number;
    center: { latitude: number; longitude: number };
    polygon: Array<{ latitude: number; longitude: number }>;
  } | null;
  gates: Array<{
    id: string;
    name: string;
    type: string;
    rfidBarrier: boolean;
    guardOnDuty: boolean;
    lat: number;
    lng: number;
  }>;
  pickupPoints: Array<{
    id: string;
    name: string;
    capacity: number;
    lat: number;
    lng: number;
  }>;
}

// ── Integrations & Health ──────────────────────────────────────────────────

export interface TenantIntegrations {
  tenantId: string;
  tenantName: string;
  hrms: {
    provider: string | null;
    status: string;
    lastSyncAt: string | null;
    syncInterval: string | null;
    autoSyncEnabled: boolean;
    totalEmployeesSynced: number | null;
  };
  webhookHealth: {
    uptimePct: number | null;
    avgLatencyMs: number | null;
    totalEventsToday: number | null;
    failedEventsToday: number | null;
  };
  fieldMappings: Array<{
    systemField: string;
    hrmsField: string;
    isRequired: boolean;
    mapped: boolean;
  }>;
}

export interface InAppNotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  data?: Record<string, unknown> | null;
  imageUrl?: string;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
  isClicked?: boolean;
  clickedAt?: string;
}

export interface InAppNotificationsResponse {
  notifications: InAppNotificationItem[];
  unreadCount: number;
  total: number;
  page?: number;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Corporate custom cab bookings (/corporate/custom-bookings)
// ---------------------------------------------------------------------------

export interface CustomBookingGeoPoint {
  latitude: number;
  longitude: number;
  address?: string;
  isOffice?: boolean;
}

export interface CustomBookingItem {
  vehicleType: string;
  quantity?: number;
  pickupLocation: CustomBookingGeoPoint;
  dropLocation: CustomBookingGeoPoint;
  reportingTime: string;
  isScheduled?: boolean;
  scheduledTriggerTime?: string;
  hasEscort?: boolean;
  quoteId?: string;
  notes?: string;
  passengers?: number;
  pickupInstructions?: string;
  dropInstructions?: string;
  additionalStops?: string[];
  additionalInfo?: string;
  riderEmployeeId?: string;
  riderEmployeeIds?: string[];
  dropoffLocations?: Array<CustomBookingGeoPoint & { riderEmployeeIds: string[]; guestCount?: number }>;
}

export interface CustomBookingQuote {
  quoteId: string;
  routeDistanceM: number;
  displayedKm: number;
  vendorPricePaise: number;
  vendorPriceRupees: number;
  baseVendorPriceRupees?: number;
  hasEscort?: boolean;
  escortFareRupees?: number;
  baseVendorPricePaise?: number;
  escortFarePaise?: number;
  planVersion: string;
  routeSummary?: string;
  expiresAt: string;
  pickupAddress?: string;
  dropAddress?: string;
  canAutoQuote: boolean;
  errorMessage?: string;
  isPeak?: boolean;
  activeWindowLabel?: string;
}

export interface CustomBookingBillingSummary {
  pendingBookings: number;
  pendingCabs: number;
  pendingAmountPaise: string;
}

export interface CustomBookingBatchResult {
  batchId: string | null;
  batchName: string | null;
  total: number;
  succeeded: number;
  results: Array<{
    index: number;
    success: boolean;
    requirement?: any;
    error?: string;
    code?: string;
  }>;
}

export interface CustomBookingDriver {
  driverName: string;
  driverPhone: string | null;
  vehiclePlate: string | null;
  tripId: string | null;
  tripStatus: string | null;
}

export interface CustomBookingListItem {
  id: string;
  batchId: string | null;
  vehicleType: string;
  quantity: number;
  assignedQuantity: number;
  status: string;
  pickupAddress: string;
  dropAddress: string;
  reportingTime: string;
  isScheduled: boolean;
  hasEscort: boolean;
  totalAmount: number;
  ratePerVehicle: number | null;
  distanceKm: number | null;
  chargeRupees: number;
  rider: { id: string; fullName: string; employeeCode: string } | null;
  riders?: Array<{ id: string; fullName: string; employeeCode: string }>;
  dropoffLocations?: Array<{
    address: string;
    latitude: number;
    longitude: number;
    riderEmployeeIds: string[];
    guestCount?: number;
  }>;
  bookedBy: { id: string; fullName: string | null; email: string | null } | null;
  drivers: CustomBookingDriver[];
  notes: string | null;
  createdAt: string;
}

export interface CustomBookingsPage {
  items: CustomBookingListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CustomBookingSummary {
  totalBookings: number;
  totalCabs: number;
  assignedCabs: number;
  assignedBookings: number;
  unassignedBookings: number;
  searching: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  estimatedSpend: number;
}
