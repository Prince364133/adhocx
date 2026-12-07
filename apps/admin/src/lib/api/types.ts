export interface AdminMetrics {
  totalDrivers: number;
  verifiedDrivers: number;
  pendingDriversKyc: number;
  totalVendors: number;
  verifiedVendors: number;
  totalUsers?: number;
  activeRequirements: number;
  activeTrips: number;
  completedTrips: number;
  pendingSettlements: number;
}

export interface DriverRoleBreakdown {
  total: number;
  verified: number;
  underReview: number;
  pending: number;
  rejected: number;
  suspended: number;
}

export interface DriverSummaryStats {
  total: number;
  registeredLast3Days: number;
  submittedLast3Days: number;
  verified: number;
  underReview: number;
  pending: number;
  pendingWithDocs: number;
  rejected: number;
  suspended: number;
  fleetDrivers: number;
  independentDrivers: number;
  fleet: DriverRoleBreakdown;
  independent: DriverRoleBreakdown;
}

export type CorporateTenantStatus = "ACTIVE" | "SUSPENDED" | "TERMINATED";

export interface CorporateTenantListItem {
  id: string;
  code: string;
  name: string;
  legalEntityName: string;
  gstin?: string | null;
  cin?: string | null;
  logoUrl?: string | null;
  industry?: string | null;
  website?: string | null;
  registeredAddress?: string | null;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  country?: string | null;
  primaryContactName?: string | null;
  primaryContactEmail?: string | null;
  primaryContactPhone?: string | null;
  billingAddress?: string | null;
  billingSameAsRegistered: boolean;
  status: CorporateTenantStatus | string;
  createdAt: string;
  updatedAt?: string;
  _count?: {
    offices: number;
    employees: number;
    routes: number;
    rosters?: number;
    invoices?: number;
  };
}

export interface CorporateTenantProfile extends CorporateTenantListItem {
  offices: {
    id: string;
    code: string;
    name: string;
    addressText: string;
    city?: string | null;
    state?: string | null;
    pinCode?: string | null;
    country?: string | null;
    contactName?: string | null;
    contactEmail?: string | null;
    contactPhone?: string | null;
    isActive: boolean;
    latitude: number | string;
    longitude: number | string;
    _count?: {
      employees: number;
      routes: number;
    };
  }[];
}

export interface CreateCorporateTenantInput {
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
}

export type UpdateCorporateTenantInput = Partial<Omit<CreateCorporateTenantInput, 'code' | 'createPortalAdmin' | 'portalAdminPassword'>> & {
  status?: CorporateTenantListItem['status'];
};

export interface CorporateOfficeItem {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  addressText: string;
  city?: string | null;
  state?: string | null;
  pinCode?: string | null;
  country?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  isActive: boolean;
  latitude: number | string;
  longitude: number | string;
  _count?: { employees: number; routes: number };
}

export interface CorporateOfficeInput {
  code: string;
  name: string;
  addressText: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  latitude: number;
  longitude: number;
  isActive?: boolean;
}

