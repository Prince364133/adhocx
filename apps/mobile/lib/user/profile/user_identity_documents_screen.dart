import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/networking/api_client.dart';
import '../../core/utils/app_toast.dart';
import '../../routes/app_routes.dart';
import '../../services/user_service.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../widgets/common/app_primary_button.dart';

class UserIdentityDocumentsScreen extends StatefulWidget {
  final Map<String, dynamic>? initialProfile;

  const UserIdentityDocumentsScreen({
    super.key,
    this.initialProfile,
  });

  static String resolveDocumentUrl(String? rawUrl) {
    if (rawUrl == null || rawUrl.trim().isEmpty) return '';
    final trimmed = rawUrl.trim();
    if (trimmed.startsWith('data:image') || trimmed.startsWith('data:application/pdf')) {
      return trimmed;
    }
    final serverOrigin = ApiClient.instance.baseUrl.replaceFirst(RegExp(r'/api/v1/?$'), '');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      if (trimmed.contains('localhost') || trimmed.contains('127.0.0.1')) {
        return trimmed.replaceAll(
          RegExp(r'http://(localhost|127\.0\.0\.1)(:\d+)?'),
          serverOrigin,
        );
      }
      return trimmed;
    }
    final cleanPath = trimmed.startsWith('/') ? trimmed : '/$trimmed';
    return '$serverOrigin$cleanPath';
  }

  @override
  State<UserIdentityDocumentsScreen> createState() => _UserIdentityDocumentsScreenState();
}

class _UserIdentityDocumentsScreenState extends State<UserIdentityDocumentsScreen> {
  final ImagePicker _picker = ImagePicker();
  bool _isLoading = true;
  bool _isUploading = false;
  bool _isSubmittingUpdate = false;
  Map<String, dynamic> _profile = {};
  final Set<String> _pendingUpdatedDocTypes = {};

  static const List<Map<String, dynamic>> _docDefinitions = [
    {
      'docType': 'GST_CERTIFICATE',
      'field': 'gstCertificateUrl',
      'title': 'GST Certificate',
      'subtitle': 'Company GST registration document',
      'icon': Icons.receipt_long_outlined,
    },
    {
      'docType': 'PAN_CARD',
      'field': 'panCardUrl',
      'title': 'Company PAN Card',
      'subtitle': 'Business or authorized signatory PAN card',
      'icon': Icons.assignment_ind_outlined,
    },
    {
      'docType': 'COMPANY_REGISTRATION',
      'field': 'incorporationUrl',
      'title': 'Incorporation / Trade License',
      'subtitle': 'Certificate of incorporation or trade registration',
      'icon': Icons.business_outlined,
    },
    {
      'docType': 'OWNER_ID_FRONT',
      'field': 'ownerIdFrontUrl',
      'title': 'Authorized Signatory ID (Front)',
      'subtitle': 'Front side of signatory government ID',
      'icon': Icons.badge_outlined,
    },
    {
      'docType': 'OWNER_ID_BACK',
      'field': 'ownerIdBackUrl',
      'title': 'Authorized Signatory ID (Back)',
      'subtitle': 'Back side of signatory government ID',
      'icon': Icons.credit_card_outlined,
    },
  ];

  @override
  void initState() {
    super.initState();
    if (widget.initialProfile != null) {
      _profile = Map<String, dynamic>.from(widget.initialProfile!);
      _hydrateStagedUpdates(_profile);
      _isLoading = false;
    } else {
      _fetchProfile();
    }
  }

  void _hydrateStagedUpdates(Map<String, dynamic> profile) {
    final pending = profile['pendingDocumentChanges'];
    if (pending is Map && pending['stagedDocTypes'] is List) {
      for (final raw in (pending['stagedDocTypes'] as List)) {
        final norm = raw.toString().trim().toUpperCase();
        if (norm.isNotEmpty && norm != 'PROFILE_PHOTO') {
          _pendingUpdatedDocTypes.add(norm);
        }
      }
    }
  }

