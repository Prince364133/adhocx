import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { NotificationsModule } from '../../modules/notifications/notifications.module';
import { AuditModule } from '../../modules/audit/audit.module';
import { AdminModule } from '../../modules/admin/admin.module';
import { LocationsModule } from '../../modules/locations/locations.module';
import { GoogleMapsService } from '../../modules/locations/google-maps.service';
import { RedisService } from '../../redis/redis.service';
import { CorporateTrackingModule } from './tracking/corporate-tracking.module';

// Tenants, Offices & Employees Sub-Module
import { CorporateTenantService } from './tenants/corporate-tenant.service';
import { CorporateOnboardingService } from './tenants/corporate-onboarding.service';
import { CorporateTenantController } from './tenants/corporate-tenant.controller';
// WS-F: corporate roles, policy, departments / cost centers
import { CorporateTenantPolicyService } from './tenants/corporate-tenant-policy.service';
import { CorporateOrgStructureService } from './tenants/corporate-org-structure.service';
import { CorporateTenantUsersService } from './tenants/corporate-tenant-users.service';
import { CorporateTransportZoneService } from './tenants/corporate-transport-zone.service';

// Rosters Sub-Module
import { RosterTemplateService } from './rosters/roster-template.service';
import { RosterIngestionService } from './rosters/roster-ingestion.service';
import { CorporateRosterController } from './rosters/corporate-roster.controller';
import { RosterLifecycleService } from './rosters/roster-lifecycle.service';

// WS-F: Scheduling (shift templates, holidays, autonomous planner)
import { CorporateShiftTemplateService } from './scheduling/corporate-shift-template.service';
import { CorporateShiftDemandService } from './scheduling/corporate-shift-demand.service';
import { CorporateAutoPlannerService } from './scheduling/corporate-auto-planner.service';
import { CorporateDemandReconcilerService } from './scheduling/corporate-demand-reconciler.service';
import { CorporateSchedulingController } from './scheduling/corporate-scheduling.controller';

// Routing Sub-Module
import { RouteSolverService } from './routing/route-solver.service';
import { CorporateRoutePlannerService } from './routing/corporate-route-planner.service';
import { CorporateRouteDirectionsService } from './routing/corporate-route-directions.service';
import { GoogleGeocodingAdapter } from './routing/google-geocoding.adapter';
import { GoogleRoutesV2Adapter } from './routing/google-routes-v2.adapter';
import { CorporateRoutingController } from './routing/corporate-routing.controller';
import { TRAVEL_TIME_MATRIX_PORT } from './routing/travel-time-matrix.port';
import { HaversineTravelTimeMatrix } from './routing/haversine-travel-time-matrix';
import {
  GoogleTravelTimeMatrixAdapter,
  RedisMatrixCache,
} from './routing/google-travel-time-matrix.adapter';

// Dispatch & DDA Sub-Module
import { CorporateDispatchService } from './dispatch/corporate-dispatch.service';
import { DriverEligibilityService } from './supply/driver-eligibility.service';
import { CorporateDispatchSchedulerService } from './dispatch/corporate-dispatch-scheduler.service';
import { CorporateDispatchController } from './dispatch/corporate-dispatch.controller';
import { GoogleTrafficEstimatorAdapter } from './dispatch/traffic/google-traffic-estimator.adapter';
import { TRAFFIC_ESTIMATOR_PORT } from './dispatch/traffic/traffic-estimator.port';

// Trip Execution, 5-Min Timer & OTP Boarding Sub-Module
import { CorporateTripExecutionService } from './execution/corporate-trip-execution.service';
import { CorporateTripExecutionController } from './execution/corporate-trip-execution.controller';
import { CorporateRiderNotifier } from './execution/corporate-rider-notifier.service';

// Cancel / Reschedule Route Re-planning Sub-Module
import { CorporateReplanningService } from './replanning/corporate-replanning.service';

