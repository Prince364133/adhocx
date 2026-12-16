import {
  CorporateGender,
  CorporateRouteStatus,
  CorporateStopStatus,
  CorporateTicketCategory,
  CorporateTicketPriority,
  CorporateTicketStatus,
  CorporateTransportDirection,
} from '@adhocx/contracts';

export interface RiderProfileResponse {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  gender: CorporateGender;
  department: string | null;
  costCenter: string | null;
  tenant: {
    id: string;
    name: string;
    code: string;
  };
  office: {
    id: string;
    name: string;
    addressText: string;
    latitude: number;
    longitude: number;
  };
  defaultPickupLocation?: {
    addressText: string;
    landmark?: string | null;
    latitude: number;
    longitude: number;
  } | null;
}

export interface RiderScheduleItem {
  date: string; // YYYY-MM-DD
  shiftTime: string; // HH:mm
  direction: CorporateTransportDirection;
  status: string; // APPROVED | PLANNED | ASSIGNED | COMPLETED | CANCELLED
  requestId: string;
  stopId?: string | null;
  routeId?: string | null;
  pickupTime?: string | null;
  officeArrivalTime?: string | null;
  pickupAddress: string;
  officeAddress: string;
  vehicleCategory?: string | null;
  canCancel: boolean; // requires at least 12 hours' notice and a modifiable trip status
  canReschedule: boolean; // follows the tenant's configured modification cutoff
  /**
   * Pickup instant the cutoff is anchored on: LOGIN stop planned ETA, LOGOUT route departure,
   * otherwise the IST shift wall-clock.
   */
  pickupAt: string;
  /** Last instant employee cancellation is accepted (pickupAt - cutoffHours). */
  cancelCutoffAt: string;
  /** Employee cancellation cutoff, at least 12 hours and possibly stricter by tenant policy. */
  cutoffHours: number;
  /** Last instant rescheduling is accepted under the tenant policy. */
  rescheduleCutoffAt?: string;
  /** Tenant's configured reschedule cutoff. */
  rescheduleCutoffHours?: number;
  /** True iff cancellation or rescheduling is currently allowed. */
  canModify: boolean;
  pickupPoint?: { latitude: number; longitude: number } | null;
  dropoffPoint?: { latitude: number; longitude: number } | null;
}

export interface RiderScheduleResponse {
  employeeId: string;
  employee?: {
    id: string;
    code: string;
    fullName: string;
    officeName: string | null;
  };
  startDate: string;
  endDate: string;
  totalRides: number;
  schedule: RiderScheduleItem[];
}

export interface RiderTripSummary {
  stopId: string;
  routeId: string;
  requestId?: string | null;
  shiftDate: string;
  shiftTime: string;
  direction: CorporateTransportDirection;
  stopSequence: number;
  stopType: string;
  status: CorporateStopStatus;
  routeStatus: CorporateRouteStatus;
  plannedEta: Date;
  actualArrivalTime?: Date | null;
  actualDepartureTime?: Date | null;
  boardingOtp: string;
  pickupAddress: string;
  destinationAddress: string;
  pickupPoint?: { latitude: number; longitude: number } | null;
  dropoffPoint?: { latitude: number; longitude: number } | null;
  driver?: {
    id: string;
    fullName: string;
    phoneNumber?: string | null;
    rating?: number | null;
    photoUrl?: string | null;
  } | null;
  vehicle?: {
    id: string;
    plateNumber: string;
    model: string;
    color?: string | null;
    category: string;
  } | null;
  /** Why the stop was marked NO_SHOW (e.g. not at the pickup point within the 5-minute wait). */
  noShowReason?: string | null;
  hasFeedback: boolean;
  feedbackRating?: number | null;
  femaleSafeDropRequired: boolean;
  femaleSafeDropConfirmed: boolean;
}

export interface RiderNoShowHistoryItem {
  stopId: string;
  number: number;
  date: string;
  plannedAt: Date;
  tripType: string;
  tripReference: string;
  status: 'Confirmed';
  reason: string | null;
}

export interface RiderNoShowsResponse {
  employeeId: string;
  count: number;
  history: RiderNoShowHistoryItem[];
  limit: number;
  offset: number;
}

export interface RiderTripsOptions {
  /** Restrict results to terminal trip history: completed/cancelled routes or no-show/cancelled stops. */
  historyOnly?: boolean;
  /** Additional stop-status filter applied on top of historyOnly. */
  stopStatuses?: CorporateStopStatus[];
}

/** GET /corporate/me/trips/next (also served by the deprecated /corporate/trips/me/next-trip alias). */
export type RiderNextTripResponse =
  | { hasActiveTrip: false; message: string }
  | {
      hasActiveTrip: true;
      stopId: string;
      routeId: string;
      routeNumber: string;
      shiftDate?: string;
      shiftTime?: string;
      direction: CorporateTransportDirection;
      routeStatus: CorporateRouteStatus;
      stopStatus: CorporateStopStatus;
      stopSequence: number;
      plannedEta: Date;
      actualArrivalTime: Date | null;
      actualDepartureTime: Date | null;
      boardingOtp: string;
      pickupLocation: { latitude: number; longitude: number; addressText: string };
      officeDestination: { id: string; name: string; addressText: string };
      driver: {
        id: string;
        name: string;
        phone: string | null;
        photoUrl?: string | null;
      } | null;
      vehicle: { id: string; registrationNumber: string; model: string; vehicleType: string } | null;
      routeStops?: Array<{
        stopId: string;
        stopSequence: number;
        stopType: string;
        addressText: string;
        plannedEta: Date;
        status: string;
        isCurrentUser: boolean;
      }>;
    };

