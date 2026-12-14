# AdhocX Employee Mobile App

**Corporate Employee Transportation & Daily Commuter Mobility Application**  
**Package:** `adhocx_employee`  
**Location:** `apps/employee_app`  
**Brand Architecture:** Primary Blue `#5728B2`, Secondary Orange `#FF5F09`, Warm Amber `#EE9811`, Dark Navy `#010D2D`

---

## 1. Batch 01 — Authentication & Onboarding

Batch 01 delivers the complete user entry, authentication, corporate eligibility verification, permissions, and initial walkthrough flow for enterprise employee commuters across Hyderabad and India.

### Implemented Authentication & Onboarding Screens

| # | Screen Name | Route Path | Description |
|---|---|---|---|
| **01** | `SplashScreen` | `/` | Dark navy background (`#010D2D`), AdhocX logo with orange "X", auto-transition after 2.4s |
| **02** | `WelcomeScreen` | `/welcome` | Employee-branded welcome screen with the supplied car photo, "CORPORATE COMMUTE" label, "Your office ride, made simple" heading, and "Get started" CTA |
| **03** | `MobileNumberScreen` | `/mobile-number` | One screen for Indian phone entry, six-digit OTP, resend countdown, and sign-in |
| **04** | `EmployeeVerificationScreen` | `/employee-verified` | Employee ID, organization, and office confirmation |
| **05** | `LocationPermissionScreen` | `/permission-location` | Location permission explanation and actions |
| **06** | `NotificationPermissionScreen` | `/permission-notification` | Notification permission explanation and actions |
| **07** | `OnboardingScheduleScreen` | `/onboarding/schedule` | Schedule walkthrough |
| **08** | `OnboardingTrackingScreen` | `/onboarding/tracking` | Trip tracking walkthrough |
| **09** | `OnboardingSafetyScreen` | `/onboarding/safety` | Safety walkthrough |
| **10** | `OnboardingCompleteScreen` | `/onboarding/complete` | Onboarding completion and home CTA |
| **11** | `TransportUnavailableScreen` | `/error/transport-unavailable` | Eligibility notice and support options |

---

## 2. Supported User Flows

### Flow A: Mobile OTP Authentication
1. **Splash** (`/`) → A valid session opens the employee app; otherwise opens **Welcome** (`/welcome`).
2. **Welcome** → Tap **Get started** to open `/mobile-number`.
3. Enter a registered 10-digit Indian phone number and tap **Send OTP**.
4. Enter the six-digit SMS code on the same screen. **Resend OTP** is enabled after the 24-second cooldown.
5. **Sign in** verifies the code and opens the employee app. Invalid or expired codes are shown inline; employees without transport eligibility see `/error/transport-unavailable`.

Password sign-in, password recovery, temporary-password setup, and change-password screens have been removed from the employee app. Legacy sign-in and password URLs lead back to OTP sign-in. Shared server-side authentication endpoints are unchanged.

---

## 3. Authentication Edge Cases

| Case | Expected behavior |
|---|---|
| Invalid phone number | OTP request remains unavailable and the phone field shows an inline validation message. |
| OTP request fails | The API error is shown on the sign-in screen; the user can retry. |
| Invalid or expired OTP | The error is shown inline and the user can edit the code or resend after cooldown. |
| Transport-ineligible employee | The app opens the transport-unavailable screen. |

---

## 4. Architecture

```
apps/employee_app/
├── lib/
│   ├── main.dart                          # MultiProvider bootstrap & mock repo injection
│   ├── app.dart                           # Sizer + MaterialApp.router + AppTheme
│   ├── routes/
│   │   └── app_routes.dart                # GoRouter route declarations
│   ├── theme/
│   │   ├── app_colors.dart                # #5728B2, #FF5F09, #EE9811, #010D2D tokens
│   │   ├── app_typography.dart            # GoogleFonts.inter hierarchy
│   │   └── app_theme.dart                 # ThemeData with button, input, & bar styles
│   ├── models/
│   │   ├── employee_user.dart             # Employee profile model
│   │   └── auth_state.dart                # Auth state machine & status enums
│   ├── repositories/
│   │   ├── employee_auth_repository.dart  # Abstract contract
│   │   └── mock_employee_auth_repository.dart # Mock repository handling test cases
│   ├── state/
│   │   ├── employee_auth_provider.dart    # ChangeNotifier for OTP, SSO, timers
│   │   └── employee_permission_provider.dart # Permission handler state
│   ├── widgets/
│   │   ├── employee_brand_logo.dart       # AdhocX logo with orange "X"
│   │   ├── employee_primary_button.dart   # #5728B2 full-width pill button
│   │   ├── employee_secondary_button.dart # Outlined pill button
│   │   ├── employee_otp_input.dart        # 6-box auto-focus OTP component
│   │   ├── employee_app_bar.dart          # Back arrow top bar
│   │   └── illustration_widgets.dart      # Custom vector illustrations
│   └── screens/
│       ├── splash_screen.dart             # Screen 01
│       ├── welcome_screen.dart            # Screen 02
│       ├── login_options_screen.dart      # Screen 03
│       ├── mobile_number_screen.dart      # Screen 04
│       ├── otp_verification_screen.dart   # Screen 05
│       ├── company_sso_screen.dart        # Screen 06
│       ├── employee_verification_screen.dart # Screen 07
│       ├── location_permission_screen.dart   # Screen 08
│       ├── notification_permission_screen.dart # Screen 09
│       ├── onboarding_schedule_screen.dart   # Screen 10 (1/3)
│       ├── onboarding_tracking_screen.dart   # Screen 11 (2/3)
│       ├── onboarding_safety_screen.dart     # Screen 12 (3/3)
│       ├── onboarding_complete_screen.dart   # Screen 13
│       ├── invalid_otp_screen.dart           # Screen 14
│       ├── transport_unavailable_screen.dart # Screen 15
│       └── home_screen_placeholder.dart      # Landing Dashboard
├── pubspec.yaml
├── analysis_options.yaml
└── README.md
```



