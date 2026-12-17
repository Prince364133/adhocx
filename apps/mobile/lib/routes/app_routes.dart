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
import '../services/auth_service.dart';
import '../services/global_dispatch_overlay_service.dart';
import '../widgets/app_scaffold.dart';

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

  // Earnings & Financial Screens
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

  /// Centralized Deep Link & Notification Route Resolver for Driver App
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
      final tripId = data['tripId']?.toString() ??
          (type != null && type.startsWith('TRIP') && !type.contains('OFFER')
              ? data['id']?.toString()
              : null);
      final requirementId = data['requirementId']?.toString();

      // 1. External Web URLs
      if (rawTargetRoute != null &&
          (rawTargetRoute.startsWith('http://') || rawTargetRoute.startsWith('https://'))) {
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
        context.push(AppRoutes.corporateActiveRouteScreen);
        return;
      }

      // 2. Trip Chat Message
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

      // 3. Trip Offers / Dispatch Opportunities
      if (type == 'TRIP_OFFER' ||
          type == 'NEW_OFFER' ||
          type == 'NEW_BIDDING_OPPORTUNITY' ||
          (rawTargetRoute != null &&
              (rawTargetRoute.startsWith('/offers/') ||
                  rawTargetRoute == '/offers' ||
                  rawTargetRoute == AppRoutes.opportunityOfferScreen))) {
        String? resolvedOfferId = offerId;
        if (resolvedOfferId == null &&
            rawTargetRoute != null &&
            rawTargetRoute.startsWith('/offers/')) {
          resolvedOfferId =
              rawTargetRoute.replaceFirst('/offers/', '').split('?').first;
        }
        final Map<String, dynamic> offerExtra = Map<String, dynamic>.from(data);
        if (resolvedOfferId != null && resolvedOfferId.isNotEmpty) {
          offerExtra['id'] = resolvedOfferId;
          offerExtra['offerId'] = resolvedOfferId;
        }
        unawaited(
            GlobalDispatchOverlayService.instance.showIncomingOffer(offerExtra));
        return;
      }

      // 4. Specific Trip Details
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
          context.push(AppRoutes.tripDetailsScreen, extra: tripExtra);
        } else {
          context.go(AppRoutes.homeScreen);
        }
        return;
      }

      // 5. General Trips screen
      if (type != null && type.startsWith('TRIP_')) {
        context.go(AppRoutes.homeScreen);
        return;
      }

      if (rawTargetRoute == '/trips' || rawTargetRoute == AppRoutes.tripsScreen) {
        context.push(AppRoutes.tripsScreen);
        return;
      }

      // 6. Specific Requirement Offer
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
          context.push(AppRoutes.opportunityOfferScreen, extra: reqExtra);
        } else {
          context.push(AppRoutes.opportunitiesScreen, extra: reqExtra);
        }
        return;
      }

      // 7. General Opportunities Board
      if (rawTargetRoute == '/requirements' ||
          rawTargetRoute == '/opportunities' ||
          rawTargetRoute == AppRoutes.opportunitiesScreen ||
          type == 'BID_UPDATE' ||
          type == 'NEW_BID') {
        context.push(AppRoutes.opportunitiesScreen);
        return;
      }

      // 8. Driver Wallet
      if (rawTargetRoute == '/wallet' ||
          rawTargetRoute == '/earnings' ||
          rawTargetRoute == AppRoutes.walletScreen ||
          type == 'WALLET_CREDIT' ||
          type == 'WALLET_UPDATE' ||
          type == 'PAYMENT_RECEIVED') {
        if (AuthService.instance.currentUser?.isFleetDriver == true) {
          context.go(AppRoutes.homeScreen);
          return;
        }
        context.push(AppRoutes.walletScreen);
        return;
      }

      // 9. Verification & KYC
      if (rawTargetRoute == '/verifications' ||
          rawTargetRoute == '/kyc' ||
          rawTargetRoute == AppRoutes.kycVerificationScreen ||
          type == 'KYC_UPDATE' ||
          type == 'KYC_APPROVED' ||
          type == 'KYC_REJECTED') {
        context.push(AppRoutes.kycVerificationScreen);
        return;
      }

      // 10. Help & Support
      if (rawTargetRoute == '/support' ||
          rawTargetRoute == '/help' ||
          rawTargetRoute == AppRoutes.helpSupportScreen ||
          type == 'SUPPORT_TICKET' ||
          type == 'TICKET_STATUS_UPDATED' ||
          type == 'DISPUTE_UPDATE') {
        context.push(AppRoutes.helpSupportScreen);
        return;
      }

      // 11. Promos & Coupons
      if (rawTargetRoute == '/coupons' || type == 'MARKETING_PROMO') {
        if (AuthService.instance.currentUser?.isFleetDriver ?? false) {
          context.go(AppRoutes.homeScreen);
        } else {
          context.push(AppRoutes.walletScreen);
        }
        return;
      }

      // 11b. Fleet Incentives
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

      // 12. Notifications Feed
      if (rawTargetRoute == '/notifications' ||
          rawTargetRoute == AppRoutes.notificationsFeedScreen) {
        context.push(AppRoutes.notificationsFeedScreen);
        return;
      }

      // 13. Explicit Custom Route fallback
      if (rawTargetRoute != null &&
          rawTargetRoute.isNotEmpty &&
          rawTargetRoute.startsWith('/')) {
        try {
          context.push(rawTargetRoute, extra: data);
          return;
        } catch (routeErr) {
          debugPrint('⚠️ [CUSTOM ROUTE NOT FOUND] $rawTargetRoute : $routeErr');
        }
      }

      // 14. Default Fallback
      context.push(AppRoutes.notificationsFeedScreen);
    } catch (e) {
      debugPrint('⚠️ [ROUTE RESOLVER ERROR] Failed to navigate notification: $e');
      try {
        context.push(AppRoutes.notificationsFeedScreen);
      } catch (_) {}
    }
  }

  /// Resolves global authentication, verification, and Driver-only route guards.
  static String? resolveRedirect(UserModel? user, String currentPath) {
    final isLoggedIn = user != null;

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

    // Strict Driver-App Separation: Vendors / Bookers must use the dedicated Vendor App
    if (!user.isDriver) {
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

    if (!user.isVerified) {
      final bool isDriverPendingDraft =
          user.isDriver && user.verificationStatus == 'PENDING';
      if (!isDriverPendingDraft &&
          (user.isOnboarded || user.isUnderReview) &&
          !user.isRejected) {
        if (currentPath == onboardingPersonalScreen ||
            currentPath == onboardingVehicleScreen ||
            currentPath == onboardingDocumentsScreen ||
            currentPath == onboardingFaceVerificationScreen ||
            currentPath == onboardingReviewScreen) {
          return waitlistGateScreen;
        }
      }

      const allowedUnverifiedRoutes = {
        waitlistGateScreen,
        welcomeSuccessScreen,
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
        accountStatusScreen,
        universalLocationSearchScreen,
        universalLocationPickerScreen,
        documentDetailsScreen,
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
      onboardingVehicleScreen,
      onboardingDocumentsScreen,
      onboardingFaceVerificationScreen,
      onboardingReviewScreen,
      waitlistGateScreen,
    };
    if (authAndOnboardingScreens.contains(currentPath)) {
      return homeScreen;
    }

    if (currentPath.startsWith('/user/') || currentPath.startsWith('/vendor/')) {
      return homeScreen;
    }

    // Fleet drivers must never view wallet, payouts, earnings, or referral reward screens
    if (user.isFleetDriver && isDriverFinancePath(currentPath)) {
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
      path: '/choose-role',
      redirect: (context, state) => AppRoutes.onboardingPersonalScreen,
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

    // ── Earnings & Financial Routes ──────────────────────────────────────────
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

    // Deep Link & Notification Aliases
    GoRoute(
      path: '/offers/:id',
      builder: (context, state) {
        final offerId = state.pathParameters['id'];
        final rawExtra = state.extra;
        final extraMap = rawExtra is Map<String, dynamic>
            ? rawExtra
            : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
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
        final extraMap = rawExtra is Map<String, dynamic>
            ? rawExtra
            : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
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
        final extraMap = rawExtra is Map<String, dynamic>
            ? rawExtra
            : (rawExtra is Map ? Map<String, dynamic>.from(rawExtra) : null);
        return TripDetailsScreen(
          initialTrip: extraMap ?? (tripId != null ? {'id': tripId, 'tripId': tripId} : null),
        );
      },
    ),
    GoRoute(
      path: '/trips',
      redirect: (context, state) => AppRoutes.tripsScreen,
    ),
    GoRoute(
      path: '/requirements',
      redirect: (context, state) => AppRoutes.opportunitiesScreen,
    ),
    GoRoute(
      path: '/wallet',
      redirect: (context, state) {
        final u = AuthService.instance.currentUser;
        if (u?.isFleetDriver == true) return AppRoutes.homeScreen;
        return AppRoutes.walletScreen;
      },
    ),
    GoRoute(
      path: '/verifications',
      redirect: (context, state) => AppRoutes.kycVerificationScreen,
    ),
    GoRoute(
      path: '/coupons',
      redirect: (context, state) {
        final u = AuthService.instance.currentUser;
        if (u?.isFleetDriver == true) return AppRoutes.homeScreen;
        return AppRoutes.walletScreen;
      },
    ),
    GoRoute(
      path: '/support',
      redirect: (context, state) => AppRoutes.helpSupportScreen,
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