// Safety SOS, Route Deviation & Command Centre Sub-Module
import { CorporateSafetyService } from './safety/corporate-safety.service';
import { CorporateSafetyController } from './safety/corporate-safety.controller';
import { CorporateSosEscalationScheduler } from './safety/corporate-sos-escalation.scheduler';
import { CorporateSupportTicketService } from './safety/corporate-support-ticket.service';
import { CorporateSupportTicketController, OpsSupportTicketController } from './safety/corporate-support-ticket.controller';

// Dual Financial Ledgers, Invoicing & Driver Settlements Sub-Module
import { CorporateBillingService } from './billing/corporate-billing.service';
import { RateCardService } from './billing/rate-card.service';
import { CorporateBillingController } from './billing/corporate-billing.controller';
// wire/billing-payouts: rate-card admin, payout execution, disputes / credit notes
import { CorporateRateCardAdminService } from './billing/corporate-rate-card-admin.service';
import { CorporateRateCardController } from './billing/corporate-rate-card.controller';
import { CorporatePayoutService } from './billing/corporate-payout.service';
import { CorporatePayoutWebhookController } from './billing/corporate-payout-webhook.controller';
import { CorporateInvoiceDisputeService } from './billing/corporate-invoice-dispute.service';
import { CORPORATE_PAYOUT_PROVIDER, createPayoutProviderFromEnv } from './billing/payout-provider.port';

// ===== WS-D ===== Command centre operations + corporate analytics
import { CorporateOperationsService } from './operations/corporate-operations.service';
import {
  CorporateOperationsController,
  CorporateOpsDriversController,
  CorporateRouteCancellationController,
} from './operations/corporate-operations.controller';
import { CorporateOpsDriversService } from './operations/corporate-ops-drivers.service';
import { CorporateAnalyticsService } from './analytics/corporate-analytics.service';
import { CorporateAnalyticsController } from './analytics/corporate-analytics.controller';

// ===== WS-C ===== Rider Self-Service API, SOS FSM & Support Tickets
import { CorporateRiderService } from './rider/corporate-rider.service';
import { CorporateRiderController } from './rider/corporate-rider.controller';
import { CorporateManagerRequestsService } from './tenants/corporate-manager-requests.service';
import { CorporateManagerRequestsController } from './tenants/corporate-manager-requests.controller';
import { CorporateNoShowReactivationController } from './rider/corporate-no-show-reactivation.controller';
import { CorporateAddressRequestService } from './address-requests/corporate-address-request.service';
import { CorporateEmergencyContactService } from './emergency-contacts/corporate-emergency-contact.service';
import { CorporateNoShowService } from './no-shows/corporate-no-show.service';

// Custom cab bookings — reuses the vendor requirement/quote/dispatch pipeline
import { RequirementsModule } from '../../modules/requirements/requirements.module';
import { PricingModule } from '../../modules/pricing/pricing.module';
import { CorporateCustomBookingsService } from './bookings/corporate-custom-bookings.service';
import { CorporateCustomBookingsController } from './bookings/corporate-custom-bookings.controller';

/**
 * Corporate ETS Domain (Bounded Context: Corporate Managed Commute Transportation)
 * Encapsulates Excel roster ingestion, shift templates, capacitated route planning on road travel times (sweep + local search heuristic),
 * H3 autonomous dispatch, 60-second atomic driver offers, 5-minute stop wait buffer timers,
 * 4-digit boarding OTP exchange, 6-hour cancellation cutoff policies, and corporate attendance tracking.
 */
