export interface ArriveAtStopDto {
  driverLatitude: number;
  driverLongitude: number;
}

export interface VerifyStopOtpDto {
  otpCode: string;
}

export interface VerifyStopQrDto {
  qrPayload: string;
  driverLatitude: number;
  driverLongitude: number;
}

export interface RouteTelemetryDto {
  latitude: number;
  longitude: number;
  speedMps?: number;
  headingDeg?: number;
  accuracyM?: number;
  /** WS-B: device battery 0-100. */
  batteryPct?: number;
  /** WS-B: device fix time (ISO-8601 or epoch ms); server receive time when absent. */
  recordedAt?: string | number;
}

export interface MarkNoShowDto {
  reason?: string;
  driverLatitude?: number;
  driverLongitude?: number;
}

export interface StartRouteDto {
  driverId?: string;
  driverLatitude?: number;
  driverLongitude?: number;
}

export interface StartRouteResult {
  routeId: string;
  status: 'IN_TRANSIT';
  startedAt: Date;
  stopEtas: Array<{
    stopId: string;
    stopSequence: number;
    employeeId: string;
    etaMinutes: number;
    etaAt: Date;
  }>;
}

export interface RescheduleRequestDto {
  employeeId: string;
  newShiftTime?: string; // HH:mm
  newShiftDate?: string; // YYYY-MM-DD (reschedule to another day; defaults to the current day)
  action: 'CANCEL' | 'RESCHEDULE';
  /** Optional free-text reason supplied by the employee; persisted on the request. */
  reason?: string;
}

export interface AdminRescheduleRequestDto {
  employeeId?: string;
  newShiftTime?: string; // HH:mm
  newShiftDate?: string; // YYYY-MM-DD (reschedule to another day; defaults to the current day)
  action: 'CANCEL' | 'RESCHEDULE';
  /** Admin performing the cutoff override (audited). Ignored when the caller is authenticated: the JWT user is the actor. */
  actorUserId?: string;
  reason: string;
}

export interface StopExecutionResult {
  stopId: string;
  routeId: string;
  stopSequence: number;
  stopType: string;
  status: 'ARRIVED' | 'BOARDED' | 'NO_SHOW' | 'COMPLETED';
  actualArrivalTime?: Date;
  actualDepartureTime?: Date;
  countdownRemainingSeconds: number;
  message: string;
  pairedLogoutCancelled?: {
    requestId: string;
    shiftDate: string;
    shiftTime: string;
    routeId?: string | null;
    routeStatusAfter?: string | null;
    rebuilt?: boolean;
  } | null;
}

export interface BoardingQrTokenResult {
  stopId: string;
  routeId: string;
  employeeId?: string;
  qrPayload: string;
  expiresAt: Date;
}

export interface RouteWaypointItem {
  stopId: string;
  stopSequence: number;
  stopType: string;
  status: string;
  latitude: number;
  longitude: number;
  addressText: string;
  employeeName?: string;
  plannedEta: Date;
}

export interface RouteWaypointsResult {
  routeId: string;
  direction: string;
  status: string;
  stops: RouteWaypointItem[];
  officeHub: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    addressText: string;
  };
}
