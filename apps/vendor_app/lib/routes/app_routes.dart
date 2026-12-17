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
import '../presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import '../presentation/15_welcome_success_screen/welcome_success_screen.dart';
import '../presentation/notifications_screen/notifications_feed_screen.dart';
import '../presentation/trips_screen/trip_chat_screen.dart';
import '../presentation/waitlist_gate_screen/waitlist_gate_screen.dart';
import '../presentation/location_picker/universal_location_picker_screen.dart';
import '../core/config/feature_flags.dart';
import '../services/auth_service.dart';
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
import '../user/profile/user_notification_settings_screen.dart';
import '../user/profile/user_app_settings_screen.dart';
import '../user/support/user_support_center_screen.dart';
import '../user/support/user_help_faq_screen.dart';
import '../user/support/user_raise_issue_screen.dart';
import '../user/support/user_ticket_details_screen.dart';

class AppRoutes {
  static Map<String, dynamic>? pendingNotificationData;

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
  static const String onboardingPersonalScreen = '/onboarding-personal';
  static const String welcomeSuccessScreen = '/welcome-success';
  static const String waitlistGateScreen = '/waitlist-gate-screen';

  // Notifications Feed Route
  static const String notificationsFeedScreen = '/notifications';

  // Trip Chat
  static const String tripChatScreen = '/trips/chat';

  // Universal Location Search & Picker Screen
  static const String universalLocationPickerScreen = '/universal-location-picker';
  static const String universalLocationSearchScreen = '/universal-location-search';

  // ── Vendor / Booker Screen Routes ─────────────────────────────────────────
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

  // Aliases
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

  static bool isVendorWalletPath(String path) =>
      path == userPaymentsScreen || path.startsWith('$userPaymentsScreen/');

