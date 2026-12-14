import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../shared/components/navigation/employee_app_bar.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class AddressLocationPickerScreen extends StatefulWidget {
  const AddressLocationPickerScreen({
    super.key,
    required this.initialPosition,
    this.selectedPosition,
  });

  final LatLng initialPosition;
  final LatLng? selectedPosition;

  @override
  State<AddressLocationPickerScreen> createState() =>
      _AddressLocationPickerScreenState();
}

class _AddressLocationPickerScreenState
    extends State<AddressLocationPickerScreen> {
  late LatLng? _selectedPosition;
  bool _cameraMoving = false;

  @override
  void initState() {
    super.initState();
    _selectedPosition = widget.selectedPosition;
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: palette.background,
      body: Stack(
        fit: StackFit.expand,
        children: [
          EmployeeMapCanvas(
            height: double.infinity,
            markers: const [],
            initialPosition: _selectedPosition ?? widget.initialPosition,
            fixedCenterPointer: true,
            onCameraMoveStarted: () {
              if (mounted) setState(() => _cameraMoving = true);
            },
            onCenterPositionChanged: (position) {
              if (mounted) {
                setState(() {
                  _selectedPosition = position;
                  _cameraMoving = false;
                });
              }
            },
            borderRadius: 0,
            interactive: true,
          ),
          SafeArea(
            child: Align(
              alignment: Alignment.topLeft,
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Material(
                  color: palette.surface,
                  borderRadius: AppRadius.borderLg,
                  elevation: 3,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      EmployeeBackButton(
                        color: palette.textPrimary,
                        onPressed: () => Navigator.of(context).maybePop(),
                      ),
                      Padding(
                        padding: const EdgeInsets.only(right: AppSpacing.lg),
                        child: Text(
                          'Select address location',
                          style: AppTypography.small(
                            color: palette.textPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Material(
                  color: palette.surface,
                  borderRadius: AppRadius.borderLg,
                  elevation: 4,
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            _cameraMoving
                                ? 'Finding location under the centre pin…'
                                : _selectedPosition == null
                                    ? 'Move the map beneath the centre pin'
                                    : 'Move the map to adjust the selected location',
                            style: AppTypography.small(
                              color: palette.textPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        FilledButton.icon(
                          onPressed: _selectedPosition == null || _cameraMoving
                              ? null
                              : () =>
                                  Navigator.of(context).pop(_selectedPosition),
                          icon: const Icon(Icons.check_rounded),
                          label: const Text('Use this location'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
