export function getFleetProfilePhotoUrl(kycDocuments: unknown): string | undefined {
  if (typeof kycDocuments !== 'object' || kycDocuments === null || Array.isArray(kycDocuments)) {
    return undefined;
  }
  const url = (kycDocuments as Record<string, unknown>).profilePhotoUrl;
  return typeof url === 'string' && url.trim() ? url.trim() : undefined;
}