export interface RiderTripTrackingResponse {
  routeId: string;
  stopId: string;
  direction: CorporateTransportDirection;
  routeStatus: CorporateRouteStatus;
  stopStatus: CorporateStopStatus;
  plannedEta: Date;
  estimatedArrivalMinutes?: number | null;
  distanceToPickupMeters?: number | null;
  boardingOtp: string;
  dynamicQrToken: string;
  dwellRemainingSeconds?: number | null;
  isDriverArrived: boolean;
  /** Freshness of driverLocation by device time: LIVE <= 45 s, STALE <= 180 s, else OFFLINE. */
  gpsState: 'LIVE' | 'STALE' | 'OFFLINE';
  /** Whole seconds since the last fix was recorded; null when there is no fix. */
  lastFixAgeSec: number | null;
  driverLocation?: {
    latitude: number;
    longitude: number;
    heading?: number | null;
    speedKmph?: number | null;
    updatedAt: Date;
  } | null;
  driver?: {
    id: string;
    fullName: string;
    phoneNumber?: string | null;
    photoUrl?: string | null;
    rating: number;
  } | null;
  vehicle?: {
    plateNumber: string;
    model: string;
    color?: string | null;
    category: string;
  } | null;
  activeSosAlert?: {
    id: string;
    status: string;
    triggeredAt: Date;
  } | null;
  coPassengersCount: number;
  routeStops?: Array<{
    stopId: string;
    stopSequence: number;
    stopType: string;
    addressText: string;
    plannedEta: Date;
    status: string;
    isCurrentUser: boolean;
  }>;
}

export interface SubmitSafeReachDto {
  notes?: string;
  confirmedResidenceEntry?: boolean;
}

export interface SubmitTripFeedbackDto {
  rating: number; // 1 to 5
  feltSafe?: boolean;
  tags?: string[];
  comment?: string;
}

export interface CreateSupportTicketDto {
  category: CorporateTicketCategory;
  priority?: CorporateTicketPriority;
  subject: string;
  description: string;
  routeId?: string;
  stopId?: string;
}

export interface SupportTicketResponse {
  id: string;
  ticketNumber: string;
  tenantId?: string;
  employeeId?: string | null;
  routeId?: string | null;
  stopId?: string | null;
  category: CorporateTicketCategory;
  priority: CorporateTicketPriority;
  status: CorporateTicketStatus;
  subject: string;
  description: string;
  adminNotes?: string | null;
  resolutionNotes?: string | null;
  assignedToUserId?: string | null;
  raisedByUserId?: string | null;
  corporateMessagesReadAt?: Date | null;
  adminMessagesReadAt?: Date | null;
  unreadForCorporate?: boolean;
  unreadForAdmin?: boolean;
  slaMinutes: number;
  resolvedAt?: Date | null;
  assignedTeam?: string | null;
  resolvedByUserId?: string | null;
  tenant?: { id: string; name: string; code?: string } | null;
  employee?: {
    id: string;
    fullName: string;
    employeeCode?: string;
    phoneNumber?: string;
    phone?: string;
    email?: string;
  } | null;
  assignedToUser?: { id: string; fullName?: string | null; email?: string | null; role?: string } | null;
  raisedByUser?: { id: string; fullName?: string | null; email?: string | null; role?: string } | null;
  resolvedByUser?: { id: string; fullName?: string | null; email?: string | null; role?: string } | null;
  driver?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    vehiclePlate?: string | null;
  } | null;
  route?: Record<string, unknown> | null;
  stop?: {
    id: string;
    routeId: string;
    stopSequence: number;
    stopType: string;
    employeeId?: string | null;
    addressText?: string | null;
    employeeName?: string | null;
    employeePhone?: string | null;
    plannedEta?: Date | string | null;
    actualArrivalTime?: Date | string | null;
    actualDepartureTime?: Date | string | null;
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
    userId: string;
    message: string;
    visibility: 'PUBLIC' | 'INTERNAL';
    createdAt: Date;
  }>;
  activities?: Array<{
    id: string;
    description: string;
    visibility: 'PUBLIC' | 'INTERNAL';
    createdAt: Date;
  }>;
  attachments?: Array<{
    id: string;
    fileName: string;
    fileType: string;
    fileSize: number;
    url: string;
    createdAt: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

export interface RiderNotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  timestamp: Date;
  isRead?: boolean;
  metadata?: Record<string, any>;
}

export interface RiderLocationItem {
  id: string;
  addressText: string;
  landmark?: string | null;
  latitude: number;
  longitude: number;
  isDefault: boolean;
}

export interface RiderLocationsResponse {
  employeeId: string;
  locations: RiderLocationItem[];
}
