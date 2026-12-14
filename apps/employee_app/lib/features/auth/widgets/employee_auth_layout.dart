import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/app_colors.dart';

class EmployeeAuthPhotoBackdrop extends StatelessWidget {
  const EmployeeAuthPhotoBackdrop({super.key});

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(
          'assets/images/employee_auth_car.jpeg',
          fit: BoxFit.cover,
          alignment: Alignment.center,
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [
                Colors.black.withAlpha(51),
                Colors.transparent,
                AppColors.deepPurple.withAlpha(170),
                AppColors.deepPurple.withAlpha(238),
              ],
              stops: const [0, 0.34, 0.7, 1],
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
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: AppColors.surfaceLight,
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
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