---

## 5. Running the Employee App

The AdhocX Corporate Employee App is designated to run on **Port 7005**:

### Commands:
```bash
# Run from repository root:
pnpm dev:employee

# Or run directly inside apps/employee_app:
cd apps/employee_app
node scripts/dev.js
```

### Google Maps

All map surfaces use the shared `EmployeeMapCanvas` backed by Google Maps,
including tracking, pickup-point selection, and trip history. For
real Google Maps tiles in the web preview, set `GOOGLE_MAPS_BROWSER_API_KEY` in
the repository `.env` file or the process environment, and enable the Maps
JavaScript API for that key. For Android, set `GOOGLE_MAPS_ANDROID_API_KEY` and
enable Maps SDK for Android. Restrict each key to its required APIs and
application origins/identity. The dev and build scripts generate local,
git-ignored configuration; do not commit API keys.

### URLs & Endpoints:
- **Web App / Emulator:** [http://localhost:7005](http://localhost:7005)
- **Health Check:** `http://localhost:7005/healthz`
- **JSON Routes Catalog (107 Screens):** `http://localhost:7005/api/routes`
- **Live Mock Data:** `http://localhost:7005/api/mock-data`

### Monorepo Port Topology:
| Port | Service | Location |
|---|---|---|
| `7001` | AdhocX Backend API | `apps/api` |
| `7002` | AdhocX Admin Control Panel | `apps/admin` |
| `7003` | AdhocX Driver & Vendor Client | `apps/mobile` |
| **`7005`** | **AdhocX Corporate Employee Mobile App** | **`apps/employee_app`** |


---

## 6. Real Android Application & Play Store Release Architecture

The AdhocX Corporate Employee App is a dedicated native Android application (`com.adhocx.employee`) structured identically to the AdhocX Driver application:

### Package & Android Identity:
- **Application ID:** `com.adhocx.employee`
- **Application Label:** `AdhocX Employee`
- **Minimum SDK:** Android 5.0 (API 21)
- **Target / Compile SDK:** Android 15 (API 35)
- **Architecture:** R8 Minified + ProGuard + MultiDex + Desugared JDK 17

### Android Build Commands:
```bash
# Configure local Maps keys first when building directly with Flutter:
node scripts/configure-google-maps.js

# 1. Build Production Release APK (for Direct Sideloading / Enterprise MDM Distribution):
pnpm build:employee:apk
# Direct Flutter:
cd apps/employee_app && flutter build apk --release

# 2. Build Google Play Store Android App Bundle (.aab):
pnpm build:employee:appbundle
# Direct Flutter:
cd apps/employee_app && flutter build appbundle --release

# 3. Launch Android Emulator (Pixel 7 API 34):
pnpm emulator:employee

# 4. Run Live Android Debug with Instant Hot Reload:
pnpm dev:employee:android
```

### Android Native Features Configured:
- **`AndroidManifest.xml`**: Hardware acceleration, singleTop launch mode, high-priority notifications, precise GPS permissions (`ACCESS_FINE_LOCATION`), camera permission for boarding QR scanner, and deep link intents (`adhocx://employee` and `https://app.adhocx.com/employee`).
- **`MainActivity.kt`**: Modern Android edge-to-edge system bar compatibility (`WindowCompat.setDecorFitsSystemWindows`), `FlutterFragmentActivity`, and native MethodChannel.
- **`proguard-rules.pro`**: Optimization and obfuscation rules preserving Google Play Services, Firebase, and Flutter engine classes.
- **Eager Data Mounting**: `MockDataService` initializes and mounts the 8-batch JSON data bundle upon native startup (`main.dart`), powering all 107 screens in both standalone offline testing and connected live environments.
