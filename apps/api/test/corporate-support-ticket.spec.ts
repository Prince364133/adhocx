import "reflect-metadata";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { validate } from "class-validator";
import {
  CorporateTicketCategory,
  CorporateTicketCommentVisibility,
  CorporateTicketPriority,
  CorporateTicketStatus,
  NotificationType,
  UserRole,
} from "@adhocx/contracts";
import { CorporateSupportTicketService } from "../src/domains/corporate/safety/corporate-support-ticket.service";
import { CorporateSupportTicketController } from "../src/domains/corporate/safety/corporate-support-ticket.controller";
import { CreateCorporateSupportTicketDto } from "../src/domains/corporate/safety/safety.types";
import { ROLES_KEY } from "../src/common/decorators/roles.decorator";
import { CORPORATE_RESOURCE_KEY } from "../src/common/decorators/corporate-resource.decorator";

describe("CorporateSupportTicketService & Controller (SCRUM-24 Phase 1)", () => {
  let service: CorporateSupportTicketService;
  let db: any;
  let notifications: any;
  let audit: any;

  const mockTicket = {
    id: "ticket-1",
    ticketNumber: "TCK-1001-2000",
    tenantId: "tenant-acme",
    employeeId: "emp-101",
    raisedByUserId: "emp-user-1",
    category: "CAB_DELAY",
    priority: CorporateTicketPriority.HIGH,
    status: CorporateTicketStatus.OPEN,
    subject: "Cab arrived 30 mins late",
    description: "The driver did not reach on time.",
    adminNotes: null,
    resolutionNotes: null,
    assignedToUserId: null,
    slaMinutes: 60,
    resolvedAt: null,
    resolvedByUserId: null,
    createdAt: new Date("2026-11-12T00:00:00Z"),
    updatedAt: new Date("2026-11-12T00:00:00Z"),
  };

  const adminActor = { userId: "admin-1", role: UserRole.ADMIN };
  const opsActor = { userId: "ops-1", role: UserRole.OPS };
  const corpAdminActor = {
    userId: "corp-user-1",
    role: UserRole.CORPORATE_ADMIN,
    corporateTenantId: "tenant-acme",
  };
  const rogueCorpActor = {
    userId: "corp-user-2",
    role: UserRole.CORPORATE_ADMIN,
    corporateTenantId: "tenant-other",
  };
  const employeeActor = {
    userId: "emp-user-1",
    role: UserRole.EMPLOYEE,
    corporateTenantId: "tenant-acme",
    corporateEmployeeId: "emp-101",
  };
  const managerActor = {
    userId: 'manager-1',
    role: UserRole.CORPORATE_MANAGER,
    corporateTenantId: 'tenant-acme',
    managerUserId: 'manager-1',
  };
  const rogueEmployeeActor = {
    userId: "emp-user-2",
    role: UserRole.EMPLOYEE,
    corporateTenantId: "tenant-acme",
    corporateEmployeeId: "emp-999",
  };

  beforeEach(() => {
    db = {
      corporateSupportTicket: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      corporateTicketMessage: {
        findMany: jest.fn(),
        create: jest.fn(),
      },
      corporateSupportTicketComment: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
      corporateEmployee: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      corporateSupportTicketActivity: {
        create: jest.fn(),
      },
      corporateRoute: { findMany: jest.fn() },
      corporateRouteStop: { findMany: jest.fn() },
      user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
      },
      auditLog: {
        findMany: jest.fn(),
        create: jest.fn(),
      },
    };

    notifications = {
      emitEvent: jest.fn(),
      sendPushToUser: jest.fn().mockResolvedValue({ success: true }),
    };

    audit = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    service = new CorporateSupportTicketService(
      db as any,
      notifications as any,
      audit as any,
    );
  });

  describe("createTicket", () => {
    it("validates ticket fields with readable DTO errors", async () => {
      const dto = Object.assign(new CreateCorporateSupportTicketDto(), {
        category: "NOT_A_CATEGORY",
        subject: "x".repeat(201),
        description: "",
      });

      const errors = await validate(dto);

      expect(errors.map((error) => error.property)).toEqual(
        expect.arrayContaining(["category", "subject", "description"]),
      );
      expect(errors.find((error) => error.property === "subject")?.constraints)
        .toHaveProperty("maxLength", "Ticket title must be 200 characters or fewer.");
    });

    it("validates uploaded image content instead of trusting the browser MIME label", async () => {
      const previousSecret = process.env.JWT_ACCESS_SECRET;
      process.env.JWT_ACCESS_SECRET = "test-upload-signing-secret";
      const saveFile = jest.fn().mockResolvedValue({
        originalName: "support-image.jpg",
        mimeType: "image/jpeg",
        size: 23,
        url: "https://storage.example/documents/support-image.jpg",
      });
      jest.spyOn(service, "findIdempotentTicket").mockResolvedValue(null);
      jest.spyOn(service, "createForEmployee").mockResolvedValue(mockTicket as any);
      const controller = new CorporateSupportTicketController(service, {
        saveFile,
      } as any);

      try {
        await controller.createTicket(
          {
            tenantId: "tenant-acme",
            category: CorporateTicketCategory.OTHER,
            subject: "Image upload issue",
            description: "A screenshot is attached.",
          },
          { user: { id: "admin-1", role: UserRole.ADMIN } },
          [{
            originalname: "support-image.jpg",
            mimetype: "application/octet-stream",
            size: 23,
            buffer: Buffer.from("image bytes"),
          } as Express.Multer.File],
        );

        expect(saveFile).toHaveBeenCalledWith(
          expect.objectContaining({ mimetype: "application/octet-stream" }),
          expect.objectContaining({ allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
        );
      } finally {
        if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
        else process.env.JWT_ACCESS_SECRET = previousSecret;
      }
    });

    it.each([
      ["short", "Description must be at least 15 characters"],
      ["x".repeat(501), "Description must be 500 characters or fewer"],
    ])(
      "rejects employee descriptions outside the allowed length: %s",
      async (description, message) => {
        await expect(
          service.createTicket(
            { id: "emp-101", tenantId: "tenant-acme" },
            {
              category: CorporateTicketCategory.OTHER,
              subject: "Commute issue",
              description,
            },
            employeeActor,
          ),
        ).rejects.toThrow(message);

        expect(db.corporateSupportTicket.create).not.toHaveBeenCalled();
      },
    );

    it("rejects employees who already have a non-closed ticket", async () => {
      db.corporateSupportTicket.findFirst.mockResolvedValue({
        id: "ticket-open",
      });

      await expect(
        service.createTicket(
          { id: "emp-101", tenantId: "tenant-acme" },
          {
            category: CorporateTicketCategory.OTHER,
            subject: "Another issue",
            description: "Please help with my commute issue.",
          },
          employeeActor,
        ),
      ).rejects.toThrow(ConflictException);

      expect(db.corporateSupportTicket.findFirst).toHaveBeenCalledWith({
        where: {
          employeeId: "emp-101",
          status: {
            notIn: [
              CorporateTicketStatus.RESOLVED,
              CorporateTicketStatus.CLOSED,
            ],
          },
        },
        select: { id: true },
      });
      expect(db.corporateSupportTicket.create).not.toHaveBeenCalled();
    });
  });

  describe('manager team access', () => {
    it('normalizes legacy manager tokens before listing team tickets', async () => {
      const controller = new CorporateSupportTicketController(service);
      const listTickets = jest.spyOn(service, 'listTickets').mockResolvedValue([]);

      await controller.listTickets(
        { user: { id: 'manager-1', role: 'CORP_MANAGER', corporateTenantId: 'tenant-acme' } },
        'tenant-acme',
      );

      expect(listTickets).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-acme' }),
        expect.objectContaining({
          role: UserRole.CORPORATE_MANAGER,
          managerUserId: 'manager-1',
        }),
      );
    });

    it('filters employee ticket listings and denies tickets outside the manager team', async () => {
      db.corporateSupportTicket.findMany.mockResolvedValue([]);
      await service.listTickets({ tenantId: 'tenant-acme', employeeTickets: 'only' }, managerActor);
      expect(db.corporateSupportTicket.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId: 'tenant-acme',
            employee: { managerUserId: 'manager-1' },
            employeeId: { not: null },
          },
        }),
      );

      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.corporateEmployee.findFirst.mockResolvedValue(null);
      await expect(service.getTicket(mockTicket.id, managerActor)).rejects.toThrow(ForbiddenException);
      expect(db.corporateEmployee.findFirst).toHaveBeenCalledWith({
        where: {
          id: mockTicket.employeeId,
          tenantId: mockTicket.tenantId,
          managerUserId: 'manager-1',
        },
        select: { id: true },
      });
    });
  });

  describe('updateTicketStatus', () => {
    it('sends an in-app support notification when the ticket is resolved', async () => {
      const inProgressTicket = {
        ...mockTicket,
        status: CorporateTicketStatus.IN_PROGRESS,
      };
      db.corporateSupportTicket.findUnique
        .mockResolvedValueOnce(inProgressTicket)
        .mockResolvedValueOnce({
          ...inProgressTicket,
          status: CorporateTicketStatus.RESOLVED,
        });
      db.corporateSupportTicket.updateMany.mockResolvedValue({ count: 1 });
      db.corporateEmployee.findUnique.mockResolvedValue({
        userId: "emp-user-1",
      });
      db.$transaction = jest.fn((operation: (tx: any) => Promise<unknown>) =>
        operation(db),
      );

      await service.updateTicketStatus(
        "ticket-1",
        CorporateTicketStatus.RESOLVED,
        adminActor,
        "The driver has been contacted.",
      );

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "emp-user-1",
        expect.objectContaining({
          title: "Support ticket resolved",
          body: expect.stringContaining("The driver has been contacted."),
          type: NotificationType.SYSTEM,
          data: expect.objectContaining({
            category: "SUPPORT",
            event: "SUPPORT_TICKET_STATUS_CHANGED",
            ticketId: "ticket-1",
            ticketNumber: "TCK-1001-2000",
            toStatus: CorporateTicketStatus.RESOLVED,
          }),
        }),
      );
      expect(db.corporateEmployee.findUnique).not.toHaveBeenCalled();
    });
  });

  describe("listMessages", () => {
    const rawMessages = [
      {
        id: "msg-1",
        ticketId: "ticket-1",
        senderId: "emp-user-1",
        senderRole: "EMPLOYEE",
        senderName: "John Doe",
        message: "Where is the cab?",
        isInternal: false,
        createdAt: new Date("2026-11-12T00:05:00Z"),
        sender: {
          id: "emp-user-1",
          fullName: "John Doe",
          email: "john@acme.com",
          role: "EMPLOYEE",
        },
      },
      {
        id: "msg-2",
        ticketId: "ticket-1",
        senderId: "admin-1",
        senderRole: "ADMIN",
        senderName: "Admin Super",
        message: "Internal: Escalating to vendor dispatch.",
        isInternal: true,
        createdAt: new Date("2026-11-12T00:10:00Z"),
        sender: {
          id: "admin-1",
          fullName: "Admin Super",
          email: "admin@adhocx.com",
          role: "ADMIN",
        },
      },
    ];

    it("should return all messages including internal notes for platform ADMIN", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.corporateTicketMessage.findMany.mockResolvedValue(rawMessages);

      const res = await service.listMessages("ticket-1", adminActor);

      expect(res).toHaveLength(2);
      expect(res[0].message).toBe("Where is the cab?");
      expect(res[1].message).toBe("Internal: Escalating to vendor dispatch.");
      expect(db.corporateTicketMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { ticketId: "ticket-1" } }),
      );
    });

    it("should filter out internal notes for corporate users", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.corporateTicketMessage.findMany.mockImplementation(
        ({ where }: any) => {
          return Promise.resolve(
            rawMessages.filter((m) =>
              where.isInternal !== undefined
                ? m.isInternal === where.isInternal
                : true,
            ),
          );
        },
      );

      const res = await service.listMessages("ticket-1", corpAdminActor);

      expect(db.corporateTicketMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ticketId: "ticket-1", isInternal: false },
        }),
      );
      expect(res.every((m: any) => m.isInternal === false)).toBe(true);

      // Verify employee actor can also list their messages
      const empRes = await service.listMessages("ticket-1", employeeActor);
      expect(empRes).toBeDefined();
    });

    it("should reject access if a corporate user attempts to read another tenant ticket", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);

      await expect(
        service.listMessages("ticket-1", rogueCorpActor),
      ).rejects.toThrow(ForbiddenException);
    });

    it("should reject access if an employee attempts to read another employee ticket", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);

      await expect(
        service.listMessages("ticket-1", rogueEmployeeActor),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe("ticket unread state", () => {
    const unreadTicket = {
      ...mockTicket,
      corporateMessagesReadAt: null,
      adminMessagesReadAt: null,
      assignedToUserId: null,
      raisedByUserId: null,
      resolvedByUserId: null,
      routeId: null,
      stopId: null,
    };

    beforeEach(() => {
      db.corporateSupportTicket.findMany.mockResolvedValue([unreadTicket]);
      db.user.findMany.mockResolvedValue([]);
      db.corporateRoute.findMany.mockResolvedValue([]);
      db.corporateRouteStop.findMany.mockResolvedValue([]);
      db.corporateSupportTicketComment.findMany.mockResolvedValue([]);
    });

    it("should flag unread when a legacy comment reply is newer than the audience cursor", async () => {
      db.corporateTicketMessage.findMany.mockResolvedValue([]);
      db.corporateSupportTicketComment.findMany.mockResolvedValue([
        {
          ticketId: "ticket-1",
          visibility: "PUBLIC",
          createdAt: new Date("2026-11-13T00:00:00Z"),
        },
      ]);

      const corporateResult = await service.listTickets({}, corpAdminActor);
      const adminResult = await service.listTickets({}, adminActor);

      expect(corporateResult[0].unreadForCorporate).toBe(true);
      expect(corporateResult[0].unreadForAdmin).toBe(true);
      expect(adminResult[0].unreadForAdmin).toBe(true);
    });

    it("should not flag internal comments as unread for the corporate audience", async () => {
      db.corporateTicketMessage.findMany.mockResolvedValue([]);
      db.corporateSupportTicketComment.findMany.mockResolvedValue([
        {
          ticketId: "ticket-1",
          visibility: "INTERNAL",
          createdAt: new Date("2026-11-13T00:00:00Z"),
        },
      ]);

      const corporateResult = await service.listTickets({}, corpAdminActor);
      const adminResult = await service.listTickets({}, adminActor);

      expect(corporateResult[0].unreadForCorporate).toBe(false);
      expect(adminResult[0].unreadForAdmin).toBe(true);
    });

    it("should clear the flag once the audience cursor passes the reply", async () => {
      db.corporateTicketMessage.findMany.mockResolvedValue([]);
      db.corporateSupportTicketComment.findMany.mockResolvedValue([
        {
          ticketId: "ticket-1",
          visibility: "PUBLIC",
          createdAt: new Date("2026-11-13T00:00:00Z"),
        },
      ]);
      db.corporateSupportTicket.findMany.mockResolvedValue([
        {
          ...unreadTicket,
          corporateMessagesReadAt: new Date("2026-11-14T00:00:00Z"),
          adminMessagesReadAt: new Date("2026-11-14T00:00:00Z"),
        },
      ]);

      const result = await service.listTickets({}, corpAdminActor);
      expect(result[0].unreadForCorporate).toBe(false);
      expect(result[0].unreadForAdmin).toBe(false);
    });
  });

  describe("markMessagesRead", () => {
    it("should persist a separate read cursor for each ticket audience", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.corporateSupportTicket.update.mockResolvedValue(mockTicket);

      await service.markMessagesRead("ticket-1", employeeActor);
      expect(db.corporateSupportTicket.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            corporateMessagesReadAt: expect.any(Date),
          }),
        }),
      );

      await service.markMessagesRead("ticket-1", adminActor);
      expect(db.corporateSupportTicket.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            adminMessagesReadAt: expect.any(Date),
          }),
        }),
      );
    });

    it("should reject marking messages read for another employee ticket", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      await expect(
        service.markMessagesRead("ticket-1", rogueEmployeeActor),
      ).rejects.toThrow(ForbiddenException);
      expect(db.corporateSupportTicket.update).not.toHaveBeenCalled();
    });
  });

  describe("createMessage", () => {
    it("should allow ADMIN to post an internal note and record audit log", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.user.findUnique.mockResolvedValue({
        fullName: "Super Admin",
        email: "admin@adhocx.com",
      });
      db.corporateTicketMessage.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: "msg-new", ...data, createdAt: new Date() }),
      );

      const res = await service.createMessage(
        "ticket-1",
        { message: "Internal operator note", isInternal: true },
        adminActor,
      );

      expect(res.isInternal).toBe(true);
      expect(db.corporateTicketMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            message: "Internal operator note",
            isInternal: true,
            senderRole: "ADMIN",
          }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_SUPPORT_TICKET_MESSAGE_ADDED",
          entityType: "CORPORATE_SUPPORT_TICKET",
          entityId: "ticket-1",
        }),
      );
      // Internal notes do NOT emit customer notifications
      expect(notifications.emitEvent).not.toHaveBeenCalledWith(
        expect.stringContaining("support"),
        "CORPORATE_TICKET_REPLY_ADDED",
        expect.anything(),
      );
    });

    it("should strictly force isInternal=false when a corporate user posts a message", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.corporateEmployee.findUnique.mockResolvedValue({
        userId: "emp-user-1",
      });
      db.user.findUnique.mockResolvedValue({
        fullName: "Acme Manager",
        email: "mgr@acme.com",
      });
      db.corporateTicketMessage.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: "msg-corp", ...data, createdAt: new Date() }),
      );

      const res = await service.createMessage(
        "ticket-1",
        { message: "Please update on cab ETA", isInternal: true }, // sneaky internal request
        corpAdminActor,
      );

      expect(res.isInternal).toBe(false);
      expect(db.corporateTicketMessage.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            isInternal: false,
            senderRole: UserRole.CORPORATE_ADMIN,
          }),
        }),
      );
      expect(notifications.emitEvent).toHaveBeenCalledWith(
        "corporate:tenant-acme:support",
        "CORPORATE_TICKET_REPLY_ADDED",
        expect.anything(),
      );
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "emp-user-1",
        expect.objectContaining({
          title: "New reply on support ticket TCK-1001-2000",
          body: "Acme Manager: Please update on cab ETA",
          type: NotificationType.SYSTEM,
          data: expect.objectContaining({
            category: "SUPPORT",
            event: "SUPPORT_TICKET_REPLY_ADDED",
            ticketId: "ticket-1",
            messageId: "msg-corp",
          }),
        }),
      );
      expect(db.corporateEmployee.findUnique).not.toHaveBeenCalled();
    });

    it("does not notify the employee when they send a message", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.user.findUnique.mockResolvedValue({
        fullName: "John Doe",
        email: "john@acme.com",
      });
      db.corporateTicketMessage.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: "msg-employee", ...data, createdAt: new Date() }),
      );

      await service.createMessage(
        "ticket-1",
        { message: "Any update?" },
        employeeActor,
      );

      expect(notifications.sendPushToUser).not.toHaveBeenCalled();
    });

    it("should reject empty message with BadRequestException", async () => {
      await expect(
        service.createMessage("ticket-1", { message: "   " }, adminActor),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("addComment", () => {
    beforeEach(() => {
      db.$transaction = jest.fn().mockResolvedValue([]);
      db.corporateSupportTicketComment.create.mockResolvedValue({
        id: "comment-1",
      });
      db.corporateSupportTicketActivity.create.mockResolvedValue({
        id: "activity-1",
      });
      db.corporateSupportTicket.update.mockResolvedValue(mockTicket);
      jest.spyOn(service, "getTicket").mockResolvedValue(mockTicket as any);
    });

    it("sends an in-app notification for a public support-team reply", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);

      await service.addComment(
        "ticket-1",
        "We are checking this issue.",
        opsActor,
        CorporateTicketCommentVisibility.PUBLIC,
      );

      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "emp-user-1",
        expect.objectContaining({
          title: "New reply on support ticket TCK-1001-2000",
          body: "Support team: We are checking this issue.",
          type: NotificationType.SYSTEM,
          data: expect.objectContaining({
            category: "SUPPORT",
            event: "SUPPORT_TICKET_REPLY_ADDED",
            ticketId: "ticket-1",
            ticketNumber: "TCK-1001-2000",
          }),
        }),
      );
    });

    it("does not notify employees about internal support notes", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);

      await service.addComment(
        "ticket-1",
        "Internal triage note.",
        opsActor,
        CorporateTicketCommentVisibility.INTERNAL,
      );

      expect(notifications.sendPushToUser).not.toHaveBeenCalled();
    });
  });

  describe("assignTicket", () => {
    it("should allow ADMIN to assign ticket and transition OPEN to IN_PROGRESS", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue({
        ...mockTicket,
        status: "OPEN",
      });
      db.user.findUnique.mockResolvedValue({
        id: "agent-1",
        fullName: "Agent Sarah",
        role: "OPS",
      });
      db.corporateEmployee.findUnique.mockResolvedValue({
        userId: "emp-user-1",
      });
      db.corporateSupportTicket.update.mockResolvedValue({
        ...mockTicket,
        assignedToUserId: "agent-1",
        status: "IN_PROGRESS",
      });

      const res = await service.assignTicket(
        "ticket-1",
        { assignedToUserId: "agent-1", notes: "Assigned to Shift Lead" },
        adminActor,
      );

      expect(res.assignedToUserId).toBe("agent-1");
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "emp-user-1",
        expect.objectContaining({
          type: NotificationType.SYSTEM,
          data: expect.objectContaining({
            category: "SUPPORT",
            event: "SUPPORT_TICKET_STATUS_CHANGED",
            toStatus: CorporateTicketStatus.IN_PROGRESS,
          }),
        }),
      );

      // Verify OPS actor can also assign
      const opsRes = await service.assignTicket(
        "ticket-1",
        { assignedToUserId: "agent-1", notes: "Assigned by ops" },
        opsActor,
      );
      expect(opsRes.assignedToUserId).toBe("agent-1");
      expect(db.corporateSupportTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "ticket-1" },
          data: expect.objectContaining({
            assignedToUserId: "agent-1",
            status: "IN_PROGRESS",
            adminNotes: "Assigned to Shift Lead",
          }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_SUPPORT_TICKET_ASSIGNED",
          entityId: "ticket-1",
        }),
      );
    });

    it("should reject non-platform users from assigning tickets", async () => {
      await expect(
        service.assignTicket(
          "ticket-1",
          { assignedToUserId: "agent-1" },
          corpAdminActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it("should reject if assignee user does not exist", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.user.findUnique.mockResolvedValue(null);

      await expect(
        service.assignTicket(
          "ticket-1",
          { assignedToUserId: "non-existent" },
          adminActor,
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("reopenTicket", () => {
    it("should reopen a RESOLVED ticket to IN_PROGRESS and clear resolution fields", async () => {
      const resolvedTicket = {
        ...mockTicket,
        status: CorporateTicketStatus.RESOLVED,
        resolvedAt: new Date(),
        resolvedByUserId: "admin-1",
        adminNotes: "Initial fix notes",
      };
      db.corporateSupportTicket.findUnique.mockResolvedValue(resolvedTicket);
      db.corporateEmployee.findUnique.mockResolvedValue({
        userId: "emp-user-1",
      });
      db.corporateSupportTicket.update.mockResolvedValue({
        ...resolvedTicket,
        status: CorporateTicketStatus.IN_PROGRESS,
        resolvedAt: null,
        resolvedByUserId: null,
      });

      const res = await service.reopenTicket(
        "ticket-1",
        { reason: "Customer reported recurrent delay on same route" },
        corpAdminActor,
      );

      expect(res.status).toBe(CorporateTicketStatus.IN_PROGRESS);
      expect(notifications.sendPushToUser).toHaveBeenCalledWith(
        "emp-user-1",
        expect.objectContaining({
          type: NotificationType.SYSTEM,
          data: expect.objectContaining({
            event: "SUPPORT_TICKET_STATUS_CHANGED",
            fromStatus: CorporateTicketStatus.RESOLVED,
            toStatus: CorporateTicketStatus.IN_PROGRESS,
          }),
        }),
      );
      expect(db.corporateSupportTicket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "ticket-1" },
          data: expect.objectContaining({
            status: CorporateTicketStatus.IN_PROGRESS,
            resolvedAt: null,
            resolvedByUserId: null,
            adminNotes: expect.stringContaining(
              "recurrent delay on same route",
            ),
          }),
        }),
      );
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "CORPORATE_SUPPORT_TICKET_REOPENED",
          entityId: "ticket-1",
        }),
      );
    });

    it("should reject reopening a ticket that is already OPEN", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue({
        ...mockTicket,
        status: CorporateTicketStatus.OPEN,
      });

      await expect(
        service.reopenTicket(
          "ticket-1",
          { reason: "Already open" },
          adminActor,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it("should reject empty reopen reason", async () => {
      await expect(
        service.reopenTicket("ticket-1", { reason: "  " }, adminActor),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("getActivity", () => {
    it("should return sanitized audit activity for corporate roles", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.auditLog.findMany.mockResolvedValue([
        {
          id: "log-1",
          action: "CORPORATE_SUPPORT_TICKET_STATUS_CHANGED",
          actorId: "admin-1",
          actorRole: "ADMIN",
          createdAt: new Date("2026-11-12T01:00:00Z"),
          payload: {
            fromStatus: "OPEN",
            toStatus: "IN_PROGRESS",
            adminNotes: "Internal confidential note",
          },
          actor: {
            id: "admin-1",
            fullName: "Admin User",
            email: "admin@adhocx.com",
            role: "ADMIN",
          },
        },
      ]);

      const res = await service.getActivity("ticket-1", corpAdminActor);

      expect(res).toHaveLength(1);
      expect(res[0].action).toBe("CORPORATE_SUPPORT_TICKET_STATUS_CHANGED");
      // Verify confidential adminNotes was sanitized for corporate role
      expect(res[0].metadata?.adminNotes).toBeUndefined();
    });

    it("should preserve full metadata for platform ADMIN", async () => {
      db.corporateSupportTicket.findUnique.mockResolvedValue(mockTicket);
      db.auditLog.findMany.mockResolvedValue([
        {
          id: "log-1",
          action: "CORPORATE_SUPPORT_TICKET_STATUS_CHANGED",
          actorId: "admin-1",
          actorRole: "ADMIN",
          createdAt: new Date("2026-11-12T01:00:00Z"),
          payload: {
            fromStatus: "OPEN",
            toStatus: "IN_PROGRESS",
            adminNotes: "Internal confidential note",
          },
          actor: {
            id: "admin-1",
            fullName: "Admin User",
            email: "admin@adhocx.com",
            role: "ADMIN",
          },
        },
      ]);

      const res = await service.getActivity("ticket-1", adminActor);

      expect(res).toHaveLength(1);
      expect(res[0].metadata?.adminNotes).toBe("Internal confidential note");
    });
  });

  describe("CorporateSupportTicketController Decorators & Guard Inspection", () => {
    it("should have proper Roles and CorporateResource annotations on all support endpoints", () => {
      const controller = CorporateSupportTicketController.prototype;

      const listMessagesRoles = Reflect.getMetadata(
        ROLES_KEY,
        controller.listMessages,
      );
      const listMessagesRes = Reflect.getMetadata(
        CORPORATE_RESOURCE_KEY,
        controller.listMessages,
      );
      expect(listMessagesRoles).toContain(UserRole.ADMIN);
      expect(listMessagesRoles).toContain(UserRole.CORPORATE_ADMIN);
      expect(listMessagesRoles).toContain(UserRole.EMPLOYEE);
      expect(listMessagesRes).toEqual({
        kind: "ticket",
        param: "id",
        from: "params",
        driverMode: "assigned",
      });

      const assignRoles = Reflect.getMetadata(
        ROLES_KEY,
        controller.assignTicket,
      );
      expect(assignRoles).toContain(UserRole.ADMIN);
      expect(assignRoles).toContain(UserRole.OPS);
      expect(assignRoles).not.toContain(UserRole.CORPORATE_ADMIN);

      // One POST :id/reopen handler (a second one on the same path was unreachable).
      const reopenRoles = Reflect.getMetadata(ROLES_KEY, controller.reopen);
      expect(reopenRoles).toContain(UserRole.ADMIN);
      expect(reopenRoles).toContain(UserRole.OPS);
      expect(reopenRoles).toContain(UserRole.CORPORATE_ADMIN);
      expect(reopenRoles).toContain(UserRole.EMPLOYEE);

      const replyRoles = Reflect.getMetadata(ROLES_KEY, controller.reply);
      expect(replyRoles).toContain(UserRole.ADMIN);
      expect(replyRoles).toContain(UserRole.OPS);
      expect(replyRoles).toContain(UserRole.CORPORATE_ADMIN);
      expect(replyRoles).toContain(UserRole.EMPLOYEE);
    });
  });
});
