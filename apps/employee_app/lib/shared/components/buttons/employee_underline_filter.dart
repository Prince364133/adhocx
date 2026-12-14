import 'package:flutter/material.dart';

import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';

class EmployeeUnderlineFilter extends StatelessWidget {
  final List<String> options;
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  const EmployeeUnderlineFilter({
    super.key,
    required this.options,
    required this.selectedIndex,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 45,
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.employeeBorder)),
      ),
      child: Padding(
        padding:
            const EdgeInsets.symmetric(horizontal: AppSpacing.pageHorizontal),
        child: Row(
          children: [
            for (var index = 0; index < options.length; index++)
              Expanded(
                child: Semantics(
                  button: true,
                  selected: selectedIndex == index,
                  child: InkWell(
                    onTap: () => onSelected(index),
                    child: Column(
                      children: [
                        Expanded(
                          child: Center(
                            child: Text(
                              options[index],
                              style: AppTypography.body(
                                color: selectedIndex == index
                                    ? AppColors.employeeHeader
                                    : AppColors.textSecondaryLight,
                                fontWeight: selectedIndex == index
                                    ? FontWeight.w600
                                    : FontWeight.w400,
                              ),
                            ),
                          ),
                        ),
                        Container(
                          height: 2,
                          color: selectedIndex == index
                              ? AppColors.employeeHeader
                              : Colors.transparent,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
