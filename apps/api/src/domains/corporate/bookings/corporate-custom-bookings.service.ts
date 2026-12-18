import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  AssignmentStatus,
  CreateRequirementDto,
  RequirementStatus,
  UserRole,
  UserStatus,
  VendorTripQuoteRequestDto,
  VerificationStatus,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../database/database.service';
import { RequirementsService } from '../../../modules/requirements/requirements.service';
import { DistancePricingService } from '../../../modules/pricing/distance-pricing.service';
import { CorporateAddressRequestService } from '../address-requests/corporate-address-request.service';
import {
  CancelCorporateBookingDto,
  CorporateBookingItemDto,
  CorporateBookingItinerary,
  CorporateBookingQueryDto,
  CreateCorporateBookingsDto,
} from './corporate-custom-bookings.types';

const ACTIVE_ASSIGNMENT = { status: { not: AssignmentStatus.CANCELLED } } as const;

/**
 * Corporate portal custom cab bookings. Each tenant gets a provisioned Vendor profile
 * (system user, pre-verified) so bookings flow through the exact same requirement ->
 * quote -> dispatch -> driver offer -> trip pipeline vendors use in the app. Billing is
 * postpaid: no wallet escrow is held; the locked TripPricingSnapshot is the charge record.
 */
@Injectable()
export class CorporateCustomBookingsService {
  private readonly logger = new Logger(CorporateCustomBookingsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly requirementsService: RequirementsService,
    private readonly distancePricing: DistancePricingService,
    private readonly addressRequests: CorporateAddressRequestService,
  ) {}

