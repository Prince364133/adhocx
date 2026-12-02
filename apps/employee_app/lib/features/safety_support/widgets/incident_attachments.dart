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
  final mime = (mimeType != null && mimeType.isNotEmpty
          ? mimeType
          : _mimeFromName(name)) ??
      '';
  return kAllowedTicketAttachmentTypes.contains(mime);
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
    final mime = (xfile.mimeType?.isNotEmpty == true
            ? xfile.mimeType!
            : _mimeFromName(name)) ??
        '';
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
        SizedBox(
          height: 72,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              for (var i = 0; i < attachments.length; i++)
                _AttachmentThumb(
                  attachment: attachments[i],
                  onRemove: () => onRemove(i),
                ),
              _AddTile(picking: picking, onTap: onAdd),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          '${attachments.length}/$kMaxTicketAttachments · JPG, PNG or WEBP · up to 5 MB each',
          style: AppTypography.micro(color: p.textMuted),
        ),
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

class _AttachmentThumb extends StatelessWidget {
  final TicketAttachment attachment;
  final VoidCallback onRemove;

  const _AttachmentThumb({required this.attachment, required this.onRemove});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(right: AppSpacing.sm + 2),
      child: Stack(
        children: [
          ClipRRect(
            borderRadius: AppRadius.borderXl,
            child: Image.memory(
              attachment.bytes,
              width: 60,
              height: 60,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => Container(
                width: 60,
                height: 60,
                color: p.surfaceElevated,
                child: Icon(Icons.image_outlined, color: p.textMuted),
              ),
            ),
          ),
          Positioned(
            top: -4,
            right: -4,
            child: GestureDetector(
              onTap: onRemove,
              child: Container(
                width: 20,
                height: 20,
                decoration: BoxDecoration(
                  color: AppColors.error,
                  shape: BoxShape.circle,
                  border: Border.all(color: p.background, width: 1.5),
                ),
                child: const Icon(
                  Icons.close_rounded,
                  size: 12,
                  color: Colors.white,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _AddTile extends StatelessWidget {
  final bool picking;
  final VoidCallback onTap;

  const _AddTile({required this.picking, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Tooltip(
      message: 'Add photos',
      child: InkWell(
        onTap: picking ? null : onTap,
        borderRadius: AppRadius.borderXl,
        child: Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: AppRadius.borderXl,
            border: Border.all(color: p.border),
          ),
          child: picking
              ? Padding(
                  padding: const EdgeInsets.all(18),
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: p.accent,
                  ),
                )
              : Icon(Icons.add_a_photo_outlined,
                  color: p.textMuted, size: 26),
        ),
      ),
    );
  }
}
