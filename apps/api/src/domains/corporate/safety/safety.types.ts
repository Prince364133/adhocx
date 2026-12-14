import {
  CorporateTicketCategory,
  CorporateTicketPriority,
  CorporateTicketStatus,
} from '@adhocx/contracts';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * SOS incident lifecycle (doc 19 §0 safety/: new -> ack -> investigating -> escalated / resolved -> closed).
 *
 * Terminal ("closed") states are RESOLVED and FALSE_ALARM. POST /alerts/:id/close and the legacy
 * POST /alerts/:id/resolve both move an open alert into one of them.
 */
export type SosLifecycleAction = 'ACKNOWLEDGE' | 'INVESTIGATE' | 'ESCALATE' | 'CLOSE';

export const SOS_TERMINAL_STATUSES: readonly string[] = ['RESOLVED', 'FALSE_ALARM'];
export const SOS_OPEN_STATUSES: readonly string[] = [
  'NEW',
  'ACTIVE',
  'ACKNOWLEDGED',
  'INVESTIGATING',
  'ESCALATED',
  'RESPONDED',
];

/** Statuses each lifecycle action may start from. Anything else is an illegal transition (409). */
export const SOS_ALLOWED_FROM: Readonly<Record<SosLifecycleAction, readonly string[]>> = {
  // ESCALATED is acknowledgeable only while nobody has acknowledged it yet (auto-escalated alerts).
  ACKNOWLEDGE: ['NEW', 'ACTIVE', 'ESCALATED'],
  INVESTIGATE: ['ACKNOWLEDGED', 'ESCALATED', 'RESPONDED'],
  ESCALATE: ['NEW', 'ACTIVE', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESPONDED'],
  CLOSE: SOS_OPEN_STATUSES,
};

/** Outcome an alert is closed with. */
export type SosCloseOutcome = 'RESOLVED' | 'FALSE_ALARM';
export const SOS_CLOSE_OUTCOMES: readonly SosCloseOutcome[] = ['RESOLVED', 'FALSE_ALARM'];

/** Body of POST /corporate/safety/alerts/:id/{acknowledge|investigate|escalate|close}. */
export interface SosLifecycleNotesDto {
  /** Free-text incident notes; required for escalate and close, optional otherwise. */
  notes?: string;
  /** Display name of the commander (acknowledge only). */
  adminName?: string;
  /** close only: RESOLVED (default) or FALSE_ALARM. */
  outcome?: SosCloseOutcome;
}

export interface SosEscalationTickResult {
  /** Another instance held the lock, a tick was already running, or shutdown is in progress. */
  skipped: boolean;
  escalatedIds: string[];
}

// ---------------------------------------------------------------------------
// Support tickets
// ---------------------------------------------------------------------------

/** Legal transitions for the shared support workflow. */
export const TICKET_ALLOWED_TRANSITIONS: Readonly<Record<CorporateTicketStatus, readonly CorporateTicketStatus[]>> = {
  [CorporateTicketStatus.OPEN]: [CorporateTicketStatus.ASSIGNED, CorporateTicketStatus.IN_PROGRESS],
  [CorporateTicketStatus.ASSIGNED]: [CorporateTicketStatus.IN_PROGRESS, CorporateTicketStatus.OPEN],
  [CorporateTicketStatus.IN_PROGRESS]: [CorporateTicketStatus.WAITING_FOR_CORPORATE, CorporateTicketStatus.RESOLVED],
  [CorporateTicketStatus.WAITING_FOR_CORPORATE]: [CorporateTicketStatus.IN_PROGRESS, CorporateTicketStatus.RESOLVED],
  [CorporateTicketStatus.RESOLVED]: [CorporateTicketStatus.REOPENED, CorporateTicketStatus.CLOSED],
  [CorporateTicketStatus.REOPENED]: [CorporateTicketStatus.IN_PROGRESS],
  [CorporateTicketStatus.CLOSED]: [],
};

/** Body of POST /corporate/support/tickets (for an employee or the corporate tenant). */
export class CreateCorporateSupportTicketDto {
  /** Optional employee the ticket is raised for; must belong to the caller's tenant. */
  @IsOptional()
  @IsString()
  employeeId?: string;
  /** Forced to the caller's tenant by CorporateAccessGuard for corporate roles. */
  @IsOptional()
  @IsString()
  tenantId?: string;
  @IsEnum(CorporateTicketCategory, { message: 'Choose a valid ticket category.' })
  category!: CorporateTicketCategory;
  @IsOptional()
  @IsEnum(CorporateTicketPriority, { message: 'Choose a valid ticket priority.' })
  priority?: CorporateTicketPriority;
  @IsString()
  @IsNotEmpty({ message: 'Ticket title is required.' })
  @MaxLength(200, { message: 'Ticket title must be 200 characters or fewer.' })
  subject!: string;
  @IsString()
  @IsNotEmpty({ message: 'Description is required.' })
  @MaxLength(10_000, { message: 'Description must be 10,000 characters or fewer.' })
  description!: string;
  @IsOptional()
  @IsString()
  routeId?: string;
  @IsOptional()
  @IsString()
  stopId?: string;
}

/** Body of PATCH /corporate/support/tickets/:id/status (platform ADMIN). */
export interface UpdateSupportTicketStatusDto {
  status: CorporateTicketStatus;
  notes?: string;
}

export interface SupportTicketListQuery {
  tenantId?: string;
  employeeId?: string;
  employeeTickets?: 'only' | 'exclude';
  status?: CorporateTicketStatus;
  priority?: CorporateTicketPriority;
  category?: CorporateTicketCategory;
  search?: string;
  from?: Date;
  to?: Date;
  limit?: number;
  offset?: number;
}

export interface TicketAttachmentInput {
  fileName: string;
  fileType: string;
  fileSize: number;
  storageReference: string;
  uploadedBy: string;
}

export interface UpdateTicketAssignmentDto {
  team?: string | null;
  userId?: string | null;
}

export interface CreateCorporateTicketMessageDto {
  message: string;
  isInternal?: boolean;
}

export interface AssignCorporateTicketDto {
  assignedToUserId: string | null;
  notes?: string;
}

export interface ReopenCorporateTicketDto {
  reason: string;
}

export interface CorporateTicketMessageResponse {
  id: string;
  ticketId: string;
  senderId: string;
  senderRole: string;
  senderName?: string | null;
  message: string;
  isInternal: boolean;
  createdAt: string;
}

export interface CorporateTicketActivityResponse {
  id: string;
  action: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  timestamp: string;
  metadata?: Record<string, unknown>;
}
