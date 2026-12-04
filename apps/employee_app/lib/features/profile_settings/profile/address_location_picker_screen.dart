import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../shared/maps/map_env.dart';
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
          if (isFlutterTestEnv)
            ColoredBox(
              color: palette.surface,
              child: const Center(child: Text('Map preview')),
            )
          else
            GoogleMap(
              initialCameraPosition: CameraPosition(
                target: _selectedPosition ?? widget.initialPosition,
                zoom: 16,
              ),
              onTap: (position) {
                setState(() => _selectedPosition = position);
              },
              markers: _selectedPosition == null
                  ? const <Marker>{}
                  : {
                      Marker(
                        markerId: const MarkerId('address-selection'),
                        position: _selectedPosition!,
                        draggable: true,
                        onDragEnd: (position) {
                          setState(() => _selectedPosition = position);
                        },
                      ),
                    },
              mapToolbarEnabled: false,
              myLocationButtonEnabled: false,
              zoomControlsEnabled: false,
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
                      IconButton(
                        tooltip: 'Back',
                        onPressed: () => Navigator.of(context).maybePop(),
                        icon: const Icon(Icons.arrow_back_rounded),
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
                            _selectedPosition == null
                                ? 'Tap the map to place a pin'
                                : 'Tap the map or press and hold the pin, then drag it to adjust',
                            style: AppTypography.small(
                              color: palette.textPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        FilledButton.icon(
                          onPressed: _selectedPosition == null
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