  /// Centralized Deep Link & Notification Route Resolver for Vendor App
  static void handleNotificationNavigation(
      BuildContext context, Map<String, dynamic> data) {
    try {
      final rawTargetRoute = data['actionUrl']?.toString().trim() ??
          data['route']?.toString().trim() ??
          data['targetRoute']?.toString().trim() ??
          data['url']?.toString().trim() ??
          data['path']?.toString().trim();
      final type = data['type']?.toString().toUpperCase();
      final tripId = data['tripId']?.toString() ??
          (type != null && type.startsWith('TRIP') && !type.contains('OFFER')
              ? data['id']?.toString()
              : null);
      final requirementId = data['requirementId']?.toString();

      if (rawTargetRoute != null &&
          (rawTargetRoute.startsWith('http://') ||
              rawTargetRoute.startsWith('https://'))) {
        final uri = Uri.tryParse(rawTargetRoute);
        if (uri != null) {
          unawaited(
            launchUrl(uri, mode: LaunchMode.externalApplication)
                .catchError((_) => false),
          );
          return;
        }
      }

      if (type == 'TRIP_CHAT_MESSAGE' ||
          (rawTargetRoute != null && rawTargetRoute.contains('/chat'))) {
        final routeSegments = rawTargetRoute?.split('/') ?? const <String>[];
        final routeTripId =
            routeSegments.length >= 3 && routeSegments[2] != 'chat'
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

      if (tripId != null ||
          (rawTargetRoute != null &&
              rawTargetRoute.startsWith('/trips/') &&
              rawTargetRoute != '/trips')) {
        String? resolvedTripId = tripId;
        if (resolvedTripId == null &&
            rawTargetRoute != null &&
            rawTargetRoute.startsWith('/trips/')) {
          final segments =
              rawTargetRoute.replaceFirst('/trips/', '').split('?').first;
          if (segments != 'details' && segments != 'chat') {
            resolvedTripId = segments;
          }
        }
        final Map<String, dynamic> tripExtra = Map<String, dynamic>.from(data);
        if (resolvedTripId != null && resolvedTripId.isNotEmpty) {
          tripExtra['tripId'] = resolvedTripId;
          tripExtra['id'] = resolvedTripId;
          context.push('/trips/$resolvedTripId', extra: tripExtra);
        } else {
          context.go(AppRoutes.userRequirementsScreen);
        }
        return;
      }

      if ((type != null && type.startsWith('TRIP_')) ||
          rawTargetRoute == '/trips' ||
          rawTargetRoute == AppRoutes.userTripsScreen) {
        context.go(AppRoutes.userRequirementsScreen);
        return;
      }

      if (requirementId != null ||
          (rawTargetRoute != null &&
              rawTargetRoute.startsWith('/requirements/') &&
              rawTargetRoute != '/requirements')) {
        String? resolvedReqId = requirementId;
        if (resolvedReqId == null &&
            rawTargetRoute != null &&
            rawTargetRoute.startsWith('/requirements/')) {
          resolvedReqId =
              rawTargetRoute.replaceFirst('/requirements/', '').split('?').first;
        }
        final Map<String, dynamic> reqExtra = Map<String, dynamic>.from(data);
        if (resolvedReqId != null && resolvedReqId.isNotEmpty) {
          reqExtra['requirementId'] = resolvedReqId;
          reqExtra['id'] = resolvedReqId;
          context.push('/requirements/$resolvedReqId', extra: reqExtra);
        } else {
          context.push(AppRoutes.userRequirementsScreen, extra: reqExtra);
        }
        return;
      }

      if (rawTargetRoute == '/requirements' ||
          rawTargetRoute == AppRoutes.userRequirementsScreen ||
          type == 'BID_UPDATE' ||
          type == 'NEW_BID') {
        context.push(AppRoutes.userRequirementsScreen);
        return;
      }

      if (rawTargetRoute == '/wallet' ||
          rawTargetRoute == '/payments' ||
          rawTargetRoute == AppRoutes.userPaymentsScreen ||
          type == 'WALLET_CREDIT' ||
          type == 'WALLET_UPDATE' ||
          type == 'PAYMENT_RECEIVED') {
        if (FeatureFlags.isVendorWalletEnabled) {
          context.push(AppRoutes.userPaymentsScreen);
        } else {
          context.go(AppRoutes.userHomeScreen);
        }
        return;
      }

      if (rawTargetRoute == '/verifications' ||
          rawTargetRoute == '/kyc' ||
          rawTargetRoute == AppRoutes.userAccountStatusScreen ||
          type == 'KYC_UPDATE' ||
          type == 'KYC_APPROVED' ||
          type == 'KYC_REJECTED') {
        context.push(AppRoutes.userAccountStatusScreen);
        return;
      }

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
        context.push(AppRoutes.userSupportCenterScreen);
        return;
      }

      if (rawTargetRoute == '/coupons' || type == 'MARKETING_PROMO') {
        if (FeatureFlags.isVendorWalletEnabled) {
          context.push(AppRoutes.userPaymentsScreen);
        } else {
          context.go(AppRoutes.userHomeScreen);
        }
        return;
      }

      if (rawTargetRoute == '/notifications' ||
          rawTargetRoute == AppRoutes.notificationsFeedScreen) {
        context.push(AppRoutes.notificationsFeedScreen);
        return;
      }

      if (rawTargetRoute != null &&
          rawTargetRoute.isNotEmpty &&
          rawTargetRoute.startsWith('/')) {
        try {
          context.push(rawTargetRoute, extra: data);
          return;
        } catch (_) {}
      }

      context.push(AppRoutes.notificationsFeedScreen);
    } catch (_) {
      try {
        context.push(AppRoutes.notificationsFeedScreen);
      } catch (_) {}
    }
  }