  Future<void> _fetchProfile() async {
    try {
      final raw = await UserService.instance.getVendorProfile(forceRefresh: true);
      final Map<String, dynamic> profile;
      if (raw is Map<String, dynamic>) {
        profile = raw['data'] is Map
            ? Map<String, dynamic>.from(raw['data'] as Map)
            : Map<String, dynamic>.from(raw);
      } else if (raw is Map) {
        profile = Map<String, dynamic>.from(raw);
      } else {
        profile = <String, dynamic>{};
      }
      if (mounted) {
        setState(() {
          _profile = profile;
          _hydrateStagedUpdates(_profile);
          _isLoading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  String _findDocUrl(String docType, String topLevelField) {
    final top = _profile[topLevelField]?.toString();
    if (top != null && top.trim().isNotEmpty && top != 'null') {
      return top.trim();
    }
    final kycDocs = _profile['kycDocuments'];
    if (kycDocs is Map && kycDocs[topLevelField] != null) {
      final val = kycDocs[topLevelField].toString().trim();
      if (val.isNotEmpty && val != 'null') return val;
    }
    final docsList = _profile['documents'] ?? (kycDocs is Map ? kycDocs['documents'] : null);
    if (docsList is List) {
      for (final item in docsList) {
        if (item is Map) {
          final itemType = (item['documentType'] ?? item['type'] ?? '').toString().trim().toUpperCase();
          if (itemType == docType.toUpperCase()) {
            final url = (item['fileUrl'] ?? item['url'] ?? '').toString().trim();
            if (url.isNotEmpty && url != 'null') return url;
          }
        }
      }
    }
    return '';
  }

  Future<void> _showUploadSourcePicker(String docType, String docTitle) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.lg)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.md,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
              ),
              Text(
                'Upload $docTitle',
                style: AppTypography.h3(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              ListTile(
                leading: const Icon(Icons.camera_alt_rounded, color: AppColors.primary),
                title: const Text('Take Photo with Camera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadDocument(docType, docTitle, ImageSource.camera);
                },
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.photo_library_rounded, color: AppColors.accentGreenDark),
                title: const Text('Choose from Gallery'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadDocument(docType, docTitle, ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickAndUploadDocument(
    String docType,
    String docTitle,
    ImageSource source,
  ) async {
    try {
      final XFile? picked = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1920,
        maxHeight: 1920,
      );
      if (picked == null || !mounted) return;

      setState(() => _isUploading = true);
      AppToast.showInfo('Uploading $docTitle...', context: context);

      final bytes = await picked.readAsBytes();
      final ext = picked.name.split('.').last.toLowerCase();
      final mimeType = ext == 'png' ? 'image/png' : 'image/jpeg';
      final fileName = '${docType.toLowerCase()}_${DateTime.now().millisecondsSinceEpoch}.$ext';

      await UserService.instance.uploadVendorDocument(
        documentType: docType,
        fileBytes: bytes,
        fileName: fileName,
        mimeType: mimeType,
      );

      if (!mounted) return;
      setState(() {
        _pendingUpdatedDocTypes.add(docType.toUpperCase());
      });
      AppToast.showSuccess(
        '$docTitle uploaded. Tap "Submit for Verification" below to send for review.',
        context: context,
      );
      await _fetchProfile();
    } catch (e) {
      if (mounted) {
        AppToast.showError('Upload failed: ${AppToast.cleanErrorMessage(e)}', context: context);
      }
    } finally {
      if (mounted) setState(() => _isUploading = false);
    }
  }

  Future<void> _confirmAndSubmitDocumentUpdate() async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.lg)),
        title: const Row(
          children: [
            Icon(Icons.warning_amber_rounded, color: AppColors.warning, size: 22),
            SizedBox(width: 8),
            Expanded(child: Text('Confirm Document Verification')),
          ],
        ),
        content: Text(
          'Submitting updated documents will place your organization account under Document Update Verification and pause active booking access until approved by an administrator. Do you want to proceed?',
          style: AppTypography.body(
            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(dialogCtx).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
            child: const Text('Confirm for Verification'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) return;

    setState(() => _isSubmittingUpdate = true);
    try {
      await UserService.instance.submitVendorDocumentUpdate(
        updatedDocumentTypes: _pendingUpdatedDocTypes.toList(),
      );
      if (!mounted) return;
      setState(() {
        _pendingUpdatedDocTypes.clear();
        _isSubmittingUpdate = false;
      });
      AppToast.showSuccess(
        'Submitted for Document Update Verification. Access will restore after approval.',
        context: context,
      );
      context.go(AppRoutes.waitlistGateScreen);
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmittingUpdate = false);
        AppToast.showError(
          'Unable to submit verification: ${AppToast.cleanErrorMessage(e)}',
          context: context,
        );
      }
    }
  }

  void _showDocumentPreview({
    required String title,
    required String docType,
    required String rawUrl,
  }) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final resolvedUrl = UserIdentityDocumentsScreen.resolveDocumentUrl(rawUrl);

    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.lg)),
        insetPadding: const EdgeInsets.all(20),
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: AppTypography.h3(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(ctx).pop(),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Container(
                constraints: const BoxConstraints(maxHeight: 360, minHeight: 200),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.bgDark : AppColors.bgLight,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(
                    color: isDark ? AppColors.borderDark : AppColors.borderLight,
                  ),
                ),
                clipBehavior: Clip.antiAlias,
                child: _buildPreviewContent(title, docType, resolvedUrl, isDark, () {
                  Navigator.of(ctx).pop();
                  _showUploadSourcePicker(docType, title);
                }),
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () {
                        Navigator.of(ctx).pop();
                        _showUploadSourcePicker(docType, title);
                      },
                      icon: const Icon(Icons.upload_rounded, size: 18),
                      label: Text(resolvedUrl.isEmpty ? 'Upload' : 'Re-upload'),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('Done'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPreviewContent(
    String title,
    String docType,
    String resolvedUrl,
    bool isDark,
    VoidCallback onUploadTap,
  ) {
    if (resolvedUrl.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.upload_file_outlined,
                size: 46,
                color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
              ),
              const SizedBox(height: 10),
              Text(
                'No document uploaded yet for $title',
                textAlign: TextAlign.center,
                style: AppTypography.body(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                ),
                onPressed: onUploadTap,
                icon: const Icon(Icons.add_a_photo_outlined, size: 18),
                label: Text('Upload $title'),
              ),
            ],
          ),
        ),
      );
    }

    if (resolvedUrl.startsWith('data:image')) {
      try {
        final commaIdx = resolvedUrl.indexOf(',');
        final b64 = commaIdx != -1 ? resolvedUrl.substring(commaIdx + 1) : resolvedUrl;
        final bytes = base64Decode(b64.replaceAll(RegExp(r'\s+'), ''));
        return Image.memory(
          bytes,
          fit: BoxFit.contain,
          errorBuilder: (_, __, ___) => const Center(child: Text('Unable to load document preview')),
        );
      } catch (_) {
        return const Center(child: Text('Unable to load document preview'));
      }
    }

    final lowerUri = Uri.tryParse(resolvedUrl)?.path.toLowerCase() ?? resolvedUrl.toLowerCase();
    if (lowerUri.endsWith('.pdf') || resolvedUrl.startsWith('data:application/pdf')) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.picture_as_pdf_rounded, size: 48, color: AppColors.primary),
              const SizedBox(height: 10),
              Text(
                '$title (PDF Document)',
                textAlign: TextAlign.center,
                style: AppTypography.body(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                ),
                onPressed: () async {
                  final uri = Uri.tryParse(resolvedUrl);
                  if (uri != null) {
                    await launchUrl(uri, mode: LaunchMode.externalApplication);
                  }
                },
                icon: const Icon(Icons.open_in_new_rounded, size: 18),
                label: const Text('View PDF Document'),
              ),
            ],
          ),
        ),
      );
    }

    return Image.network(
      resolvedUrl,
      fit: BoxFit.contain,
      loadingBuilder: (context, child, loadingProgress) {
        if (loadingProgress == null) return child;
        return const Center(child: CircularProgressIndicator(color: AppColors.primary));
      },
      errorBuilder: (_, __, ___) => Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Text(
            'Unable to load document image',
            textAlign: TextAlign.center,
            style: AppTypography.body(
              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final status = (_profile['verificationStatus'] ?? 'PENDING').toString().toUpperCase();
    final verificationType = (_profile['verificationType'] ?? 'ONBOARDING_VERIFICATION')
        .toString()
        .toUpperCase();
    final isVerified = status == 'VERIFIED';
    final isUnderReview = status == 'UNDER_REVIEW';
    final isDocUpdate = verificationType == 'DOCUMENT_UPDATE_VERIFICATION';

    final statusTitle = isVerified
        ? 'Verified'
        : isUnderReview
            ? (isDocUpdate ? 'Document Update Verification' : 'Onboarding Verification')
            : status == 'REJECTED'
                ? 'Verification Rejected'
                : 'Verification Pending';
    final statusColor = isVerified
        ? AppColors.success
        : status == 'REJECTED'
            ? AppColors.error
            : AppColors.warning;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.bgDark : AppColors.surfaceLight,
        surfaceTintColor: Colors.transparent,
        title: const Text('Identity & Business Documents'),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go(AppRoutes.userProfileScreen);
            }
          },
        ),
      ),
      body: _isLoading
          ? const Center(child: CircularProgressIndicator(color: AppColors.primary))
          : ListView(
              padding: const EdgeInsets.all(AppSpacing.xl),
              children: [
                Container(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  decoration: BoxDecoration(
                    color: statusColor.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(AppRadius.lg),
                    border: Border.all(color: statusColor.withValues(alpha: 0.3)),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        isVerified
                            ? Icons.verified_rounded
                            : status == 'REJECTED'
                                ? Icons.error_outline_rounded
                                : Icons.pending_actions_rounded,
                        color: statusColor,
                        size: 30,
                      ),
                      const SizedBox(width: AppSpacing.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Organization Verification Status',
                              style: AppTypography.caption(
                                color: isDark
                                    ? AppColors.textSecondaryDark
                                    : AppColors.textSecondaryLight,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              statusTitle,
                              style: AppTypography.h3(
                                color: statusColor,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xl),
                Text(
                  'Uploaded Documents',
                  style: AppTypography.h3(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                ..._docDefinitions.map((def) {
                  final docType = def['docType'] as String;
                  final field = def['field'] as String;
                  final title = def['title'] as String;
                  final subtitle = def['subtitle'] as String;
                  final icon = def['icon'] as IconData;
                  final url = _findDocUrl(docType, field);
                  final hasDoc = url.isNotEmpty;
                  final isStaged = _pendingUpdatedDocTypes.contains(docType);

                  return Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.md),
                    child: Material(
                      color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.lg),
                        side: BorderSide(
                          color: isStaged
                              ? AppColors.warning
                              : (isDark ? AppColors.borderDark : AppColors.borderLight),
                        ),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.md,
                        vertical: AppSpacing.xs,
                      ),
                      leading: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: AppColors.primary.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                        ),
                        child: Icon(icon, color: AppColors.primary, size: 22),
                      ),
                      title: Text(
                        title,
                        style: AppTypography.body(
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: Text(
                        isStaged
                            ? 'Staged update — submit below for admin verification'
                            : (hasDoc ? subtitle : 'Not uploaded yet'),
                        style: AppTypography.caption(
                          color: isStaged
                              ? AppColors.warning
                              : (isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight),
                        ),
                      ),
                      trailing: _isUploading
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(
                              hasDoc ? 'View' : 'Upload',
                              style: TextStyle(
                                color: hasDoc ? AppColors.primary : AppColors.warning,
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                      onTap: () => _showDocumentPreview(
                        title: title,
                        docType: docType,
                        rawUrl: url,
                      ),
                    ),
                    ),
                  );
                }),
                if (_pendingUpdatedDocTypes.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.md),
                  AppPrimaryButton(
                    text: 'Submit for Verification',
                    isLoading: _isSubmittingUpdate,
                    onPressed: _isSubmittingUpdate ? null : _confirmAndSubmitDocumentUpdate,
                  ),
                ],
              ],
            ),
    );
  }
}
