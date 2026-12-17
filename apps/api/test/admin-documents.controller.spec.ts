import 'reflect-metadata';
import { ForbiddenException, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { UserRole } from '@adhocx/contracts';
import { AdminController } from '../src/modules/admin/admin.controller';
import { AdminService } from '../src/modules/admin/admin.service';
import { JwtAuthGuard } from '../src/common/guards/auth.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { BlogsService } from '../src/modules/blogs/blogs.service';
import { DatabaseService } from '../src/database/database.service';
import { StorageService } from '../src/common/storage/storage.service';

describe('AdminController Document, Media & Wallet Endpoints + BlogsService Cover Signing', () => {
  let app: INestApplication;
  let adminServiceMock: Record<string, jest.Mock>;
  let currentUser: { id: string; role: string } = { id: 'admin-1', role: UserRole.ADMIN };

  beforeAll(async () => {
    adminServiceMock = {
      getEntityDocuments: jest.fn(async (entityType: string, id: string) => ({
        documents: [
          {
            id: `${id}_doc`,
            documentType: entityType === 'VEHICLE' ? 'INSURANCE' : 'GST_CERTIFICATE',
            title: 'Test Doc',
            fileUrl: 'https://api.adhocx.com/uploads/test.jpg?exp=9999999999&sig=abc',
            verified: true,
            uploadedAt: '2026-12-17T00:00:00Z',
          },
        ],
        kycDocuments: {},
      })),
      uploadEntityDocument: jest.fn(async (entityType: string, id: string, _adminId: string, docType: string, file: any) => ({
        success: true,
        entityType,
        entityId: id,
        documentType: docType || 'OTHER',
        fileName: file?.originalname || 'doc.jpg',
        url: 'https://api.adhocx.com/uploads/doc.jpg?exp=9999999999&sig=abc',
        rawUrl: '/uploads/doc.jpg',
      })),
      removeEntityDocument: jest.fn(async (entityType: string, id: string, _adminId: string, docType: string) => ({
        success: true,
        entityType,
        entityId: id,
        documentType: docType,
        message: 'Removed',
      })),
      uploadGeneralMedia: jest.fn(async (_adminId: string, file: any) => ({
        success: true,
        url: '/uploads/cover.jpg',
        signedUrl: 'https://api.adhocx.com/uploads/cover.jpg?exp=9999999999&sig=abc',
        fileName: file?.originalname || 'cover.jpg',
        mimeType: 'image/jpeg',
        size: file?.size || 4,
      })),
      adjustVendorWallet: jest.fn(async (id: string, _adminId: string, dto: any) => ({
        success: true,
        vendorId: id,
        entryType: dto.entryType,
        amount: dto.amount,
        newBalance: 15000,
        ledgerEntryId: 'led-1',
        referenceId: dto.referenceRef || 'REF-1',
      })),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [AdminController],
      providers: [
        { provide: AdminService, useValue: adminServiceMock },
        RolesGuard,
        {
          provide: APP_GUARD,
          useValue: {
            canActivate: (ctx: any) => {
              const req = ctx.switchToHttp().getRequest();
              req.user = currentUser;
              return true;
            },
          },
        },
        { provide: APP_GUARD, useExisting: RolesGuard },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          const req = ctx.switchToHttp().getRequest();
          req.user = currentUser;
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('requires ADMIN role at class level and allows ADMIN calls across vendor/fleet/corporate/vehicle documents, media, and wallet adjustments', async () => {
    const classRoles = Reflect.getMetadata(ROLES_KEY, AdminController);
    expect(classRoles).toContain(UserRole.ADMIN);

    currentUser = { id: 'admin-1', role: UserRole.ADMIN };

    for (const seg of ['vendors', 'fleets', 'corporates', 'vehicles']) {
      const entityType =
        seg === 'vendors'
          ? 'VENDOR'
          : seg === 'fleets'
            ? 'FLEET'
            : seg === 'corporates'
              ? 'CORPORATE'
              : 'VEHICLE';

      const getRes = await request(app.getHttpServer()).get(`/admin/${seg}/ent-1/documents`);
      expect(getRes.status).toBe(200);
      expect(adminServiceMock.getEntityDocuments).toHaveBeenCalledWith(entityType, 'ent-1');

      const postRes = await request(app.getHttpServer())
        .post(`/admin/${seg}/ent-1/documents`)
        .field('documentType', 'OTHER')
        .field('notes', 'WhatsApp upload')
        .attach('document', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
          filename: 'whatsapp.jpg',
          contentType: 'image/jpeg',
        });
      expect(postRes.status).toBe(200);
      expect(postRes.body).toMatchObject({ success: true, entityType, entityId: 'ent-1' });

      const delRes = await request(app.getHttpServer()).delete(`/admin/${seg}/ent-1/documents/OTHER`);
      expect(delRes.status).toBe(200);
      expect(delRes.body).toMatchObject({ success: true, entityType, entityId: 'ent-1' });
    }

    const mediaRes = await request(app.getHttpServer())
      .post('/admin/media/upload')
      .field('purpose', 'blog_cover')
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
        filename: 'cover.jpg',
        contentType: 'image/jpeg',
      });
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.body.signedUrl).toContain('exp=');

    const walletRes = await request(app.getHttpServer())
      .post('/admin/vendors/vnd-1/wallet-adjustment')
      .send({ amount: 5000, entryType: 'CREDIT', referenceRef: 'UTR999', notes: 'Manual topup' });
    expect(walletRes.status).toBe(200);
    expect(walletRes.body).toMatchObject({ success: true, newBalance: 15000 });
  });

  it('rejects non-ADMIN callers via RolesGuard on new Admin endpoints', async () => {
    currentUser = { id: 'vendor-1', role: UserRole.VENDOR };
    const res = await request(app.getHttpServer())
      .post('/admin/vendors/vnd-1/wallet-adjustment')
      .send({ amount: 5000, entryType: 'CREDIT', notes: 'Unauthorized' });
    expect(res.status).toBe(403);
    expect(ForbiddenException).toBeDefined();
    currentUser = { id: 'admin-1', role: UserRole.ADMIN };
  });

  it('normalizes expired /uploads cover URLs on write and re-signs them cleanly in BlogsService', async () => {
    const prismaMock: any = {
      blogPost: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(async ({ data }: any) => ({
          id: 'blog-1',
          views: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        })),
      },
    };
    const storageMock: any = {
      getDocumentAccessUrl: jest.fn(async (raw: string, ttl: number) => `https://api.adhocx.com${raw}?exp=123&sig=ok&ttl=${ttl}`),
    };

    const blogs = new BlogsService(prismaMock as DatabaseService, storageMock as StorageService);
    const created = await blogs.createBlog({
      title: 'Cover Upload Test',
      excerpt: 'Summary',
      content: 'Body content',
      category: 'Enterprise Logistics',
      coverImage: 'https://api.adhocx.com/uploads/test-cover.webp?exp=111&sig=stale',
    } as any);

    expect(prismaMock.blogPost.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ coverImage: '/uploads/test-cover.webp' }),
      }),
    );
    expect(created.coverImage).toBe('https://api.adhocx.com/uploads/test-cover.webp?exp=123&sig=ok&ttl=604800');
  });
});