  /// Resolves global authentication, verification, and Vendor-only route guards.
  static String? resolveRedirect(UserModel? user, String currentPath) {
    final isLoggedIn = user != null;

    if (currentPath.startsWith('/vendor/')) {
      final rewritten = currentPath.replaceFirst('/vendor/', '/user/');
      if (user != null &&
          user.isVerified &&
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

    if (!isLoggedIn) {
      if (currentPath == initial || currentPath == splashScreen) {
        return null;
      }
      if (publicAuthRoutes.contains(currentPath)) {
        return null;
      }
      return splashScreen;
    }

    // Drivers cannot use the dedicated Vendor app
    if (user.isDriver) {
      return signInScreen;
    }

    if (!user.hasPassword) {
      if (currentPath == setPasswordScreen) {
        return null;
      }
      return setPasswordScreen;
    }

    if (!user.isOnboarded &&
        !user.isUnderReview &&
        !user.isVerified &&
        !user.isRejected) {
      const allowedOnboardingRoutes = {
        onboardingPersonalScreen,
        welcomeSuccessScreen,
        setPasswordScreen,
        universalLocationSearchScreen,
        universalLocationPickerScreen,
        userSupportCenterScreen,
      };
      if (allowedOnboardingRoutes.contains(currentPath)) {
        return null;
      }
      return onboardingPersonalScreen;
    }

    if (!user.isVerified) {
      if ((user.isOnboarded || user.isUnderReview) && !user.isRejected) {
        if (currentPath == onboardingPersonalScreen) {
          return waitlistGateScreen;
        }
      }
      const allowedUnverifiedRoutes = {
        waitlistGateScreen,
        welcomeSuccessScreen,
        onboardingPersonalScreen,
        notificationsFeedScreen,
        userSupportCenterScreen,
        userHelpFaqScreen,
        userRaiseIssueScreen,
        userAccountStatusScreen,
        universalLocationSearchScreen,
        universalLocationPickerScreen,
      };
      if (allowedUnverifiedRoutes.contains(currentPath)) {
        return null;
      }
      return waitlistGateScreen;
    }

    const authAndOnboardingScreens = {
      initial,
      splashScreen,
      signInScreen,
      signUpScreen,
      loginOtpScreen,
      setPasswordScreen,
      onboardingPersonalScreen,
      waitlistGateScreen,
    };
    if (authAndOnboardingScreens.contains(currentPath)) {
      return userHomeScreen;
    }

    if (!FeatureFlags.isVendorWalletEnabled &&
        isVendorWalletPath(currentPath) &&
        currentPath != userPaymentsScreen) {
      return userHomeScreen;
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
          role: extra['role'] ?? 'VENDOR',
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
      path: AppRoutes.onboardingPersonalScreen,
      builder: (context, state) => const OnboardingPersonalScreen(),
    ),
    GoRoute(
      path: AppRoutes.welcomeSuccessScreen,
      builder: (context, state) => const WelcomeSuccessScreen(),
    ),
    GoRoute(
      path: AppRoutes.waitlistGateScreen,
      builder: (context, state) => const WaitlistGateScreen(),
    ),
    GoRoute(
      path: AppRoutes.notificationsFeedScreen,
      builder: (context, state) => const NotificationsFeedScreen(),
    ),
    GoRoute(
      path: AppRoutes.tripChatScreen,
      builder: (context, state) => TripChatScreen(params: state.extra),
    ),

    // ── Vendor Operations Shell (Home, Requirements, Payments, Profile) ──────
    StatefulShellRoute.indexedStack(
      builder: (context, state, navigationShell) =>
          UserAppScaffold(navigationShell: navigationShell),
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

    // ── Vendor Sub Detail Routes ─────────────────────────────────────────────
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
      builder: (context, state) => UserEditRequirementScreen(
        requirementData: state.extra as Map<String, dynamic>?,
      ),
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
          reqId = initialData['requirementId'] as String? ??
              initialData['id'] as String?;
        } else if (rawExtra is Map) {
          initialData = Map<String, dynamic>.from(rawExtra);
          reqId = initialData['requirementId'] as String? ??
              initialData['id'] as String?;
        } else if (rawExtra is String) {
          reqId = rawExtra;
        }
        reqId ??= state.uri.queryParameters['id'] ??
            state.uri.queryParameters['requirementId'];
        return UserActiveTripScreen(
          requirementId: reqId,
          initialData: initialData,
          tripId: initialData?['tripId'] as String?,
        );
      },
    ),
    GoRoute(
      path: AppRoutes.userFulfillmentStatusScreen,
      builder: (context, state) => UserFulfillmentStatusScreen(
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userFulfillmentOverviewScreen,
      builder: (context, state) => UserFulfillmentOverviewScreen(
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userDriverMatchingScreen,
      builder: (context, state) => UserDriverMatchingScreen(
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusSearchingScreen,
      builder: (context, state) => UserRequirementStatusScreen(
        initialState: RequirementFulfillmentState.searching,
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusFulfilledScreen,
      builder: (context, state) => UserRequirementStatusScreen(
        initialState: RequirementFulfillmentState.fulfilled,
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userRequirementStatusFailedScreen,
      builder: (context, state) => UserRequirementStatusScreen(
        initialState: RequirementFulfillmentState.failed,
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userDriverAssignmentsListScreen,
      builder: (context, state) => UserDriverAssignmentsListScreen(
        initialTrips: state.extra as List<dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userDriverDetailsScreen,
      builder: (context, state) => UserDriverDetailsScreen(
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userVehicleDetailsScreen,
      builder: (context, state) => UserVehicleDetailsScreen(
        vehicleData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userAssignmentTimelineScreen,
      builder: (context, state) => UserAssignmentTimelineScreen(
        requirement: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userCancelAssignmentScreen,
      builder: (context, state) => UserCancelAssignmentScreen(
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userActiveTripScreen,
      builder: (context, state) {
        String? id;
        Map<String, dynamic>? extraMap;
        final rawExtra = state.extra;
        if (rawExtra is Map<String, dynamic>) {
          extraMap = rawExtra;
          id = extraMap['id'] as String? ??
              extraMap['tripId'] as String? ??
              extraMap['requirementId'] as String?;
        } else if (rawExtra is Map) {
          extraMap = Map<String, dynamic>.from(rawExtra);
          id = extraMap['id'] as String? ??
              extraMap['tripId'] as String? ??
              extraMap['requirementId'] as String?;
        } else if (rawExtra is String) {
          id = rawExtra;
        }
        id ??= state.uri.queryParameters['id'] ??
            state.uri.queryParameters['tripId'] ??
            state.uri.queryParameters['requirementId'];

        return UserActiveTripScreen(
          trip: extraMap,
          tripId: extraMap?['tripId'] as String? ?? id,
          requirementId: extraMap?['requirementId'] as String? ?? id,
          initialData: extraMap,
        );
      },
    ),
    GoRoute(
      path: '/trips/:id',
      builder: (context, state) {
        final tripId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic>
            ? rawExtra
            : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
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
        final extraMap = rawExtra is Map<String, dynamic>
            ? rawExtra
            : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        return UserActiveTripScreen(
          requirementId: reqId,
          initialData: extraMap,
        );
      },
    ),
    GoRoute(
      path: '/trips',
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: AppRoutes.userTripsScreen,
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: '/requirements',
      redirect: (context, state) => AppRoutes.userRequirementsScreen,
    ),
    GoRoute(
      path: '/wallet',
      redirect: (context, state) => FeatureFlags.isVendorWalletEnabled
          ? AppRoutes.userPaymentsScreen
          : AppRoutes.userHomeScreen,
    ),
    GoRoute(
      path: '/verifications',
      redirect: (context, state) => AppRoutes.userAccountStatusScreen,
    ),
    GoRoute(
      path: '/coupons',
      redirect: (context, state) => FeatureFlags.isVendorWalletEnabled
          ? AppRoutes.userPaymentsScreen
          : AppRoutes.userHomeScreen,
    ),
    GoRoute(
      path: '/support',
      redirect: (context, state) => AppRoutes.userSupportCenterScreen,
    ),
    GoRoute(
      path: '/trips/:id/chat',
      builder: (context, state) {
        final tripId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic>
            ? Map<String, dynamic>.from(rawExtra)
            : (rawExtra is Map
                ? Map<String, dynamic>.from(rawExtra)
                : <String, dynamic>{});
        extraMap['tripId'] = tripId;
        return TripChatScreen(params: extraMap);
      },
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsUpcomingScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.upcoming,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsAssignedScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.assigned,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsEnRouteScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.enRoute,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsArrivedScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.arrived,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsStartedScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.started,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsInProgressScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.inProgress,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsCompletedScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.completed,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripDetailsCancelledScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.cancelled,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPassengerNoShowScreen,
      builder: (context, state) => UserTripDetailsScreen(
        initialStatus: TripStatusState.noShow,
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripTimelineActivityScreen,
      builder: (context, state) => UserTripTimelineActivityScreen(
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userTripHistoryScreen,
      builder: (context, state) => const UserTripHistoryScreen(),
    ),
    GoRoute(
      path: AppRoutes.userHistoricalTripDetailsScreen,
      builder: (context, state) => UserHistoricalTripDetailsScreen(
        trip: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPaymentHistoryScreen,
      builder: (context, state) => const UserPaymentHistoryScreen(),
    ),
    GoRoute(
      path: AppRoutes.userPaymentDetailsScreen,
      builder: (context, state) => UserPaymentDetailsScreen(
        transaction: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPaymentPendingScreen,
      builder: (context, state) => UserPaymentStatusScreen(
        initialState: PaymentResultState.pending,
        paymentData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPaymentProcessingScreen,
      builder: (context, state) => UserPaymentStatusScreen(
        initialState: PaymentResultState.processing,
        paymentData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPaymentSuccessfulScreen,
      builder: (context, state) => UserPaymentStatusScreen(
        initialState: PaymentResultState.successful,
        paymentData: state.extra as Map<String, dynamic>?,
      ),
    ),
    GoRoute(
      path: AppRoutes.userPaymentFailedScreen,
      builder: (context, state) => UserPaymentStatusScreen(
        initialState: PaymentResultState.failed,
        paymentData: state.extra as Map<String, dynamic>?,
      ),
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
            ? <String, dynamic>{
                'id': ticketId,
                'ticketId': ticketId,
                ...rawExtra
              }
            : rawExtra is Map
                ? <String, dynamic>{
                    'id': ticketId,
                    'ticketId': ticketId,
                    ...Map<String, dynamic>.from(rawExtra)
                  }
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
  ],
);