@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    NotificationsModule,
    AuditModule,
    AdminModule,
    LocationsModule,
    CorporateTrackingModule,
    RequirementsModule,
    PricingModule,
  ],
  providers: [
    DriverEligibilityService,
    CorporateTenantService,
    CorporateManagerRequestsService,
    CorporateOnboardingService,
    RosterTemplateService,
    RosterIngestionService,
    {
      provide: TRAVEL_TIME_MATRIX_PORT,
      useFactory: (maps: GoogleMapsService, redis: RedisService) =>
        new GoogleTravelTimeMatrixAdapter(maps, new RedisMatrixCache(redis), new HaversineTravelTimeMatrix()),
      inject: [GoogleMapsService, RedisService],
    },
    RouteSolverService,
    GoogleGeocodingAdapter,
    GoogleRoutesV2Adapter,
    CorporateRoutePlannerService,
    CorporateRouteDirectionsService,
    GoogleTrafficEstimatorAdapter,
    { provide: TRAFFIC_ESTIMATOR_PORT, useExisting: GoogleTrafficEstimatorAdapter },
    CorporateDispatchService,
    CorporateDispatchSchedulerService,
    CorporateTripExecutionService,
    CorporateRiderNotifier,
    CorporateReplanningService,
    CorporateSafetyService,
    CorporateSosEscalationScheduler,
    CorporateSupportTicketService,
    CorporateBillingService,
    RateCardService, // driver rate cards, shared by billing payouts and dispatch offer pricing
    // wire/billing-payouts
    { provide: CORPORATE_PAYOUT_PROVIDER, useFactory: () => createPayoutProviderFromEnv() },
    CorporatePayoutService,
    CorporateRateCardAdminService,
    CorporateInvoiceDisputeService,
    CorporateOperationsService, // WS-D
    CorporateOpsDriversService,
    CorporateAnalyticsService, // WS-D
    CorporateRiderService, // WS-C
    // WS-F
    CorporateTenantPolicyService,
    CorporateOrgStructureService,
    CorporateTenantUsersService,
    CorporateTransportZoneService,
    RosterLifecycleService,
    CorporateShiftTemplateService,
    CorporateShiftDemandService,
    CorporateAutoPlannerService,
    CorporateDemandReconcilerService,
    CorporateAddressRequestService,
    CorporateEmergencyContactService,
    CorporateNoShowService,
    CorporateCustomBookingsService,
  ],
  controllers: [
    CorporateTenantController,
    CorporateManagerRequestsController,
    CorporateRosterController,
    CorporateRoutingController,
    CorporateDispatchController,
    CorporateTripExecutionController,
    CorporateSafetyController,
    CorporateSupportTicketController,
    OpsSupportTicketController,
    CorporateBillingController,
    CorporateRateCardController, // wire/billing-payouts
    CorporatePayoutWebhookController, // wire/billing-payouts (HMAC-signed, no JWT)
    CorporateOperationsController, // WS-D
    CorporateOpsDriversController,
    CorporateRouteCancellationController, // admin-ops: POST corporate/trips/routes/:id/cancel
    CorporateAnalyticsController, // WS-D
    CorporateRiderController, // WS-C
    CorporateNoShowReactivationController,
    CorporateSchedulingController, // WS-F
    CorporateCustomBookingsController,
  ],
  exports: [
    DriverEligibilityService,
    CorporateTenantService,
    CorporateOnboardingService,
    RosterTemplateService,
    RosterIngestionService,
    RouteSolverService,
    GoogleGeocodingAdapter,
    GoogleRoutesV2Adapter,
    CorporateRoutePlannerService,
    CorporateRouteDirectionsService,
    CorporateDispatchService,
    CorporateDispatchSchedulerService,
    CorporateTripExecutionService,
    CorporateRiderNotifier,
    CorporateReplanningService,
    CorporateSafetyService,
    CorporateSupportTicketService,
    CorporateBillingService,
    RateCardService,
    CorporatePayoutService, // wire/billing-payouts
    CorporateRiderService, // WS-C
    // WS-F
    CorporateTenantPolicyService,
    RosterLifecycleService,
    CorporateAutoPlannerService,
    CorporateDemandReconcilerService,
  ],
})
export class CorporateDomainModule {}
