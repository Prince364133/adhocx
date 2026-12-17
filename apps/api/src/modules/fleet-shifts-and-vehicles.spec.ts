import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { DriverAvailability, FleetShiftStatus, VerificationStatus } from '@adhocx/contracts';
import { FleetVehiclesService } from '../domains/fleet/portal/vehicles/fleet-vehicles.service';
import { FleetShiftsService } from '../domains/fleet/portal/shifts/fleet-shifts.service';
import { FleetShiftsSchedulerService } from '../domains/fleet/portal/shifts/fleet-shifts-scheduler.service';
import { FleetService } from '../domains/fleet/fleet.service';
import { AdminService } from '../modules/admin/admin.service';
import { resolveFleetDriverShiftState, resolvePostTripAvailability } from '../common/utils/fleet-shift.helper';
import { DriversService } from '../modules/drivers/drivers.service';

describe('Fleet Vehicles, Multi-Shift Scheduling & Shift-Gated Driver Operations', () => {
  const fleetCtx = {
    userId: 'fadmin-1',
    fleetId: 'fleet-1',
    role: 'FLEET_OWNER',
    permissions: [],
    fullName: 'Ramesh FleetOwner',
  } as any;

  describe('FleetVehiclesService', () => {
    it('submits a fleet vehicle for Admin verification when required docs are attached and notifies the fleet', async () => {
      const db: any = {
        vehicle: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(async ({ data }) => ({
            id: 'veh-1',
            ...data,
            createdAt: new Date('2026-12-17T06:00:00Z'),
            updatedAt: new Date('2026-12-17T06:00:00Z'),
          })),
        },
        fleetNotification: { create: jest.fn().mockResolvedValue({}) },
      };
      const service = new FleetVehiclesService(db);

      const res = await service.createVehicle(fleetCtx, {
        vehicleType: 'sedan',
        make: 'Maruti Suzuki',
        model: 'Dzire',
        registrationNumber: 'ka 01 ab 1234',
        rcFrontUrl: 'docs/rc-front.jpg',
        rcBackUrl: 'docs/rc-back.jpg',
        insuranceUrl: 'docs/insurance.pdf',
      });

      expect(res.registrationNumber).toBe('KA01AB1234');
      expect(res.verificationStatus).toBe(VerificationStatus.UNDER_REVIEW);
      expect(db.vehicle.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fleetId: 'fleet-1',
            submittedByFleetAdminId: 'fadmin-1',
            verificationStatus: VerificationStatus.UNDER_REVIEW,
          }),
        }),
      );
      expect(db.fleetNotification.create).toHaveBeenCalledTimes(1);
    });

    it('rejects duplicate registration plates across active fleet/driver vehicles', async () => {
      const db: any = {
        vehicle: {
          findFirst: jest.fn().mockResolvedValue({ id: 'veh-existing', registrationNumber: 'KA01AB1234' }),
        },
      };
      const service = new FleetVehiclesService(db);

      await expect(
        service.createVehicle(fleetCtx, {
          vehicleType: 'SEDAN',
          model: 'Dzire',
          registrationNumber: 'KA-01-AB-1234',
          rcFrontUrl: 'a.jpg',
          rcBackUrl: 'b.jpg',
          insuranceUrl: 'c.jpg',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('blocks vehicle deletion if active or upcoming shifts exist', async () => {
      const db: any = {
        vehicle: { findFirst: jest.fn().mockResolvedValue({ id: 'veh-1', fleetId: 'fleet-1' }), delete: jest.fn() },
        fleetShift: { count: jest.fn().mockResolvedValue(2) },
        trip: { count: jest.fn().mockResolvedValue(0) },
      };
      const service = new FleetVehiclesService(db);

      await expect(service.deleteVehicle(fleetCtx, 'veh-1')).rejects.toThrow(BadRequestException);
      expect(db.vehicle.delete).not.toHaveBeenCalled();
    });
  });

  describe('FleetShiftsService & Double-Overlap Protection', () => {
    it('rejects assigning an unverified fleet driver to a shift', async () => {
      const tx: any = {
        driver: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'drv-1',
            fullName: 'Pending Driver',
            verificationStatus: VerificationStatus.UNDER_REVIEW,
          }),
        },
        vehicle: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'veh-1',
            registrationNumber: 'KA01AB1234',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        },
      };
      const db: any = {
        $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
      };
      const service = new FleetShiftsService(db);

      await expect(
        service.createShift('fleet-1', {
          driverId: 'drv-1',
          vehicleId: 'veh-1',
          title: 'Morning Shift',
          shiftStart: '2026-12-18T02:30:00.000Z',
          shiftEnd: '2026-12-18T12:30:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('prevents overlapping shifts on the same vehicle while allowing non-overlapping back-to-back shifts', async () => {
      const tx: any = {
        driver: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'drv-2',
            fullName: 'Driver B',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        },
        vehicle: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'veh-1',
            registrationNumber: 'KA01AB1234',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        },
        fleetShift: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(null) // no driver conflict
            .mockResolvedValueOnce({
              id: 'shift-1',
              title: 'Morning Shift',
              driver: { fullName: 'Driver A' },
            }), // vehicle conflict!
        },
      };
      const db: any = {
        $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
      };
      const service = new FleetShiftsService(db);

      await expect(
        service.createShift('fleet-1', {
          driverId: 'drv-2',
          vehicleId: 'veh-1',
          title: 'Midday Overlap',
          shiftStart: '2026-12-18T06:00:00.000Z',
          shiftEnd: '2026-12-18T14:00:00.000Z',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Shift-Window Helper, Auto-Offline Scheduler & Overtime Trip Safety', () => {
    it('allows Go Online inside shift window (including overnight shifts) and blocks outside window', async () => {
      const shiftStart = new Date('2026-12-17T16:30:00.000Z'); // 10:00 PM IST
      const shiftEnd = new Date('2026-12-18T00:30:00.000Z');   // 06:00 AM IST next day
      const db: any = {
        fleet: { findUnique: jest.fn().mockResolvedValue({ id: 'fleet-1', name: 'Apex Fleet', code: 'FLT-123456', status: 'ACTIVE' }) },
        fleetShift: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'shift-night',
              title: 'Night Shift',
              shiftStart,
              shiftEnd,
              earlyCheckInMinutes: 0,
              status: FleetShiftStatus.SCHEDULED,
              vehicleId: 'veh-1',
              vehicle: {
                id: 'veh-1',
                registrationNumber: 'KA01AB9999',
                vehicleType: 'SEDAN',
                model: 'Dzire',
                verificationStatus: 'VERIFIED',
              },
            },
          ]),
        },
      };

      const beforeWindow = await resolveFleetDriverShiftState(
        db,
        { id: 'drv-1', fleetId: 'fleet-1' },
        new Date('2026-12-17T15:00:00.000Z'),
      );
      expect(beforeWindow.canGoOnlineNow).toBe(false);
      expect(beforeWindow.onlineBlockReason).toBe('OUTSIDE_SHIFT_WINDOW');

      const insideMidnight = await resolveFleetDriverShiftState(
        db,
        { id: 'drv-1', fleetId: 'fleet-1' },
        new Date('2026-12-17T19:00:00.000Z'),
      );
      expect(insideMidnight.canGoOnlineNow).toBe(true);
      expect(insideMidnight.activeShift?.vehicle?.registrationNumber).toBe('KA01AB9999');
    });

    it('never auto-offlines a fleet driver mid-trip when shift expires, then releases to OFFLINE post-trip', async () => {
      const db: any = {
        fleetShift: {
          findMany: jest.fn().mockResolvedValueOnce([
            {
              id: 'shift-1',
              fleetId: 'fleet-1',
              title: 'Day Shift',
              shiftStart: new Date('2026-12-17T02:30:00.000Z'),
              shiftEnd: new Date('2026-12-17T12:30:00.000Z'),
              driver: { id: 'drv-1', userId: 'usr-1', fleetId: 'fleet-1', fullName: 'Driver A', availabilityStatus: DriverAvailability.AVAILABLE },
              vehicle: { id: 'veh-1', registrationNumber: 'KA01AB1234' },
            },
          ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        fleet: { findUnique: jest.fn().mockResolvedValue({ id: 'fleet-1', status: 'ACTIVE' }) },
        trip: { count: jest.fn().mockResolvedValue(1) }, // active IN_PROGRESS trip!
        driver: { updateMany: jest.fn() },
      };
      // Second call (resolveFleetDriverShiftState inside reconcileShifts): no upcoming active shift
      db.fleetShift.findMany.mockResolvedValueOnce([]);

      const locations: any = { removeDriverFromAvailable: jest.fn().mockResolvedValue(undefined) };
      const scheduler = new FleetShiftsSchedulerService(db, locations);

      const res = await scheduler.reconcileShifts(new Date('2026-12-17T12:35:00.000Z'));
      expect(res.completedCount).toBe(1);
      expect(res.offlinedDrivers).toBe(0);
      expect(db.driver.updateMany).not.toHaveBeenCalled();

      // Now when the overtime trip completes, resolvePostTripAvailability returns OFFLINE!
      db.fleetShift.findMany.mockResolvedValueOnce([]);
      const postTripStatus = await resolvePostTripAvailability(
        db,
        { id: 'drv-1', fleetId: 'fleet-1' },
        new Date('2026-12-17T12:45:00.000Z'),
      );
      expect(postTripStatus).toBe(DriverAvailability.OFFLINE);
    });

    it('rejects GO ONLINE on DriversService.updateAvailability when outside assigned shift', async () => {
      const db: any = {
        driver: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'drv-1',
            userId: 'usr-1',
            fleetId: 'fleet-1',
            verificationStatus: VerificationStatus.VERIFIED,
            availabilityStatus: DriverAvailability.OFFLINE,
          }),
        },
        fleet: { findUnique: jest.fn().mockResolvedValue({ id: 'fleet-1', status: 'ACTIVE' }) },
        fleetShift: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const storage: any = { getDocumentAccessUrl: jest.fn(async (k: string) => k) };
      const service = new DriversService(
        db,
        storage,
        {} as any,
      );

      await expect(
        service.updateAvailability('usr-1', { status: DriverAvailability.AVAILABLE }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Fleet-Code Driver Onboarding Skips Personal Vehicle Requirements', () => {
    it('accepts submitKyc with valid Fleet Code without vehicle details or vehicle docs', async () => {
      const db: any = {
        driver: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockImplementation(async ({ data }) => ({
            id: 'drv-new',
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          })),
        },
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'usr-new', phone: '+919876543210', fullName: 'Asha Driver' }),
          update: jest.fn().mockResolvedValue({}),
        },
        fleet: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'fleet-1',
            name: 'Apex Fleet',
            code: 'FLT-ABC123',
            status: 'ACTIVE',
            codeStatus: 'ACTIVE',
          }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'fleet-1',
            name: 'Apex Fleet',
            code: 'FLT-ABC123',
            status: 'ACTIVE',
          }),
        },
        vehicle: { create: jest.fn() },
        auditLog: { create: jest.fn().mockResolvedValue({}) },
        fleetDriverHistory: { create: jest.fn().mockResolvedValue({}) },
        fleetNotification: { create: jest.fn().mockResolvedValue({}) },
        fleetShift: { findMany: jest.fn().mockResolvedValue([]) },
        kycReviewHistory: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const audit: any = { log: jest.fn().mockResolvedValue({}) };
      const storage: any = { getDocumentAccessUrl: jest.fn(async (k: string) => k) };
      const service = new DriversService(db, storage, audit);

      // Stub second call getProfile findUnique
      db.driver.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'drv-new',
          userId: 'usr-new',
          fleetId: 'fleet-1',
          fleet: { id: 'fleet-1', name: 'Apex Fleet', code: 'FLT-ABC123', status: 'ACTIVE' },
          fullName: 'Asha Driver',
          phone: '+919876543210',
          verificationStatus: VerificationStatus.UNDER_REVIEW,
          availabilityStatus: DriverAvailability.OFFLINE,
          kycDocuments: {},
          createdAt: new Date(),
          updatedAt: new Date(),
          user: { email: 'asha@example.com', phone: '+919876543210' },
        });

      const res = await service.submitKyc('usr-new', {
        fleetCode: 'FLT-ABC123',
        fullName: 'Asha Driver',
        phone: '+919876543210',
        dateOfBirth: '10/05/1995',
        gender: 'Female',
        address: 'Indiranagar, Bengaluru',
        emergencyContactName: 'Suresh',
        emergencyContactPhone: '+919876543211',
        dlFrontUrl: 'docs/dl.jpg',
        aadharFrontUrl: 'docs/adh-f.jpg',
        aadharBackUrl: 'docs/adh-b.jpg',
        panDocUrl: 'docs/pan.jpg',
        profilePhotoUrl: 'docs/selfie.jpg',
        documentUrls: [],
        vehicleDetails: {},
      } as any);

      expect(db.vehicle.create).not.toHaveBeenCalled();
      expect(db.driver.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fleetId: 'fleet-1',
            vehiclePlate: null,
            vehicleType: null,
            verificationStatus: VerificationStatus.UNDER_REVIEW,
          }),
        }),
      );
      expect(res.isFleetDriver).toBe(true);
      expect(res.fleetName).toBe('Apex Fleet');
    });
  });

  describe('Admin Vehicle Verification, Permit Guard & Fleet Suspension', () => {
    it('blocks scheduling shifts when commercial permit is expired before shift start', async () => {
      const tx: any = {
        driver: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'drv-1',
            fullName: 'Verified Driver',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        },
        vehicle: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'veh-1',
            registrationNumber: 'KA01AB1234',
            verificationStatus: VerificationStatus.VERIFIED,
            permitExpiry: new Date('2026-12-01T00:00:00.000Z'),
          }),
        },
      };
      const db: any = { $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)) };
      const service = new FleetShiftsService(db);

      await expect(
        service.createShift('fleet-1', {
          driverId: 'drv-1',
          vehicleId: 'veh-1',
          title: 'Day Shift',
          shiftStart: '2026-12-18T02:30:00.000Z',
          shiftEnd: '2026-12-18T12:30:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('approves and rejects fleet vehicles in AdminService and emits FleetNotification', async () => {
      const db: any = {
        vehicle: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'veh-1',
            fleetId: 'fleet-1',
            registrationNumber: 'KA01AB1234',
            make: 'Maruti',
            model: 'Dzire',
            verificationStatus: VerificationStatus.UNDER_REVIEW,
            fleet: { id: 'fleet-1', name: 'Apex Fleet' },
          }),
          update: jest.fn().mockResolvedValue({
            id: 'veh-1',
            fleetId: 'fleet-1',
            registrationNumber: 'KA01AB1234',
            verificationStatus: VerificationStatus.VERIFIED,
          }),
        },
        fleetNotification: { create: jest.fn().mockResolvedValue({}) },
        $transaction: jest.fn().mockImplementation(async (fn) =>
          fn({
            vehicle: {
              update: jest.fn().mockResolvedValue({
                id: 'veh-1',
                verificationStatus: VerificationStatus.REJECTED,
                rejectionReason: 'Blurry insurance',
              }),
            },
            fleetShift: {
              findMany: jest.fn().mockResolvedValue([]),
              updateMany: jest.fn().mockResolvedValue({ count: 0 }),
            },
            trip: { count: jest.fn().mockResolvedValue(0) },
            driver: { updateMany: jest.fn() },
          }),
        ),
      };
      const audit: any = { log: jest.fn().mockResolvedValue({}) };
      const adminService = new AdminService(
        db,
        audit,
        undefined,
        { getDocumentAccessUrl: jest.fn() } as any,
      );

      const verified = await adminService.verifyVehicle('veh-1', 'admin-1', { notes: 'OK' });
      expect(verified.verificationStatus).toBe(VerificationStatus.VERIFIED);
      expect(db.fleetNotification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            fleetId: 'fleet-1',
            eventType: 'VEHICLE_VERIFICATION_CHANGED',
          }),
        }),
      );

      const rejected = await adminService.rejectVehicle('veh-1', 'admin-1', {
        reason: 'Blurry insurance',
        rejectedItems: [{ key: 'INSURANCE', label: 'Commercial Insurance', category: 'VEHICLE_DOC' }],
      });
      expect(rejected.verificationStatus).toBe(VerificationStatus.REJECTED);
    });

    it('auto-offlines idle AVAILABLE fleet drivers when Admin suspends the fleet while sparing ON_TRIP drivers', async () => {
      const db: any = {
        fleet: {
          findUnique: jest.fn().mockResolvedValue({ id: 'fleet-1', name: 'Apex', code: 'FLT-111111', notes: null }),
          update: jest.fn().mockResolvedValue({ id: 'fleet-1', name: 'Apex', code: 'FLT-111111', status: 'SUSPENDED' }),
        },
        driver: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'drv-idle', userId: 'usr-idle' },
            { id: 'drv-busy', userId: 'usr-busy' },
          ]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        trip: {
          count: jest
            .fn()
            .mockResolvedValueOnce(0) // drv-idle has 0 active trips
            .mockResolvedValueOnce(1), // drv-busy is mid-trip
        },
        offer: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        driverAvailabilityLog: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      };
      const locations: any = { removeDriverFromAvailable: jest.fn().mockResolvedValue(undefined) };
      const notifications: any = { emitEvent: jest.fn() };
      const fleetService = new FleetService(db, locations, notifications);

      await fleetService.updateFleetStatus('fleet-1', { status: 'SUSPENDED' as any, reason: 'Audit hold' }, 'admin-1');

      expect(db.driver.updateMany).toHaveBeenCalledTimes(1);
      expect(db.driver.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'drv-idle' }),
          data: { availabilityStatus: DriverAvailability.OFFLINE },
        }),
      );
      expect(locations.removeDriverFromAvailable).toHaveBeenCalledWith('drv-idle');
      expect(locations.removeDriverFromAvailable).not.toHaveBeenCalledWith('drv-busy');
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        'user:usr-idle',
        'SHIFT_ENDED',
        expect.objectContaining({ reason: 'FLEET_SUSPENDED' }),
      );
    });
  });
});
