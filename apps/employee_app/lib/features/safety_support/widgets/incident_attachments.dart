import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import 'package:image_picker/image_picker.dart';

import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

/// Mirrors the backend limits in `corporate-support-ticket.controller.ts`:
/// `attachments` parts, JPG/PNG/WEBP only, 5 MB each.
const int kMaxTicketAttachments = 5;
const int kMaxTicketAttachmentBytes = 5 * 1024 * 1024;
const Set<String> kAllowedTicketAttachmentTypes = {
  'image/jpeg',
  'image/png',
  'image/webp',
};

/// An image selected for a support ticket, held in memory until submit.
class TicketAttachment {
  final String name;
  final String mimeType;
  final Uint8List bytes;

  const TicketAttachment({
    required this.name,
    required this.mimeType,
    required this.bytes,
  });

  int get sizeBytes => bytes.length;

  http.MultipartFile toMultipartFile() {
    return http.MultipartFile.fromBytes(
      'attachments',
      bytes,
      filename: name,
      contentType: MediaType.parse(mimeType),
    );
  }
}

/// Result of an attachment pick attempt: accepted files plus an optional
/// user-facing error describing what was rejected.
class AttachmentPickResult {
  final List<TicketAttachment> attachments;
  final String? error;

  const AttachmentPickResult({this.attachments = const [], this.error});
}

String? _mimeFromName(String name) {
  final lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

/// Returns `true` when a candidate file satisfies the backend attachment
/// rules (JPG/PNG/WEBP, non-empty, ≤ 5 MB). MIME falls back to the file
/// extension when the platform does not report one.
bool isAllowedTicketAttachment({
  required String name,
  String? mimeType,
  required int sizeBytes,
}) {
  if (sizeBytes <= 0 || sizeBytes > kMaxTicketAttachmentBytes) return false;
  final reportedMime = mimeType?.toLowerCase() ?? '';
  final extensionMime = _mimeFromName(name);
  return kAllowedTicketAttachmentTypes.contains(reportedMime) ||
      (extensionMime != null &&
          kAllowedTicketAttachmentTypes.contains(extensionMime));
}

/// Picks images via the platform image picker and validates them against the
/// backend limits. Rejections are reported through [AttachmentPickResult.error]
/// instead of throwing, so the incident form is never lost.
Future<AttachmentPickResult> pickTicketImages({
  ImagePicker? picker,
}) async {
  final picked = await (picker ?? ImagePicker()).pickMultiImage(
    imageQuality: 85,
    maxWidth: 2048,
    maxHeight: 2048,
  );
  if (picked.isEmpty) return const AttachmentPickResult();

  final accepted = <TicketAttachment>[];
  var rejected = 0;
  for (final xfile in picked) {
    final name = xfile.name.isNotEmpty ? xfile.name : 'photo.jpg';
    final reportedMime = xfile.mimeType?.toLowerCase() ?? '';
    final extensionMime = _mimeFromName(name);
    final mime = kAllowedTicketAttachmentTypes.contains(reportedMime)
        ? reportedMime
        : extensionMime ?? reportedMime;
    final bytes = await xfile.readAsBytes();
    if (!isAllowedTicketAttachment(
      name: name,
      mimeType: mime,
      sizeBytes: bytes.length,
    )) {
      rejected++;
      continue;
    }
    accepted.add(
      TicketAttachment(name: name, mimeType: mime, bytes: bytes),
    );
  }

  String? error;
  if (rejected > 0) {
    error = rejected == 1
        ? '1 file was skipped (only JPG, PNG or WEBP images up to 5 MB).'
        : '$rejected files were skipped (only JPG, PNG or WEBP images up to 5 MB).';
  }
  return AttachmentPickResult(attachments: accepted, error: error);
}

/// Horizontal strip of selected ticket attachments: thumbnails with a remove
/// button, an add tile, and the backend count/size hint.
class IncidentAttachmentsBar extends StatelessWidget {
  final List<TicketAttachment> attachments;
  final bool picking;
  final String? error;
  final VoidCallback onAdd;
  final ValueChanged<int> onRemove;

  const IncidentAttachmentsBar({
    super.key,
    required this.attachments,
    required this.picking,
    required this.onAdd,
    required this.onRemove,
    this.error,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CustomPaint(
          painter: _DashedBorderPainter(
            color: AppColors.employeeHeader.withAlpha(150),
            radius: AppRadius.lg,
          ),
          child: Material(
            color: p.surface,
            borderRadius: AppRadius.borderLg,
            child: InkWell(
              onTap: picking ? null : onAdd,
              borderRadius: AppRadius.borderLg,
              child: SizedBox(
                height: 42,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (picking)
                      const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.employeeHeader,
                        ),
                      )
                    else
                      const Icon(
                        Icons.add_photo_alternate_rounded,
                        size: 17,
                        color: AppColors.employeeHeader,
                      ),
                    const SizedBox(width: AppSpacing.sm),
                    Text(
                      picking ? 'Adding attachment…' : 'Add attachment',
                      style: AppTypography.small(
                        color: AppColors.employeeHeader,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        Text(
          'JPG, PNG or WEBP up to 5 MB. Maximum $kMaxTicketAttachments files.',
          style: AppTypography.caption(color: p.textSecondary),
        ),
        for (var index = 0; index < attachments.length; index++) ...[
          const SizedBox(height: AppSpacing.sm),
          _AttachmentRow(
            attachment: attachments[index],
            onRemove: () => onRemove(index),
          ),
        ],
        if (error != null) ...[
          const SizedBox(height: AppSpacing.xs),
          Text(
            error!,
            style: AppTypography.small(
              color: AppColors.error,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ],
    );
  }
}

class _AttachmentRow extends StatelessWidget {
  final TicketAttachment attachment;
  final VoidCallback onRemove;

  const _AttachmentRow({required this.attachment, required this.onRemove});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final size = attachment.sizeBytes < 1024 * 1024
        ? '${(attachment.sizeBytes / 1024).round()} KB'
        : '${(attachment.sizeBytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm + 2),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: AppColors.employeeBorder),
      ),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: AppRadius.borderMd,
            child: Image.memory(
              attachment.bytes,
              width: 44,
              height: 44,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => Container(
                width: 44,
                height: 44,
                color: p.surfaceElevated,
                child: Icon(Icons.insert_drive_file_rounded,
                    color: p.textMuted, size: 20),
              ),
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  attachment.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.caption(color: p.textPrimary),
                ),
                Text(
                  '$size · Added',
                  style: AppTypography.caption(color: p.textSecondary),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Remove ${attachment.name}',
            onPressed: onRemove,
            icon: Icon(Icons.close_rounded, color: p.textSecondary, size: 19),
          ),
        ],
      ),
    );
  }
}

class _DashedBorderPainter extends CustomPainter {
  final Color color;
  final double radius;

  const _DashedBorderPainter({required this.color, required this.radius});

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          Offset.zero & size,
          Radius.circular(radius),
        ),
      );
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      while (distance < metric.length) {
        final end = (distance + 5).clamp(0, metric.length).toDouble();
        canvas.drawPath(metric.extractPath(distance, end), paint);
        distance += 9;
      }
    }
  }

  @override
  bool shouldRepaint(covariant _DashedBorderPainter oldDelegate) =>
      color != oldDelegate.color || radius != oldDelegate.radius;
}