  /**
   * Lazily provision (once per tenant) the Vendor profile + backing system user that owns
   * this tenant's custom bookings. Idempotent and race-safe via the unique
   * vendors.corporate_tenant_id constraint.
   */
  private async getTenantVendor(tenantId: string) {
    const existing = await this.db.vendor.findUnique({ where: { corporateTenantId: tenantId } });
    if (existing) return { vendor: existing, vendorUserId: existing.userId };

    const tenant = await this.db.corporateTenant.findUnique({
      where: { id: tenantId },
      select: { id: true, name: true, code: true },
    });
    if (!tenant) {
      throw new NotFoundException('Corporate tenant not found');
    }

    try {
      const vendor = await this.db.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            role: UserRole.VENDOR as any,
            status: UserStatus.ACTIVE as any,
            fullName: `${tenant.name} — Custom Bookings`,
            email: `custom-bookings+${tenant.id}@internal.adhocx`,
            corporateTenantId: tenant.id,
          },
        });
        return tx.vendor.create({
          data: {
            userId: user.id,
            organizationName: tenant.name,
            fullName: `${tenant.name} — Custom Bookings`,
            verificationStatus: VerificationStatus.VERIFIED as any,
            approvedAt: new Date(),
            corporateTenantId: tenant.id,
          },
        });
      });
      this.logger.log(`Provisioned custom-bookings vendor profile for tenant ${tenant.code} (${tenant.name})`);
      return { vendor, vendorUserId: vendor.userId };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const vendor = await this.db.vendor.findUnique({ where: { corporateTenantId: tenantId } });
        if (vendor) return { vendor, vendorUserId: vendor.userId };
      }
      throw err;
    }
  }

  /** Distance-based quote — identical to POST /vendor/trip-quotes. */
  async createQuote(tenantId: string, dto: VendorTripQuoteRequestDto) {
    const { vendorUserId } = await this.getTenantVendor(tenantId);
    return this.distancePricing.createVendorQuote(dto, vendorUserId);
  }

  /** Get the vendor ID for SSE event subscription. */
  async getVendorId(tenantId: string) {
    const { vendor } = await this.getTenantVendor(tenantId);
    return { vendorId: vendor.id };
  }

  /** Vendor-visible rate card for the portal's price preview. */
  async getRateCard(vehicleCategory?: string) {
    return this.distancePricing.getActiveVendorRateCard(vehicleCategory || 'ALL');
  }

  /** Server-side address → coordinates lookup for the booking wizard. */
  async geocodeAddress(address: string) {
    return this.addressRequests.geocodeAddress(address);
  }

  private composeNotes(item: CorporateBookingItemDto, index: number, total: number, batchName?: string): string {
    const parts: string[] = [];
    if (batchName?.trim()) parts.push(`Batch: ${batchName.trim()}`);
    if (total > 1) parts.push(`Cab: ${index + 1}/${total}`);
    if (item.passengers) parts.push(`Passengers: ${item.passengers}`);
    if (item.pickupInstructions?.trim()) parts.push(`Pickup Guide: ${item.pickupInstructions.trim()}`);
    if (item.dropInstructions?.trim()) parts.push(`Drop Guide: ${item.dropInstructions.trim()}`);
    if (item.additionalStops?.length) parts.push(`Intermediate Stops: ${item.additionalStops.join(', ')}`);
    if (item.additionalInfo?.trim()) parts.push(`Notes: ${item.additionalInfo.trim()}`);
    if (item.notes?.trim()) parts.push(item.notes.trim());
    if (item.hasEscort) parts.push('Security Escort: Required');
    return parts.join(' | ') || 'Corporate custom booking';
  }

  /**
   * Create one or more cab bookings for the tenant. Each item becomes a Requirement
   * (quantity cabs) dispatched through the standard engine. Per-item failures are
   * collected so a batch partially succeeds like the vendor app's parallel deploy.
   */
  async createBookings(
    tenantId: string,
    dto: CreateCorporateBookingsDto,
    bookedByUserId: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    if (!dto.bookings?.length) {
      throw new BadRequestException('At least one booking is required');
    }
    const { vendorUserId } = await this.getTenantVendor(tenantId);

    // Validate rider employees belong to this tenant before touching dispatch.
    const riderIds = [...new Set(dto.bookings.flatMap((booking) => [
      booking.riderEmployeeId,
      ...(booking.riderEmployeeIds ?? []),
      ...(booking.dropoffLocations ?? []).flatMap((stop) => stop.riderEmployeeIds),
    ]).filter(Boolean))] as string[];
    const riders = riderIds.length
      ? await this.db.corporateEmployee.findMany({
          where: {
            id: { in: riderIds },
            tenantId,
            ...(managerUserId ? { managerUserId } : {}),
            ...(managerUserId && Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
          },
          select: { id: true, fullName: true, employeeCode: true },
        })
      : [];
    const riderMap = new Map(riders.map((r) => [r.id, r]));
    for (const id of riderIds) {
      if (!riderMap.has(id)) {
        throw new BadRequestException(`Employee ${id} does not belong to this tenant`);
      }
    }

    const itineraries: Array<CorporateBookingItinerary | undefined> = dto.bookings.map((item) => {
      if (!item.riderEmployeeIds?.length && !item.dropoffLocations?.length) return undefined;
      const passengerIds = [...new Set(
        item.riderEmployeeIds?.length
          ? item.riderEmployeeIds
          : item.riderEmployeeId ? [item.riderEmployeeId] : [],
      )];
      if (!item.dropoffLocations?.length) {
        throw new BadRequestException('Add at least one drop-off location');
      }
      const totalPassengers = item.passengers ?? passengerIds.length;
      if (totalPassengers < passengerIds.length) {
        throw new BadRequestException('Passenger count cannot be less than the number of selected employees');
      }
      const guestCount = totalPassengers - passengerIds.length;

      const assignments = new Map<string, number>();
      for (const stop of item.dropoffLocations) {
        for (const employeeId of stop.riderEmployeeIds) {
          if (!passengerIds.includes(employeeId)) {
            throw new BadRequestException('Drop-off assignments must belong to selected employees');
          }
          assignments.set(employeeId, (assignments.get(employeeId) ?? 0) + 1);
        }
      }
      if (passengerIds.some((id) => assignments.get(id) !== 1)) {
        throw new BadRequestException('Assign each selected employee to exactly one drop-off location');
      }
      const specifiedGuestCount = item.dropoffLocations.reduce((sum, stop) => sum + (stop.guestCount ?? 0), 0);
      if (specifiedGuestCount && specifiedGuestCount !== guestCount) {
        throw new BadRequestException('Assign all guest passengers to a drop-off location');
      }

      const quantity = item.quantity ?? 1;
      const passengerGroups = Array.from({ length: quantity }, () => [] as string[]);
      const guestGroups = Array.from({ length: quantity }, () => 0);
      passengerIds.forEach((id, index) => passengerGroups[index % quantity].push(id));
      for (let index = 0; index < guestCount; index++) {
        guestGroups[(passengerIds.length + index) % quantity]++;
      }
      return {
        passengers: passengerIds.map((id) => {
          const employee = riderMap.get(id)!;
          return { id, fullName: employee.fullName, employeeCode: employee.employeeCode };
        }),
        passengerGroups,
        guestGroups,
        dropoffLocations: item.dropoffLocations.map((stop, index) => ({
          address: stop.address?.trim() || 'Drop-off location',
          latitude: stop.latitude,
          longitude: stop.longitude,
          riderEmployeeIds: stop.riderEmployeeIds,
          guestCount: stop.guestCount ?? (index === 0 ? guestCount : 0),
        })),
      };
    });

    const batchId = dto.bookings.length > 1 ? `CB_${Date.now()}_${dto.bookings.length}` : undefined;
    const results: Array<Record<string, unknown>> = [];

    for (let i = 0; i < dto.bookings.length; i++) {
      const item = dto.bookings[i];
      try {
        const itineraryStops = itineraries[i]?.dropoffLocations ?? [];
        const finalDropoff = itineraryStops[itineraryStops.length - 1];
        const requirement = await this.requirementsService.createRequirement(
          vendorUserId,
          {
            fulfillmentMode: 'DIRECT_DISPATCH' as any,
            vehicleType: item.vehicleType,
            quantity: item.quantity ?? 1,
            pickupLocation: {
              latitude: item.pickupLocation.latitude,
              longitude: item.pickupLocation.longitude,
              address: item.pickupLocation.address,
            },
            dropLocation: {
              latitude: finalDropoff?.latitude ?? item.dropLocation.latitude,
              longitude: finalDropoff?.longitude ?? item.dropLocation.longitude,
              address: finalDropoff?.address ?? item.dropLocation.address,
            },
            reportingTime: item.reportingTime,
            isScheduled: item.isScheduled,
            scheduledTriggerTime: item.scheduledTriggerTime,
            hasEscort: item.hasEscort,
            quoteId: item.quoteId,
            notes: this.composeNotes(item, i, dto.bookings.length, dto.batchName),
          } as CreateRequirementDto,
          {
            tenantId,
            riderEmployeeId: item.riderEmployeeIds?.[0] ?? item.riderEmployeeId,
            customBookingItinerary: itineraries[i],
            bookedByUserId,
            batchId,
          },
        );
        results.push({ index: i, success: true, requirement });
      } catch (err: any) {
        results.push({
          index: i,
          success: false,
          error: err?.message || 'Booking failed',
          code: err?.response?.error?.code ?? err?.code,
        });
      }
    }

    const succeeded = results.filter((r) => r.success).length;
    this.logger.log(
      `Tenant ${tenantId} custom bookings: ${succeeded}/${dto.bookings.length} created (batch ${batchId ?? 'single'}) by ${bookedByUserId}`,
    );
    return { batchId: batchId ?? null, batchName: dto.batchName ?? null, total: dto.bookings.length, succeeded, results };
  }

  private async managerEmployeeIds(
    tenantId: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ): Promise<string[] | undefined> {
    if (!managerUserId) return undefined;
    const employees = await this.db.corporateEmployee.findMany({
      where: {
        tenantId,
        managerUserId,
        ...(Array.isArray(officeScope) ? { officeId: { in: officeScope } } : {}),
      },
      select: { id: true },
    });
    return employees.map((employee) => employee.id);
  }

  private managerBookingWhere(employeeIds: string[]): Record<string, unknown> {
    if (employeeIds.length === 0) return { id: { in: [] } };
    return {
      OR: [
        { riderEmployeeId: { in: employeeIds } },
        ...employeeIds.map((id) => ({
          customBookingItinerary: {
            path: ['passengers'],
            array_contains: [{ id }],
          },
        })),
      ],
    };
  }

  private bookingHasManagerEmployee(requirement: any, employeeIds?: string[]): boolean {
    if (!employeeIds) return true;
    const ids = new Set(employeeIds);
    if (requirement.riderEmployeeId && ids.has(requirement.riderEmployeeId)) return true;
    const passengers = (requirement.customBookingItinerary as CorporateBookingItinerary | null)?.passengers ?? [];
    return passengers.some((passenger) => ids.has(passenger.id));
  }

  async listBookings(
    tenantId: string,
    query: CorporateBookingQueryDto,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 100);
    const managerEmployeeIds = await this.managerEmployeeIds(tenantId, managerUserId, officeScope);
    const where: any = {
      corporateTenantId: tenantId,
      ...(managerEmployeeIds ? this.managerBookingWhere(managerEmployeeIds) : {}),
    };
    if (query.status === 'ASSIGNED') {
      where.assignedQuantity = { gt: 0 };
    } else if (query.status === 'UNASSIGNED') {
      where.assignedQuantity = 0;
    } else if (query.status === 'COMPLETED') {
      where.status = { in: [RequirementStatus.FULFILLED, RequirementStatus.COMPLETED] };
    } else if (query.status === 'CANCELLED') {
      where.status = RequirementStatus.CANCELLED;
    } else if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query.batchId) where.batchId = query.batchId;
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.AND = [
        ...(where.AND ?? []),
        {
          OR: [
            { pickupAddress: { contains: s, mode: 'insensitive' } },
            { dropAddress: { contains: s, mode: 'insensitive' } },
            { notes: { contains: s, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const [total, rows] = await Promise.all([
      this.db.requirement.count({ where }),
      this.db.requirement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          pricingSnapshot: true,
          assignments: {
            where: ACTIVE_ASSIGNMENT,
            include: {
              driver: { include: { user: { select: { fullName: true, phone: true } } } },
              trip: { select: { id: true, status: true } },
            },
          },
        },
      }),
    ]);

    const riderIds = [...new Set(rows.map((r) => r.riderEmployeeId).filter(Boolean))] as string[];
    const bookerIds = [...new Set(rows.map((r) => r.bookedByUserId).filter(Boolean))] as string[];
    const [riders, bookers] = await Promise.all([
      riderIds.length
        ? this.db.corporateEmployee.findMany({
            where: { id: { in: riderIds } },
            select: { id: true, fullName: true, employeeCode: true },
          })
        : [],
      bookerIds.length
        ? this.db.user.findMany({
            where: { id: { in: bookerIds } },
            select: { id: true, fullName: true, email: true },
          })
        : [],
    ]);
    const riderMap = new Map(riders.map((r) => [r.id, r]));
    const bookerMap = new Map(bookers.map((u) => [u.id, u]));

    return {
      items: rows.map((r) => this.toListItem(r, riderMap, bookerMap, managerEmployeeIds)),
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private toListItem(
    r: any,
    riderMap: Map<string, any>,
    bookerMap: Map<string, any>,
    managerEmployeeIds?: string[],
  ) {
    const snap = r.pricingSnapshot;
    const managerIds = managerEmployeeIds ? new Set(managerEmployeeIds) : null;
    const itinerary = r.customBookingItinerary as CorporateBookingItinerary | null;
    const riders = (itinerary?.passengers ?? []).filter((passenger) => !managerIds || managerIds.has(passenger.id));
    const dropoffLocations = (itinerary?.dropoffLocations ?? [])
      .map((location) => ({
        ...location,
        riderEmployeeIds: location.riderEmployeeIds.filter((id) => !managerIds || managerIds.has(id)),
      }))
      .filter((location) => !managerIds || location.riderEmployeeIds.length > 0);
    return {
      id: r.id,
      batchId: r.batchId ?? null,
      vehicleType: r.vehicleType,
      quantity: r.quantity,
      assignedQuantity: r.assignedQuantity,
      status: r.status,
      pickupAddress: r.pickupAddress,
      dropAddress: r.dropAddress,
      reportingTime: r.reportingTime?.toISOString?.() ?? r.reportingTime,
      isScheduled: r.status === RequirementStatus.POSTED,
      hasEscort: Boolean(snap?.hasEscort),
      totalAmount: Number(r.totalAmount),
      ratePerVehicle: r.ratePerVehicle ? Number(r.ratePerVehicle) : null,
      distanceKm: snap?.distanceM ? Number((Number(snap.distanceM) / 1000).toFixed(1)) : null,
      chargeRupees: snap ? Number(snap.vendorPricePaise) / 100 : Number(r.totalAmount),
      rider: r.riderEmployeeId && (!managerIds || managerIds.has(r.riderEmployeeId))
        ? riderMap.get(r.riderEmployeeId) ?? null
        : null,
      riders,
      dropoffLocations,
      bookedBy: r.bookedByUserId ? bookerMap.get(r.bookedByUserId) ?? null : null,
      drivers: (r.assignments ?? []).map((a: any) => ({
        driverName: a.driver?.fullName || a.driver?.user?.fullName || 'Driver',
        driverPhone: a.driver?.phone || a.driver?.user?.phone || null,
        vehiclePlate: a.driver?.vehiclePlate || null,
        tripId: a.trip?.id ?? null,
        tripStatus: a.trip?.status ?? null,
      })),
      notes: r.notes ?? null,
      createdAt: r.createdAt?.toISOString?.() ?? r.createdAt,
    };
  }

  /** Tenant check then delegate to the shared requirement detail (offers, drivers, trip ids). */
  async getBooking(
    tenantId: string,
    id: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      select: {
        corporateTenantId: true,
        riderEmployeeId: true,
        bookedByUserId: true,
        batchId: true,
        customBookingItinerary: true,
      },
    });
    if (!requirement || requirement.corporateTenantId !== tenantId) {
      throw new NotFoundException('Booking not found');
    }
    const managerEmployeeIds = await this.managerEmployeeIds(tenantId, managerUserId, officeScope);
    if (!this.bookingHasManagerEmployee(requirement, managerEmployeeIds)) {
      throw new NotFoundException('Booking not found');
    }
    const { vendorUserId } = await this.getTenantVendor(tenantId);
    // 'CORPORATE_ADMIN' is not ADMIN/OPS, so the shared mapper hides driver payout like a vendor view.
    // Tenant ownership was verified above; corporate bookings may be owned by a vendor row other
    // than the tenant's provisioned one, so the shared vendor-ownership check is bypassed.
    const detail = await this.requirementsService.getRequirementDetails(id, vendorUserId, UserRole.CORPORATE_ADMIN, {
      bypassVendorOwnership: true,
    });

    const [rider, booker] = await Promise.all([
      requirement.riderEmployeeId
        ? this.db.corporateEmployee.findUnique({
            where: { id: requirement.riderEmployeeId },
            select: { id: true, fullName: true, employeeCode: true },
          })
        : null,
      requirement.bookedByUserId
        ? this.db.user.findUnique({
            where: { id: requirement.bookedByUserId },
            select: { id: true, fullName: true, email: true },
          })
        : null,
    ]);

    const itinerary = requirement.customBookingItinerary as CorporateBookingItinerary | null;
    const managerIds = managerEmployeeIds ? new Set(managerEmployeeIds) : null;
    return {
      ...detail,
      batchId: requirement.batchId ?? null,
      rider: rider && (!managerIds || managerIds.has(rider.id)) ? rider : null,
      riders: (itinerary?.passengers ?? []).filter((passenger) => !managerIds || managerIds.has(passenger.id)),
      dropoffLocations: (itinerary?.dropoffLocations ?? [])
        .map((location) => ({
          ...location,
          riderEmployeeIds: location.riderEmployeeIds.filter((employeeId) => !managerIds || managerIds.has(employeeId)),
        }))
        .filter((location) => !managerIds || location.riderEmployeeIds.length > 0),
      bookedBy: booker ?? null,
    };
  }

  async cancelBooking(
    tenantId: string,
    id: string,
    dto: CancelCorporateBookingDto,
    actorRole?: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    await this.assertTenantBooking(tenantId, id, managerUserId, officeScope);
    const { vendorUserId } = await this.getTenantVendor(tenantId);
    return this.requirementsService.cancelRequirement(id, vendorUserId, dto, actorRole ?? UserRole.CORPORATE_ADMIN, {
      bypassVendorOwnership: true,
    });
  }

  async retryBooking(
    tenantId: string,
    id: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    await this.assertTenantBooking(tenantId, id, managerUserId, officeScope);
    const { vendorUserId } = await this.getTenantVendor(tenantId);
    return this.requirementsService.retryRequirement(id, vendorUserId, { bypassVendorOwnership: true });
  }

  private async assertTenantBooking(
    tenantId: string,
    id: string,
    managerUserId?: string,
    officeScope?: string[] | null,
  ) {
    const requirement = await this.db.requirement.findUnique({
      where: { id },
      select: {
        corporateTenantId: true,
        riderEmployeeId: true,
        customBookingItinerary: true,
      },
    });
    if (!requirement || requirement.corporateTenantId !== tenantId) {
      throw new NotFoundException('Booking not found');
    }
    const managerEmployeeIds = await this.managerEmployeeIds(tenantId, managerUserId, officeScope);
    if (!this.bookingHasManagerEmployee(requirement, managerEmployeeIds)) {
      throw new NotFoundException('Booking not found');
    }
  }

  async getSummary(tenantId: string, managerUserId?: string, officeScope?: string[] | null) {
    const managerEmployeeIds = await this.managerEmployeeIds(tenantId, managerUserId, officeScope);
    const rows = await this.db.requirement.findMany({
      where: {
        corporateTenantId: tenantId,
        ...(managerEmployeeIds ? this.managerBookingWhere(managerEmployeeIds) : {}),
      } as any,
      select: { status: true, quantity: true, assignedQuantity: true, totalAmount: true },
    });
    const summary = {
      totalBookings: rows.length,
      totalCabs: rows.reduce((s, r) => s + r.quantity, 0),
      assignedCabs: rows.reduce((s, r) => s + r.assignedQuantity, 0),
      assignedBookings: 0,
      unassignedBookings: 0,
      searching: 0,
      inProgress: 0,
      completed: 0,
      cancelled: 0,
      estimatedSpend: 0,
    };
    for (const r of rows) {
      summary.estimatedSpend += Number(r.totalAmount);
      if (r.assignedQuantity > 0) summary.assignedBookings++;
      else summary.unassignedBookings++;
      if (r.status === RequirementStatus.COMPLETED || r.status === RequirementStatus.FULFILLED) summary.completed++;
      else if (r.status === RequirementStatus.CANCELLED) summary.cancelled++;
      else if (r.status === RequirementStatus.PARTIALLY_FULFILLED || r.status === RequirementStatus.IN_PROGRESS) summary.inProgress++;
      else summary.searching++;
    }
    return summary;
  }

  async getBillingSummary(tenantId: string) {
    const pending = await this.db.requirement.findMany({
      where: {
        corporateTenantId: tenantId,
        status: RequirementStatus.COMPLETED,
        invoiceLines: { none: {} },
      },
      select: { quantity: true, totalAmount: true },
    });
    const pendingAmountPaise = pending.reduce(
      (sum, booking) => sum + BigInt(Math.round(Number(booking.totalAmount) * 100)),
      0n,
    );
    return {
      pendingBookings: pending.length,
      pendingCabs: pending.reduce((sum, booking) => sum + booking.quantity, 0),
      pendingAmountPaise: pendingAmountPaise.toString(),
    };
  }
}
