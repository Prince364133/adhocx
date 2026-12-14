import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { NotificationType, UserRole, UserStatus, DriverAvailability, FleetSupportTicketStatus } from '@adhocx/contracts';
import { AdminService } from '../src/modules/admin/admin.service';
import { DisputesService } from '../src/modules/disputes/disputes.service';
import { FleetAdminOperationsService } from '../src/domains/fleet/fleet-admin-ops.service';
import { FleetNotificationsService } from '../src/domains/fleet/portal/notifications/fleet-notifications.service';
import { FleetSupportService } from '../src/domains/fleet/portal/support/fleet-support.service';
import { FleetFinanceService } from '../src/domains/fleet/portal/earnings-payouts/fleet-finance.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { DatabaseService } from '../src/database/database.service';
import { AuditService } from '../src/modules/audit/audit.service';
import { RedisService } from '../src/redis/redis.service';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { JwtAuthGuard } from '../src/common/guards/auth.guard';

describe('Phase 9 & 10: Ticket Status Notifications & Soft-Delete Reactivation', () => {
  describe('Phase 9: Ticket status notifications', () => {
    let adminService: AdminService;
    let disputesService: DisputesService;
    let db: any;
    let notifications: any;
    let audit: any;

    beforeEach(async () => {
      db = {
        $transaction: jest.fn(async (cb: any) => cb(db)),
        leadCapture: {
          findUnique: jest.fn(),
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
        dispute: {
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
        corporateSupportTicket: {
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        fleetSupportTicket: {
          findUnique: jest.fn(),
          update: jest.fn(),
        },
        fleetSupportMessage: {
          create: jest.fn().mockResolvedValue({}),
        },
        fleetAdminUser: {
          findUnique: jest.fn().mockResolvedValue({
            email: 'fleetowner@adhocx.test',
            phone: '+919999888877',
          }),
        },
        auditLog: {
          findMany: jest.fn().mockResolvedValue([]),
          create: jest.fn().mockResolvedValue({}),
        },
        user: {
          findFirst: jest.fn().mockResolvedValue({ id: 'user-99' }),
          findUnique: jest.fn().mockResolvedValue(null),
        },
      };

      notifications = {
        sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
        emitEvent: jest.fn(),
        emitToUser: jest.fn(),
      };

      audit = {
        log: jest.fn().mockResolvedValue(undefined),
      };

      const adminModule: TestingModule = await Test.createTestingModule({
        providers: [
          AdminService,
          { provide: DatabaseService, useValue: db },
          { provide: AuditService, useValue: audit },
          { provide: NotificationsService, useValue: notifications },
          {
            provide: RedisService,
            useValue: {
              revokeUserSessions: jest.fn().mockResolvedValue(undefined),
              unrevokeUser: jest.fn().mockResolvedValue(undefined),
            },
          },
        ],
      }).compile();

      adminService = adminModule.get<AdminService>(AdminService);

      const disputesModule: TestingModule = await Test.createTestingModule({
        providers: [
          DisputesService,
          { provide: DatabaseService, useValue: db },
          { provide: AuditService, useValue: audit },
          { provide: NotificationsService, useValue: notifications },
        ],
      }).compile();

      disputesService = disputesModule.get<DisputesService>(DisputesService);
    });

    it('notifies user with push + in-app + TICKET_STATUS_UPDATED SSE when admin resolves a support lead ticket', async () => {
      db.leadCapture.findUnique.mockResolvedValue({
        id: 'lead-1',
        phone: '+919876543210',
        notes: null,
        metadata: { userId: 'user-99', ticketNumber: 'TKT-9901', status: 'OPEN' },
      });
      db.leadCapture.update.mockResolvedValue({
        id: 'lead-1',
        status: 'RESOLVED',
        metadata: { userId: 'user-99', ticketNumber: 'TKT-9901', status: 'RESOLVED' },
      });

      const res: any = await adminService.resolveSupportTicket('lead-1', 'admin-1', {
        status: 'RESOLVED',
        notes: 'Refund processed to wallet.',
      });

      expect(res.status).toBe('RESOLVED');
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'user-99',
        expect.objectContaining({
          type: NotificationType.SUPPORT,
          saveInApp: true,
          data: expect.objectContaining({
            ticketId: 'lead-1',
            status: 'RESOLVED',
            route: '/support/tickets/lead-1',
          }),
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:user-99',
        'TICKET_STATUS_UPDATED',
        expect.objectContaining({
          ticketId: 'lead-1',
          status: 'RESOLVED',
        }),
      );
    });

    it('notifies user when admin assigns a support ticket to IN_PROGRESS', async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(null);
      db.dispute.findUnique.mockResolvedValue(null);
      db.leadCapture.findUnique.mockResolvedValue({
        id: 'lead-2',
        phone: '+919876543210',
        metadata: { userId: 'user-101', ticketNumber: 'TKT-101', status: 'OPEN' },
      });
      db.leadCapture.update.mockResolvedValue({
        id: 'lead-2',
        status: 'IN_PROGRESS',
      });

      db.user.findFirst.mockResolvedValueOnce({ id: 'user-101' });

      await adminService.assignSupportTicket('lead-2', 'admin-1', {
        assigneeId: 'ops-agent-1',
        assigneeName: 'Ops Agent 1',
      });

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'user-101',
        expect.objectContaining({
          type: NotificationType.SUPPORT,
          saveInApp: true,
          data: expect.objectContaining({
            ticketId: 'lead-2',
            status: 'IN_PROGRESS',
          }),
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:user-101',
        'TICKET_STATUS_UPDATED',
        expect.objectContaining({
          ticketId: 'lead-2',
          status: 'IN_PROGRESS',
        }),
      );
    });

    it('notifies reporter when DisputesService resolves a dispute', async () => {
      db.dispute.findUnique.mockResolvedValue({
        id: 'disp-1',
        tripId: 'trip-1',
        reporterId: 'user-55',
        status: 'OPEN',
        trip: { vendorId: 'v-1', driverId: 'd-1', vendor: {}, driver: {} },
      });
      db.dispute.update.mockResolvedValue({
        id: 'disp-1',
        tripId: 'trip-1',
        reporterId: 'user-55',
        accusedId: 'user-66',
        reason: 'PAYMENT',
        description: 'Fare mismatch',
        status: 'RESOLVED',
        resolution: 'Adjusted fare',
        resolvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        reporter: { fullName: 'Vendor One' },
        accused: { fullName: 'Driver One' },
      });

      await disputesService.resolveDispute('disp-1', 'admin-1', {
        status: 'RESOLVED' as any,
        resolutionText: 'Adjusted fare',
      });

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'user-55',
        expect.objectContaining({
          type: NotificationType.SUPPORT,
          saveInApp: true,
          data: expect.objectContaining({
            ticketId: 'disp-1',
            status: 'RESOLVED',
          }),
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:user-55',
        'TICKET_STATUS_UPDATED',
        expect.objectContaining({
          ticketId: 'disp-1',
          status: 'RESOLVED',
        }),
      );
    });

    it('persists Dispute feedback rating and transitions to CLOSED, and loads real updates timeline', async () => {
      db.dispute.findUnique.mockResolvedValue({
        id: 'disp-rate-1',
        tripId: 'trip-9',
        reporterId: 'user-55',
        status: 'RESOLVED',
      });
      db.dispute.findMany.mockResolvedValue([
        {
          id: 'disp-rate-1',
          tripId: 'trip-9',
          reporterId: 'user-55',
          reason: 'PAYMENT',
          description: 'Need receipt',
          status: 'RESOLVED',
          resolution: 'Sent receipt',
          rating: null,
          createdAt: new Date('2026-12-12T08:00:00.000Z'),
          updatedAt: new Date('2026-12-12T09:30:00.000Z'),
        },
      ]);
      db.dispute.update.mockResolvedValue({
        id: 'disp-rate-1',
        status: 'CLOSED',
        rating: 5,
        updatedAt: new Date('2026-12-12T10:00:00.000Z'),
      });
      db.auditLog.findMany.mockResolvedValue([
        {
          entityId: 'disp-rate-1',
          action: 'DISPUTE_FILED',
          metadata: {},
          createdAt: new Date('2026-12-12T08:00:00.000Z'),
        },
        {
          entityId: 'disp-rate-1',
          action: 'DISPUTE_RESOLVED',
          metadata: { resolution: 'Sent receipt' },
          createdAt: new Date('2026-12-12T09:30:00.000Z'),
        },
      ]);

      const rated = await disputesService.submitSupportQueryFeedback('disp-rate-1', 'user-55', {
        rating: 5,
        closeTicket: true,
      });

      expect(db.dispute.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'disp-rate-1' },
          data: expect.objectContaining({
            rating: 5,
            status: 'CLOSED',
          }),
        }),
      );
      expect(rated).toEqual(
        expect.objectContaining({
          id: 'disp-rate-1',
          rating: 5,
          status: 'CLOSED',
        }),
      );

      db.dispute.findMany.mockResolvedValueOnce([
        {
          id: 'disp-rate-1',
          tripId: 'trip-9',
          reporterId: 'user-55',
          reason: 'PAYMENT',
          description: 'Need receipt',
          status: 'CLOSED',
          resolution: 'Sent receipt',
          rating: 5,
          createdAt: new Date('2026-12-12T08:00:00.000Z'),
          updatedAt: new Date('2026-12-12T10:00:00.000Z'),
        },
      ]);

      const queries: any[] = await disputesService.getMySupportQueries('user-55');
      expect(queries).toHaveLength(1);
      expect(queries[0].rating).toBe(5);
      expect(queries[0].updates.length).toBeGreaterThanOrEqual(2);
    });

    it('notifies corporate owner on AdminService.assignSupportTicket and fleet linked user on FleetAdminOperationsService.updateSupportTicketStatus', async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue({
        id: 'corp-tkt-1',
        ticketNumber: 'CORP-101',
        raisedByUserId: 'corp-owner-7',
        createdByUserId: null,
        employee: null,
        metadata: {},
      });
      db.corporateSupportTicket.update.mockResolvedValue({
        id: 'corp-tkt-1',
        status: 'IN_PROGRESS',
      });

      await adminService.assignSupportTicket('corp-tkt-1', 'admin-1', {
        assigneeId: 'ops-2',
        assigneeName: 'Ops 2',
      });

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'corp-owner-7',
        expect.objectContaining({
          type: NotificationType.SUPPORT,
          saveInApp: true,
          data: expect.objectContaining({
            ticketId: 'corp-tkt-1',
            status: 'IN_PROGRESS',
          }),
        }),
      );

      const fleetModule: TestingModule = await Test.createTestingModule({
        providers: [
          FleetAdminOperationsService,
          { provide: DatabaseService, useValue: db },
          {
            provide: FleetNotificationsService,
            useValue: { createNotification: jest.fn().mockResolvedValue(undefined) },
          },
          {
            provide: FleetSupportService,
            useValue: { enrichAttachmentLinks: jest.fn(async (a: any) => a ?? []) },
          },
          { provide: FleetFinanceService, useValue: {} },
          { provide: NotificationsService, useValue: notifications },
        ],
      }).compile();
      const fleetOps = fleetModule.get<FleetAdminOperationsService>(FleetAdminOperationsService);

      db.fleetSupportTicket.findUnique.mockResolvedValue({
        id: 'flt-tkt-1',
        fleetId: 'fleet-1',
        createdById: 'fau-1',
        ticketNumber: 'FLT-101',
        category: 'PAYOUT',
        subject: 'Settling payout',
        description: 'Need update',
        status: FleetSupportTicketStatus.OPEN,
        attachments: [],
        messages: [],
        createdAt: new Date('2026-12-12T08:00:00.000Z'),
        updatedAt: new Date('2026-12-12T08:30:00.000Z'),
        createdBy: {
          id: 'fau-1',
          fullName: 'Fleet Admin',
          role: 'OWNER',
          email: 'fleetowner@adhocx.test',
          phone: '+919999888877',
        },
        fleet: {
          id: 'fleet-1',
          name: 'Swift Fleet',
          code: 'FLT001',
          ownerName: 'Fleet Owner',
          email: 'fleetowner@adhocx.test',
          phone: '+919999888877',
        },
      });
      db.fleetSupportTicket.update.mockResolvedValue({
        id: 'flt-tkt-1',
        fleetId: 'fleet-1',
        ticketCode: 'FLT-101',
        status: FleetSupportTicketStatus.RESOLVED,
        updatedAt: new Date(),
      });
      db.user.findFirst.mockResolvedValueOnce({ id: 'linked-user-77' });

      await fleetOps.updateSupportTicketStatus(
        'flt-tkt-1',
        { status: FleetSupportTicketStatus.RESOLVED },
        { id: 'admin-1', role: UserRole.ADMIN } as any,
      );

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        'linked-user-77',
        expect.objectContaining({
          type: NotificationType.SUPPORT,
          saveInApp: true,
          data: expect.objectContaining({
            ticketId: 'flt-tkt-1',
            status: FleetSupportTicketStatus.RESOLVED,
          }),
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:linked-user-77',
        'TICKET_STATUS_UPDATED',
        expect.objectContaining({
          ticketId: 'flt-tkt-1',
          status: FleetSupportTicketStatus.RESOLVED,
        }),
      );
    });
  });

  describe('Phase 10: Soft delete -> DISABLED status & reactivation on re-login', () => {
    let authService: AuthService;
    let db: any;
    let redis: any;
    let notifications: any;

    beforeEach(async () => {
      db = {
        $transaction: jest.fn(async (cb: any) => cb(db)),
        user: {
          findUnique: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
          delete: jest.fn(),
        },
        driver: {
          update: jest.fn(),
          delete: jest.fn(),
        },
        vendor: {
          delete: jest.fn(),
        },
        trip: { deleteMany: jest.fn() },
        auditLog: { create: jest.fn().mockResolvedValue({}) },
      };

      redis = {
        get: jest.fn().mockResolvedValue(null),
        set: jest.fn().mockResolvedValue(undefined),
        del: jest.fn().mockResolvedValue(undefined),
        blacklistToken: jest.fn().mockResolvedValue(undefined),
        revokeUserSessions: jest.fn().mockResolvedValue(undefined),
        unrevokeUser: jest.fn().mockResolvedValue(undefined),
        checkRateLimit: jest.fn().mockResolvedValue({ allowed: true, remaining: 5, resetAfter: 60 }),
      };

      notifications = {
        sendOtp: jest.fn().mockResolvedValue({ success: true }),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          AuthService,
          JwtService,
          { provide: DatabaseService, useValue: db },
          { provide: RedisService, useValue: redis },
          { provide: NotificationsService, useValue: notifications },
          {
            provide: ConfigService,
            useValue: {
              get: jest.fn((key: string) => {
                if (key === 'auth.jwtAccessSecret') return 'phase10_access_secret_key_for_test';
                if (key === 'auth.jwtRefreshSecret') return 'phase10_refresh_secret_key_for_test';
                if (key === 'auth.jwtAccessExpiresIn') return '15m';
                if (key === 'auth.jwtRefreshExpiresIn') return '7d';
                return null;
              }),
            },
          },
        ],
      }).compile();

      authService = module.get<AuthService>(AuthService);
    });

    it('soft-deletes account by marking status DISABLED and setting disabledAt without erasing DB records', async () => {
      db.user.findUnique.mockResolvedValue({
        id: 'usr-drv-1',
        phone: '+919876543210',
        email: null,
        role: UserRole.DRIVER,
        status: UserStatus.ACTIVE,
        driver: { id: 'drv-1' },
        vendor: null,
      });
      db.user.update.mockResolvedValue({ id: 'usr-drv-1', status: UserStatus.DISABLED });

      await authService.deleteAccount('usr-drv-1', 'jwt-token-xyz');

      expect(redis.blacklistToken).toHaveBeenCalledWith('jwt-token-xyz', 86400);
      expect(redis.revokeUserSessions).toHaveBeenCalledWith('usr-drv-1');
      expect(db.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'usr-drv-1' },
          data: expect.objectContaining({
            status: UserStatus.DISABLED,
            disabledAt: expect.any(Date),
          }),
        }),
      );
      expect(db.driver.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'drv-1' },
          data: { availabilityStatus: DriverAvailability.OFFLINE },
        }),
      );
      // Verify NO hard deletion occurred
      expect(db.user.delete).not.toHaveBeenCalled();
      expect(db.driver.delete).not.toHaveBeenCalled();
      expect(db.trip.deleteMany).not.toHaveBeenCalled();
    });

    it('allows OTP login request for DISABLED account and issues ACCOUNT_DISABLED reactivation challenge on OTP verify, then reactivates', async () => {
      const disabledUser = {
        id: 'usr-vnd-1',
        phone: '+919988776655',
        email: 'vendor@example.com',
        role: UserRole.VENDOR,
        status: UserStatus.DISABLED,
        disabledAt: new Date('2026-12-10T10:00:00Z'),
        vendor: { id: 'vnd-1', verificationStatus: 'VERIFIED' },
        driver: null,
      };
      db.user.findFirst.mockResolvedValue(disabledUser);

      // Step 1: Request OTP succeeds for disabled account on sign-in
      const otpRes = await authService.requestOtp({
        phone: '+919988776655',
        isRegister: false,
      });
      const sentOtp = notifications.sendOtp.mock.calls[0][0].otp;
      redis.get.mockResolvedValueOnce(sentOtp);
      db.user.findFirst.mockResolvedValue(disabledUser);

      // Step 2: verifyOtp throws ForbiddenException with ACCOUNT_DISABLED + reactivationToken
      let capturedError: any = null;
      try {
        await authService.verifyOtp({
          requestId: otpRes.requestId,
          phone: '+919988776655',
          otp: sentOtp,
          isRegister: false,
        });
      } catch (err) {
        capturedError = err;
      }

      expect(capturedError).toBeInstanceOf(ForbiddenException);
      const errBody = capturedError.getResponse();
      expect(errBody.code).toBe('ACCOUNT_DISABLED');
      expect(errBody.reactivationEligible).toBe(true);
      expect(errBody.details.reactivationToken).toEqual(expect.any(String));

      // Verify HttpExceptionFilter preserves code & reactivationToken in HTTP JSON response
      const filter = new HttpExceptionFilter();
      const jsonSpy = jest.fn();
      const statusSpy = jest.fn().mockReturnValue({ json: jsonSpy });
      filter.catch(capturedError, {
        switchToHttp: () => ({
          getResponse: () => ({ status: statusSpy }),
        }),
      } as any);
      expect(statusSpy).toHaveBeenCalledWith(403);
      expect(jsonSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.objectContaining({
            code: 'ACCOUNT_DISABLED',
            details: expect.objectContaining({
              code: 'ACCOUNT_DISABLED',
              reactivationToken: errBody.details.reactivationToken,
            }),
          }),
        }),
      );

      // Step 3: reactivateAccount restores ACTIVE status and returns JWT session
      db.user.findUnique.mockResolvedValue(disabledUser);
      const reactivatedUser = {
        ...disabledUser,
        status: UserStatus.ACTIVE,
        disabledAt: null,
      };
      db.user.update.mockResolvedValue(reactivatedUser);

      const authResponse = await authService.reactivateAccount(errBody.details.reactivationToken);
      expect(db.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'usr-vnd-1' },
          data: { status: UserStatus.ACTIVE, disabledAt: null },
        }),
      );
      expect(redis.unrevokeUser).toHaveBeenCalledWith('usr-vnd-1');
      expect(authResponse.accessToken).toEqual(expect.any(String));
      expect(authResponse.user.id).toBe('usr-vnd-1');
    });

    it('rejects reactivation if admin has SUSPENDED the user or if token is invalid', async () => {
      await expect(authService.reactivateAccount('not-a-valid-token')).rejects.toThrow(
        UnauthorizedException,
      );

      const suspendedUser = {
        id: 'usr-susp-1',
        role: UserRole.DRIVER,
        status: UserStatus.SUSPENDED,
        driver: { id: 'drv-susp', verificationStatus: 'SUSPENDED' },
        vendor: null,
      };
      // Sign a reactivation token with the internal secret via JwtService
      const jwtService = new JwtService();
      const forgedReactivateToken = await jwtService.signAsync(
        { id: 'usr-susp-1', sub: 'usr-susp-1', purpose: 'ACCOUNT_REACTIVATION' },
        { secret: 'phase10_access_secret_key_for_test:reactivate', expiresIn: '10m' },
      );
      db.user.findUnique.mockResolvedValue(suspendedUser);

      await expect(authService.reactivateAccount(forgedReactivateToken)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('JwtAuthGuard rejects DISABLED account via DB fallback when Redis is absent', async () => {
      const guardJwt = new JwtService();
      const guardConfig = {
        get: jest.fn((key: string) =>
          key === 'auth.jwtAccessSecret' ? 'phase10_access_secret_key_for_test' : undefined,
        ),
      } as any;
      const guardDb = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ status: UserStatus.DISABLED }),
        },
      } as any;
      const guard = new JwtAuthGuard(guardJwt, guardConfig, undefined, undefined, guardDb);
      const token = await guardJwt.signAsync(
        { id: 'usr-disabled-1', sub: 'usr-disabled-1', role: UserRole.DRIVER },
        { secret: 'phase10_access_secret_key_for_test', expiresIn: '10m' },
      );

      const mockCtx: any = {
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'GET',
            path: '/drivers/me',
            headers: { authorization: `Bearer ${token}` },
          }),
        }),
      };

      await expect(guard.canActivate(mockCtx)).rejects.toThrow(UnauthorizedException);
      expect(guardDb.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'usr-disabled-1' } }),
      );
    });
  });
});
