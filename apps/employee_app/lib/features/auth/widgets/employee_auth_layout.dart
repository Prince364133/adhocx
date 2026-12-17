import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class EmployeeAuthPhotoBackdrop extends StatelessWidget {
  const EmployeeAuthPhotoBackdrop({
    super.key,
    required this.imageHeightFactor,
    this.imageAlignment = Alignment.topCenter,
  });

  final double imageHeightFactor;
  final Alignment imageAlignment;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        const ColoredBox(color: AppColors.deepPurple),
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          height: MediaQuery.sizeOf(context).height * imageHeightFactor,
          child: Image.asset(
            'assets/images/employee_auth_car.jpeg',
            fit: BoxFit.cover,
            alignment: imageAlignment,
          ),
        ),
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                AppColors.employeeAuthScrim,
                Colors.transparent,
                AppColors.employeeAuthPurpleScrim,
                AppColors.deepPurple,
              ],
              stops: [0, 0.38, 0.68, 1],
            ),
          ),
        ),
      ],
    );
  }
}

class EmployeeAuthPanel extends StatelessWidget {
  const EmployeeAuthPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.fromLTRB(24, 28, 24, 20),
  });

  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}
