/// AdhocX Employee component library.
///
/// Everything here is built on the Driver app design system (exact copies in
/// `lib/theme/` and `lib/widgets/common/`). Prefer the driver widgets
/// directly (`widgets/common/common.dart`) for generic UI; these wrappers add
/// employee-specific variants (trip/driver cards, trip status, step tracker,
/// greeting header, bottom navigation).
library;

// Driver app shared widgets (exact copies)
export '../../widgets/common/common.dart';

// Badges
export 'badges/employee_status_badge.dart';

// Buttons
export 'buttons/employee_primary_button.dart';
export 'buttons/employee_secondary_button.dart';
export 'buttons/employee_danger_button.dart';
export 'buttons/employee_pill_filter.dart';
export 'buttons/employee_underline_filter.dart';

// Cards
export 'cards/employee_hero_trip_card.dart';
export 'cards/employee_trip_card.dart';
export 'cards/employee_driver_card.dart';

// Sheets
export 'sheets/employee_confirmation_sheet.dart';

// Navigation
export 'navigation/employee_app_bar.dart';
export 'navigation/no_show_icon_button.dart';
export 'navigation/employee_bottom_nav_bar.dart';

// Feedback
export 'feedback/employee_empty_state.dart';
export 'feedback/network_offline_overlay.dart';
export 'feedback/employee_entrance.dart';
export 'feedback/employee_no_page_transitions.dart';
export 'feedback/employee_press_scale.dart';
export 'feedback/employee_step_tracker.dart';
export 'feedback/skeleton_loading.dart';
export 'features/employee_feature_components.dart';

// Inputs
export 'inputs/employee_otp_input.dart';
export 'inputs/employee_password_field.dart';

// Layout
export 'layout/employee_centered_layout.dart';
export 'layout/employee_nav_tile.dart';
