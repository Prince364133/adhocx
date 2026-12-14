import 'dart:async';
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../presentation/01_splash_screen/splash_screen.dart';
import '../presentation/03_sign_in_screen/sign_in_screen.dart';
import '../presentation/04_login_otp_screen/login_otp_screen.dart';
import '../presentation/05_sign_up_screen/sign_up_screen.dart';
import '../presentation/06_set_password_screen/set_password_screen.dart';
import '../presentation/07_forgot_password_screen/forgot_password_screen.dart';
import '../presentation/08_forgot_password_otp_screen/forgot_password_otp_screen.dart';
import '../presentation/09_reset_password_screen/reset_password_screen.dart';
import '../presentation/10_choose_role_screen/choose_role_screen.dart';
import '../presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import '../presentation/12_onboarding_vehicle_screen/onboarding_vehicle_screen.dart';
import '../presentation/13_onboarding_documents_screen/onboarding_documents_screen.dart';
import '../presentation/15_onboarding_face_verification_screen/onboarding_face_verification_screen.dart';
import '../presentation/14_onboarding_review_screen/onboarding_review_screen.dart';
import '../presentation/15_welcome_success_screen/welcome_success_screen.dart';
import '../presentation/edge_cases/global_state_gallery_screen.dart';
import '../presentation/home_screen/home_screen.dart';
import '../presentation/driver_score_screen/driver_score_screen.dart';
import '../presentation/notifications_screen/notifications_feed_screen.dart';
import '../presentation/opportunities_screen/opportunity_details_screen.dart';
import '../presentation/opportunities_screen/opportunity_offer_screen.dart';
import '../presentation/corporate_ets/corporate_active_route_screen.dart';
import '../presentation/corporate_ets/logic/corporate_ets_coordinator.dart';
import '../presentation/profile_screen/add_vehicle_screen.dart';
import '../presentation/profile_screen/edit_personal_info_screen.dart';
import '../presentation/profile_screen/driver_faq_screen.dart';
import '../presentation/profile_screen/driver_report_issue_screen.dart';
import '../presentation/profile_screen/help_support_screen.dart';
import '../presentation/profile_screen/kyc_verification_screen.dart';
import '../presentation/profile_screen/my_vehicle_screen.dart';
import '../presentation/profile_screen/personal_information_screen.dart';
import '../presentation/profile_screen/profile_screen.dart';
import '../presentation/profile_screen/referral_screen.dart';
import '../presentation/trips_screen/trip_details_screen.dart';
import '../presentation/trips_screen/trip_chat_screen.dart';
import '../presentation/trips_screen/trips_screen.dart';
import '../presentation/waitlist_gate_screen/waitlist_gate_screen.dart';
import '../presentation/wallet_screen/earnings_screen.dart';
import '../presentation/wallet_screen/earnings_transactions_screen.dart';
import '../presentation/wallet_screen/earnings_withdraw_screen.dart';
import '../presentation/wallet_screen/earnings_withdrawal_details_screen.dart';
import '../presentation/fleet_incentives_screen/fleet_incentives_screen.dart';
import '../presentation/location_picker/universal_location_picker_screen.dart';
import '../core/config/feature_flags.dart';
import '../services/auth_service.dart';
import '../services/global_dispatch_overlay_service.dart';
import '../widgets/app_scaffold.dart';
import '../user/widgets/user_app_scaffold.dart';
import '../user/home/user_home_screen.dart';
import '../user/requirements/user_requirements_list_screen.dart';
import '../user/requirements/user_create_requirement_screen.dart';
import '../user/requirements/user_create_requirement_step2_screen.dart';
import '../user/requirements/user_create_requirement_step3_screen.dart';
import '../user/requirements/user_create_requirement_step4_screen.dart';
import '../user/requirements/user_review_requirement_screen.dart';
import '../user/requirements/user_requirement_posted_confirmation_screen.dart';
import '../user/requirements/user_draft_requirements_screen.dart';
import '../user/requirements/user_edit_requirement_screen.dart';
import '../user/fulfillment/user_fulfillment_status_screen.dart';
import '../user/fulfillment/user_fulfillment_overview_screen.dart';
import '../user/fulfillment/user_driver_matching_screen.dart';
import '../user/fulfillment/user_requirement_status_screen.dart';
import '../user/fulfillment/user_driver_assignments_list_screen.dart';
import '../user/fulfillment/user_driver_details_screen.dart';
import '../user/fulfillment/user_vehicle_details_screen.dart';
import '../user/fulfillment/user_assignment_timeline_screen.dart';
import '../user/fulfillment/user_cancel_assignment_screen.dart';
import '../user/trips/user_active_trip_screen.dart';
import '../user/trips/user_trip_details_screen.dart';
import '../user/trips/user_trip_timeline_activity_screen.dart';
import '../user/trips/user_trip_history_screen.dart';
import '../user/trips/user_historical_trip_details_screen.dart';
import '../user/payments/user_payments_screen.dart';
import '../user/payments/user_payment_history_screen.dart';
import '../user/payments/user_payment_details_screen.dart';
import '../user/payments/user_payment_status_screen.dart';
import '../user/profile/user_profile_screen.dart';
import '../user/profile/user_profile_extended_screen.dart';
import '../user/profile/user_organization_information_screen.dart';
import '../user/profile/user_identity_documents_screen.dart';
import '../user/profile/user_company_information_screen.dart';
import '../user/profile/user_contact_information_screen.dart';
import '../user/profile/user_notification_settings_screen.dart';
import '../user/profile/user_app_settings_screen.dart';
import '../user/support/user_support_center_screen.dart';
import '../user/support/user_help_faq_screen.dart';
import '../user/support/user_raise_issue_screen.dart';
import '../user/support/user_ticket_details_screen.dart';

class AppRoutes {
  /// Pending notification payload received while app was terminated or unauthenticated
  static Map<String, dynamic>? pendingNotificationData;

