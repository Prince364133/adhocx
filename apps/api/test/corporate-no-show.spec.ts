import "reflect-metadata";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import {
  CorporateNoShowService,
  NO_SHOW_MONTHLY_LIMIT,
} from "../src/domains/corporate/no-shows/corporate-no-show.service";
import { RouteSolverService } from "../src/domains/corporate/routing/route-solver.service";
import { IST_OFFSET_MINUTES } from "../src/domains/corporate/replanning/cutoff-policy";

describe("CorporateNoShowService (Task 4 monthly no-show policy)", () => {
  let service: CorporateNoShowService;
  let db: any;
  let audit: any;
  let notifications: any;

  const currentMonthKey = CorporateNoShowService.istMonthKey();
  const [cy, cm] = currentMonthKey.split("-").map(Number);
  // An instant comfortably inside the current IST month.
  const inMonth = new Date(Date.UTC(cy, cm - 1, 15, 6, 0, 0));

  const employee = { id: "emp-1", tenantId: "tenant-1", officeId: "office-1" };

  const pendingRequest = {
    id: "req-1",
    tenantId: "tenant-1",
    employeeId: "emp-1",
    monthKey: currentMonthKey,
    explanation: "I will not miss future pickups",
    status: "PENDING",
    noShowCountAtDecision: null,
    reviewedById: null,
    reviewedAt: null,
    managerNotes: null,
    submittedAt: new Date(),
    updatedAt: new Date(),
    employee: { id: "emp-1", officeId: "office-1" },
  };

  beforeEach(() => {
    db = {
      corporateEmployee: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      corporateRouteStop: {
        count: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn(),
      },
      corporateNoShowReactivationRequest: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn((cb: any) => cb(db)),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    notifications = { sendPushToUser: jest.fn().mockResolvedValue(undefined) };
    service = new CorporateNoShowService(db, audit, notifications);
  });

  describe("IST calendar-month helpers", () => {
    it("computes the IST month key across the UTC/IST boundary", () => {
      // 2026-11-30T18:29:59Z is still 2026-11-30 23:59:59 IST.
      expect(
        CorporateNoShowService.istMonthKey(new Date("2026-11-30T18:29:59Z")),
      ).toBe("2026-11");
      // 2026-11-30T18:30:00Z is 2026-12-01 00:00:00 IST.
      expect(
        CorporateNoShowService.istMonthKey(new Date("2026-11-30T18:30:00Z")),
      ).toBe("2026-12");
    });

    it("month bounds cover the IST month in UTC", () => {
      const { start, end } = CorporateNoShowService.istMonthBounds("2026-11");
      // Nov 1 00:00 IST == Oct 31 18:30 UTC; Dec 1 00:00 IST == Nov 30 18:30 UTC.
      expect(start.toISOString()).toBe("2026-10-31T18:30:00.000Z");
      expect(end.toISOString()).toBe("2026-11-30T18:30:00.000Z");
      expect(IST_OFFSET_MINUTES).toBe(330);
    });

    it("rejects invalid month keys", () => {
      expect(() => CorporateNoShowService.istMonthBounds("2026-13")).toThrow(
        BadRequestException,
      );
      expect(() => CorporateNoShowService.istMonthBounds("bogus")).toThrow(
        BadRequestException,
      );
    });
  });

  describe("monthly counting", () => {
    it("counts only NO_SHOW stops inside the IST month bounds", async () => {
      db.corporateRouteStop.count.mockResolvedValue(2);
      const count = await service.getMonthlyNoShowCount(
        "tenant-1",
        "emp-1",
        currentMonthKey,
      );
      expect(count).toBe(2);
      const where = db.corporateRouteStop.count.mock.calls[0][0].where;
      expect(where.status).toBe("NO_SHOW");
      expect(where.employeeId).toBe("emp-1");
      expect(where.route).toEqual({ tenantId: "tenant-1" });
      // Event instant: actualDepartureTime, falling back to updatedAt.
      expect(where.OR).toHaveLength(2);
      expect(where.OR[0].actualDepartureTime.gte).toBeInstanceOf(Date);
      expect(where.OR[1].actualDepartureTime).toBeNull();
    });
  });

  describe("block state", () => {
    it("is not blocked below the limit", async () => {
      db.corporateRouteStop.count.mockResolvedValue(NO_SHOW_MONTHLY_LIMIT - 1);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.blocked).toBe(false);
      expect(state.monthlyCount).toBe(2);
      expect(state.limit).toBe(3);
    });

    it("blocks at exactly the monthly limit", async () => {
      db.corporateRouteStop.count.mockResolvedValue(NO_SHOW_MONTHLY_LIMIT);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.blocked).toBe(true);
    });

    it("approval resets the effective monthly count to zero immediately", async () => {
      // 4 raw no-shows, approved at count 3 -> effective count is 1 -> eligible.
      db.corporateRouteStop.count.mockResolvedValue(4);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 3,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(1);
      expect(state.baseline).toBe(3);
      expect(state.blocked).toBe(false);
    });

    it("effective count is exactly zero right after an approval at the limit", async () => {
      // Blocked at 3, approved at 3 -> counter restarts from zero.
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 3,
      });
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: false,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(0);
      expect(state.blocked).toBe(false);
    });

    it("pending and rejected requests never create a reset baseline", async () => {
      // Only APPROVED rows feed getApprovalBaseline; PENDING/REJECTED/EXPIRED
      // leave the raw count fully effective.
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(3);
      expect(state.blocked).toBe(true);
    });

    it("re-blocks after 3 additional no-shows post-approval", async () => {
      // Approved at 3; raw count 6 -> effective 3 -> blocked again.
      db.corporateRouteStop.count.mockResolvedValue(6);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 3,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(3);
      expect(state.blocked).toBe(true);
    });

    it("a second approval lifts the block again using the newer baseline", async () => {
      // Latest approval snapshot is 6; raw count is 7 -> effective 1 -> eligible.
      db.corporateRouteStop.count.mockResolvedValue(7);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 6,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(1);
      expect(state.blocked).toBe(false);
    });

    it("resets the monthly count in a new month for an unblocked employee", async () => {
      // Next month: zero NO_SHOW stops and no carried block => unblocked.
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: false,
      });
      const nextMonth = new Date(Date.UTC(cy, cm, 15, 6, 0, 0)); // ~next month mid
      const state = await service.getBlockState("tenant-1", "emp-1", nextMonth);
      expect(state.blocked).toBe(false);
      expect(state.monthlyCount).toBe(0);
      const where = db.corporateRouteStop.count.mock.calls[0][0].where;
      const range = where.OR[0].actualDepartureTime;
      expect(range.gte.getTime()).toBeLessThan(range.lt.getTime());
    });
  });

  describe("persistent block across month boundary", () => {
    it("remains blocked in a new month while the durable flag is set", async () => {
      // December: monthly count reset to zero, but the November block persists.
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });
      const nextMonth = new Date(Date.UTC(cy, cm, 15, 6, 0, 0));
      const state = await service.getBlockState("tenant-1", "emp-1", nextMonth);
      expect(state.monthlyCount).toBe(0);
      expect(state.persistentBlock).toBe(true);
      expect(state.blocked).toBe(true);
    });

    it("persists the durable flag when the monthly trigger fires", async () => {
      db.corporateRouteStop.count.mockResolvedValue(NO_SHOW_MONTHLY_LIMIT);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: false,
      });
      db.corporateEmployee.updateMany.mockResolvedValue({ count: 1 });

      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);

      expect(state.blocked).toBe(true);
      expect(db.corporateEmployee.updateMany).toHaveBeenCalledWith({
        where: {
          id: "emp-1",
          tenantId: "tenant-1",
          noShowAccessBlocked: false,
        },
        data: expect.objectContaining({ noShowAccessBlocked: true }),
      });
    });

    it("does not rewrite the flag when it is already set", async () => {
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });

      await service.getBlockState("tenant-1", "emp-1", inMonth);

      expect(db.corporateEmployee.updateMany).not.toHaveBeenCalled();
    });

    it("batch lookup includes flagged employees with zero current-month no-shows", async () => {
      db.corporateRouteStop.groupBy.mockResolvedValue([]);
      db.corporateNoShowReactivationRequest.findMany.mockResolvedValue([]);
      db.corporateEmployee.findMany.mockResolvedValue([{ id: "emp-carried" }]);

      const blocked = await service.getBlockedEmployeeIds("tenant-1", [
        "emp-carried",
        "emp-fresh",
      ]);

      expect(blocked).toEqual(new Set(["emp-carried"]));
      expect(db.corporateEmployee.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ noShowAccessBlocked: true }),
        }),
      );
    });

    it("expiry of a pending request never lifts the persistent block", async () => {
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });

      await service.expireStalePending("tenant-1");
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);

      expect(state.blocked).toBe(true);
      // Expiry only touches reactivation requests — never the employee flag.
      expect(db.corporateEmployee.updateMany).not.toHaveBeenCalled();
    });

    it("rejection leaves the employee blocked", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateNoShowReactivationRequest.findUnique.mockResolvedValue({
        ...pendingRequest,
        status: "REJECTED",
      });
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });

      await service.rejectRequest("tenant-1", "req-1", "mgr-1");

      // Rejection writes only the request row — the block flag is untouched.
      expect(db.corporateEmployee.updateMany).not.toHaveBeenCalled();
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.blocked).toBe(true);
    });
  });

  describe("batch block lookup", () => {
    it("returns only the blocked subset of employee ids", async () => {
      db.corporateRouteStop.groupBy.mockResolvedValue([
        { employeeId: "emp-blocked", _count: { _all: 3 } },
        { employeeId: "emp-ok", _count: { _all: 1 } },
      ]);
      db.corporateNoShowReactivationRequest.findMany.mockResolvedValue([]);

      const blocked = await service.getBlockedEmployeeIds("tenant-1", [
        "emp-blocked",
        "emp-ok",
        "emp-none",
      ]);

      expect(blocked).toEqual(new Set(["emp-blocked"]));
      const groupWhere = db.corporateRouteStop.groupBy.mock.calls[0][0].where;
      expect(groupWhere.employeeId).toEqual({
        in: ["emp-blocked", "emp-ok", "emp-none"],
      });
      expect(groupWhere.status).toBe("NO_SHOW");
    });

    it("applies approval baselines per employee in batch", async () => {
      db.corporateRouteStop.groupBy.mockResolvedValue([
        { employeeId: "emp-a", _count: { _all: 6 } },
        { employeeId: "emp-b", _count: { _all: 5 } },
      ]);
      db.corporateNoShowReactivationRequest.findMany.mockResolvedValue([
        // reviewedAt desc: emp-a latest baseline 3, emp-b baseline 5.
        {
          employeeId: "emp-a",
          noShowCountAtDecision: 3,
          reviewedAt: new Date("2026-11-20"),
        },
        {
          employeeId: "emp-b",
          noShowCountAtDecision: 5,
          reviewedAt: new Date("2026-11-21"),
        },
      ]);

      const blocked = await service.getBlockedEmployeeIds("tenant-1", [
        "emp-a",
        "emp-b",
      ]);
      // emp-a: 6 >= 3+3 -> blocked; emp-b: 5 < 5+3 -> eligible.
      expect(blocked).toEqual(new Set(["emp-a"]));
    });

    it("returns an empty set for an empty id list without querying", async () => {
      const blocked = await service.getBlockedEmployeeIds("tenant-1", []);
      expect(blocked.size).toBe(0);
      expect(db.corporateRouteStop.groupBy).not.toHaveBeenCalled();
    });
  });

  describe("assertEmployeeAllocatable", () => {
    it("throws ForbiddenException for a blocked employee", async () => {
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      await expect(
        service.assertEmployeeAllocatable("tenant-1", "emp-1", inMonth),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("passes for an eligible employee and for null employeeId", async () => {
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      await expect(
        service.assertEmployeeAllocatable("tenant-1", "emp-1", inMonth),
      ).resolves.toBeUndefined();
      await expect(
        service.assertEmployeeAllocatable("tenant-1", null, inMonth),
      ).resolves.toBeUndefined();
    });
  });

  describe("employee self-service", () => {
    it("lists own no-shows scoped to the resolved employee", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      db.corporateRouteStop.count.mockResolvedValue(1);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateRouteStop.findMany.mockResolvedValue([]);
      db.corporateNoShowReactivationRequest.findMany.mockResolvedValue([
        {
          ...pendingRequest,
          submittedAt: new Date("2026-12-02T09:24:00.000Z"),
        },
      ]);

      const result = await service.listMyNoShows("user-emp-1");

      expect(db.corporateEmployee.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: "user-emp-1",
            isActive: true,
          }),
        }),
      );
      expect(result.monthlyCount).toBe(1);
      expect(result.blocked).toBe(false);
      expect(result.history).toEqual([]);
      expect(result.reactivation).toBeNull();
      expect(result.reactivationRequests).toHaveLength(1);
      expect(result.reactivationRequests[0]).toEqual(
        expect.objectContaining({
          id: "req-1",
          explanation: pendingRequest.explanation,
          status: "PENDING",
        }),
      );
      expect(
        db.corporateNoShowReactivationRequest.findMany,
      ).toHaveBeenCalledWith({
        where: { tenantId: "tenant-1", employeeId: "emp-1" },
        orderBy: { submittedAt: "desc" },
        take: 100,
      });
    });

    it("404s when the user has no active employee profile", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(null);
      await expect(service.listMyNoShows("user-x")).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("submits a PENDING reactivation only while blocked", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst
        .mockResolvedValueOnce(null) // getApprovalBaseline
        .mockResolvedValueOnce(null); // existingPending check
      db.corporateNoShowReactivationRequest.create.mockImplementation(
        async ({ data }: any) => ({
          id: "req-new",
          ...data,
          submittedAt: new Date(),
          updatedAt: new Date(),
        }),
      );

      const result = await service.submitReactivation(
        "user-emp-1",
        "Travel was disrupted by floods",
      );

      expect(result.status).toBe("PENDING");
      expect(result.monthKey).toBe(currentMonthKey);
      const createData =
        db.corporateNoShowReactivationRequest.create.mock.calls[0][0].data;
      expect(createData.employeeId).toBe("emp-1");
      expect(createData.status).toBe("PENDING");
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_SUBMITTED",
        }),
      );
    });

    it("refuses reactivation when the employee is not blocked", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      db.corporateRouteStop.count.mockResolvedValue(1);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);

      await expect(
        service.submitReactivation("user-emp-1", "Not blocked yet anyway"),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(
        db.corporateNoShowReactivationRequest.create,
      ).not.toHaveBeenCalled();
    });

    it("rejects a second pending request for the same month", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst
        .mockResolvedValueOnce(null) // baseline
        .mockResolvedValueOnce(pendingRequest); // existing pending

      await expect(
        service.submitReactivation("user-emp-1", "Please unblock my rides"),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("validates reason length", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      await expect(
        service.submitReactivation("user-emp-1", "short"),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe("pending expiry", () => {
    it("persists EXPIRED for PENDING requests from earlier months", async () => {
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 2,
      });
      const expired = await service.expireStalePending("tenant-1");
      expect(expired).toBe(2);
      expect(
        db.corporateNoShowReactivationRequest.updateMany,
      ).toHaveBeenCalledWith({
        where: {
          tenantId: "tenant-1",
          status: "PENDING",
          monthKey: { not: currentMonthKey },
        },
        data: { status: "EXPIRED", pendingEmployeeId: null },
      });
    });
  });

  describe("manager decisions", () => {
    it("approves a PENDING request and snapshots the monthly count", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        {
          ...pendingRequest,
          employee: { ...pendingRequest.employee, userId: "user-emp-1" },
        },
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.update.mockImplementation(
        async ({ data }: any) => ({
          ...pendingRequest,
          status: "APPROVED",
          ...data,
        }),
      );

      const result = await service.approveRequest(
        "tenant-1",
        "req-1",
        "mgr-1",
        {
          remarks: "Verified with ops",
        },
      );

      const claim =
        db.corporateNoShowReactivationRequest.updateMany.mock.calls[0][0];
      expect(claim.where).toEqual({ id: "req-1", status: "PENDING" });
      expect(claim.data.status).toBe("APPROVED");
      expect(claim.data.reviewedById).toBe("mgr-1");
      expect(claim.data.pendingEmployeeId).toBeNull();
      expect(result.status).toBe("APPROVED");
      expect(result.noShowCountAtDecision).toBe(3);
      // Approval is the only action that lifts the persistent block.
      expect(db.corporateEmployee.updateMany).toHaveBeenCalledWith({
        where: {
          id: "emp-1",
          tenantId: "tenant-1",
          noShowAccessBlocked: true,
        },
        data: expect.objectContaining({
          noShowAccessBlocked: false,
          noShowBlockedAt: null,
        }),
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_APPROVED",
        }),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "user-emp-1",
        expect.objectContaining({
          actionUrl:
            "/no-shows/reactivation-requests?requestId=req-1",
          data: {
            kind: "no-show-reactivation",
            requestId: "req-1",
            monthKey: currentMonthKey,
            status: "APPROVED",
          },
        }),
      );
    });

    it("approval after a month transition clears a carried-over block", async () => {
      // Employee was blocked in a previous IST month (flag set, count now 0).
      // A fresh current-month request is approved -> flag cleared, employee
      // eligible again even though the old month's no-shows are untouched.
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateRouteStop.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.update.mockImplementation(
        async ({ data }: any) => ({
          ...pendingRequest,
          status: "APPROVED",
          ...data,
        }),
      );
      db.corporateEmployee.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.approveRequest("tenant-1", "req-1", "mgr-1");

      expect(result.status).toBe("APPROVED");
      expect(result.noShowCountAtDecision).toBe(0);
      expect(db.corporateEmployee.updateMany).toHaveBeenCalledWith({
        where: {
          id: "emp-1",
          tenantId: "tenant-1",
          noShowAccessBlocked: true,
        },
        data: expect.objectContaining({
          noShowAccessBlocked: false,
          noShowBlockedAt: null,
        }),
      });
    });

    it("refuses to approve a request from a previous month and persists EXPIRED", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        ...pendingRequest,
        monthKey: "2020-01",
      });
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });

      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1"),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(
        db.corporateNoShowReactivationRequest.updateMany,
      ).toHaveBeenCalledWith({
        where: { id: "req-1", status: "PENDING" },
        data: { status: "EXPIRED", pendingEmployeeId: null },
      });
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it("rejects a second decision on an already-decided request", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        ...pendingRequest,
        status: "APPROVED",
      });

      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1"),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it("rolls back approval when the atomic claim loses a concurrent race", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });

      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1"),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(audit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_APPROVED",
        }),
      );
    });

    it("returns 404 for requests outside the tenant", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      await expect(
        service.approveRequest("tenant-other", "req-1", "mgr-1"),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it("enforces office scope for scoped managers", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1", undefined, [
          "office-9",
        ]),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("rejects a PENDING request with remarks and never approves", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateNoShowReactivationRequest.findUnique.mockResolvedValue({
        ...pendingRequest,
        status: "REJECTED",
        managerNotes: "Pattern of repeated no-shows",
      });

      const result = await service.rejectRequest("tenant-1", "req-1", "mgr-1", {
        remarks: "Pattern of repeated no-shows",
      });

      const claim =
        db.corporateNoShowReactivationRequest.updateMany.mock.calls[0][0];
      expect(claim.data.status).toBe("REJECTED");
      expect(claim.data.managerNotes).toBe("Pattern of repeated no-shows");
      expect(result.status).toBe("REJECTED");
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_REJECTED",
        }),
      );
    });

    it("expires stale pending requests when a manager lists the queue", async () => {
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateNoShowReactivationRequest.count.mockResolvedValue(0);
      db.corporateNoShowReactivationRequest.findMany.mockResolvedValue([]);

      await service.listTenantRequests("tenant-1", { status: "pending" });

      expect(
        db.corporateNoShowReactivationRequest.updateMany,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "EXPIRED", pendingEmployeeId: null },
        }),
      );
    });

    it("rejects invalid status filters", async () => {
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      await expect(
        service.listTenantRequests("tenant-1", { status: "BOGUS" }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe("monthly counter reset policy", () => {
    const approveMocks = (rawCount: number) => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateRouteStop.count.mockResolvedValue(rawCount);
      db.corporateNoShowReactivationRequest.update.mockImplementation(
        async ({ data }: any) => ({
          ...pendingRequest,
          status: "APPROVED",
          ...data,
        }),
      );
      db.corporateEmployee.updateMany.mockResolvedValue({ count: 1 });
    };

    it("approval resets the count and clears the block inside a single transaction", async () => {
      approveMocks(3);

      await service.approveRequest("tenant-1", "req-1", "mgr-1");

      expect(db.$transaction).toHaveBeenCalledTimes(1);
      // Count snapshot (the reset baseline) and flag clear both ran inside
      // the transaction callback — neither can happen without the other.
      expect(db.corporateNoShowReactivationRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ noShowCountAtDecision: 3 }),
        }),
      );
      expect(db.corporateEmployee.updateMany).toHaveBeenCalledWith({
        where: {
          id: "emp-1",
          tenantId: "tenant-1",
          noShowAccessBlocked: true,
        },
        data: expect.objectContaining({
          noShowAccessBlocked: false,
          noShowBlockedAt: null,
        }),
      });

      // Post-approval state: counter reads zero, employee allocatable again.
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 3,
      });
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: false,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(0);
      expect(state.blocked).toBe(false);
      await expect(
        service.assertEmployeeAllocatable("tenant-1", "emp-1", inMonth),
      ).resolves.toBeUndefined();
    });

    it("approval after crossing a month boundary still resets count and clears the block", async () => {
      // Blocked in a prior month; fresh current-month request approved while
      // the new month's raw count is already non-zero.
      approveMocks(2);

      const result = await service.approveRequest("tenant-1", "req-1", "mgr-1");
      expect(result.status).toBe("APPROVED");
      expect(result.noShowCountAtDecision).toBe(2);

      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue({
        noShowCountAtDecision: 2,
      });
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: false,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(0);
      expect(state.blocked).toBe(false);
    });

    it("a failed block-flag clear aborts the whole approval (no partial reset)", async () => {
      approveMocks(3);
      db.corporateEmployee.updateMany.mockRejectedValue(
        new Error("connection lost"),
      );

      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1"),
      ).rejects.toThrow("connection lost");
      expect(audit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_APPROVED",
        }),
      );
    });

    it("a failed count snapshot aborts the whole approval (no unblock without reset)", async () => {
      approveMocks(3);
      db.corporateNoShowReactivationRequest.update.mockRejectedValue(
        new Error("deadlock detected"),
      );

      await expect(
        service.approveRequest("tenant-1", "req-1", "mgr-1"),
      ).rejects.toThrow("deadlock detected");
      expect(db.corporateEmployee.updateMany).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_NO_SHOW_REACTIVATION_APPROVED",
        }),
      );
    });

    it("rejection never resets the counter or lifts the block", async () => {
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(
        pendingRequest,
      );
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 1,
      });
      db.corporateNoShowReactivationRequest.findUnique.mockResolvedValue({
        ...pendingRequest,
        status: "REJECTED",
      });

      await service.rejectRequest("tenant-1", "req-1", "mgr-1");

      // No APPROVED baseline exists -> raw count stays fully effective.
      db.corporateRouteStop.count.mockResolvedValue(3);
      db.corporateNoShowReactivationRequest.findFirst.mockResolvedValue(null);
      db.corporateEmployee.findFirst.mockResolvedValue({
        noShowAccessBlocked: true,
      });
      const state = await service.getBlockState("tenant-1", "emp-1", inMonth);
      expect(state.monthlyCount).toBe(3);
      expect(state.blocked).toBe(true);
    });

    it("historical NO_SHOW records remain intact after the counter resets", async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateNoShowReactivationRequest.updateMany.mockResolvedValue({
        count: 0,
      });
      db.corporateRouteStop.count.mockResolvedValue(5);
      const stops = [1, 2, 3, 4, 5].map((i) => ({
        id: `stop-${i}`,
        actualDepartureTime: new Date(Date.UTC(cy, cm - 1, i, 6, 0, 0)),
        updatedAt: new Date(),
        stopType: "PICKUP",
        routeId: `route-${i}`,
        noShowReason: null,
        route: { direction: "LOGIN", shiftDate: new Date() },
      }));
      db.corporateRouteStop.findMany.mockResolvedValue(stops);
      // Baseline lookup (inside getBlockState) then latestRequest lookup.
      db.corporateNoShowReactivationRequest.findFirst
        .mockResolvedValueOnce({ noShowCountAtDecision: 3 })
        .mockResolvedValueOnce(null);

      const result = await service.listMyNoShows("user-emp-1");

      expect(result.monthlyCount).toBe(2); // 5 raw - 3 baseline
      expect(result.history).toHaveLength(5); // history is never truncated
    });
  });

  describe("route solver enforcement", () => {
    function buildSolver(noShow: any) {
      const solverDb = {
        vehiclePricingTier: { findMany: jest.fn().mockResolvedValue([]) },
        corporateOffice: {
          findFirst: jest.fn().mockResolvedValue({
            id: "office-1",
            tenantId: "tenant-1",
            isActive: true,
            latitude: 17.385,
            longitude: 78.487,
          }),
        },
        corporateTransportRequest: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: "tr-1",
              employeeId: "emp-blocked",
              employee: { id: "emp-blocked" },
            },
            {
              id: "tr-2",
              employeeId: "emp-free",
              employee: { id: "emp-free" },
            },
          ]),
        },
      };
      const solverAudit = { log: jest.fn().mockResolvedValue(undefined) };
      return new RouteSolverService(
        solverDb as any,
        solverAudit as any,
        undefined,
        noShow,
      );
    }

    const options: any = {
      tenantId: "tenant-1",
      officeId: "office-1",
      shiftDate: "2026-12-01",
      direction: "LOGIN",
      loginTime: "09:00",
    };

    it("excludes blocked employees and reports them in the summary", async () => {
      const noShow = {
        getBlockedEmployeeIds: jest
          .fn()
          .mockResolvedValue(new Set(["emp-blocked", "emp-free"])),
      };
      const solver = buildSolver(noShow);

      const summary: any = await solver.optimizeAndCreateRoutes(options);

      // Every fetched request belongs to a blocked employee, so planning is
      // skipped entirely and the blocked requests are surfaced to ops via the
      // summary instead of being silently dropped.
      expect(noShow.getBlockedEmployeeIds).toHaveBeenCalledWith(
        "tenant-1",
        expect.arrayContaining(["emp-blocked", "emp-free"]),
      );
      expect(summary.totalRequestsEvaluated).toBe(2);
      expect(summary.blockedRequests).toBe(2);
      expect(summary.blockedEmployeeIds.sort()).toEqual([
        "emp-blocked",
        "emp-free",
      ]);
      expect(summary.routesCreated).toBe(0);
    });
  });
});
