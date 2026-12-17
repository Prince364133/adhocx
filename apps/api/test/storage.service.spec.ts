import {
  BadRequestException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { StorageService } from '../src/common/storage/storage.service';

describe('StorageService', () => {
  let service: StorageService;

  beforeEach(() => {
    service = new StorageService();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should reject invalid / unverified MIME types', async () => {
    const invalidFile = {
      buffer: Buffer.from('executable binary data non magic header'),
      originalname: 'malicious.exe',
      mimetype: 'application/x-msdownload',
      size: 1024,
    };

    await expect(service.saveFile(invalidFile)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should reject files exceeding maximum limit', async () => {
    const oversizedFile = {
      buffer: Buffer.concat([
        Buffer.from('%PDF-1.4\n'),
        Buffer.alloc(11 * 1024 * 1024), // 11MB
      ]),
      originalname: 'huge_document.pdf',
      mimetype: 'application/pdf',
      size: 11 * 1024 * 1024,
    };

    await expect(service.saveFile(oversizedFile)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('should save valid PDF file and compute SHA-256 checksum', async () => {
    const validFile = {
      buffer: Buffer.from('%PDF-1.4 valid test pdf content for kyc verification'),
      originalname: 'driving_license.pdf',
      mimetype: 'application/pdf',
      size: 52,
    };

    const result = await service.saveFile(validFile);

    expect(result.url).toBeDefined();
    expect(result.originalName).toBe('driving_license.pdf');
    expect(result.mimeType).toBe('application/pdf');
    expect(result.checksum).toBeDefined();
    expect(result.checksum.length).toBe(64); // SHA-256

    // Clean up
    await service.deleteFile(result.filename);
  });

  it('should sanitize and accept JPEG even when client reports application/octet-stream', async () => {
    const validJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb,
    ]);

    const result = await service.saveFile({
      buffer: validJpeg,
      originalname: 'pan_card.jpg',
      mimetype: 'application/octet-stream',
    });

    expect(result.mimeType).toBe('image/jpeg');
    expect(result.detectedType).toBe('JPEG');
    expect(result.checksum).toBeDefined();

    await service.deleteFile(result.filename);
  });

  it('should fall back to local disk by default and enforce ServiceUnavailableException when STORAGE_STRICT_R2=true', async () => {
    const envKeys = [
      'STORAGE_DRIVER',
      'STORAGE_STRICT_R2',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_ENDPOINT',
    ] as const;
    const previousEnv = Object.fromEntries(
      envKeys.map((key) => [key, process.env[key]]),
    );

    process.env.STORAGE_DRIVER = 'r2';
    delete process.env.STORAGE_STRICT_R2;
    process.env.R2_ACCESS_KEY_ID = 'test-access-key';
    process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key';
    process.env.R2_ENDPOINT = 'https://account.r2.cloudflarestorage.com';
    const loggerSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    try {
      const r2Service = new StorageService();
      const uploadError = Object.assign(new Error('R2 unavailable'), {
        name: 'AccessDenied',
        Code: 'AccessDenied',
        $metadata: { httpStatusCode: 403, requestId: 'request-123' },
      });
      const send = jest
        .fn()
        .mockResolvedValueOnce({})
        .mockRejectedValue(uploadError);
      Reflect.set(r2Service, 's3Client', { send });

      const file = {
        buffer: Buffer.from([
          0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
          0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb,
        ]),
        originalname: 'support-image.jpg',
        mimetype: 'image/jpeg',
      };
      const result = await r2Service.saveFile(file);
      expect(result.storageProvider).toBe('r2');

      // By default (STORAGE_STRICT_R2 unset), R2 auth/transient errors fall back to persistent local /uploads
      const fallbackResult = await r2Service.saveFile(file);
      expect(fallbackResult.storageProvider).toBe('local');
      expect(fallbackResult.url).toContain('/uploads/');
      await r2Service.deleteFile(fallbackResult.filename);

      // When STORAGE_STRICT_R2=true, failing R2 throws ServiceUnavailableException without local fallback
      process.env.STORAGE_STRICT_R2 = 'true';
      await expect(
        r2Service.saveFile(file),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(send).toHaveBeenCalledTimes(4);
      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('"category":"permission_denied"'));
      expect(loggerSpy).toHaveBeenCalledWith(expect.stringContaining('"requestId":"request-123"'));
      expect(loggerSpy).not.toHaveBeenCalledWith(expect.stringContaining('R2 unavailable'));
    } finally {
      loggerSpy.mockRestore();
      for (const key of envKeys) {
        const previousValue = previousEnv[key];
        if (previousValue === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previousValue;
        }
      }
    }
  });
});
