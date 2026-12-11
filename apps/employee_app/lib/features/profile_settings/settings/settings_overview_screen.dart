import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

Future<void> _showChangePasswordDialog(BuildContext context) async {
  final formKey = GlobalKey<FormState>();
  final passwordController = TextEditingController();
  final confirmPasswordController = TextEditingController();
  final password = await showDialog<String>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: const Text('Change password'),
      content: Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextFormField(
              controller: passwordController,
              obscureText: true,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(labelText: 'New password'),
              validator: (value) => (value?.length ?? 0) < 10
                  ? 'Use at least 10 characters.'
                  : null,
            ),
            const SizedBox(height: AppSpacing.sm),
            TextFormField(
              controller: confirmPasswordController,
              obscureText: true,
              autocorrect: false,
              enableSuggestions: false,
              decoration:
                  const InputDecoration(labelText: 'Confirm new password'),
              validator: (value) => value != passwordController.text
                  ? 'Passwords do not match.'
                  : null,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (formKey.currentState?.validate() ?? false) {
              Navigator.pop(dialogContext, passwordController.text);
            }
          },
          child: const Text('Save password'),
        ),
      ],
    ),
  );
  passwordController.dispose();
  confirmPasswordController.dispose();

  if (password == null || !context.mounted) return;
  final authProvider = context.read<EmployeeAuthProvider>();
  try {
    await authProvider.setPassword(password: password);
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Password updated successfully.')),
      );
    }
  } catch (error) {
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Unable to change password: $error')),
      );
    }
  }
}

/// Settings for language and account options.
class SettingsOverviewScreen extends StatelessWidget {
  const SettingsOverviewScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Settings'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.xl),
          children: [
            const EmployeeSectionHeader(
              title: 'General',
              padding: EdgeInsets.zero,
            ),
            const SizedBox(height: AppSpacing.sm),
            EmployeeNavTile(
              icon: Icons.language_rounded,
              title: 'Language',
              subtitle: 'Change app language',
              onTap: () => context.push(AppRoutes.selectLanguage),
            ),
            const SizedBox(height: AppSpacing.xxl),
            const EmployeeSectionHeader(
              title: 'Account',
              padding: EdgeInsets.zero,
            ),
            const SizedBox(height: AppSpacing.sm),
            EmployeeNavTile(
              icon: Icons.lock_outline_rounded,
              title: 'Change password',
              subtitle: 'Set a new password for your account',
              onTap: () => _showChangePasswordDialog(context),
            ),
          ],
        ),
      ),
    );
  }
}