export interface CorporateDepartmentItem {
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

export interface CorporateDepartmentInput {
  code: string;
  name: string;
  departmentHead?: string | null;
  officeId?: string | null;
  description?: string | null;
  isActive?: boolean;
}

export interface CorporateTransportZoneItem {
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
  office?: { id: string; code: string; name: string; isActive: boolean };
}

export interface CorporateTransportZoneInput {
  officeId: string;
  code: string;
  name: string;
  description?: string | null;
  serviceArea: string;
  pickupLocations: string[];
  dropLocations: string[];
  isActive?: boolean;
}

export interface CorporateCompanyUser {
  id: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  role: string;
  status: string;
  corporateTenantId: string;
  corporateRole: string;
  corporateOfficeIds: string[];
  createdAt: string;
}

export interface CorporateEmployeeItem {
  id: string;
  tenantId: string;
  officeId: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  gender: string;
  department?: string | null;
  costCenter?: string | null;
  isActive: boolean;
  noShowAccessBlocked?: boolean;
  userId?: string | null;
  createdAt: string;
  office?: { id: string; name: string; code: string } | null;
  locations?: Array<{ id: string; addressText: string; isDefault: boolean }>;
}

export interface InviteCorporateCompanyUserInput {
  fullName: string;
  email?: string;
  phone?: string;
  corporateRole: string;
  officeIds?: string[];
}

export interface DriverListItem {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  vehiclePlate?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  verificationStatus:
    "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  availabilityStatus?: string;
  walletBalance?: number;
  trustScore?: number;
  averageRating?: number;
  ratingCount?: number;
  totalTrips?: number;
  acceptanceRate?: number;
  acceptedOffers?: number;
  declinedOffers?: number;
  consecutiveDeclines?: number;
  cooldownUntil?: string | null;
  rejectionReason?: string;
  currentLat?: number;
  currentLng?: number;
  currentLocationAddress?: string;
  dlNumber?: string;
  panNumber?: string;
  rcNumber?: string;
  profilePhotoUrl?: string;
  dlFrontUrl?: string;
  dlBackUrl?: string;
  rcDocUrl?: string;
  rcFrontUrl?: string;
  rcBackUrl?: string;
  insuranceDocUrl?: string;
  vehiclePhotoUrl?: string;
  aadharFrontUrl?: string;
  aadharBackUrl?: string;
  panDocUrl?: string;
  kycDocuments?: any;
  createdAt: string;
  updatedAt?: string;
}

export interface DriverKycDocument {
  id: string;
  documentType:
    | "DL_FRONT"
    | "DL_BACK"
    | "RC_BOOK"
    | "RC_FRONT"
    | "RC_BACK"
    | "INSURANCE"
    | "VEHICLE_PHOTO"
    | "AADHAAR"
    | string;
  title?: string;
  fileUrl: string;
  verified: boolean;
  notes?: string;
  uploadedAt?: string;
  createdAt?: string;
}

export interface DriverDetail extends DriverListItem {
  documents: DriverKycDocument[];
  tripsCount?: number;
  trips?: any[];
  vehicles?: any[];
  corporateRoutes?: any[];
}

export interface VendorListItem {
  id: string;
  userId?: string;
  companyName: string;
  organizationName?: string;
  contactPerson: string;
  fullName?: string;
  phone: string;
  email?: string;
  gstNumber?: string;
  address?: string;
  city?: string;
  state?: string;
  verificationStatus:
    "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  accountStatus?: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  rejectionReason?: string;
  requirementsCount?: number;
  escrowBalance?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface UserListItem {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  role: string;
  status: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  companyName?: string;
  address?: string;
  city?: string;
  state?: string;
  totalOrders?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface UserOrderItem {
  id: string;
  orderId: string;
  orderDate: string;
  serviceDetails: string;
  vehicleType?: string;
  assignedVendor?: string;
  assignedDriver?: string;
  driverPhone?: string | null;
  pickupLocation: string;
  deliveryLocation: string;
  orderAmount: number;
  paymentStatus: string;
  orderStatus: string;
}

export interface UserActivityLog {
  id: string;
  action: string;
  entityName?: string;
  details?: string;
  timestamp: string;
}

export interface UserProfileDetail {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  status: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  createdAt: string;
  updatedAt?: string;
  profilePhotoUrl?: string | null;
  address: string;
  city: string;
  state: string;
  latitude?: number | null;
  longitude?: number | null;
  corporateTenantName?: string | null;
  corporateOfficeName?: string | null;
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  totalAmountSpent: number;
  orders: UserOrderItem[];
  activityLogs: UserActivityLog[];
}

export interface VendorOrderItem {
  id: string;
  orderId: string;
  orderDate: string;
  customerName: string;
  customerContact: string;
  serviceRequirement: string;
  vehicleType?: string;
  pickupLocation: string;
  deliveryLocation: string;
  assignedDriver: string;
  driverPhone?: string | null;
  orderAmount: number;
  paymentStatus: string;
  orderStatus: string;
}

export interface VendorMonthlyAnalytics {
  month: string;
  monthKey: string;
  revenue: number;
  completedOrders: number;
  totalOrders: number;
  activeDays: number;
  fulfillmentRate: number;
}

export interface VendorActivityItem {
  id: string;
  type: string;
  title: string;
  description: string;
  status?: string;
  timestamp: string;
}

export interface CorporateVendorDetail {
  id: string;
  userId: string;
  companyName: string;
  organizationName: string;
  companyLogoUrl?: string | null;
  contactPerson: string;
  fullName: string;
  phone: string;
  email: string;
  companyAddress: string;
  address?: string;
  city: string;
  state: string;
  gstNumber?: string | null;
  businessType?: string | null;
  verificationStatus:
    "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED" | "SUSPENDED";
  accountStatus: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  escrowBalance: number;
  createdAt: string;
  updatedAt: string;
  totalOrdersReceived: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  requirementsCount: number;
  orders: VendorOrderItem[];
  performanceAnalytics: VendorMonthlyAnalytics[];
  recentActivities: VendorActivityItem[];
}

export interface VendorFulfillmentDriver {
  assignmentId: string;
  tripId: string | null;
  driverId: string;
  name: string | null;
  phone: string | null;
  vehicleType: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  vehicleRegistration: string | null;
  vehicleVerificationStatus: string | null;
  arrivalAt: string | null;
  assignedAt: string;
  tripStatus: string | null;
  tripStartedAt: string | null;
  tripCompletedAt: string | null;
  tripCancelledAt: string | null;
  assignmentStatus: string;
  attendanceStatus: string;
  hasArrived: boolean;
}

export interface VendorFulfillmentRequirement {
  id: string;
  status: string;
  vehicleType: string;
  pickupAddress: string;
  dropAddress: string;
  createdAt: string;
  reportingTime: string;
  requiredDrivers: number;
  arrivedDrivers: number;
  pendingDrivers: number;
  cancelledDrivers: number;
  notAssignedDrivers: number;
  drivers: VendorFulfillmentDriver[];
}

export interface VendorFulfillmentResponse {
  vendorId: string;
  vendorName: string;
  vendorContactName: string | null;
  vendorPhone: string | null;
  vendorAddress: string | null;
  summary: {
    requiredDrivers: number;
    arrivedDrivers: number;
    pendingDrivers: number;
    cancelledDrivers: number;
    notAssignedDrivers: number;
  };
  requirements: VendorFulfillmentRequirement[];
}

export interface VerificationItem {
  id: string;
  entityType: "DRIVER" | "FLEET" | "VENDOR" | "CORPORATE";
  name: string;
  organizationName?: string;
  phone: string;
  email?: string;
  verificationStatus: "PENDING" | "UNDER_REVIEW" | "VERIFIED" | "REJECTED";
  rejectionReason?: string;
  vehiclePlate?: string;
  vehicleType?: string;
  vehicleModel?: string;
  gstNumber?: string;
  address?: string;
  location?: {
    latitude: number;
    longitude: number;
    address: string;
  };
  documents: DriverKycDocument[];
  submittedAt: string;
  updatedAt?: string;
}

export interface RequirementListItem {
  id: string;
  vendorName: string;
  fulfillmentMode?: "DIRECT_DISPATCH";
  vehicleType: string;
  quantity: number;
  assignedQuantity: number;
  pickupAddress: string;
  dropAddress: string;
  reportingTime: string;
  status: string;
  vendorRate?: number;
  ratePerVehicle?: number;
  suggestedBudget?: number;
  createdAt: string;
  /** Locked distance-pricing snapshot (admin responses only). */
  pricing?: RequirementPricingSnapshot;
}

export interface RequirementPricingSnapshot {
  planVersion: string;
  distanceM: number;
  vendorPricePaise: number;
  driverPayoutPaise: number;
  quotedAt: string;
}

export interface DisputeListItem {
  id: string;
  tripId: string;
  reporterId: string;
  reporterName?: string;
  reporterRole?: string;
  accusedId: string;
  accusedName?: string;
  accusedRole?: string;
  entityType?: string;
  reason: string;
  description?: string;
  status: "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "REJECTED";
  resolutionText?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TripListItem {
  id: string;
  requirementId: string;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  pickupAddress: string;
  dropAddress: string;
  status: string;
  driverRate: number;
  tollCharges?: number;
  parkingCharges?: number;
  totalDriverEarnings?: number;
  reportingTime: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface TripEvent {
  id: string;
  tripId: string;
  eventType: string;
  latitude: number;
  longitude: number;
  metadata?: any;
  createdAt: string;
}

export interface SettlementListItem {
  id: string;
  driverId: string;
  fleetId?: string;
  entityType?: "DRIVER" | "FLEET";
  driverName?: string;
  amount: number;
  status: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  bankVerificationStatus?:
    "NOT_SUBMITTED" | "PENDING" | "VERIFIED" | "REJECTED";
  transactionRef?: string;
  processedAt?: string;
  createdAt: string;
}

export interface AuditLogItem extends Record<string, any> {
  id: string;
  actorId?: string;
  actorPhone?: string;
  actorRole?: string;
  action: string;
  entityName: string;
  entityId?: string;
  payload?: any;
  ipAddress?: string;
  createdAt: string;
}

export interface CouponListItem {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  discountType: "PERCENTAGE" | "FLAT";
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  applicableTo: "WALLET_TOPUP" | "REQUIREMENT_BOOKING" | "ALL";
  usageLimitTotal?: number | null;
  usageLimitPerUser: number;
  usedCount: number;
  validFrom: string;
  validUntil: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  redemptionsCount?: number;
  totalDiscountDisbursed?: number;
}

export interface CouponRedemptionItem {
  id: string;
  couponId: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  referenceType: string;
  referenceId: string;
  orderAmount: number;
  discountAmount: number;
  finalAmount: number;
  redeemedAt: string;
}

export interface CouponMetrics {
  totalCoupons: number;
  activeCoupons: number;
  totalRedemptions: number;
  totalDiscountDisbursed: number;
}

export interface CreateCouponPayload {
  code: string;
  title: string;
  description?: string;
  discountType: "PERCENTAGE" | "FLAT";
  discountValue: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  applicableTo?: "WALLET_TOPUP" | "REQUIREMENT_BOOKING" | "ALL";
  usageLimitTotal?: number;
  usageLimitPerUser?: number;
  validFrom: string;
  validUntil: string;
  isActive?: boolean;
}

export interface UpdateCouponPayload {
  title?: string;
  description?: string;
  discountType?: "PERCENTAGE" | "FLAT";
  discountValue?: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  applicableTo?: "WALLET_TOPUP" | "REQUIREMENT_BOOKING" | "ALL";
  usageLimitTotal?: number;
  usageLimitPerUser?: number;
  validFrom?: string;
  validUntil?: string;
  isActive?: boolean;
}

export interface BlogPostItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  coverImage?: string | null;
  authorName: string;
  authorRole?: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  views: number;
  readTime: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBlogPostInput {
  title: string;
  slug?: string;
  excerpt: string;
  content: string;
  category: string;
  tags?: string[];
  coverImage?: string;
  authorName?: string;
  authorRole?: string;
  status?: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  readTime?: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;
}

export interface UpdateBlogPostInput extends Partial<CreateBlogPostInput> {}

export interface BlogMetrics {
  total: number;
  published: number;
  drafts: number;
  totalViews: number;
}

export interface AssignmentItem {
  id: string;
  requirementId: string;
  driverId: string;
  tripId?: string;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  vehicleType?: string;
  vehicleModel?: string;
  status:
    | "OFFERED"
    | "ACCEPTED"
    | "REJECTED"
    | "EXPIRED"
    | "CANCELLED"
    | "ACTIVE"
    | "COMPLETED"
    | string;
  assignedRate?: number;
  pickupAddress?: string;
  dropAddress?: string;
  reportingTime?: string;
  assignedAt?: string;
  offeredAt?: string;
  respondedAt?: string;
  createdAt: string;
}

export interface AdminPaymentItem {
  id: string;
  vendorId: string;
  vendorName?: string;
  requirementId?: string;
  amount: number;
  currency: string;
  type:
    | "ESCROW_HOLD"
    | "ESCROW_RELEASE"
    | "DIRECT"
    | "PENALTY"
    | "REFUND"
    | "TOP_UP"
    | string;
  status:
    "PENDING" | "HELD_IN_ESCROW" | "RELEASED" | "REFUNDED" | "FAILED" | string;
  paymentGateway: string;
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPaymentMetrics {
  totalEscrowVolume: number;
  activeEscrowHolds: number;
  settledVolume: number;
  pendingTransactions: number;
}

/** Vehicle category catalogue entry. Prices are not here: they come from distance pricing plans. */
export interface VehicleCategory {
  id?: string;
  vehicleType: string;
  categoryLabel: string;
  seatingCapacity: string;
  maxSeats?: number;
  description?: string;
  iconKey?: string | null;
  isActive?: boolean;
  updatedAt?: string;
  updatedBy?: string | null;
}

export interface CreateVehicleCategoryPayload {
  vehicleType: string;
  categoryLabel: string;
  seatingCapacity: string;
  description?: string;
  iconKey?: string;
}

export interface UpdateVehicleCategoryPayload {
  categoryLabel?: string;
  seatingCapacity?: string;
  description?: string;
  iconKey?: string;
  isActive?: boolean;
}

export interface CorridorAnalytics {
  corridor: string;
  pickupCity: string;
  dropCity: string;
  totalTrips: number;
  totalRevenue: number;
  avgDriverRate: number;
  avgFulfillmentTimeMinutes: number;
  topVehicleType: string;
}

export interface OperationalReportData {
  period?: string;
  totalRequirements?: number;
  fulfilledRequirements?: number;
  fulfillmentRate?: string;
  fulfillmentRatePercent?: number;
  totalDriverPayouts?: number;
  activeDrivers?: number;
  activeVendors?: number;
  averageTripRating?: number;
  tripCancellationRate?: string;
  avgDriverResponse?: string;
  tripFrequency?: Array<{ date: string; count: number }>;
  categoryBreakdown?: Array<{
    category: string;
    rate: number;
    demands: number;
  }>;
  slaHealth?: Array<{
    metric: string;
    value: string;
    sla: string;
    desc: string;
  }>;
  corridorAnalytics?: CorridorAnalytics[];
}

export interface TripFrequencyReport {
  year: number;
  month: number;
  weekStart?: string;
  weekEnd?: string;
  totalTrips: number;
  dailyTrips: Array<{ date: string; count: number }>;
  statusBreakdown: Array<{ status: string; count: number }>;
  selectedDay: string | null;
  selectedDayTotal: number | null;
  selectedDayTrips: Array<{
    id: string;
    status: string;
    createdAt: string;
    vehicleType: string;
    pickupAddress: string;
    dropAddress: string;
    driver: { fullName: string };
  }> | null;
}

export type FinancialCompanySource = "VENDOR" | "CORPORATE_TENANT";

export interface FinancialCompanyOption {
  id: string;
  entityId: string;
  companyType: FinancialCompanySource;
  name: string;
  code?: string | null;
}

export interface DailyFinancialReport {
  date: string;
  currency: "INR";
  grossBookingValue: number;
  expenditure: number;
  activeEscrowHoldValue: number;
  capturedPaymentCount: number;
  settledPayoutCount: number;
  activeEscrowHoldCount: number;
}

export interface SupportTicketItem {
  id: string;
  ticketNumber?: string;
  userId?: string;
  reporterName: string;
  reporterRole: "DRIVER" | "VENDOR" | "USER" | string;
  reporterPhone: string;
  relatedTripId?: string;
  issueType: string;
  description: string;
  status: "PENDING" | "UNDER_REVIEW" | "RESOLVED" | string;
  operatorNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationCampaignItem {
  id: string;
  title: string;
  body: string;
  imageUrl?: string;
  actionUrl?: string;
  targetRole?: string;
  targetFilter?: {
    role?: string;
    availability?: string;
    verificationStatus?: string;
    vehicleTypes?: string[];
    city?: string;
    userIds?: string[];
    phones?: string[];
  };
  totalTargeted: number;
  successCount: number;
  failureCount: number;
  status: "SENT" | "FAILED" | "SCHEDULED" | string;
  sentBy?: string;
  recipientTrackingEnabled?: boolean;
  recipientCounts?: NotificationCampaignRecipientCounts;
  createdAt: string;
}

export type NotificationCampaignRecipientStatus =
  "DELIVERED" | "FAILED" | "PENDING";

export interface NotificationCampaignRecipientCounts {
  sent: number;
  delivered: number;
  failed: number;
  pending: number;
}

export interface NotificationCampaignRecipientDevice {
  deviceTokenId: string;
  platform: string;
  model: string | null;
  appVersion: string | null;
  maskedToken: string;
  isActive: boolean;
  lastActiveAt: string | null;
  createdAt: string;
  updatedAt: string;
  status: "SENDING" | "PENDING" | "FAILED";
  providerAccepted: boolean | null;
  providerMessageId: string | null;
  attemptedAt: string | null;
  failureReason: string | null;
}

export interface NotificationCampaignRecipientProfile {
  accountStatus: string | null;
  createdAt: string | null;
  driver?: {
    verificationStatus: string;
    availabilityStatus: string;
    vehicleType: string | null;
    vehicleModel: string | null;
    vehiclePlate: string | null;
  };
  vendor?: {
    organizationName: string;
    verificationStatus: string;
  };
  corporateEmployee?: {
    fullName: string | null;
    phoneNumber: string | null;
  };
}

export interface NotificationCampaignRecipient {
  id: string;
  userId: string | null;
  name: string | null;
  phone: string | null;
  role: string | null;
  email: string | null;
  profile: NotificationCampaignRecipientProfile | null;
  devices: NotificationCampaignRecipientDevice[];
  status: NotificationCampaignRecipientStatus;
  deviceCount: number;
  providerAcceptedCount: number;
  providerFailedCount: number;
  timestamp: string;
  deliveredAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
}

export interface NotificationCampaignRecipientResponse {
  campaignId: string;
  trackingAvailable: boolean;
  counts: NotificationCampaignRecipientCounts | null;
  recipients: NotificationCampaignRecipient[];
}

export type NotificationBroadcastPhase =
  | "PREPARING"
  | "SENDING"
  | "SAVING"
  | "COMPLETED"
  | "FAILED";

export interface NotificationBroadcastProgressRecipient {
  userId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  status: "SENDING" | "PENDING" | "PARTIAL" | "FAILED";
  deviceCount: number;
  providerAcceptedCount: number;
  providerFailedCount: number;
  failureReason: string | null;
  profile: NotificationCampaignRecipientProfile;
  devices: NotificationCampaignRecipientDevice[];
}

export interface NotificationBroadcastProgress {
  operationId: string;
  phase: NotificationBroadcastPhase;
  title: string;
  audience: string;
  startedAt: string;
  updatedAt: string;
  campaignId: string | null;
  failureMessage: string | null;
  recipientDetailsPersisted: boolean | null;
  counts: {
    targetedUsers: number;
    targetedDevices: number;
    providerResponses: number;
    providerNotAttempted: number;
    providerAccepted: number;
    providerFailed: number;
    awaitingProviderResponse: number;
    usersWithAcceptedDevice: number;
    usersFullyFailed: number;
    usersWithoutActiveDevice: number;
    confirmedDelivered: number;
  };
  recipients: NotificationBroadcastProgressRecipient[];
}

export interface NotificationMetrics {
  totalSent: number;
  totalDelivered: number;
  totalFailed: number;
  totalPending: number;
  totalCampaigns: number;
  activeDevicesCount: number;
  devicesByPlatform: {
    android: number;
    ios: number;
    web: number;
  };
  deliverySuccessRate: number;
  inAppNotificationsCount: number;
}

export interface AudienceFilter {
  role?: string;
  platform?: 'ALL' | 'ANDROID' | 'IOS' | 'WEB';
  availability?: string;
  verificationStatus?: string;
  vehicleTypes?: string[];
  city?: string;
  userIds?: string[];
  phones?: string[];
  topic?: string;
}

export interface BroadcastPushPayload {
  title: string;
  body: string;
  imageUrl?: string;
  actionUrl?: string;
  priority?: "normal" | "high";
  filter?: AudienceFilter;
  data?: Record<string, string>;
  dryRun?: boolean;
}

export interface TestPushPayload {
  title: string;
  body: string;
  imageUrl?: string;
  actionUrl?: string;
  targetToken?: string;
  targetUserId?: string;
  targetPhone?: string;
  data?: Record<string, string>;
}

export interface InAppNotificationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  data?: Record<string, any>;
  imageUrl?: string;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
}

export interface AudienceEstimateResult {
  matchingUsers: number;
  matchingDevices: number;
  platformBreakdown: {
    android: number;
    ios: number;
    web: number;
  };
}

// ---------------------------------------------------------------------------
// Corporate ETS finance, support and safety (shapes mirror apps/api responses; money is integer
// paise serialised as strings)
// ---------------------------------------------------------------------------

/** SUBMITTED = created by the maker, waiting for a different admin (checker) to approve. */
export type CorporatePayoutBatchStatus =
  "DRAFT" | "SUBMITTED" | "APPROVED" | "PROCESSING" | "PAID" | "FAILED";
/** PAID is only ever set from a signed payout-provider confirmation. */
export type CorporatePayoutStatus =
  "PENDING" | "PROCESSING" | "PAID" | "FAILED" | "REVERSED";

interface CorporatePayoutBatchBase {
  id: string;
  batchNumber: string;
  idempotencyKey: string;
  status: CorporatePayoutBatchStatus;
  totalDrivers: number;
  totalRoutes: number;
  grossPaise: string;
  tdsPaise: string;
  netPayoutPaise: string;
  createdByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  submittedAt: string | null;
  submittedByUserId: string | null;
  processedAt: string | null;
  provider: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CorporatePayoutBatchListItem extends CorporatePayoutBatchBase {
  payoutStatusCounts: Partial<Record<CorporatePayoutStatus, number>>;
}

export interface CorporatePayoutRow {
  id: string;
  batchId: string;
  driverId: string;
  driver: { id: string; fullName: string | null; phone: string | null } | null;
  kind: "PAYOUT" | "REVERSAL";
  reversalOfId: string | null;
  idempotencyKey: string;
  status: CorporatePayoutStatus;
  grossPaise: string;
  tdsPaise: string;
  netPaise: string;
  earningIds: string[];
  attemptCount: number;
  providerPayoutId: string | null;
  providerReference: string | null;
  failureReason: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  failedAt: string | null;
  reversedAt: string | null;
}

export interface CorporatePayoutBatch extends CorporatePayoutBatchBase {
  payouts: CorporatePayoutRow[];
}

export interface CorporatePayoutReconciliation {
  from: string;
  to: string;
  generatedAt: string;
  payoutsChecked: number;
  confirmationsChecked: number;
  clean: boolean;
  mismatches: {
    payoutId: string;
    batchId: string;
    driverId: string;
    idempotencyKey: string;
    payoutStatus: CorporatePayoutStatus;
    payoutNetPaise: string;
    providerStatus: string | null;
    providerEventId?: string;
    providerAmountPaise?: string | null;
    reason: "PAID_WITHOUT_CONFIRMATION" | "STATUS_MISMATCH" | "AMOUNT_MISMATCH";
  }[];
  unmatchedConfirmations: {
    eventId: string;
    provider: string;
    idempotencyKey: string | null;
    providerPayoutId: string | null;
    status: string;
    amountPaise: string | null;
    receivedAt: string;
  }[];
}

interface CorporateRateCardBase {
  id: string;
  vehicleCategory: string;
  version: number;
  baseDistanceMeters: number;
  perKmPaise: string;
  perHourPaise: string | null;
  minimumPaise: string;
  noShowPaise: string;
  cancellationPaise: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  retiredAt: string | null;
  createdAt: string;
  /** The version the billing / dispatch selection rule picks right now. */
  inEffect: boolean;
}

export interface CorporateClientRateCard extends CorporateRateCardBase {
  tenantId: string;
  baseFarePaise: string;
  perExtraStopPaise: string;
}

export interface CorporateDriverRateCard extends CorporateRateCardBase {
  basePayoutPaise: string;
  tollReimbursementPaise: string;
  createdByUserId: string | null;
  retiredByUserId: string | null;
}

export interface CreateCorporateClientRateCardInput {
  tenantId: string;
  vehicleCategory: string;
  baseFarePaise: string;
  baseDistanceMeters?: number;
  perKmPaise: string;
  perExtraStopPaise?: string;
  perHourPaise?: string | null;
  minimumPaise?: string;
  noShowPaise?: string;
  cancellationPaise?: string;
  effectiveFrom: string;
}

export interface CreateCorporateDriverRateCardInput {
  vehicleCategory: string;
  basePayoutPaise: string;
  baseDistanceMeters?: number;
  perKmPaise: string;
  tollReimbursementPaise?: string;
  perHourPaise?: string | null;
  minimumPaise?: string;
  noShowPaise?: string;
  cancellationPaise?: string;
  effectiveFrom: string;
}

export interface CorporateCreditNote {
  id: string;
  tenantId: string;
  invoiceId: string;
  disputeId: string;
  creditNoteNumber: string;
  subtotalPaise: string;
  gstPaise: string;
  totalPaise: string;
  reason: string;
  issuedByUserId: string;
  issuedAt: string;
}

export interface CorporateInvoiceDispute {
  id: string;
  tenantId: string;
  invoiceId: string;
  invoiceLineId: string | null;
  raisedByUserId: string;
  reason: string;
  claimedAmountPaise: string;
  status: "OPEN" | "ACCEPTED" | "REJECTED";
  approvedAmountPaise: string | null;
  resolvedByUserId: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  creditNote?: CorporateCreditNote | null;
}

export type CorporateTicketStatus =
  | "OPEN"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "WAITING_FOR_CORPORATE"
  | "RESOLVED"
  | "CLOSED"
  | "REOPENED";
export type CorporateTicketPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface CorporateSupportTicket {
  id: string;
  ticketNumber: string;
  tenantId: string;
  employeeId: string | null;
  routeId: string | null;
  stopId: string | null;
  category: string;
  priority: CorporateTicketPriority;
  status: CorporateTicketStatus;
  subject: string;
  description: string;
  adminNotes: string | null;
  resolutionNotes: string | null;
  assignedToUserId: string | null;
  slaMinutes: number;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  raisedByUserId?: string | null;
  corporateMessagesReadAt?: string | null;
  adminMessagesReadAt?: string | null;
  unreadForCorporate?: boolean;
  unreadForAdmin?: boolean;
  assignedTeam?: string | null;
  createdAt: string;
  updatedAt: string;
  tenant?: { id: string; name: string; code?: string } | null;
  employee?: {
    id: string;
    fullName: string;
    employeeCode?: string;
    phone?: string;
    phoneNumber?: string;
    email?: string;
  } | null;
  assignedToUser?: {
    id: string;
    fullName: string;
    email: string;
    role?: string;
  } | null;
  route?: any | null;
  driver?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    licenseNumber?: string | null;
    vehiclePlate?: string | null;
  } | null;
  comments?: Array<{
    id: string;
    message: string;
    userId: string;
    visibility: "PUBLIC" | "INTERNAL";
    createdAt: string;
  }>;
  activities?: Array<{
    id: string;
    description: string;
    visibility: "PUBLIC" | "INTERNAL";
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

export type CorporateSosStatus =
  | "NEW"
  | "ACTIVE"
  | "ACKNOWLEDGED"
  | "INVESTIGATING"
  | "ESCALATED"
  | "RESPONDED"
  | "RESOLVED"
  | "FALSE_ALARM";

export interface CorporateSosAlert {
  id: string;
  tenantId: string | null;
  routeId: string;
  stopId: string | null;
  triggeredById: string;
  triggeredByRole: string;
  latitude: string | number;
  longitude: string | number;
  batteryPct: number | null;
  audioUrl: string | null;
  status: CorporateSosStatus;
  acknowledgedAt: string | null;
  escalatedAt: string | null;
  autoEscalated: boolean;
  escalationLevel: number;
  assignedToAdminId: string | null;
  assignedAdminName: string | null;
  resolvedAt: string | null;
  resolvedById: string | null;
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
  route?: {
    id: string;
    tenantId: string;
    direction: string;
    shiftDate: string;
    shiftTime: string;
    driver: { id: string; fullName: string; phone: string | null } | null;
    tenant: { id: string; name: string; code: string } | null;
    office: { id: string; name: string } | null;
  };
}

// ==========================================
// DYNAMIC DISTANCE-BASED PRICING TYPES (PRD v1.0)
// ==========================================

export interface PeakHourWindow {
  start: string; // "HH:mm" e.g. "08:00"
  end: string; // "HH:mm" e.g. "11:00"
  label?: string; // e.g. "Morning Rush"
}

export interface DistancePricingSlab {
  id: string;
  planId: string;
  minDistanceMExclusive: number;
  maxDistanceMInclusive: number;
  vendorPricePaise: number;
  driverPayoutPaise: number;
  vendorPeakPricePaise?: number;
  driverPeakPayoutPaise?: number;
  vendorPriceRupees: number;
  driverPayoutRupees: number;
  vendorPeakPriceRupees?: number;
  driverPeakPayoutRupees?: number;
  minKm: number;
  maxKm: number;
  displayRange: string;
  active: boolean;
  sortOrder: number;
}

export interface DistancePricingPlan {
  id: string;
  vehicleCategory: string;
  version: string;
  name?: string | null;
  displayName?: string | null;
  status: "DRAFT" | "PUBLISHING" | "ACTIVE" | "SCHEDULED" | "RETIRED";
  effectiveFrom: string;
  effectiveTo?: string | null;
  createdBy?: string | null;
  publishedBy?: string | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  peakWindows?: PeakHourWindow[];
  config?: {
    baseKm?: number;
    stepKm?: number;
    vendorBaseKm?: number;
    driverBaseKm?: number;
    vendorStepKm?: number;
    driverStepKm?: number;
    maxDistanceKm?: number;
    driverPeakSurchargePercent?: number;
    vendorPeakSurchargePercent?: number;
    [key: string]: any;
  };
  escortFeePaise?: number;
  escortFeeRupees?: number;
  slabs: DistancePricingSlab[];
  slabCount?: number;
}

export interface PlatformPolicyConfig {
  driverMonthlyFee: number;
  driverTrialDays: number;
  minWithdrawalAmount: number;
  escortFee: number;
  updatedAt: string;
}

export interface CreatePricingSlabInput {
  minDistanceMExclusive: number;
  maxDistanceMInclusive: number;
  vendorPricePaise: number;
  driverPayoutPaise: number;
  vendorPeakPricePaise?: number;
  driverPeakPayoutPaise?: number;
  active?: boolean;
}

export interface CreateDistancePricingPlanPayload {
  vehicleCategory?: string;
  /** Omit to let the server assign the next version for the category. */
  version?: string;
  name?: string;
  cloneFromPlanId?: string;
  slabs?: CreatePricingSlabInput[];
  peakWindows?: PeakHourWindow[];
  config?: {
    baseKm?: number;
    stepKm?: number;
    vendorBaseKm?: number;
    driverBaseKm?: number;
    vendorStepKm?: number;
    driverStepKm?: number;
    maxDistanceKm?: number;
    driverPeakSurchargePercent?: number;
    vendorPeakSurchargePercent?: number;
    [key: string]: any;
  };
}

export interface PricingAuditItem {
  id: string;
  actorId?: string | null;
  actorName?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValueJson?: any;
  newValueJson?: any;
  reason?: string | null;
  timestamp: string;
}

export interface DistanceSimulationResult {
  distanceMeters: number;
  displayedKm: number;
  planId: string;
  planVersion: string;
  vehicleCategory: string;
  slabId: string;
  slabRange: string;
  isPeak?: boolean;
  activeWindowLabel?: string;
  vendorPricePaise: number;
  vendorPriceRupees: number;
  driverPayoutPaise: number;
  driverPayoutRupees: number;
  vendorPeakPricePaise?: number;
  vendorPeakPriceRupees?: number;
  driverPeakPayoutPaise?: number;
  driverPeakPayoutRupees?: number;
  hasEscort?: boolean;
  baseRideVendorPriceRupees?: number;
  baseRideDriverPayoutRupees?: number;
  escortVendorFeeRupees?: number;
  escortDriverPayoutRupees?: number;
  error?: string;
  outOfRange?: boolean;
  maxConfiguredKm?: number;
}
// =============================================================================
// DIGIO KYC / KYB VERIFICATION TYPES
// =============================================================================

export interface DigioVerificationItem {
  id: string;
  verificationType: string;
  category: string;
  status: string;
  verified: boolean;
  identifier?: string | null;
  uniqueRequestId: string;
  digioRequestId?: string | null;
  verifiedName?: string | null;
  matchScore?: number | null;
  complianceOk?: boolean | null;
  complianceNotes?: string | null;
  errorMessage?: string | null;
  summary?: Record<string, any> | null;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DigioComplianceAlert {
  severity: "BLOCKER" | "WARNING";
  code: string;
  message: string;
}

export interface DigioEntityVerificationsResponse {
  configured: boolean;
  driverId?: string;
  vendorId?: string;
  latestByType: Record<string, DigioVerificationItem>;
  complianceAlerts?: DigioComplianceAlert[];
  history: DigioVerificationItem[];
}

export interface DigioAdminDriverSuiteResult {
  driverId: string;
  executedChecks: string[];
  results: Record<string, DigioVerificationItem>;
  errors: Record<string, string>;
  complianceAlerts?: DigioComplianceAlert[];
}

// ==========================================
// FINANCE & ACCOUNTING CONTROL TYPES
// ==========================================

export interface FinanceOverviewMetrics {
  totalRevenue: number;
  totalPaidToDrivers: number;
  pendingDriverPayments: number;
  pendingSettlementRequests: number;
  totalTransactions: number;
  totalRefunds?: number;
}

export interface FinanceTimeSeriesPoint {
  date?: string;
  period?: string;
  month?: string;
  quarter?: string;
  year?: string;
  label: string;
  revenue: number;
  driverEarnings: number;
  transactions: number;
}

export interface FinanceRevenueAnalytics {
  daily: FinanceTimeSeriesPoint[];
  weekly: FinanceTimeSeriesPoint[];
  monthly: FinanceTimeSeriesPoint[];
  quarterly: FinanceTimeSeriesPoint[];
  yearly: FinanceTimeSeriesPoint[];
}

export interface FinanceDriverItem {
  driverId: string;
  driverName: string;
  driverPhone: string;
  vehicleType: string;
  vehiclePlate: string;
  tripsCompleted: number;
  totalEarnings: number;
  amountPaid: number;
  pendingBalance: number;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
}

export interface FinanceDriverSummary {
  totalDriverEarnings: number;
  amountPaidToDrivers: number;
  pendingDriverPayments: number;
  drivers: FinanceDriverItem[];
}

export interface FinanceTransactionItem {
  id: string;
  transactionId: string;
  orderId: string;
  tripId?: string;
  driverId?: string;
  driverName: string;
  driverPhone?: string;
  customerName: string;
  customerId?: string;
  totalOrderAmount: number;
  driverEarnings: number;
  paymentStatus: string;
  paymentMethod: string;
  transactionDate: string;
  vehicleType?: string;
  pickupCity?: string;
  dropCity?: string;
}

export interface FinanceSettlementReportItem {
  id: string;
  settlementId: string;
  driverId: string;
  driverName: string;
  amount: number;
  status: "PENDING" | "PROCESSING" | "SETTLED" | "FAILED" | "CANCELLED";
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  transactionRef?: string;
  requestedDate: string;
  processedDate?: string;
}

export interface FinanceRefundItem {
  id: string;
  transactionRef: string;
  orderId: string;
  customerName: string;
  amount: number;
  reason: string;
  status: string;
  date: string;
}

export interface FinanceRevenueBreakdownItem {
  category: string;
  revenue: number;
  count: number;
  percentage: number;
}

export interface FinanceDashboardData {
  isEmpty: boolean;
  message?: string;
  range: string;
  startDate: string;
  endDate: string;
  metrics: FinanceOverviewMetrics;
  revenueAnalytics: FinanceRevenueAnalytics;
  driverSummary: FinanceDriverSummary;
  transactions: FinanceTransactionItem[];
  settlements: FinanceSettlementReportItem[];
  refunds: FinanceRefundItem[];
  revenueBreakdown: FinanceRevenueBreakdownItem[];
}

export interface DriverFinancialHistoryDetail {
  driver: {
    id: string;
    fullName: string;
    phone: string;
    walletBalance: number;
    vehicleType: string;
    vehiclePlate: string;
    kycDocuments?: any;
  };
  trips: Array<{
    id: string;
    orderId: string;
    pickupAddress: string;
    dropAddress: string;
    completedAt?: string;
    fare: number;
    totalEarnings: number;
    toll: number;
    parking: number;
  }>;
  settlements: Array<{
    id: string;
    amount: number;
    status: string;
    bankAccountName?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    transactionRef?: string;
    requestedAt: string;
    processedAt?: string;
  }>;
  ledger: Array<{
    id: string;
    entryType: string;
    amount: number;
    balanceAfter: number;
    description: string;
    referenceType: string;
    createdAt: string;
  }>;
}

export interface FeatureFlagItem {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  category: string;
  isEnabled: boolean;
  metadata?: Record<string, any> | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFeatureFlagPayload {
  key: string;
  name: string;
  description?: string;
  category?: string;
  isEnabled?: boolean;
  metadata?: Record<string, any>;
}

export interface UpdateFeatureFlagPayload {
  name?: string;
  description?: string;
  category?: string;
  isEnabled?: boolean;
  metadata?: Record<string, any>;
}

export interface AnalyticsTrendsData {
  range: string;
  startDate: string;
  endDate: string;
  totals: {
    totalBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    totalRevenue: number;
    totalDriverPayouts: number;
    totalPlatformMargin: number;
    marginPercentage: number;
    totalActiveRequirements: number;
    totalRequirements: number;
  };
  bookingTrends: {
    daily: Array<{
      date: string;
      label: string;
      count: number;
      completedCount: number;
      cancelledCount: number;
    }>;
    weekly: Array<{
      weekStart: string;
      label: string;
      count: number;
      completedCount: number;
      cancelledCount: number;
      revenue: number;
      driverPayouts: number;
      margin: number;
      marginPercentage: number;
    }>;
    monthly: Array<{
      month: string;
      label: string;
      count: number;
      completedCount: number;
      cancelledCount: number;
      revenue: number;
      driverPayouts: number;
      margin: number;
      marginPercentage: number;
    }>;
  };
  financialTrends: {
    daily: Array<{
      date: string;
      label: string;
      revenue: number;
      driverPayouts: number;
      margin: number;
      marginPercentage: number;
    }>;
    weekly: Array<{
      weekStart: string;
      label: string;
      revenue: number;
      driverPayouts: number;
      margin: number;
      marginPercentage: number;
    }>;
    monthly: Array<{
      month: string;
      label: string;
      revenue: number;
      driverPayouts: number;
      margin: number;
      marginPercentage: number;
    }>;
  };
  bookingStatusDistribution: Array<{
    status: string;
    label: string;
    count: number;
    percentage: number;
    color: string;
  }>;
  activeRequirementsByStatus: Array<{
    status: string;
    label: string;
    count: number;
    percentage: number;
  }>;
  allRequirementsByStatus: Array<{
    status: string;
    label: string;
    count: number;
    percentage: number;
  }>;
  userGrowth: {
    months: Array<{ key: string; label: string }>;
    series: Array<{
      name: string;
      key: string;
      color: string;
      values: number[];
      current: number;
      previous: number;
      growthRate: number | null;
    }>;
  };
}

export interface FleetListItem {
  id: string;
  name: string;
  code: string;
  ownerName: string;
  phone: string;
  email: string | null;
  status: "ACTIVE" | "INACTIVE";
  city: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  totalDrivers: number;
  createdAt: string;
  updatedAt: string;
}

export interface FleetDetailDriver {
  id: string;
  fullName: string;
  phone: string | null;
  verificationStatus: string;
  availabilityStatus: string;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  averageRating: number;
  totalTrips: number;
  fleetAssignedAt: string | null;
  createdAt: string;
}

export interface FleetHistoryEntry {
  id: string;
  action: string;
  fromFleetId: string | null;
  toFleetId: string | null;
  performedByAdminId: string | null;
  notes: string | null;
  createdAt: string;
  driver?: {
    id: string;
    fullName: string;
    phone: string | null;
  };
}

export interface FleetDetail {
  fleet: FleetListItem;
  drivers: FleetDetailDriver[];
  history: FleetHistoryEntry[];
  activity: {
    recentTrips: Array<{
      id: string;
      status: string;
      pickupAddress?: string | null;
      dropAddress?: string | null;
      totalDriverEarnings?: number | null;
      driverRate?: number | null;
      createdAt: string;
      completedAt?: string | null;
      driver?: {
        id: string;
        fullName: string;
        phone: string | null;
      };
    }>;
    completedTripsCount: number;
    totalTrips: number;
  };
  financials: {
    completedTrips: number;
    estimatedEarnings: number;
  };
}

export interface DriverFleetAssociationItem {
  id: string;
  driverName: string;
  driverId: string;
  phone: string | null;
  verificationStatus: string;
  driverStatus: string;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  totalTrips: number;
  averageRating: number;
  fleetId: string | null;
  fleetName: string | null;
  fleetCode: string | null;
  fleetStatus: "ACTIVE" | "INACTIVE" | null;
  associationStatus: "ASSIGNED" | "UNASSIGNED";
  fleetAssignedAt: string | null;
  createdAt: string;
}

export interface FleetMetrics {
  totalFleets: number;
  activeFleets: number;
  inactiveFleets: number;
  totalFleetDrivers: number;
}

export interface DriverFleetMetrics {
  totalDrivers: number;
  assignedDrivers: number;
  unassignedDrivers: number;
  activeDrivers: number;
}

export interface AdminFleetPortalUserItem {
  id: string;
  fleetId: string;
  fullName: string;
  email?: string;
  phone: string;
  role: "FLEET_OWNER" | "FLEET_MANAGER";
  status: "ACTIVE" | "INACTIVE";
  permissions: string[];
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type FleetPayoutStatusType =
  | "REQUESTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "SETTLED"
  | "REJECTED";

export interface AdminFleetPayoutItem {
  id: string;
  fleetId: string;
  referenceCode: string;
  amount: number;
  currency: string;
  status: FleetPayoutStatusType;
  rejectionReason?: string;
  notes?: string;
  periodStart?: string;
  periodEnd?: string;
  settledAt?: string;
  createdAt: string;
  updatedAt: string;
  fleet?: {
    id: string;
    name: string;
    code: string;
    ownerName: string;
    phone: string;
  };
  requestedBy?: {
    id: string;
    fullName: string;
    phone: string;
    email?: string;
  };
  bankAccount?: {
    status: "NOT_SUBMITTED" | "PENDING" | "VERIFIED" | "REJECTED";
    accountNumber?: string;
    maskedAccountNumber?: string;
    ifsc?: string;
    accountHolderName?: string;
    bankName?: string;
    branchName?: string;
    upiId?: string;
    rejectionReason?: string;
    submittedAt?: string;
    verifiedAt?: string;
  };
  fleetFinancials?: {
    lifetimeEarnings: number;
    availableBalance: number;
    settledTotal: number;
    pendingTotal: number;
    completedTrips: number;
    activeDrivers: number;
  };
}

export interface AdminFleetPayoutMetrics {
  pendingCount: number;
  pendingAmount: number;
  settledCount: number;
  settledAmount: number;
  rejectedCount: number;
}

export interface AdminFleetShortfallItem {
  id: string;
  fleetId: string;
  periodStart: string;
  periodEnd: string;
  minimumTripsRequired: number;
  actualTripsOffered: number;
  shortfallTrips: number;
  compensationAmount?: number;
  status: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type AdminFleetSupportStatusType =
  | "OPEN"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "CLOSED";

export interface AdminFleetSupportAttachment {
  key: string;
  fileName: string;
  mimeType: string;
  downloadUrl?: string;
}

export interface AdminFleetSupportMessage {
  id: string;
  ticketId: string;
  senderRole: string;
  senderName?: string;
  body: string;
  attachments: AdminFleetSupportAttachment[];
  createdAt: string;
}

export interface AdminFleetSupportTicket {
  id: string;
  ticketNumber: string;
  fleetId: string;
  category: string;
  subject: string;
  description: string;
  status: AdminFleetSupportStatusType;
  attachments?: AdminFleetSupportAttachment[];
  messageCount?: number;
  fleet?: {
    id: string;
    name: string;
    code: string;
    ownerName: string;
    phone: string;
  };
  createdBy?: {
    id: string;
    fullName: string;
    phone: string;
    email?: string;
  };
  createdAt: string;
  updatedAt: string;
  messages?: AdminFleetSupportMessage[];
}

export interface AdminFleetSupportMetrics {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
}