  /// Check and process any pending notification once router/auth is ready
  static void checkAndHandlePendingNotification(BuildContext context) {
    if (pendingNotificationData != null) {
      final data = pendingNotificationData!;
      pendingNotificationData = null;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (context.mounted) {
          handleNotificationNavigation(context, data);
        }
      });
    }
  }

  static const String initial = '/';
  static const String splashScreen = '/splash';
  static const String languageSelectionScreen = '/language';
  static const String signInScreen = '/sign-in';
  static const String authScreen = '/sign-in';
  static const String loginOtpScreen = '/login-otp';

  static const String signUpScreen = '/sign-up';
  static const String setPasswordScreen = '/set-password';
  static const String forgotPasswordScreen = '/forgot-password';
  static const String forgotPasswordOtpScreen = '/forgot-password-otp';
  static const String resetPasswordScreen = '/reset-password';
  static const String chooseRoleScreen = '/choose-role';
  static const String onboardingPersonalScreen = '/onboarding-personal';
  static const String onboardingVehicleScreen = '/onboarding-vehicle';
  static const String onboardingDocumentsScreen = '/onboarding-documents';
  static const String onboardingFaceVerificationScreen = '/onboarding-face-verification';
  static const String onboardingReviewScreen = '/onboarding-review';
  static const String welcomeSuccessScreen = '/welcome-success';

  static const String kycUploadScreen = '/kyc-upload-screen';
  static const String waitlistGateScreen = '/waitlist-gate-screen';
  static const String homeScreen = '/home-screen';
  static const String tripsScreen = '/trips-screen';
  static const String opportunitiesScreen = '/opportunities-screen';
  static const String walletScreen = '/wallet-screen';
  static const String fleetIncentivesScreen = '/fleet/incentives';
  static const String profileScreen = '/profile-screen';

  // Notifications Feed Route
  static const String notificationsFeedScreen = '/notifications';

  // Profile & Settings Detail Screens
  static const String personalInfoScreen = '/profile/personal-info';
  static const String editPersonalInfoScreen = '/profile/personal-info/edit';
  static const String referralScreen = '/profile/referral';
  static const String myVehicleScreen = '/profile/vehicle';
  static const String addVehicleScreen = '/profile/vehicle/add';
  static const String kycVerificationScreen = '/profile/kyc';
  static const String driverScoreScreen = '/driver/score';
  static const String documentDetailsScreen = '/profile/documents/details';
  static const String accountStatusScreen = '/profile/account-status';
  static const String notificationsSettingsScreen = notificationsFeedScreen;
  static const String helpSupportScreen = '/profile/support';
  static const String faqScreen = '/profile/support/faq';
  static const String driverFaqScreen = faqScreen;
  static const String reportIssueScreen = '/profile/support/report-issue';
  static const String driverReportIssueScreen = reportIssueScreen;
  static const String appSettingsScreen = profileScreen;

  // 4 Earnings & Financial Screens
  static const String corporateEarningsScreen = walletScreen;
  static const String corporateActiveRouteScreen = '/corporate/active-route';
  static const String corporateDutiesScreen = corporateActiveRouteScreen;
  static const String earningsTransactionsScreen = '/earnings/transactions';
  static const String earningsWithdrawScreen = '/earnings/withdraw';
  static const String earningsWithdrawalDetailsScreen = '/earnings/withdrawal-details';

  // Trips & Operations Detail Screens
  static const String tripDetailsScreen = '/trips/details';
  static const String tripChatScreen = '/trips/chat';

  // Opportunities & Trip Dispatch Detail Screens
  static const String opportunityDetailsScreen = '/opportunities/details';
  static const String opportunityOfferScreen = '/opportunities/offer';

  // Universal Location Search & Picker Screen
  static const String universalLocationPickerScreen = '/universal-location-picker';
  static const String universalLocationSearchScreen = '/universal-location-search';

  // 10 Global States Gallery
  static const String globalStateGalleryScreen = '/global-states-gallery';

  // ── 60 User / Booker Screen Routes (Outstation & Bulk Travel) ─────────────
  static const String userHomeScreen = '/user/home';
  static const String userRequirementsScreen = '/user/requirements';
  static const String userCreateRequirementScreen = '/user/requirements/create';
  static const String userCreateRequirementStep2Screen = '/user/requirements/create-step2';
  static const String userCreateRequirementStep3Screen = '/user/requirements/create-step3';
  static const String userCreateRequirementStep4Screen = '/user/requirements/create-step4';
  static const String userReviewRequirementScreen = '/user/requirements/review';
  static const String userRequirementPostedConfirmationScreen = '/user/requirements/posted-confirmation';
  static const String userDraftRequirementsScreen = '/user/requirements/drafts';
  static const String userEditRequirementScreen = '/user/requirements/edit';
  static const String userBulkPostingScreen = '/user/requirements/bulk-posting';
  static const String userReviewBulkPostingScreen = '/user/requirements/review-bulk';
  static const String userRequirementDetailsScreen = '/user/requirements/details';
  static const String userFulfillmentStatusScreen = '/user/fulfillment/status';
  static const String userFulfillmentOverviewScreen = '/user/fulfillment/overview';
  static const String userDriverMatchingScreen = '/user/fulfillment/driver-matching';
  static const String userRequirementStatusSearchingScreen = '/user/fulfillment/status-searching';
  static const String userRequirementStatusFulfilledScreen = '/user/fulfillment/status-fulfilled';
  static const String userRequirementStatusFailedScreen = '/user/fulfillment/status-failed';
  static const String userDriverAssignmentsListScreen = '/user/fulfillment/driver-assignments';
  static const String userDriverDetailsScreen = '/user/fulfillment/driver-details';
  static const String userVehicleDetailsScreen = '/user/fulfillment/vehicle-details';
  static const String userAssignmentTimelineScreen = '/user/fulfillment/assignment-timeline';
  static const String userCancelAssignmentScreen = '/user/fulfillment/cancel-assignment';
  static const String userTripsScreen = '/user/trips';
  static const String userActiveTripScreen = '/user/trips/active';
  static const String userTripDetailsUpcomingScreen = '/user/trips/details-upcoming';
  static const String userTripDetailsAssignedScreen = '/user/trips/details-assigned';
  static const String userTripDetailsEnRouteScreen = '/user/trips/details-enroute';
  static const String userTripDetailsArrivedScreen = '/user/trips/details-arrived';
  static const String userTripDetailsStartedScreen = '/user/trips/details-started';
  static const String userTripDetailsInProgressScreen = '/user/trips/details-inprogress';
  static const String userTripDetailsCompletedScreen = '/user/trips/details-completed';
  static const String userTripDetailsCancelledScreen = '/user/trips/details-cancelled';
  static const String userPassengerNoShowScreen = '/user/trips/details-noshow';
  static const String userTripTimelineActivityScreen = '/user/trips/timeline-activity';
  static const String userTripHistoryScreen = '/user/trips/history';
  static const String userHistoricalTripDetailsScreen = '/user/trips/historical-details';
  static const String userPaymentsScreen = '/user/payments';
  static const String userPaymentHistoryScreen = '/user/payments/history';
  static const String userPaymentDetailsScreen = '/user/payments/details';
  static const String userPaymentPendingScreen = '/user/payments/pending';
  static const String userPaymentProcessingScreen = '/user/payments/processing';
  static const String userPaymentSuccessfulScreen = '/user/payments/successful';
  static const String userPaymentFailedScreen = '/user/payments/failed';
  static const String userProfileScreen = '/user/profile';
  static const String userProfileExtendedScreen = '/user/profile/extended';
  static const String userOrganizationInformationScreen = '/user/profile/organization-info';
  static const String userIdentityDocumentsScreen = '/user/documents';
  static const String userCompanyInformationScreen = '/user/profile/company-info';
  static const String userContactInformationScreen = '/user/profile/contact-info';
  static const String userAccountStatusScreen = '/user/profile/account-status';
  static const String userNotificationSettingsScreen = '/user/profile/notifications-settings';
  static const String userSupportCenterScreen = '/user/support/center';
  static const String userHelpFaqScreen = '/user/support/faq';
  static const String userRaiseIssueScreen = '/user/support/raise-issue';
  static const String userTicketDetailsOpenScreen = '/user/support/ticket-open';
  static const String userTicketDetailsInProgressScreen = '/user/support/ticket-inprogress';
  static const String userTicketDetailsResolvedScreen = '/user/support/ticket-resolved';
  static const String userAppSettingsScreen = '/user/profile/settings';

  // Backward compatibility aliases
  static const String vendorHomeScreen = userHomeScreen;
  static const String vendorRequirementsScreen = userRequirementsScreen;
  static const String vendorCreateRequirementScreen = userCreateRequirementScreen;
  static const String vendorCreateRequirementStep2Screen = userCreateRequirementStep2Screen;
  static const String vendorCreateRequirementStep3Screen = userCreateRequirementStep3Screen;
  static const String vendorCreateRequirementStep4Screen = userCreateRequirementStep4Screen;
  static const String vendorReviewRequirementScreen = userReviewRequirementScreen;
  static const String vendorRequirementPostedConfirmationScreen = userRequirementPostedConfirmationScreen;
  static const String vendorDraftRequirementsScreen = userDraftRequirementsScreen;
  static const String vendorEditRequirementScreen = userEditRequirementScreen;
  static const String vendorBulkPostingScreen = userBulkPostingScreen;
  static const String vendorReviewBulkPostingScreen = userReviewBulkPostingScreen;
  static const String vendorRequirementDetailsScreen = userRequirementDetailsScreen;
  static const String vendorFulfillmentStatusScreen = userFulfillmentStatusScreen;
  static const String vendorFulfillmentOverviewScreen = userFulfillmentOverviewScreen;
  static const String vendorDriverMatchingScreen = userDriverMatchingScreen;
  static const String vendorRequirementStatusSearchingScreen = userRequirementStatusSearchingScreen;
  static const String vendorRequirementStatusFulfilledScreen = userRequirementStatusFulfilledScreen;
  static const String vendorRequirementStatusFailedScreen = userRequirementStatusFailedScreen;
  static const String vendorDriverAssignmentsListScreen = userDriverAssignmentsListScreen;
  static const String vendorDriverDetailsScreen = userDriverDetailsScreen;
  static const String vendorVehicleDetailsScreen = userVehicleDetailsScreen;
  static const String vendorAssignmentTimelineScreen = userAssignmentTimelineScreen;
  static const String vendorCancelAssignmentScreen = userCancelAssignmentScreen;
  static const String vendorTripsScreen = userTripsScreen;
  static const String vendorActiveTripScreen = userActiveTripScreen;
  static const String vendorTripDetailsUpcomingScreen = userTripDetailsUpcomingScreen;
  static const String vendorTripDetailsAssignedScreen = userTripDetailsAssignedScreen;
  static const String vendorTripDetailsEnRouteScreen = userTripDetailsEnRouteScreen;
  static const String vendorTripDetailsArrivedScreen = userTripDetailsArrivedScreen;
  static const String vendorTripDetailsStartedScreen = userTripDetailsStartedScreen;
  static const String vendorTripDetailsInProgressScreen = userTripDetailsInProgressScreen;
  static const String vendorTripDetailsCompletedScreen = userTripDetailsCompletedScreen;
  static const String vendorTripDetailsCancelledScreen = userTripDetailsCancelledScreen;
  static const String vendorPassengerNoShowScreen = userPassengerNoShowScreen;
  static const String vendorTripTimelineActivityScreen = userTripTimelineActivityScreen;
  static const String vendorTripHistoryScreen = userTripHistoryScreen;
  static const String vendorHistoricalTripDetailsScreen = userHistoricalTripDetailsScreen;
  static const String vendorPaymentsScreen = userPaymentsScreen;
  static const String vendorPaymentHistoryScreen = userPaymentHistoryScreen;
  static const String vendorPaymentDetailsScreen = userPaymentDetailsScreen;
  static const String vendorPaymentPendingScreen = userPaymentPendingScreen;
  static const String vendorPaymentProcessingScreen = userPaymentProcessingScreen;
  static const String vendorPaymentSuccessfulScreen = userPaymentSuccessfulScreen;
  static const String vendorPaymentFailedScreen = userPaymentFailedScreen;
  static const String vendorProfileScreen = userProfileScreen;
  static const String vendorProfileExtendedScreen = userProfileExtendedScreen;
  static const String vendorOrganizationInformationScreen = userOrganizationInformationScreen;
  static const String vendorCompanyInformationScreen = userOrganizationInformationScreen;
  static const String vendorContactInformationScreen = userOrganizationInformationScreen;
  static const String vendorAccountStatusScreen = userAccountStatusScreen;
  static const String vendorNotificationSettingsScreen = userNotificationSettingsScreen;
  static const String vendorSupportCenterScreen = userSupportCenterScreen;
  static const String vendorHelpFaqScreen = userHelpFaqScreen;
  static const String vendorRaiseIssueScreen = userRaiseIssueScreen;
  static const String vendorTicketDetailsOpenScreen = userTicketDetailsOpenScreen;
  static const String vendorTicketDetailsInProgressScreen = userTicketDetailsInProgressScreen;
  static const String vendorTicketDetailsResolvedScreen = userTicketDetailsResolvedScreen;
  static const String vendorAppSettingsScreen = userAppSettingsScreen;

  static bool isVendorWalletPath(String path) => path == userPaymentsScreen || path.startsWith('$userPaymentsScreen/');

  static bool isDriverFinancePath(String path) =>
      path == walletScreen ||
      path == '/wallet' ||
      path == '/earnings' ||
      path == '/coupons' ||
      path == '/rate-card' ||
      path == '/driver/pricing/rate-card' ||
      path == earningsTransactionsScreen ||
      path == earningsWithdrawScreen ||
      path == earningsWithdrawalDetailsScreen ||
      path == referralScreen ||
      path.startsWith('/earnings/');

  /// Centralized Deep Link & Notification Route Resolver
  /// Maps incoming REST-style notification routes (/offers/:id, /trips/:id, /requirements/:id, /wallet)
  /// and push payloads into valid GoRouter destinations.
  static void handleNotificationNavigation(BuildContext context, Map<String, dynamic> data) {
    try {
      debugPrint('🧭 [NOTIFICATION ROUTE RESOLVER] Raw data payload: $data');

      final rawTargetRoute = data['actionUrl']?.toString().trim() ??
          data['route']?.toString().trim() ??
          data['targetRoute']?.toString().trim() ??
          data['url']?.toString().trim() ??
          data['path']?.toString().trim();
      final type = data['type']?.toString().toUpperCase();
      final offerId = data['offerId']?.toString() ?? data['id']?.toString();
      final tripId = data['tripId']?.toString() ?? (type != null && type.startsWith('TRIP') && !type.contains('OFFER') ? data['id']?.toString() : null);
      final requirementId = data['requirementId']?.toString();
      final isDriver = AuthService.instance.currentUser?.isDriver ?? true;

      // 1. External Web URLs (open in browser)
      if (rawTargetRoute != null && (rawTargetRoute.startsWith('http://') || rawTargetRoute.startsWith('https://'))) {
        final uri = Uri.tryParse(rawTargetRoute);
        if (uri != null) {
          launchUrl(uri, mode: LaunchMode.externalApplication).catchError((e) {
            debugPrint('⚠️ [URL LAUNCH ERROR] $e');
            return false;
          });
          return;
        }
      }

      // 1b. Corporate ETS Route Offers & Duty Alerts
      if ((type != null && type.startsWith('CORPORATE_')) ||
          (rawTargetRoute != null && rawTargetRoute.startsWith('/corporate'))) {
        if (type == 'CORPORATE_ROUTE_OFFER') {
          CorporateEtsCoordinator.instance.handlePushData(data);
          return;
        }
        if (isDriver) {
          context.push(AppRoutes.corporateActiveRouteScreen);
        } else {
          context.go(AppRoutes.userHomeScreen);
        }
        return;
      }

      // 2. Trip Chat Message
      if (type == 'TRIP_CHAT_MESSAGE' || (rawTargetRoute != null && rawTargetRoute.contains('/chat'))) {
        final routeSegments = rawTargetRoute?.split('/') ?? const <String>[];
        final routeTripId = routeSegments.length >= 3 && routeSegments[2] != 'chat'
            ? routeSegments[2]
            : null;
        final chatTripId = tripId ?? routeTripId;
        final Map<String, dynamic> chatExtra = Map<String, dynamic>.from(data);
        if (chatTripId != null) {
          chatExtra['tripId'] = chatTripId;
          context.push('/trips/$chatTripId/chat', extra: chatExtra);
          return;
        }
        context.push(AppRoutes.tripChatScreen, extra: chatExtra);
        return;
      }

      // 3. Trip Offers / Dispatch Opportunities
      if (type == 'TRIP_OFFER' ||
          type == 'NEW_OFFER' ||
          type == 'NEW_BIDDING_OPPORTUNITY' ||
          (rawTargetRoute != null && (rawTargetRoute.startsWith('/offers/') || rawTargetRoute == '/offers' || rawTargetRoute == AppRoutes.opportunityOfferScreen))) {
        String? resolvedOfferId = offerId;
        if (resolvedOfferId == null && rawTargetRoute != null && rawTargetRoute.startsWith('/offers/')) {
          resolvedOfferId = rawTargetRoute.replaceFirst('/offers/', '').split('?').first;
        }
        final Map<String, dynamic> offerExtra = Map<String, dynamic>.from(data);
        if (resolvedOfferId != null && resolvedOfferId.isNotEmpty) {
          offerExtra['id'] = resolvedOfferId;
          offerExtra['offerId'] = resolvedOfferId;
        }
        if (isDriver) {
          unawaited(GlobalDispatchOverlayService.instance.showIncomingOffer(offerExtra));
        } else {
          context.push(AppRoutes.userHomeScreen);
        }
        return;
      }

      // 4. Specific Trip Details (/trips/:id or tripId present)
      if (tripId != null || (rawTargetRoute != null && rawTargetRoute.startsWith('/trips/') && rawTargetRoute != '/trips')) {
        String? resolvedTripId = tripId;
        if (resolvedTripId == null && rawTargetRoute != null && rawTargetRoute.startsWith('/trips/')) {
          final segments = rawTargetRoute.replaceFirst('/trips/', '').split('?').first;
          if (segments != 'details' && segments != 'chat') {
            resolvedTripId = segments;
          }
        }
        final Map<String, dynamic> tripExtra = Map<String, dynamic>.from(data);
        if (resolvedTripId != null && resolvedTripId.isNotEmpty) {
          tripExtra['tripId'] = resolvedTripId;
          tripExtra['id'] = resolvedTripId;
          if (isDriver) {
            context.push(AppRoutes.tripDetailsScreen, extra: tripExtra);
          } else {
            context.push('/trips/$resolvedTripId', extra: tripExtra);
          }
        } else {
          context.go(isDriver ? AppRoutes.homeScreen : AppRoutes.userRequirementsScreen);
        }
        return;
      }

      // 5. General Trips screen (/trips, /user/trips, /trips-screen)
      if (type != null && type.startsWith('TRIP_')) {
        context.go(isDriver ? AppRoutes.homeScreen : AppRoutes.userRequirementsScreen);
        return;
      }

      if (rawTargetRoute == '/trips' || rawTargetRoute == AppRoutes.tripsScreen || rawTargetRoute == AppRoutes.userTripsScreen) {
        if (isDriver) {
          context.push(AppRoutes.tripsScreen);
        } else {
          context.go(AppRoutes.userRequirementsScreen);
        }
        return;
      }

      // 6. Specific Requirement Details (/requirements/:id or requirementId present)
      if (requirementId != null || (rawTargetRoute != null && rawTargetRoute.startsWith('/requirements/') && rawTargetRoute != '/requirements')) {
        String? resolvedReqId = requirementId;
        if (resolvedReqId == null && rawTargetRoute != null && rawTargetRoute.startsWith('/requirements/')) {
          resolvedReqId = rawTargetRoute.replaceFirst('/requirements/', '').split('?').first;
        }
        final Map<String, dynamic> reqExtra = Map<String, dynamic>.from(data);
        if (resolvedReqId != null && resolvedReqId.isNotEmpty) {
          reqExtra['requirementId'] = resolvedReqId;
          reqExtra['id'] = resolvedReqId;
          if (isDriver) {
            context.push(AppRoutes.opportunityOfferScreen, extra: reqExtra);
          } else {
            context.push('/requirements/$resolvedReqId', extra: reqExtra);
          }
        } else {
          context.push(isDriver ? AppRoutes.opportunitiesScreen : AppRoutes.userRequirementsScreen, extra: reqExtra);
        }
        return;
      }

      // 7. General Requirements Board (/requirements, /opportunities)
      if (rawTargetRoute == '/requirements' ||
          rawTargetRoute == '/opportunities' ||
          rawTargetRoute == AppRoutes.opportunitiesScreen ||
          rawTargetRoute == AppRoutes.userRequirementsScreen ||
          type == 'BID_UPDATE' ||
          type == 'NEW_BID') {
        context.push(isDriver ? AppRoutes.opportunitiesScreen : AppRoutes.userRequirementsScreen);
        return;
      }

      // 8. Driver Wallet & Booker Payments (/wallet, /payments)
      if (rawTargetRoute == '/wallet' ||
          rawTargetRoute == '/earnings' ||
          rawTargetRoute == '/payments' ||
          rawTargetRoute == AppRoutes.walletScreen ||
          rawTargetRoute == AppRoutes.userPaymentsScreen ||
          type == 'WALLET_CREDIT' ||
          type == 'WALLET_UPDATE' ||
          type == 'PAYMENT_RECEIVED') {
        if (isDriver) {
          if (AuthService.instance.currentUser?.isFleetDriver == true) {
            context.go(AppRoutes.homeScreen);
            return;
          }
          context.push(AppRoutes.walletScreen);
        } else if (FeatureFlags.isVendorWalletEnabled) {
          context.push(AppRoutes.userPaymentsScreen);
        } else {
          context.go(AppRoutes.userHomeScreen);
        }
        return;
      }

      // 9. Verification & KYC (/verifications, /kyc)
      if (rawTargetRoute == '/verifications' ||
          rawTargetRoute == '/kyc' ||
          rawTargetRoute == AppRoutes.kycVerificationScreen ||
          rawTargetRoute == AppRoutes.userAccountStatusScreen ||
          type == 'KYC_UPDATE' ||
          type == 'KYC_APPROVED' ||
          type == 'KYC_REJECTED') {
        context.push(isDriver ? AppRoutes.kycVerificationScreen : AppRoutes.userAccountStatusScreen);
        return;
      }

      // 10. Help & Support (/support, /help, /support/tickets/:id)
      final ticketMatch = rawTargetRoute != null
          ? RegExp(r'^/support/tickets/([^/?#]+)$').firstMatch(rawTargetRoute)
          : null;
      if (ticketMatch != null) {
        final ticketId = ticketMatch.group(1)!;
        context.push('/support/tickets/$ticketId', extra: {
          ...data,
          'id': ticketId,
          'ticketId': ticketId,
        });
        return;
      }
      if (rawTargetRoute == '/support' ||
          rawTargetRoute == '/help' ||
          rawTargetRoute == AppRoutes.helpSupportScreen ||
          rawTargetRoute == AppRoutes.userSupportCenterScreen ||
          type == 'SUPPORT_TICKET' ||
          type == 'TICKET_STATUS_UPDATED' ||
          type == 'DISPUTE_UPDATE') {
        final ticketId = (data['ticketId'] ?? data['disputeId'])?.toString() ?? '';
        if (ticketId.isNotEmpty) {
          context.push('/support/tickets/$ticketId', extra: {
            ...data,
            'id': ticketId,
            'ticketId': ticketId,
          });
          return;
        }
        context.push(isDriver ? AppRoutes.helpSupportScreen : AppRoutes.userSupportCenterScreen);
        return;
      }

      // 11. Promos & Coupons (/coupons)
      if (rawTargetRoute == '/coupons' || type == 'MARKETING_PROMO') {
        if (isDriver) {
          if (AuthService.instance.currentUser?.isFleetDriver ?? false) {
            context.go(AppRoutes.homeScreen);
          } else {
            context.push(AppRoutes.walletScreen);
          }
        } else if (FeatureFlags.isVendorWalletEnabled) {
          context.push(AppRoutes.userPaymentsScreen);
        } else {
          context.go(AppRoutes.userHomeScreen);
        }
        return;
      }

      // 11b. Fleet Incentives (/fleet/incentives)
      if (rawTargetRoute == AppRoutes.fleetIncentivesScreen ||
          type == 'FLEET_INCENTIVE' ||
          type == 'INCENTIVE_PROGRESS') {
        if (AuthService.instance.currentUser?.isFleetDriver ?? false) {
          context.push(AppRoutes.fleetIncentivesScreen);
        } else {
          context.go(AppRoutes.homeScreen);
        }
        return;
      }

      // 12. Notifications Feed (/notifications)
      if (rawTargetRoute == '/notifications' || rawTargetRoute == AppRoutes.notificationsFeedScreen) {
        context.push(AppRoutes.notificationsFeedScreen);
        return;
      }

      // 13. Explicit Custom Route fallback
      if (rawTargetRoute != null && rawTargetRoute.isNotEmpty && rawTargetRoute.startsWith('/')) {
        try {
          context.push(rawTargetRoute, extra: data);
          return;
        } catch (routeErr) {
          debugPrint('⚠️ [CUSTOM ROUTE NOT FOUND] $rawTargetRoute : $routeErr');
        }
      }

      // 14. Default Fallback -> Notifications Feed Screen
      context.push(AppRoutes.notificationsFeedScreen);
    } catch (e) {
      debugPrint('⚠️ [ROUTE RESOLVER ERROR] Failed to navigate notification: $e');
      try {
        context.push(AppRoutes.notificationsFeedScreen);
      } catch (_) {}
    }
  }

  /// Resolves global authentication, verification, and role-based route guards.
  static String? resolveRedirect(UserModel? user, String currentPath) {
    final isLoggedIn = user != null;

    // Automatic redirect from legacy /vendor/* paths to /user/*
    if (currentPath.startsWith('/vendor/')) {
      final rewritten = currentPath.replaceFirst('/vendor/', '/user/');
      if (user != null &&
          user.isVerified &&
          user.isUser &&
          !FeatureFlags.isVendorWalletEnabled &&
          isVendorWalletPath(rewritten) &&
          rewritten != userPaymentsScreen) {
        return userHomeScreen;
      }
      return rewritten;
    }

    const publicAuthRoutes = {
      initial,
      splashScreen,
      languageSelectionScreen,
      signInScreen,
      loginOtpScreen,
      signUpScreen,
      forgotPasswordScreen,
      forgotPasswordOtpScreen,
      resetPasswordScreen,
    };

    // 1. Unauthenticated users:
    // If not logged in and visiting root or splash, show splash screen.
    // Allow other public auth routes (/sign-in, /sign-up, etc.), otherwise redirect to splash.
    if (!isLoggedIn) {
      if (currentPath == initial || currentPath == splashScreen) {
        return null;
      }
      if (publicAuthRoutes.contains(currentPath)) {
        return null;
      }
      return splashScreen;
    }

    // 2. Mandatory Password Setup Guard:
    // If authenticated user does not have a password configured, force setPasswordScreen
    if (!user.hasPassword) {
      if (currentPath == setPasswordScreen) {
        return null;
      }
      return setPasswordScreen;
    }

    // 3. Mandatory Onboarding Completion Guard:
    // If authenticated user has not completed onboarding, force appropriate onboarding screen
    if (!user.isOnboarded && !user.isUnderReview && !user.isVerified && !user.isRejected) {
      const allowedOnboardingRoutes = {
        chooseRoleScreen,
        onboardingPersonalScreen,
        onboardingVehicleScreen,
        onboardingDocumentsScreen,
        onboardingFaceVerificationScreen,
        onboardingReviewScreen,
        welcomeSuccessScreen,
        setPasswordScreen,
        universalLocationSearchScreen,
        universalLocationPickerScreen,
        documentDetailsScreen,
        helpSupportScreen,
      };

      if (allowedOnboardingRoutes.contains(currentPath)) {
        return null;
      }

      return onboardingPersonalScreen;
    }

    // 4. Mandatory Verification Gate (Wall) for Drivers & Vendors:
    // If user is not yet verified by Admin, lock to waitlistGateScreen
    if (!user.isVerified) {
      // A driver in PENDING draft state must remain able to navigate freely across Steps 1..5
      // (Basic Details, Identity Docs, Face Verification, Vehicle Details, Review) without
      // ever being bounced into the verification review gate prematurely.
      final bool isDriverPendingDraft =
          user.isDriver && user.verificationStatus == 'PENDING';
      // If user has already submitted profile/documents and is under review (not rejected), redirect away from onboarding
      if (!isDriverPendingDraft &&
          (user.isOnboarded || user.isUnderReview) &&
          !user.isRejected) {
        if (currentPath == onboardingPersonalScreen ||
            currentPath == onboardingVehicleScreen ||
            currentPath == onboardingDocumentsScreen ||
            currentPath == onboardingFaceVerificationScreen ||
            currentPath == onboardingReviewScreen ||
            currentPath == chooseRoleScreen) {
          return waitlistGateScreen;
        }
      }

      const allowedUnverifiedRoutes = {
        waitlistGateScreen,
        welcomeSuccessScreen,
        chooseRoleScreen,
        onboardingPersonalScreen,
        onboardingDocumentsScreen,
        onboardingFaceVerificationScreen,
        onboardingVehicleScreen,
        onboardingReviewScreen,
        kycUploadScreen,
        kycVerificationScreen,
        notificationsFeedScreen,
        profileScreen,
        personalInfoScreen,
        editPersonalInfoScreen,
        helpSupportScreen,
        userSupportCenterScreen,
        accountStatusScreen,
        userAccountStatusScreen,
        universalLocationSearchScreen,
        universalLocationPickerScreen,
        documentDetailsScreen,
      };

      if (allowedUnverifiedRoutes.contains(currentPath)) {
        return null;
      }

      return waitlistGateScreen;
    }

    // 5. Authenticated, Onboarded & Verified users:
    // If on root, splash, or an auth/onboarding screen, immediately route to their home dashboard
    const authAndOnboardingScreens = {
      initial,
      splashScreen,
      signInScreen,
      signUpScreen,
      loginOtpScreen,
      setPasswordScreen,
      chooseRoleScreen,
      onboardingPersonalScreen,
      onboardingVehicleScreen,
      onboardingDocumentsScreen,
      onboardingFaceVerificationScreen,
      onboardingReviewScreen,
      waitlistGateScreen,
    };
    if (authAndOnboardingScreens.contains(currentPath)) {
      return user.isDriver ? homeScreen : userHomeScreen;
    }

    // 6. Strict Role Separation:
    // Drivers cannot access /user/* routes
    if (user.isDriver && currentPath.startsWith('/user/')) {
      return homeScreen;
    }

    // Users / Corporate bookers cannot access driver dashboard & opportunities
    const driverOnlyRoutes = {
      homeScreen,
      profileScreen,
      tripsScreen,
      opportunitiesScreen,
      opportunityDetailsScreen,
      opportunityOfferScreen,
      walletScreen,
      earningsTransactionsScreen,
      earningsWithdrawScreen,
      earningsWithdrawalDetailsScreen,
    };
    if (user.isUser && driverOnlyRoutes.contains(currentPath)) {
      return userHomeScreen;
    }

    // Hide Wallet / Payments routes from Vendor (User) access while keeping Driver Earnings untouched
    if (user.isUser &&
        !FeatureFlags.isVendorWalletEnabled &&
        isVendorWalletPath(currentPath) &&
        currentPath != userPaymentsScreen) {
      return userHomeScreen;
    }

    // Fleet drivers must never view wallet, payouts, earnings, or referral reward screens
    if (user.isDriver && user.isFleetDriver && isDriverFinancePath(currentPath)) {
      return homeScreen;
    }

    return null;
  }
}

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

final GoRouter appRouter = GoRouter(
  navigatorKey: rootNavigatorKey,
  initialLocation: AppRoutes.initial,
  refreshListenable: AuthService.instance.authStateListenable,
  redirect: (BuildContext context, GoRouterState state) async {
    return AppRoutes.resolveRedirect(
      AuthService.instance.currentUser,
      state.matchedLocation,
    );
  },
  routes: [
    GoRoute(
      path: AppRoutes.initial,
      builder: (context, state) => const SplashScreen(),
    ),
    GoRoute(
      path: AppRoutes.splashScreen,
      builder: (context, state) => const SplashScreen(),
    ),
    GoRoute(
      path: AppRoutes.languageSelectionScreen,
      redirect: (context, state) => AppRoutes.signInScreen,
    ),
    GoRoute(
      path: AppRoutes.signInScreen,
      builder: (context, state) => const SignInScreen(),
    ),
    GoRoute(
      path: AppRoutes.loginOtpScreen,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return LoginOtpScreen(
          phone: extra['phone'],
          email: extra['email'],
          role: extra['role'] ?? 'DRIVER',
          isRegister: extra['isRegister'] ?? false,
        );
      },
    ),
    GoRoute(
      path: AppRoutes.signUpScreen,
      builder: (context, state) => const SignUpScreen(),
    ),
    GoRoute(
      path: AppRoutes.setPasswordScreen,
      builder: (context, state) => const SetPasswordScreen(),
    ),
    GoRoute(
      path: AppRoutes.forgotPasswordScreen,
      builder: (context, state) => const ForgotPasswordScreen(),
    ),
    GoRoute(
      path: AppRoutes.forgotPasswordOtpScreen,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return ForgotPasswordOtpScreen(
          phone: extra['phone'],
          email: extra['email'],
        );
      },
    ),
    GoRoute(
      path: AppRoutes.resetPasswordScreen,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return ResetPasswordScreen(
          phone: extra['phone'],
          email: extra['email'],
          otp: extra['otp'],
        );
      },
    ),
    GoRoute(
      path: AppRoutes.chooseRoleScreen,
      builder: (context, state) => const ChooseRoleScreen(),
    ),
    GoRoute(
      path: AppRoutes.onboardingPersonalScreen,
      builder: (context, state) => const OnboardingPersonalScreen(),
    ),
    GoRoute(
      path: AppRoutes.onboardingVehicleScreen,
      builder: (context, state) => const OnboardingVehicleScreen(),
    ),
    GoRoute(
      path: AppRoutes.onboardingDocumentsScreen,
      builder: (context, state) => const OnboardingDocumentsScreen(),
    ),
    GoRoute(
      path: AppRoutes.onboardingFaceVerificationScreen,
      builder: (context, state) => const OnboardingFaceVerificationScreen(),
    ),
    GoRoute(
      path: AppRoutes.onboardingReviewScreen,
      builder: (context, state) => const OnboardingReviewScreen(),
    ),
    GoRoute(
      path: AppRoutes.welcomeSuccessScreen,
      builder: (context, state) => const WelcomeSuccessScreen(),
    ),
    GoRoute(
      path: AppRoutes.kycUploadScreen,
      redirect: (_, __) => AppRoutes.onboardingPersonalScreen,
    ),
    GoRoute(
      path: AppRoutes.waitlistGateScreen,
      builder: (context, state) => const WaitlistGateScreen(),
    ),
    GoRoute(
      path: AppRoutes.notificationsFeedScreen,
      builder: (context, state) => const NotificationsFeedScreen(),
    ),

    // ── Profile & Settings Detail Routes ─────────────────────────────────────
    GoRoute(
      path: AppRoutes.personalInfoScreen,
      builder: (context, state) => const PersonalInformationScreen(),
    ),
    GoRoute(
      path: AppRoutes.editPersonalInfoScreen,
      builder: (context, state) => const EditPersonalInfoScreen(),
    ),
    GoRoute(
      path: AppRoutes.referralScreen,
      builder: (context, state) => const ReferralScreen(),
    ),
    GoRoute(
      path: AppRoutes.myVehicleScreen,
      builder: (context, state) => const MyVehicleScreen(),
    ),
    GoRoute(
      path: AppRoutes.addVehicleScreen,
      builder: (context, state) => const AddVehicleScreen(),
    ),
    GoRoute(
      path: AppRoutes.kycVerificationScreen,
      builder: (context, state) {
        final filter = (state.extra as String?) ?? state.uri.queryParameters['filter'];
        return KycVerificationScreen(initialFilter: filter);
      },
    ),
    GoRoute(
      path: AppRoutes.driverScoreScreen,
      builder: (context, state) => const DriverScoreScreen(),
    ),
    GoRoute(
      path: AppRoutes.documentDetailsScreen,
      redirect: (context, state) {
        final filter = (state.extra as String?) ?? state.uri.queryParameters['filter'];
        if (filter != null && filter.isNotEmpty) {
          return '${AppRoutes.kycVerificationScreen}?filter=$filter';
        }
        return AppRoutes.kycVerificationScreen;
      },
    ),
    GoRoute(
      path: AppRoutes.accountStatusScreen,
      redirect: (context, state) => AppRoutes.personalInfoScreen,
    ),
    GoRoute(
      path: '/profile/notifications',
      redirect: (context, state) => AppRoutes.notificationsFeedScreen,
    ),
    GoRoute(
      path: AppRoutes.helpSupportScreen,
      builder: (context, state) => const HelpSupportScreen(),
    ),
    GoRoute(
      path: AppRoutes.faqScreen,
      builder: (context, state) => const DriverFaqScreen(),
    ),
    GoRoute(
      path: AppRoutes.reportIssueScreen,
      builder: (context, state) {
        final tripId = state.uri.queryParameters['tripId'];
        return DriverReportIssueScreen(initialTripId: tripId);
      },
    ),
    GoRoute(
      path: '/profile/settings',
      redirect: (context, state) => AppRoutes.profileScreen,
    ),

    // ── 4 Earnings & Financial Routes ────────────────────────────────────────
    GoRoute(
      path: AppRoutes.earningsTransactionsScreen,
      builder: (context, state) => const EarningsTransactionsScreen(),
    ),
    GoRoute(
      path: AppRoutes.earningsWithdrawScreen,
      builder: (context, state) => const EarningsWithdrawScreen(),
    ),
    GoRoute(
      path: AppRoutes.earningsWithdrawalDetailsScreen,
      builder: (context, state) => EarningsWithdrawalDetailsScreen(initialWithdrawal: state.extra),
    ),

    // ── Trips & Operations Detail Routes ─────────────────────────────────────
    GoRoute(
      path: AppRoutes.corporateActiveRouteScreen,
      builder: (context, state) => const CorporateActiveRouteScreen(),
    ),
    GoRoute(
      path: AppRoutes.tripDetailsScreen,
      builder: (context, state) => TripDetailsScreen(initialTrip: state.extra),
    ),
    GoRoute(
      path: AppRoutes.tripChatScreen,
      builder: (context, state) => TripChatScreen(params: state.extra),
    ),

    // ── Opportunities & Trip Dispatch Detail Routes ─────────────────────────
    GoRoute(
      path: AppRoutes.opportunitiesScreen,
      redirect: (context, state) => AppRoutes.homeScreen,
    ),
    GoRoute(
      path: AppRoutes.opportunityDetailsScreen,
      builder: (context, state) => OpportunityDetailsScreen(offer: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.opportunityOfferScreen,
      builder: (context, state) => OpportunityOfferScreen(offer: state.extra as Map<String, dynamic>?),
    ),

    // ── User / Booker Operations Shell (Home, Requirements, Trips, Payments, Profile)
    StatefulShellRoute.indexedStack(
      builder: (context, state, navigationShell) => UserAppScaffold(navigationShell: navigationShell),
      branches: [
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.userHomeScreen,
              builder: (context, state) => const UserHomeScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.userRequirementsScreen,
              builder: (context, state) => const UserRequirementsListScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.userPaymentsScreen,
              builder: (context, state) => UserPaymentsScreen(
                openTopUpOnLoad: state.uri.queryParameters['topup'] == 'true',
              ),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.userProfileScreen,
              builder: (context, state) => const UserProfileScreen(),
            ),
          ],
        ),
      ],
    ),

    // ── Universal Location Selection & Search Routes ─────────────────────────
    GoRoute(
      path: AppRoutes.universalLocationPickerScreen,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return UniversalLocationPickerScreen(
          title: extra['title'] as String? ?? 'Select Location',
          initialAddress: extra['initialAddress'] as String?,
          initialLat: (extra['initialLat'] as num?)?.toDouble(),
          initialLng: (extra['initialLng'] as num?)?.toDouble(),
          startOnMap: extra['startOnMap'] as bool? ?? false,
        );
      },
    ),
    GoRoute(
      path: AppRoutes.universalLocationSearchScreen,
      builder: (context, state) {
        final extra = state.extra as Map<String, dynamic>? ?? {};
        return UniversalLocationPickerScreen(
          title: extra['title'] as String? ?? 'Search Location',
          initialAddress: extra['initialAddress'] as String?,
          initialLat: (extra['initialLat'] as num?)?.toDouble(),
          initialLng: (extra['initialLng'] as num?)?.toDouble(),
          startOnMap: extra['startOnMap'] as bool? ?? false,
        );
      },
    ),

    // ── User / Booker Sub Detail Routes ───────────────────────────────────────
    GoRoute(
      path: AppRoutes.userCreateRequirementScreen,
      builder: (context, state) => const UserCreateRequirementScreen(),
    ),
    GoRoute(
      path: AppRoutes.userCreateRequirementStep2Screen,
      builder: (context, state) => const UserCreateRequirementStep2Screen(),
    ),
    GoRoute(
      path: AppRoutes.userCreateRequirementStep3Screen,
      builder: (context, state) => const UserCreateRequirementStep3Screen(),
    ),
    GoRoute(
      path: AppRoutes.userCreateRequirementStep4Screen,
      builder: (context, state) => const UserCreateRequirementStep4Screen(),
    ),
    GoRoute(
      path: AppRoutes.userReviewRequirementScreen,
      builder: (context, state) => const UserReviewRequirementScreen(),
    ),
    GoRoute(
      path: AppRoutes.userRequirementPostedConfirmationScreen,
      builder: (context, state) => UserRequirementPostedConfirmationScreen(
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userDraftRequirementsScreen,
      builder: (context, state) => const UserDraftRequirementsScreen(),
    ),
    GoRoute(
      path: AppRoutes.userEditRequirementScreen,
      builder: (context, state) => UserEditRequirementScreen(requirementData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userBulkPostingScreen,
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: AppRoutes.userReviewBulkPostingScreen,
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: AppRoutes.userRequirementDetailsScreen,
      builder: (context, state) {
        String? reqId;
        Map<String, dynamic>? initialData;

        final rawExtra = state.extra;
        if (rawExtra is Map<String, dynamic>) {
          initialData = rawExtra;
          reqId = initialData['requirementId'] as String? ?? initialData['id'] as String?;
        } else if (rawExtra is Map) {
          initialData = Map<String, dynamic>.from(rawExtra);
          reqId = initialData['requirementId'] as String? ?? initialData['id'] as String?;
        } else if (rawExtra is String) {
          reqId = rawExtra;
        }

        reqId ??= state.uri.queryParameters['id'] ?? state.uri.queryParameters['requirementId'];
        return UserActiveTripScreen(
          requirementId: reqId,
          initialData: initialData,
          tripId: initialData?['tripId'] as String?,
        );
      },
    ),
    GoRoute(
      path: AppRoutes.userFulfillmentStatusScreen,
      builder: (context, state) => UserFulfillmentStatusScreen(requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userFulfillmentOverviewScreen,
      builder: (context, state) => UserFulfillmentOverviewScreen(requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userDriverMatchingScreen,
      builder: (context, state) => UserDriverMatchingScreen(requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusSearchingScreen,
      builder: (context, state) => UserRequirementStatusScreen(initialState: RequirementFulfillmentState.searching, requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusFulfilledScreen,
      builder: (context, state) => UserRequirementStatusScreen(initialState: RequirementFulfillmentState.fulfilled, requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusFailedScreen,
      builder: (context, state) => UserRequirementStatusScreen(initialState: RequirementFulfillmentState.failed, requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userDriverAssignmentsListScreen,
      builder: (context, state) => UserDriverAssignmentsListScreen(initialTrips: state.extra as List<dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userDriverDetailsScreen,
      builder: (context, state) => UserDriverDetailsScreen(trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userVehicleDetailsScreen,
      builder: (context, state) => UserVehicleDetailsScreen(vehicleData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userAssignmentTimelineScreen,
      builder: (context, state) => UserAssignmentTimelineScreen(requirement: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userCancelAssignmentScreen,
      builder: (context, state) => UserCancelAssignmentScreen(trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userActiveTripScreen,
      builder: (context, state) {
        String? id;
        Map<String, dynamic>? extraMap;
        final rawExtra = state.extra;
        if (rawExtra is Map<String, dynamic>) {
          extraMap = rawExtra;
          id = extraMap['id'] as String? ?? extraMap['tripId'] as String? ?? extraMap['requirementId'] as String?;
        } else if (rawExtra is Map) {
          extraMap = Map<String, dynamic>.from(rawExtra);
          id = extraMap['id'] as String? ?? extraMap['tripId'] as String? ?? extraMap['requirementId'] as String?;
        } else if (rawExtra is String) {
          id = rawExtra;
        }
        id ??= state.uri.queryParameters['id'] ?? state.uri.queryParameters['tripId'] ?? state.uri.queryParameters['requirementId'];

        return UserActiveTripScreen(
          trip: extraMap,
          tripId: extraMap?['tripId'] as String? ?? id,
          requirementId: extraMap?['requirementId'] as String? ?? id,
          initialData: extraMap,
        );
      },
    ),
    // Deep Link & Notification Aliases
    GoRoute(
      path: '/offers/:id',
      builder: (context, state) {
        final offerId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic> ? rawExtra : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        return OpportunityOfferScreen(
          offer: extraMap ?? {'id': offerId, 'offerId': offerId},
        );
      },
    ),
    GoRoute(
      path: '/offers',
      builder: (context, state) {
        final offerId = state.uri.queryParameters['id'] ?? state.uri.queryParameters['offerId'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic> ? rawExtra : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        return OpportunityOfferScreen(
          offer: extraMap ?? (offerId != null ? {'id': offerId, 'offerId': offerId} : null),
        );
      },
    ),
    GoRoute(
      path: '/trips/:id',
      builder: (context, state) {
        final tripId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic> ? rawExtra : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        final isDriver = AuthService.instance.currentUser?.isDriver ?? false;
        if (isDriver) {
          return TripDetailsScreen(
            initialTrip: extraMap ?? (tripId != null ? {'id': tripId, 'tripId': tripId} : null),
          );
        }
        return UserActiveTripScreen(
          trip: extraMap,
          tripId: tripId,
          initialData: extraMap,
        );
      },
    ),
    GoRoute(
      path: '/requirements/:id',
      builder: (context, state) {
        final reqId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic> ? rawExtra : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        return UserActiveTripScreen(
          requirementId: reqId,
          initialData: extraMap,
        );
      },
    ),
    GoRoute(
      path: '/trips',
      redirect: (context, state) => AuthService.instance.currentUser?.isDriver == false ? AppRoutes.userRequirementsScreen : AppRoutes.tripsScreen,
    ),
    GoRoute(
      path: AppRoutes.userTripsScreen,
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: '/requirements',
      redirect: (context, state) => AuthService.instance.currentUser?.isDriver == false ? AppRoutes.userRequirementsScreen : AppRoutes.opportunitiesScreen,
    ),
    GoRoute(
      path: '/wallet',
      redirect: (context, state) {
        final u = AuthService.instance.currentUser;
        if (u?.isDriver == false) {
          return FeatureFlags.isVendorWalletEnabled ? AppRoutes.userPaymentsScreen : AppRoutes.userHomeScreen;
        }
        if (u?.isFleetDriver == true) return AppRoutes.homeScreen;
        return AppRoutes.walletScreen;
      },
    ),
    GoRoute(
      path: '/verifications',
      redirect: (context, state) => AuthService.instance.currentUser?.isDriver == false ? AppRoutes.userAccountStatusScreen : AppRoutes.kycVerificationScreen,
    ),
    GoRoute(
      path: '/coupons',
      redirect: (context, state) {
        final u = AuthService.instance.currentUser;
        if (u?.isDriver == false) {
          return FeatureFlags.isVendorWalletEnabled ? AppRoutes.userPaymentsScreen : AppRoutes.userHomeScreen;
        }
        if (u?.isFleetDriver == true) return AppRoutes.homeScreen;
        return AppRoutes.walletScreen;
      },
    ),
    GoRoute(
      path: '/support',
      redirect: (context, state) => AuthService.instance.currentUser?.isDriver == false ? AppRoutes.userSupportCenterScreen : AppRoutes.helpSupportScreen,
    ),
    GoRoute(
      path: '/trips/:id/chat',
      builder: (context, state) {
        final tripId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic> ? Map<String, dynamic>.from(rawExtra) : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : <String, dynamic>{});
        extraMap['tripId'] = tripId;
        return TripChatScreen(params: extraMap);
      },
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsUpcomingScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.upcoming, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsAssignedScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.assigned, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsEnRouteScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.enRoute, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsArrivedScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.arrived, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsStartedScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.started, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsInProgressScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.inProgress, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsCompletedScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.completed, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsCancelledScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.cancelled, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPassengerNoShowScreen,
      builder: (context, state) => UserTripDetailsScreen(initialStatus: TripStatusState.noShow, trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripTimelineActivityScreen,
      builder: (context, state) => UserTripTimelineActivityScreen(trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userTripHistoryScreen,
      builder: (context, state) => const UserTripHistoryScreen(),
    ),
    GoRoute(
      path: AppRoutes.userHistoricalTripDetailsScreen,
      builder: (context, state) => UserHistoricalTripDetailsScreen(trip: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPaymentHistoryScreen,
      builder: (context, state) => const UserPaymentHistoryScreen(),
    ),
    GoRoute(
      path: AppRoutes.userPaymentDetailsScreen,
      builder: (context, state) => UserPaymentDetailsScreen(transaction: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPaymentPendingScreen,
      builder: (context, state) => UserPaymentStatusScreen(initialState: PaymentResultState.pending, paymentData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPaymentProcessingScreen,
      builder: (context, state) => UserPaymentStatusScreen(initialState: PaymentResultState.processing, paymentData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPaymentSuccessfulScreen,
      builder: (context, state) => UserPaymentStatusScreen(initialState: PaymentResultState.successful, paymentData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userPaymentFailedScreen,
      builder: (context, state) => UserPaymentStatusScreen(initialState: PaymentResultState.failed, paymentData: state.extra as Map<String, dynamic>?),
    ),
    GoRoute(
      path: AppRoutes.userProfileExtendedScreen,
      builder: (context, state) => const UserProfileExtendedScreen(),
    ),
    GoRoute(
      path: AppRoutes.userOrganizationInformationScreen,
      builder: (context, state) => const UserOrganizationInformationScreen(),
    ),
    GoRoute(
      path: AppRoutes.userIdentityDocumentsScreen,
      builder: (context, state) => UserIdentityDocumentsScreen(
        initialProfile: state.extra is Map<String, dynamic>
            ? state.extra as Map<String, dynamic>
            : state.extra is Map
                ? Map<String, dynamic>.from(state.extra as Map)
                : null,
      ),
    ),
    GoRoute(
      path: AppRoutes.userCompanyInformationScreen,
      builder: (context, state) => const UserOrganizationInformationScreen(),
    ),
    GoRoute(
      path: AppRoutes.userContactInformationScreen,
      builder: (context, state) => const UserOrganizationInformationScreen(),
    ),
    GoRoute(
      path: AppRoutes.userAccountStatusScreen,
      redirect: (context, state) => AppRoutes.userProfileScreen,
    ),
    GoRoute(
      path: AppRoutes.userNotificationSettingsScreen,
      builder: (context, state) => const UserNotificationSettingsScreen(),
    ),
    GoRoute(
      path: AppRoutes.userSupportCenterScreen,
      builder: (context, state) => const UserSupportCenterScreen(),
    ),
    GoRoute(
      path: AppRoutes.userHelpFaqScreen,
      builder: (context, state) => const UserHelpFaqScreen(),
    ),
    GoRoute(
      path: AppRoutes.userRaiseIssueScreen,
      builder: (context, state) => const UserRaiseIssueScreen(),
    ),
    GoRoute(
      path: '/support/tickets/:ticketId',
      builder: (context, state) {
        final ticketId = state.pathParameters['ticketId'] ?? '';
        final rawExtra = state.extra;
        final map = rawExtra is Map<String, dynamic>
            ? <String, dynamic>{'id': ticketId, 'ticketId': ticketId, ...rawExtra}
            : rawExtra is Map
                ? <String, dynamic>{'id': ticketId, 'ticketId': ticketId, ...Map<String, dynamic>.from(rawExtra)}
                : <String, dynamic>{'id': ticketId, 'ticketId': ticketId};
        return UserTicketDetailsScreen(
          initialState: TicketStatusState.open,
          ticketData: map,
        );
      },
    ),
    GoRoute(
      path: AppRoutes.userTicketDetailsOpenScreen,
      builder: (context, state) => UserTicketDetailsScreen(
        initialState: TicketStatusState.open,
        ticketData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTicketDetailsInProgressScreen,
      builder: (context, state) => UserTicketDetailsScreen(
        initialState: TicketStatusState.inProgress,
        ticketData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTicketDetailsResolvedScreen,
      builder: (context, state) => UserTicketDetailsScreen(
        initialState: TicketStatusState.resolved,
        ticketData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userAppSettingsScreen,
      builder: (context, state) => const UserAppSettingsScreen(),
    ),

    // ── 10 Global States Gallery Route ───────────────────────────────────────
    GoRoute(
      path: AppRoutes.globalStateGalleryScreen,
      builder: (context, state) => const GlobalStateGalleryScreen(),
    ),

    GoRoute(
      path: AppRoutes.tripsScreen,
      builder: (context, state) => const TripsScreen(),
    ),
    GoRoute(
      path: AppRoutes.fleetIncentivesScreen,
      redirect: (context, state) {
        final user = AuthService.instance.currentUser;
        if (user == null || !user.isFleetDriver) {
          return AppRoutes.homeScreen;
        }
        return null;
      },
      builder: (context, state) => const FleetIncentivesScreen(),
    ),
    GoRoute(
      path: AppRoutes.walletScreen,
      builder: (context, state) => const EarningsScreen(),
    ),

    GoRoute(
      path: AppRoutes.homeScreen,
      builder: (context, state) => const AppScaffold(child: HomeScreen()),
    ),
    GoRoute(
      path: AppRoutes.profileScreen,
      builder: (context, state) => const AppScaffold(child: ProfileScreen()),
    ),
  ],
);
