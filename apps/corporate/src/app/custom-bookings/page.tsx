'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Calendar,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  MapPin,
  Pencil,
  Plus,
  Route as RouteIcon,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { PageLoadingSkeleton } from '@adhocx/ui/page-loading';
import { MetricCard } from '../../components/common/Cards/MetricCard';
import { StatusBadge } from '../../components/common/Badge/StatusBadge';
import { Button } from '../../components/common/Buttons/Button';
import { useSession } from '../../lib/auth/SessionContext';
import {
  customBookingsApi,
  employeeApi,
} from '../../lib/api/corporate';
import { getApiBaseUrl } from '../../lib/api/client';
import type {
  CustomBookingBatchResult,
  CustomBookingItem,
  CustomBookingListItem,
  CustomBookingQuote,
  CustomBookingsPage,
  CustomBookingSummary,
  Employee,
  EmployeeLocation,
} from '../../lib/api/types';
import styles from './CustomBookings.module.css';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function reportingTimeIso(date: string, time: string): string | null {
  if (!date || !time) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: 38,
  padding: '0 12px',
  borderRadius: 8,
  border: '1px solid var(--border-subtle)',
  backgroundColor: 'var(--bg-surface-muted)',
  color: 'var(--text-primary)',
  fontSize: 13,
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--text-secondary)',
  marginBottom: 5,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
};

interface EndpointState {
  address: string;
  latitude: number | null;
  longitude: number | null;
  locating: boolean;
  located: boolean;
}

interface CartEntry {
  key: string;
  vehicleType: string;
  vehicleLabel: string;
  quantity: number;
  riderEmployeeId: string;
  riderName: string;
  riderEmployeeIds: string[];
  riderNames: string[];
  reportingTime: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropAddress: string;
  dropLat: number;
  dropLng: number;
  passengers: number;
  hasEscort: boolean;
  pickupInstructions: string;
  dropInstructions: string;
  dropoffLocations: Array<{
    address: string;
    latitude: number;
    longitude: number;
    riderEmployeeIds: string[];
    guestCount: number;
  }>;
  additionalInfo: string;
  notes: string;
  quoteId?: string;
  priceRupees?: number;
  basePriceRupees?: number;
  escortFareRupees?: number;
  distanceKm?: number;
  etaMinutes?: number;
}

interface DropoffDraft extends EndpointState {
  key: string;
  riderEmployeeIds: string[];
}

interface QuoteWithSignature extends CustomBookingQuote {
  signature: string;
}

const emptyEndpoint: EndpointState = { address: '', latitude: null, longitude: null, locating: false, located: false };

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function CustomBookingsInner() {
  const session = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const deepLinkBookingId = searchParams.get('booking');
  const tenantId = session.tenantId;

  const [drawerOpen, setDrawerOpen] = useState(false);

  // ---------- List state ----------
  const [summary, setSummary] = useState<CustomBookingSummary | null>(null);
  const [listData, setListData] = useState<CustomBookingsPage | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ id: string; data: any } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailSeq = useRef(0);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [cancelModal, setCancelModal] = useState<{ id: string; booking: CustomBookingListItem } | null>(null);

  // ---------- Data loading ----------

  const loadSummary = useCallback(async () => {
    if (!tenantId) return;
    try {
      setSummary(await customBookingsApi.summary());
    } catch {
      /* summary is best-effort */
    }
  }, [tenantId]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setListLoading(true);
    try {
      const res = await customBookingsApi.list({
        status: statusFilter,
        page,
        limit: 20,
      });
      setListData(res);
      setTotalPagesLocal(res.totalPages);
    } catch {
      setListData(null);
    } finally {
      setListLoading(false);
    }
  }, [tenantId, statusFilter, page]);

  const [totalPagesLocal, setTotalPagesLocal] = useState(1);

  // ---------- List actions ----------

  const toggleDetail = useCallback(async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setDetail(null);
      return;
    }
    const seq = ++detailSeq.current;
    setExpandedId(id);
    setDetailLoading(true);
    setDetail(null);
    try {
      const data = await customBookingsApi.get(id);
      if (seq === detailSeq.current) setDetail({ id, data });
    } catch (err: any) {
      if (seq === detailSeq.current) setDetail({ id, data: { error: true, message: err?.message } });
    } finally {
      if (seq === detailSeq.current) setDetailLoading(false);
    }
  }, [expandedId]);

  const bookingAction = async (id: string, action: 'cancel' | 'retry') => {
    setActionBusy(`${id}:${action}`);
    try {
      if (action === 'cancel') await customBookingsApi.cancel(id);
      else await customBookingsApi.retry(id);
      await loadList();
      await loadSummary();
      if (expandedId === id) setExpandedId(null);
    } catch (err: any) {
      alert(err?.message || `Could not ${action} booking`);
    } finally {
      setActionBusy(null);
    }
  };

  const cancellable = (s: string) => !['COMPLETED', 'FULFILLED', 'CANCELLED'].includes(s);
  const retryable = (s: string) => s === 'NO_DRIVER_AVAILABLE';

  useEffect(() => {
    if (session.status !== 'ready' || !tenantId) return;
    void loadSummary();
    void loadList();
  }, [session.status, tenantId, loadSummary, loadList]);

  // SSE real-time updates for booking status changes
  useEffect(() => {
    if (session.status !== 'ready' || !tenantId) return;

    let eventSource: EventSource | null = null;

    const connectSSE = async () => {
      try {
        // Get vendor ID for SSE channel
        const { vendorId } = await customBookingsApi.getVendorId(tenantId);
        
        if (!vendorId) {
          console.warn('No vendor ID found for SSE connection');
          return;
        }

        // Connect to SSE endpoint
        const url = `${getApiBaseUrl()}/notifications/events?channel=vendor:${vendorId}`;
        eventSource = new EventSource(url, {
          withCredentials: true,
        });

        // Handle requirement status events
        eventSource.addEventListener('REQUIREMENT_NO_DRIVERS', (event) => {
          console.log('REQUIREMENT_NO_DRIVERS event received:', event.data);
          void loadList();
          void loadSummary();
        });

        eventSource.addEventListener('REQUIREMENT_MANUAL_QUEUE', (event) => {
          console.log('REQUIREMENT_MANUAL_QUEUE event received:', event.data);
          void loadList();
          void loadSummary();
        });

        eventSource.addEventListener('REQUIREMENT_DISPATCHING', (event) => {
          console.log('REQUIREMENT_DISPATCHING event received:', event.data);
          void loadList();
          void loadSummary();
        });

        eventSource.addEventListener('REQUIREMENT_SEARCHING', (event) => {
          console.log('REQUIREMENT_SEARCHING event received:', event.data);
          void loadList();
          void loadSummary();
        });

        eventSource.addEventListener('REQUIREMENT_FULFILLMENT_UPDATED', (event) => {
          console.log('REQUIREMENT_FULFILLMENT_UPDATED event received:', event.data);
          void loadList();
          void loadSummary();
        });

        eventSource.onerror = (error) => {
          console.error('SSE connection error:', error);
        };

        eventSource.onopen = () => {
          console.log('SSE connection opened for vendor:', vendorId);
        };
      } catch (err) {
        console.error('Failed to connect SSE:', err);
      }
    };

    void connectSSE();

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [session.status, tenantId, loadList, loadSummary]);

  // Deep link: /custom-bookings?booking=<requirementId> fetches & renders that booking even if off page 1.
  const [deepLinkBooking, setDeepLinkBooking] = useState<any>(null);
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    if (!deepLinkBookingId || deepLinkHandled.current || !tenantId) return;
    deepLinkHandled.current = true;
    void toggleDetail(deepLinkBookingId);
    void customBookingsApi
      .get(deepLinkBookingId)
      .then((res) => setDeepLinkBooking(res))
      .catch(() => setDeepLinkBooking(null));
  }, [deepLinkBookingId, tenantId, toggleDetail]);

  // ---------- Render ----------

  if (session.status === 'loading') return <PageLoadingSkeleton variant="table" />;
  if (!tenantId) return <PageLoadingSkeleton variant="table" />;

  const statusCards = [
    { key: 'ALL', label: 'All', value: summary?.totalBookings ?? '—', sub: 'All bookings', icon: <RouteIcon size={18} />, color: 'var(--brand-primary)' },
    { key: 'ASSIGNED', label: 'Assigned', value: summary?.assignedBookings ?? '—', sub: 'Bookings with assigned cabs', icon: <Car size={18} />, color: 'var(--color-info)' },
    { key: 'UNASSIGNED', label: 'Unassigned', value: summary?.unassignedBookings ?? '—', sub: 'Bookings without assigned cabs', icon: <Search size={18} />, color: 'var(--color-warning)' },
    { key: 'COMPLETED', label: 'Completed', value: summary?.completed ?? '—', sub: 'Completed bookings', icon: <CheckCircle2 size={18} />, color: 'var(--color-success)' },
    { key: 'CANCELLED', label: 'Cancelled', value: summary?.cancelled ?? '—', sub: 'Cancelled bookings', icon: <X size={18} />, color: 'var(--color-danger)' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1400, margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
          flexWrap: 'wrap', gap: 16, padding: '20px 24px', borderRadius: 12,
          backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: 'var(--brand-primary-subtle, rgba(var(--brand-primary-rgb), 0.12))', color: 'var(--brand-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Car size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'var(--text-primary)' }}>Custom Cab Bookings</h1>
            <p style={{ margin: '2px 0 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
              Book cabs on demand — single trips, quantities, or bulk fleets. Drivers are dispatched automatically and every booking is billed to your corporate account.
            </p>
          </div>
        </div>
        <Button variant="primary" size="sm" onClick={() => setDrawerOpen(true)}>
          <Plus size={14} style={{ marginRight: 6, verticalAlign: -2 }} /> New Booking
        </Button>
      </div>

      {/* Summary cards — clickable filters */}
      <div className="cu-summary-grid">
        {statusCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={card.value}
            icon={card.icon}
            highlightColor={card.color}
            subtext={card.sub}
            active={statusFilter === card.key}
            onClick={() => {
              setPage(1);
              setStatusFilter(card.key);
            }}
          />
        ))}
      </div>

      {/* List view */}
      <BookingsList
        listData={listData}
        listLoading={listLoading}
        statusFilter={statusFilter}
        setStatusFilter={(s: string) => { setStatusFilter(s); setPage(1); }}
        page={page}
        setPage={setPage}
        totalPages={totalPagesLocal}
        expandedId={expandedId}
        detail={detail}
        detailLoading={detailLoading}
        toggleDetail={toggleDetail}
        bookingAction={bookingAction}
        actionBusy={actionBusy}
        cancellable={cancellable}
        retryable={retryable}
        cancelModal={cancelModal}
        setCancelModal={setCancelModal}
        deepLinkBookingId={deepLinkBookingId}
        deepLinkBooking={deepLinkBooking}
        onDismissDeepLink={() => setDeepLinkBooking(null)}
      />

      {/* Booking Drawer */}
      {drawerOpen && (
        <div className={styles.overlay} onClick={() => setDrawerOpen(false)}>
          <div className={styles.drawer} onClick={(e) => e.stopPropagation()}>
            <BookingDrawerContent
              tenantId={tenantId}
              onClose={() => setDrawerOpen(false)}
              onBookingCreated={(closeDrawer = true) => {
                if (closeDrawer) setDrawerOpen(false);
                void loadSummary();
                void loadList();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Booking Drawer Content
// ---------------------------------------------------------------------------

function BookingDrawerContent({ tenantId, onClose, onBookingCreated }: { tenantId: string; onClose: () => void; onBookingCreated: (closeDrawer?: boolean) => void }) {
  const [categories, setCategories] = useState<Array<{ vehicleType: string; categoryLabel?: string; maxSeats?: number; seatingCapacity?: string }>>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeLoadError, setEmployeeLoadError] = useState<string | null>(null);
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [riderLocations, setRiderLocations] = useState<EmployeeLocation[]>([]);

  const [batchName, setBatchName] = useState('');
  const [vehicleType, setVehicleType] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [riderEmployeeIds, setRiderEmployeeIds] = useState<string[]>([]);
  const [dropRiderEmployeeIds, setDropRiderEmployeeIds] = useState<string[]>([]);
  const [additionalDropoffs, setAdditionalDropoffs] = useState<DropoffDraft[]>([]);
  const riderEmployeeId = riderEmployeeIds[0] ?? '';
  const [rideDate, setRideDate] = useState(todayIso());
  const [rideTime, setRideTime] = useState('08:00');
  const [pickup, setPickup] = useState<EndpointState>({ ...emptyEndpoint });
  const [drop, setDrop] = useState<EndpointState>({ ...emptyEndpoint });
  const [passengers, setPassengers] = useState(4);
  const [hasEscort, setHasEscort] = useState(false);
  const [pickupInstructions, setPickupInstructions] = useState('');
  const [dropInstructions, setDropInstructions] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');
  const [notes, setNotes] = useState('');

  const [quote, setQuote] = useState<QuoteWithSignature | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteRequestId = useRef(0);

  const [cart, setCart] = useState<CartEntry[]>([]);
  const [deploying, setDeploying] = useState(false);
  const [deployResult, setDeployResult] = useState<CustomBookingBatchResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [locationSearch, setLocationSearch] = useState<{ mode: 'pickup' | 'drop'; query: string } | null>(null);
  const locationSearchFrameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const handleLocationPickerMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== locationSearchFrameRef.current?.contentWindow) return;

      const message = event.data;
      if (message?.type === 'location-picker-close') {
        setLocationSearch(null);
        return;
      }

      const location = message?.location;
      if (
        message?.type !== 'location-picker-select' ||
        (message.mode !== 'pickup' && message.mode !== 'drop') ||
        typeof location?.address !== 'string' ||
        !Number.isFinite(location.latitude) ||
        !Number.isFinite(location.longitude)
      ) {
        return;
      }

      const endpoint = {
        address: location.address,
        latitude: location.latitude,
        longitude: location.longitude,
        locating: false,
        located: true,
      };
      if (message.mode === 'pickup') {
        setPickup(endpoint);
      } else {
        setDrop(endpoint);
      }
      setQuote(null);
      setLocationSearch(null);
    };

    window.addEventListener('message', handleLocationPickerMessage);
    return () => window.removeEventListener('message', handleLocationPickerMessage);
  }, []);

  const filteredEmployees = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter((employee) =>
      [employee.fullName, employee.employeeCode, employee.email, employee.phoneNumber, employee.department]
        .some((value) => value?.toLowerCase().includes(query)),
    );
  }, [employeeSearch, employees]);

  useEffect(() => {
    void customBookingsApi
      .vehicleCategories()
      .then((cats) => setCategories((cats || []).filter((c) => c.isActive !== false)))
      .catch(() => setCategories([]));
    let active = true;
    const loadActiveEmployees = async () => {
      const firstPage = await employeeApi.list(tenantId, {
        isActive: 'true',
        page: 1,
        limit: 100,
      });
      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(0, firstPage.pagination.totalPages - 1) }, (_, index) =>
          employeeApi.list(tenantId, {
            isActive: 'true',
            page: index + 2,
            limit: 100,
          }),
        ),
      );
      return [...firstPage.items, ...remainingPages.flatMap((page) => page.items)];
    };
    setEmployeeLoadError(null);
    void loadActiveEmployees()
      .then((items) => {
        if (active) setEmployees(items);
      })
      .catch((error: unknown) => {
        if (active) {
          setEmployees([]);
          setEmployeeLoadError(error instanceof Error ? error.message : 'Unable to load employees.');
        }
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const capacityForVehicle = (selectedType: string) => {
    const category = categories.find((c) => c.vehicleType === selectedType);
    const capacity = Number(category?.maxSeats ?? category?.seatingCapacity);
    return Number.isFinite(capacity) && capacity > 0 ? capacity : 4;
  };
  const selectedVehicleCapacity = () => capacityForVehicle(vehicleType);
  const recommendedCabCount = Math.max(1, Math.ceil(passengers / selectedVehicleCapacity()));

  const toggleRider = (employeeId: string) => {
    const next = riderEmployeeIds.includes(employeeId)
      ? riderEmployeeIds.filter((id) => id !== employeeId)
      : [...riderEmployeeIds, employeeId];
    setRiderEmployeeIds(next);
    setPassengers(Math.max(1, next.length));
    setQuantity(Math.max(1, Math.ceil(Math.max(1, next.length) / selectedVehicleCapacity())));
    setDropRiderEmployeeIds((ids) => ids.filter((id) => next.includes(id)));
    setAdditionalDropoffs((stops) => stops.map((stop) => ({
      ...stop,
      riderEmployeeIds: stop.riderEmployeeIds.filter((id) => next.includes(id)),
    })));
  };

  const assignRiderToDropoff = (employeeId: string, stopKey?: string) => {
    const selectedStop = stopKey ?? 'primary';
    const currentlyAssigned = selectedStop === 'primary'
      ? dropRiderEmployeeIds.includes(employeeId)
      : additionalDropoffs.find((stop) => stop.key === selectedStop)?.riderEmployeeIds.includes(employeeId) ?? false;
    setDropRiderEmployeeIds((ids) => selectedStop === 'primary' && !currentlyAssigned
      ? [...ids.filter((id) => id !== employeeId), employeeId]
      : ids.filter((id) => id !== employeeId));
    setAdditionalDropoffs((stops) => stops.map((stop) => ({
      ...stop,
      riderEmployeeIds: stop.key === selectedStop && !currentlyAssigned
        ? [...stop.riderEmployeeIds.filter((id) => id !== employeeId), employeeId]
        : stop.riderEmployeeIds.filter((id) => id !== employeeId),
    })));
    if (!currentlyAssigned) {
      if (selectedStop !== 'primary') {
        setDropRiderEmployeeIds((ids) => ids.filter((id) => id !== employeeId));
      } else {
        setAdditionalDropoffs((stops) => stops.map((stop) => ({
          ...stop,
          riderEmployeeIds: stop.riderEmployeeIds.filter((id) => id !== employeeId),
        })));
      }
    }
  };

  const addDropoff = () => {
    if (additionalDropoffs.length >= 19) {
      setFormError('A booking can include up to 20 drop-off locations.');
      return;
    }
    setFormError(null);
    setAdditionalDropoffs((stops) => [
      ...stops,
      {
        key: `drop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        ...emptyEndpoint,
        riderEmployeeIds: [],
      },
    ]);
  };

  const resolveAdditionalDropoff = async (key: string) => {
    const stop = additionalDropoffs.find((item) => item.key === key);
    if (!stop?.address.trim()) {
      setFormError('Enter an address before resolving the drop-off location.');
      return;
    }
    setAdditionalDropoffs((stops) => stops.map((item) => item.key === key ? { ...item, locating: true } : item));
    setFormError(null);
    try {
      const location = await customBookingsApi.geocode(stop.address.trim());
      setAdditionalDropoffs((stops) => stops.map((item) => item.key === key ? {
        ...item,
        address: location.formattedAddress || stop.address.trim(),
        latitude: location.latitude,
        longitude: location.longitude,
        locating: false,
        located: true,
      } : item));
      setQuote(null);
    } catch (err: any) {
      setAdditionalDropoffs((stops) => stops.map((item) => item.key === key ? { ...item, locating: false, located: false } : item));
      setFormError(err?.message || 'Could not resolve the drop-off address.');
    }
  };

  useEffect(() => {
    if (!tenantId || !riderEmployeeId) {
      setRiderLocations([]);
      return;
    }
    void employeeApi
      .get(tenantId, riderEmployeeId)
      .then((emp: any) => setRiderLocations(Array.isArray(emp?.locations) ? emp.locations : []))
      .catch(() => setRiderLocations([]));
  }, [tenantId, riderEmployeeId]);

  // Check for selected location from LocationSearch page
  useEffect(() => {
    const selected = sessionStorage.getItem('selectedLocation');
    if (selected) {
      try {
        const { address, latitude, longitude, mode } = JSON.parse(selected);
        sessionStorage.removeItem('selectedLocation');
        if (mode === 'pickup') {
          setPickup({ address, latitude, longitude, locating: false, located: true });
        } else if (mode === 'drop') {
          setDrop({ address, latitude, longitude, locating: false, located: true });
        }
        setQuote(null);
      } catch {
        sessionStorage.removeItem('selectedLocation');
      }
    }
  }, []);

  const reportingIso = useMemo(
    () => reportingTimeIso(rideDate, rideTime),
    [rideDate, rideTime],
  );

  const quoteSignature = useMemo(
    () =>
      JSON.stringify([
        vehicleType,
        pickup.latitude,
        pickup.longitude,
        drop.latitude,
        drop.longitude,
        additionalDropoffs.map((stop) => [stop.latitude, stop.longitude, stop.address]),
        reportingIso,
        hasEscort,
      ]),
    [vehicleType, pickup.latitude, pickup.longitude, drop.latitude, drop.longitude, additionalDropoffs, reportingIso, hasEscort],
  );
  const quoteStale = !quote || quoteSignature !== quote.signature;

  const fetchQuote = useCallback(async () => {
    const requestId = ++quoteRequestId.current;
    if (
      !vehicleType ||
      pickup.latitude == null ||
      pickup.longitude == null ||
      drop.latitude == null ||
      drop.longitude == null ||
      !reportingIso ||
      additionalDropoffs.some((stop) => stop.latitude == null || stop.longitude == null)
    ) {
      setQuoteError('Select a vehicle and resolve both pickup and drop addresses first.');
      setQuote(null);
      setQuoting(false);
      return;
    }
    setQuoting(true);
    setQuoteError(null);
    try {
      const dropoffRoute = [
        { address: drop.address, latitude: drop.latitude, longitude: drop.longitude },
        ...additionalDropoffs.map((stop) => ({
          address: stop.address,
          latitude: stop.latitude!,
          longitude: stop.longitude!,
        })),
      ];
      const finalDropoff = dropoffRoute[dropoffRoute.length - 1];
      const res = await customBookingsApi.quote({
        pickup: { latitude: pickup.latitude, longitude: pickup.longitude, address: pickup.address },
        drop: finalDropoff,
        waypoints: dropoffRoute.slice(0, -1),
        vehicleCategory: vehicleType,
        hasEscort,
        pickupTime: reportingIso,
      });
      if (requestId === quoteRequestId.current) setQuote({ ...res, signature: quoteSignature });
    } catch (err: any) {
      if (requestId === quoteRequestId.current) {
        setQuote(null);
        setQuoteError(err?.message || 'Could not get a price quote for this route.');
      }
    } finally {
      if (requestId === quoteRequestId.current) setQuoting(false);
    }
  }, [
    additionalDropoffs,
    drop.address,
    drop.latitude,
    drop.longitude,
    hasEscort,
    pickup.address,
    pickup.latitude,
    pickup.longitude,
    quoteSignature,
    reportingIso,
    vehicleType,
  ]);

  useEffect(() => {
    if (!vehicleType || pickup.latitude == null || pickup.longitude == null || drop.latitude == null || drop.longitude == null || !reportingIso) {
      quoteRequestId.current += 1;
      setQuote(null);
      setQuoteError(null);
      setQuoting(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchQuote();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [drop.latitude, drop.longitude, fetchQuote, pickup.latitude, pickup.longitude, reportingIso, vehicleType]);

  useEffect(() => {
    if (!quote || quoteStale) return;
    const expiresIn = Math.max(0, new Date(quote.expiresAt).getTime() - Date.now() + 1000);
    const timer = window.setTimeout(() => {
      void fetchQuote();
    }, expiresIn);
    return () => window.clearTimeout(timer);
  }, [fetchQuote, quote, quoteStale]);

  const vehicleLabel = (vt: string) =>
    categories.find((c) => c.vehicleType === vt)?.categoryLabel || vt;

  const riderName = (id: string) => employees.find((e) => e.id === id)?.fullName || '';

  const canAddToCart =
    !!vehicleType &&
    pickup.latitude != null &&
    pickup.longitude != null &&
    drop.latitude != null &&
    drop.longitude != null &&
    !!reportingIso &&
    additionalDropoffs.every((stop) => stop.latitude != null && stop.longitude != null) &&
    !!quote &&
    !quoteStale &&
    !quoting;

  const createCartEntry = (): CartEntry | null => {
    setFormError(null);
    if (!quote || quoteStale) {
      setFormError('Wait for the current route price to finish updating.');
      return null;
    }
    if (!vehicleType) {
      setFormError('Select a vehicle type.');
      return null;
    }
    if (pickup.latitude == null || pickup.longitude == null || drop.latitude == null || drop.longitude == null) {
      setFormError('Resolve both pickup and drop addresses first.');
      return null;
    }
    if (!reportingIso) {
      setFormError('Pick a valid date and time.');
      return null;
    }
    if (pickup.latitude === drop.latitude && pickup.longitude === drop.longitude) {
      setFormError('Pickup and drop cannot be the same location.');
      return null;
    }

    const assignedRiderIds = [
      ...dropRiderEmployeeIds,
      ...additionalDropoffs.flatMap((stop) => stop.riderEmployeeIds),
    ];
    if (riderEmployeeIds.some((id) => assignedRiderIds.filter((assignedId) => assignedId === id).length !== 1)) {
      setFormError('Assign each selected employee to exactly one drop-off location.');
      return null;
    }
    if (additionalDropoffs.some((stop) => !stop.address.trim() || stop.latitude == null || stop.longitude == null)) {
      setFormError('Resolve the address for every additional drop-off location.');
      return null;
    }

    const dropoffLocations = [
      {
        address: drop.address,
        latitude: drop.latitude!,
        longitude: drop.longitude!,
        riderEmployeeIds: [...dropRiderEmployeeIds],
        guestCount: Math.max(0, passengers - riderEmployeeIds.length),
      },
      ...additionalDropoffs.map((stop) => ({
        address: stop.address,
        latitude: stop.latitude!,
        longitude: stop.longitude!,
        riderEmployeeIds: [...stop.riderEmployeeIds],
        guestCount: 0,
      })),
    ];
    const finalDropoff = dropoffLocations[dropoffLocations.length - 1];
    const entry: CartEntry = {
      key: `cab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      vehicleType,
      vehicleLabel: vehicleLabel(vehicleType),
      quantity,
      riderEmployeeId,
      riderName: riderEmployeeId ? riderName(riderEmployeeId) : '',
      riderEmployeeIds: [...riderEmployeeIds],
      riderNames: riderEmployeeIds.map(riderName),
      reportingTime: reportingIso!,
      pickupAddress: pickup.address,
      pickupLat: pickup.latitude!,
      pickupLng: pickup.longitude!,
      dropAddress: finalDropoff.address,
      dropLat: finalDropoff.latitude,
      dropLng: finalDropoff.longitude,
      passengers,
      hasEscort,
      pickupInstructions,
      dropInstructions,
      dropoffLocations,
      additionalInfo,
      notes,
      quoteId: quote && !quoteStale ? quote.quoteId : undefined,
      priceRupees: quote && !quoteStale ? quote.vendorPriceRupees : undefined,
      basePriceRupees: quote && !quoteStale ? quote.baseVendorPriceRupees : undefined,
      escortFareRupees: quote && !quoteStale ? quote.escortFareRupees : undefined,
      distanceKm: quote && !quoteStale ? quote.displayedKm : undefined,
      etaMinutes: quote && !quoteStale ? Math.round((quote.routeDistanceM / 1000 / 30) * 60) : undefined,
    };
    return entry;
  };

  const addToCart = () => {
    if (deploying) return;
    const entry = createCartEntry();
    if (!entry) return;
    setCart((c: CartEntry[]) => [...c, entry]);
    setPickup({ ...emptyEndpoint });
    setDrop({ ...emptyEndpoint });
    setQuote(null);
    setQuoteError(null);
    setPickupInstructions('');
    setDropInstructions('');
    setDropRiderEmployeeIds([]);
    setAdditionalDropoffs([]);
    setAdditionalInfo('');
    setNotes('');
    setPassengers(4);
    setHasEscort(false);
  };

  const cartTotal = cart.reduce((sum, c) => sum + (c.priceRupees ?? 0) * c.quantity, 0);
  const cartCabs = cart.reduce((sum, c) => sum + c.quantity, 0);

  const toApiItem = (c: CartEntry): CustomBookingItem => ({
    vehicleType: c.vehicleType,
    quantity: c.quantity,
    pickupLocation: { latitude: c.pickupLat, longitude: c.pickupLng, address: c.pickupAddress },
    dropLocation: { latitude: c.dropLat, longitude: c.dropLng, address: c.dropAddress },
    reportingTime: c.reportingTime,
    isScheduled: new Date(c.reportingTime).getTime() > Date.now() + 5 * 60 * 1000,
    hasEscort: c.hasEscort || undefined,
    quoteId: c.quoteId,
    passengers: c.passengers || undefined,
    pickupInstructions: c.pickupInstructions || undefined,
    dropInstructions: c.dropInstructions || undefined,
    additionalInfo: c.additionalInfo || undefined,
    notes: c.notes || undefined,
    riderEmployeeId: c.riderEmployeeId || undefined,
    riderEmployeeIds: c.riderEmployeeIds.length ? c.riderEmployeeIds : undefined,
    dropoffLocations: c.dropoffLocations,
  });

  const deploy = async () => {
    if (!cart.length) return;
    setDeploying(true);
    setDeployResult(null);
    setFormError(null);
    try {
      const res = await customBookingsApi.create({
        bookings: cart.map(toApiItem),
        batchName: batchName.trim() || undefined,
      });
      setDeployResult(res);
      const failed = res.results.filter((r) => !r.success);
      if (res.succeeded === res.total) {
        setCart([]);
        setBatchName('');
        onBookingCreated();
      } else {
        const failedIndexes = new Set(failed.map((f) => f.index));
        setCart((current) => current.filter((_, i) => failedIndexes.has(i)));
        if (res.succeeded > 0) onBookingCreated(false);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Deployment failed. Please try again.');
    } finally {
      setDeploying(false);
    }
  };

  const createBooking = async () => {
    if (deploying) return;
    const entry = createCartEntry();
    if (!entry) return;

    const pendingEntries = [...cart, entry];
    setDeploying(true);
    setDeployResult(null);
    setFormError(null);
    try {
      const res = await customBookingsApi.create({
        bookings: pendingEntries.map(toApiItem),
        batchName: batchName.trim() || undefined,
      });
      setDeployResult(res);
      if (res.succeeded === res.total) {
        setCart([]);
        setBatchName('');
        onBookingCreated();
        return;
      }

      const failedIndexes = new Set(res.results.filter((result) => !result.success).map((result) => result.index));
      setCart(pendingEntries.filter((_, index) => failedIndexes.has(index)));
      if (res.succeeded > 0) onBookingCreated(false);
      setVehicleType('');
      setQuantity(1);
      setRiderEmployeeIds([]);
      setDropRiderEmployeeIds([]);
      setAdditionalDropoffs([]);
      setRideDate(todayIso());
      setRideTime('08:00');
      setPickup({ ...emptyEndpoint });
      setDrop({ ...emptyEndpoint });
      setPassengers(4);
      setHasEscort(false);
      setPickupInstructions('');
      setDropInstructions('');
      setAdditionalInfo('');
      setNotes('');
      setQuote(null);
      setQuoteError(null);
    } catch (err: any) {
      setFormError(err?.message || 'Could not create the booking. Please try again.');
    } finally {
      setDeploying(false);
    }
  };

  const cloneCartEntry = (entry: CartEntry) => {
    setCart((c: CartEntry[]) => [...c, { ...entry, key: `cab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, quoteId: undefined, priceRupees: undefined, basePriceRupees: undefined, escortFareRupees: undefined, distanceKm: undefined }]);
  };

  const loadEntryToForm = (entry: CartEntry) => {
    setVehicleType(entry.vehicleType);
    setQuantity(entry.quantity);
    setRiderEmployeeIds(entry.riderEmployeeIds ?? (entry.riderEmployeeId ? [entry.riderEmployeeId] : []));
    const d = new Date(entry.reportingTime);
    setRideDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    setRideTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setPickup({ address: entry.pickupAddress, latitude: entry.pickupLat, longitude: entry.pickupLng, locating: false, located: true });
    const primaryDrop = entry.dropoffLocations?.[0];
    setDrop({
      address: primaryDrop?.address ?? entry.dropAddress,
      latitude: primaryDrop?.latitude ?? entry.dropLat,
      longitude: primaryDrop?.longitude ?? entry.dropLng,
      locating: false,
      located: true,
    });
    setDropRiderEmployeeIds(primaryDrop?.riderEmployeeIds ?? []);
    setAdditionalDropoffs((entry.dropoffLocations ?? []).slice(1).map((stop) => ({
      key: `drop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      address: stop.address,
      latitude: stop.latitude,
      longitude: stop.longitude,
      locating: false,
      located: true,
      riderEmployeeIds: stop.riderEmployeeIds,
    })));
    setPassengers(entry.passengers);
    setHasEscort(entry.hasEscort);
    setPickupInstructions(entry.pickupInstructions);
    setDropInstructions(entry.dropInstructions);
    setAdditionalInfo(entry.additionalInfo);
    setNotes(entry.notes);
    setQuote(null);
  };

  const section: React.CSSProperties = {
    padding: '18px 20px', borderRadius: 12, backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 14,
  };

  const EndpointEditor = ({ which, title, icon, value, setValue }: any) => {
    const openLocationSearch = () => {
      setLocationSearch({ mode: which, query: value.address });
    };

    return (
      <div style={{ ...section, flex: 1, minWidth: 280 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
          {icon} {title}
          {value.located && <CheckCircle2 size={15} color="var(--color-success)" />}
        </div>
        <div>
          <label style={labelStyle}>Address</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              style={inputStyle}
              placeholder="Search address…"
              value={value.address}
              onChange={(e) => setValue({ ...value, address: e.target.value, located: false })}
            />
            <Button variant="secondary" size="sm" onClick={openLocationSearch}>
              <MapPin size={14} style={{ marginRight: 4, verticalAlign: -2 }} /> Search
            </Button>
          </div>
          {value.latitude != null && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              {value.latitude.toFixed(5)}, {value.longitude?.toFixed(5)}
            </div>
          )}
        </div>
        <div>
          <label style={labelStyle}>Pickup / drop instructions (optional)</label>
          <input
            style={inputStyle}
            placeholder={which === 'pickup' ? 'e.g. Guard gate, lobby desk' : 'e.g. Reception, loading bay'}
            value={which === 'pickup' ? pickupInstructions : dropInstructions}
            onChange={(e) => (which === 'pickup' ? setPickupInstructions(e.target.value) : setDropInstructions(e.target.value))}
          />
        </div>
      </div>
    );
  };

  return (
    <>
      <div className={styles.drawerHeader}>
        <div>
          <h2>New Booking</h2>
          <p>Add single or multiple cabs to your booking manifest</p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '6px',
            borderRadius: 'var(--radius-sm, 6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <X size={20} />
        </button>
      </div>

      <div className={styles.drawerBody}>
        {formError && (
          <div style={{ padding: '12px 16px', borderRadius: 8, backgroundColor: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.3)', color: '#DC2626', fontSize: 13 }}>
            {formError}
          </div>
        )}
        {deployResult && (
          <div style={{ padding: '14px 18px', borderRadius: 10, backgroundColor: deployResult.succeeded === deployResult.total ? 'var(--color-success-bg)' : 'var(--color-warning-bg)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
            <strong>{deployResult.succeeded}/{deployResult.total} bookings deployed.</strong>{' '}
            {deployResult.succeeded === deployResult.total
              ? 'Drivers are being assigned — track progress in the list.'
              : 'Failed items remain in the cart below — fix and deploy again.'}
            {deployResult.results.filter((r: any) => !r.success).length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                {deployResult.results.filter((r: any) => !r.success).map((r: any) => (
                  <li key={r.index}>Cab #{r.index + 1}: {r.error}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Booking details */}
        <div style={section}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>1. Booking details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div>
              <label style={labelStyle}>Batch name (optional)</label>
              <input style={inputStyle} placeholder="e.g. Diwali event cabs" value={batchName} onChange={(e) => setBatchName(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Vehicle type</label>
              <select style={inputStyle} value={vehicleType} onChange={(e) => {
                const nextType = e.target.value;
                setVehicleType(nextType);
                setQuantity(Math.max(1, Math.ceil(passengers / capacityForVehicle(nextType))));
              }}>
                <option value="">Select vehicle…</option>
                {categories.map((c: any) => (
                  <option key={c.vehicleType} value={c.vehicleType}>
                    {c.categoryLabel || c.vehicleType}{c.maxSeats || c.seatingCapacity ? ` (up to ${c.maxSeats || c.seatingCapacity})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Cab requirement</label>
              <input type="number" min={recommendedCabCount} max={20} style={inputStyle} value={quantity} onChange={(e) => setQuantity(Math.max(recommendedCabCount, Math.min(20, Number(e.target.value) || recommendedCabCount)))} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {recommendedCabCount} cab{recommendedCabCount === 1 ? '' : 's'} suggested for {passengers} passenger{passengers === 1 ? '' : 's'} at {selectedVehicleCapacity()} seats per cab. Increase the requirement if needed.
              </div>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={labelStyle}>Employees travelling (optional — guests are also supported)</label>
              <div style={{ position: 'relative', marginBottom: 8 }}>
                <Search
                  size={16}
                  aria-hidden="true"
                  style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  aria-label="Search employees"
                  placeholder="Search by name, employee code, email, or phone"
                  value={employeeSearch}
                  onChange={(event) => setEmployeeSearch(event.target.value)}
                  style={{ ...inputStyle, paddingLeft: 38 }}
                />
              </div>
              {riderEmployeeIds.length > 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  {riderEmployeeIds.length} employee{riderEmployeeIds.length === 1 ? '' : 's'} selected
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxHeight: 150, overflowY: 'auto', padding: 8, border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
                {filteredEmployees.map((employee) => (
                  <label key={employee.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 9px', borderRadius: 7, background: riderEmployeeIds.includes(employee.id) ? 'var(--color-success-bg)' : 'var(--bg-surface-muted)', fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={riderEmployeeIds.includes(employee.id)} onChange={() => toggleRider(employee.id)} />
                    {employee.fullName} ({employee.employeeCode})
                  </label>
                ))}
                {employeeLoadError && <span role="alert" style={{ fontSize: 12, color: 'var(--color-danger-text, #B91C1C)' }}>{employeeLoadError}</span>}
                {!employeeLoadError && !employees.length && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No active employees found. You can still book for guests.</span>}
                {!!employees.length && !filteredEmployees.length && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No employees match your search.</span>}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                Selected employees are split across the requested cabs by capacity. Assign each employee to one drop-off below.
              </div>
            </div>
            {riderLocations.length > 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={labelStyle}>Rider's saved pickup addresses</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {riderLocations.map((loc: EmployeeLocation) => (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => setPickup({ address: loc.addressText, latitude: Number(loc.latitude), longitude: Number(loc.longitude), locating: false, located: true })}
                      style={{ padding: '5px 10px', borderRadius: 999, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', fontSize: 11, cursor: 'pointer' }}
                    >
                      <MapPin size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                      {loc.addressText.length > 48 ? `${loc.addressText.slice(0, 48)}…` : loc.addressText}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label style={labelStyle}>Pickup date</label>
              <input type="date" style={inputStyle} value={rideDate} min={todayIso()} onChange={(e) => setRideDate(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Pickup time (IST)</label>
              <input type="time" style={inputStyle} value={rideTime} onChange={(e) => setRideTime(e.target.value)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer', height: 38 }}>
                <input type="checkbox" checked={hasEscort} onChange={(e) => setHasEscort(e.target.checked)} />
                <Shield size={14} /> Security escort
              </label>
            </div>
          </div>
        </div>

        {/* Route */}
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <EndpointEditor which="pickup" title="Pickup" icon={<MapPin size={15} />} value={pickup} setValue={setPickup} />
          <EndpointEditor which="drop" title="Drop" icon={<MapPin size={15} color="var(--color-danger)" />} value={drop} setValue={setDrop} />
        </div>

        <div style={section}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Drop-off stops & passenger assignments</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>Drivers receive only the drop-offs assigned to their cab's passengers.</div>
            </div>
            <Button variant="secondary" size="sm" onClick={addDropoff}><Plus size={14} style={{ marginRight: 5 }} /> Add drop-off</Button>
          </div>
          {[{ key: 'primary', address: drop.address, latitude: drop.latitude, longitude: drop.longitude, locating: drop.locating, located: drop.located, riderEmployeeIds: dropRiderEmployeeIds }, ...additionalDropoffs].map((stop, index) => (
            <div key={stop.key} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, border: '1px solid var(--border-subtle)', borderRadius: 8, background: 'var(--bg-surface-muted)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <MapPin size={14} color="var(--color-danger)" />
                <strong style={{ fontSize: 12, color: 'var(--text-primary)' }}>{index === 0 ? 'Primary drop-off' : `Additional drop-off ${index}`}</strong>
                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{stop.address || (index === 0 ? 'Set the drop address above' : 'Address not resolved')}</span>
                {index > 0 && <button type="button" onClick={() => setAdditionalDropoffs((stops) => stops.filter((item) => item.key !== stop.key))} style={{ marginLeft: 'auto', border: 0, background: 'none', color: '#DC2626', cursor: 'pointer' }}>Remove</button>}
              </div>
              {index > 0 && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    style={inputStyle}
                    placeholder="Search drop-off address…"
                    value={stop.address}
                    onChange={(e) => setAdditionalDropoffs((stops) => stops.map((item) => item.key === stop.key ? { ...item, address: e.target.value, latitude: null, longitude: null, located: false } : item))}
                  />
                  <Button variant="secondary" size="sm" disabled={stop.locating} onClick={() => void resolveAdditionalDropoff(stop.key)}>
                    {stop.locating ? 'Resolving…' : 'Resolve'}
                  </Button>
                </div>
              )}
              {stop.latitude != null && index > 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{stop.latitude.toFixed(5)}, {stop.longitude?.toFixed(5)}</div>
              )}
              {riderEmployeeIds.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {riderEmployeeIds.map((employeeId) => {
                    const employee = employees.find((item) => item.id === employeeId);
                    return (
                      <label key={employeeId} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input type="checkbox" checked={stop.riderEmployeeIds.includes(employeeId)} onChange={() => assignRiderToDropoff(employeeId, stop.key)} />
                        {employee?.fullName ?? 'Employee'}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Trip details */}
        <div style={section}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>2. Trip details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div>
              <label style={labelStyle}>Total passengers (employees + guests)</label>
              <input type="number" min={Math.max(1, riderEmployeeIds.length)} max={50} style={inputStyle} value={passengers} onChange={(e) => {
                const nextPassengers = Math.max(riderEmployeeIds.length, Math.min(50, Number(e.target.value) || 1));
                setPassengers(nextPassengers);
                setQuantity(Math.max(1, Math.ceil(nextPassengers / selectedVehicleCapacity())));
              }} />
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                {Math.max(0, passengers - riderEmployeeIds.length)} guest passenger{passengers - riderEmployeeIds.length === 1 ? '' : 's'} included; guests are assigned to the primary drop-off.
              </div>
            </div>
            <div>
              <label style={labelStyle}>Special instructions</label>
              <input style={inputStyle} placeholder="Luggage, child seat, etc." value={additionalInfo} onChange={(e) => setAdditionalInfo(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Notes for driver</label>
              <input style={inputStyle} placeholder="Anything else the driver should know" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
        </div>

        {/* Quote */}
        <div style={{ ...section, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>3. Price & booking</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              Live vendor-rate pricing includes every road leg, the selected vehicle and escort option. Completed trips are billed postpaid.
            </div>
            {quoteError && <div style={{ fontSize: 12, color: '#DC2626', marginTop: 4 }}>{quoteError}</div>}
            {quote && !quoteStale && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                {quote.displayedKm} km total · Base fare {formatINR(quote.baseVendorPriceRupees ?? quote.vendorPriceRupees)}
                {quote.hasEscort ? ` · Escort ${formatINR(quote.escortFareRupees ?? 0)}` : ''}
                {' · Per cab '}{formatINR(quote.vendorPriceRupees)}
                {' · Booking total '}{formatINR(quote.vendorPriceRupees * quantity)}
                {quote.isPeak ? ' · peak pricing' : ''} · valid until {new Date(quote.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
            {quoting && <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Refreshing the road-distance price…</div>}
            {quote && quoteStale && <div style={{ fontSize: 12, color: '#D97706', marginTop: 4 }}>Route or schedule changed — updating quote automatically.</div>}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" onClick={fetchQuote} disabled={quoting || !vehicleType}>
              {quoting ? 'Pricing…' : quote ? 'Refresh price' : 'Get price'}
            </Button>
            <Button variant="secondary" size="sm" onClick={addToCart} disabled={!canAddToCart || deploying}>
              <Plus size={14} style={{ marginRight: 6, verticalAlign: -2 }} /> Add to manifest
            </Button>
            <Button variant="primary" size="sm" onClick={createBooking} disabled={!canAddToCart || deploying}>
              {deploying ? 'Creating…' : 'Add booking'}
            </Button>
          </div>
        </div>

        {/* Cart */}
        {cart.length > 0 && (
          <div style={section}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                Booking manifest — {cart.length} item{cart.length > 1 ? 's' : ''} · {cartCabs} cab{cartCabs > 1 ? 's' : ''}
                {cartTotal > 0 && <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}> · est. {formatINR(cartTotal)}</span>}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {cart.map((entry: CartEntry, idx: number) => (
                <div key={entry.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-surface-muted)', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 90 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Cab #{idx + 1}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{entry.vehicleLabel} × {entry.quantity}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 200, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{entry.pickupAddress || 'Pickup'} → {(entry.dropoffLocations?.map((stop) => stop.address).filter(Boolean).join(' → ')) || entry.dropAddress || 'Drop'}</div>
                    <div>{formatDateTime(entry.reportingTime)}{entry.riderNames?.length ? ` · ${entry.riderNames.join(', ')}` : ' · Guest passengers'}{entry.hasEscort ? ' · Escort' : ''}</div>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {entry.priceRupees != null ? `${formatINR(entry.priceRupees * entry.quantity)}` : 'price at deploy'}
                  </div>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button title="Edit" onClick={() => loadEntryToForm(entry)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 4 }}><Pencil size={15} /></button>
                    <button title="Clone" onClick={() => cloneCartEntry(entry)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 4 }}><Copy size={15} /></button>
                    <button title="Remove" onClick={() => setCart((c: CartEntry[]) => c.filter((e) => e.key !== entry.key))} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#DC2626', padding: 4 }}><Trash2 size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Employees are split across cabs by capacity. Each driver receives only their passengers and assigned drop-offs. Bookings deploy to driver dispatch immediately or at the scheduled time.
            </div>
          </div>
        )}
      </div>

      <div className={styles.drawerFooter}>
        <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        {cart.length > 0 && (
          <Button variant="primary" size="sm" onClick={deploy} disabled={deploying}>
            {deploying ? 'Deploying…' : `Deploy ${cartCabs} cab${cartCabs > 1 ? 's' : ''}`}
          </Button>
        )}
      </div>
      {locationSearch && typeof document !== 'undefined' && createPortal(
        <iframe
          ref={locationSearchFrameRef}
          className={styles.locationPickerFrame}
          title={locationSearch.mode === 'pickup' ? 'Select pickup location' : 'Select drop location'}
          src={`/location-search?embedded=true&mode=${locationSearch.mode}&q=${encodeURIComponent(locationSearch.query)}`}
        />,
        document.body,
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

function BookingsList(props: any) {
  const {
    listData, listLoading, statusFilter, setStatusFilter,
    page, setPage, totalPages, expandedId, detail, detailLoading, toggleDetail,
    bookingAction, actionBusy, cancellable, retryable,
    cancelModal, setCancelModal,
    deepLinkBookingId, deepLinkBooking, onDismissDeepLink,
  } = props;

  const items: CustomBookingListItem[] = listData?.items ?? [];
  const statusOptions = [
    { value: 'ALL', label: 'All' },
    { value: 'ASSIGNED', label: 'Assigned' },
    { value: 'UNASSIGNED', label: 'Unassigned' },
    { value: 'COMPLETED', label: 'Completed' },
    { value: 'CANCELLED', label: 'Cancelled' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {statusOptions.map((o) => (
            <button
              key={o.value}
              onClick={() => setStatusFilter(o.value)}
              style={{
                padding: '6px 14px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                border: '1px solid var(--border-subtle)',
                backgroundColor: statusFilter === o.value ? 'var(--brand-primary)' : 'var(--bg-surface)',
                color: statusFilter === o.value ? '#fff' : 'var(--text-secondary)',
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {/* Deep-linked booking fallback when outside current page */}
      {deepLinkBookingId &&
        deepLinkBooking &&
        !items.some((b) => b.id === deepLinkBookingId) && (
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--brand-primary)',
              borderRadius: 12,
              padding: '16px 18px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 13, color: 'var(--brand-primary)' }}>
                Focused Booking #{deepLinkBookingId.slice(0, 8)}
              </strong>
              <Button variant="secondary" size="sm" onClick={onDismissDeepLink}>
                Dismiss
              </Button>
            </div>
            <BookingDetail detail={deepLinkBooking} />
          </div>
        )}

      {/* Rows */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {listLoading ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>Loading bookings…</div>
        ) : items.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', backgroundColor: 'var(--bg-surface)', borderRadius: 12, border: '1px dashed var(--border-strong)' }}>
            <Car size={34} style={{ color: 'var(--text-muted)', marginBottom: 10 }} />
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>No custom bookings yet</div>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '6px 0 14px' }}>
              Book a cab for guests, events or ad-hoc transport — drivers are dispatched automatically.
            </p>
          </div>
        ) : (
          items.map((b) => (
            <div key={b.id} style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 12, overflow: 'hidden' }}>
              <div
                style={{ display: 'grid', gridTemplateColumns: 'minmax(200px,1.4fr) minmax(160px,1fr) minmax(140px,0.9fr) auto', gap: 14, padding: '14px 18px', alignItems: 'center', cursor: 'pointer' }}
                onClick={() => toggleDetail(b.id)}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{vehicleTypeLabel(b.vehicleType)}</span>
                    {b.batchId && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, backgroundColor: 'var(--bg-surface-muted)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}>BATCH</span>}
                    {b.quantity > 1 && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>×{b.quantity}</span>}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{b.pickupAddress} → {b.dropAddress}</div>
                  {(b.riders?.length || b.rider) && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}><Users size={11} style={{ verticalAlign: -1 }} /> {(b.riders?.length ? b.riders : [b.rider!]).map((rider) => rider.fullName).join(', ')}</div>}
                  {b.dropoffLocations && b.dropoffLocations.length > 1 && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{b.dropoffLocations.map((stop) => stop.address).join(' → ')}</div>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><Calendar size={12} /> {formatDateTime(b.reportingTime)}</div>
                  <div style={{ marginTop: 3, color: 'var(--text-muted)' }}>{b.distanceKm != null ? `${b.distanceKm} km · ` : ''}{b.drivers.length > 0 ? `${b.drivers.length} driver${b.drivers.length > 1 ? 's' : ''} assigned` : b.status === 'CANCELLED' ? 'Cancelled' : 'Awaiting driver'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>{formatINR(b.chargeRupees * (b.quantity || 1))}</div>
                  <div style={{ marginTop: 4 }}><StatusBadge status={b.status} size="sm" label={b.status.replace(/_/g, ' ')} /></div>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
                  {retryable(b.status) && (
                    <Button variant="secondary" size="sm" disabled={actionBusy === `${b.id}:retry`} onClick={() => bookingAction(b.id, 'retry')}>Retry</Button>
                  )}
                  {b.status === 'FULFILLED' && b.drivers?.some((d: any) => d.tripId) && (
                    <Button 
                      variant="primary" 
                      size="sm" 
                      onClick={() => {
                        const tripId = b.drivers.find((d: any) => d.tripId)?.tripId;
                        if (tripId) window.location.href = `/live/custom-booking-trips/${tripId}`;
                      }}
                    >
                      Track Trip
                    </Button>
                  )}
                  {cancellable(b.status) && (
                    <Button variant="danger" size="sm" disabled={actionBusy === `${b.id}:cancel`} onClick={() => setCancelModal({ id: b.id, booking: b })}>Cancel</Button>
                  )}
                  {expandedId === b.id ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
                </div>
              </div>

              {expandedId === b.id && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', padding: '14px 18px', backgroundColor: 'var(--bg-surface-muted)' }}>
                  {detailLoading && expandedId === b.id ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Loading details…</div>
                  ) : detail?.id === b.id && detail.data?.error ? (
                    <div style={{ fontSize: 12, color: '#DC2626' }}>{detail.data.message || 'Could not load booking details.'}</div>
                  ) : detail?.id === b.id ? (
                    <BookingDetail detail={detail.data} />
                  ) : null}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p: number) => p - 1)}>Previous</Button>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', alignSelf: 'center' }}>Page {page} of {totalPages}</span>
          <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p: number) => p + 1)}>Next</Button>
        </div>
      )}

      {/* Cancel Confirmation Modal */}
      {cancelModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }} onClick={() => setCancelModal(null)}>
          <div style={{
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 12,
            padding: 24,
            maxWidth: 400,
            width: '90%',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
              Cancel Ride?
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>
              Are you sure you want to cancel this booking? This action cannot be undone.
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <Button variant="secondary" size="sm" onClick={() => setCancelModal(null)}>
                No
              </Button>
              <Button 
                variant="danger" 
                size="sm" 
                disabled={actionBusy === `${cancelModal.id}:cancel`}
                onClick={() => {
                  bookingAction(cancelModal.id, 'cancel');
                  setCancelModal(null);
                }}
              >
                {actionBusy === `${cancelModal.id}:cancel` ? 'Cancelling...' : 'Yes, Cancel'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function vehicleTypeLabel(vt: string): string {
  return vt ? vt.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Cab';
}

function driverEmptyText(detail?: any): string {
  const status = detail?.status;
  if (status === 'NO_DRIVER_AVAILABLE') return 'No driver found — retry dispatch.';
  if (status === 'CANCELLED') return 'Booking cancelled — dispatch stopped.';
  if (status === 'FULFILLED' || status === 'COMPLETED') return 'No driver assigned.';
  if (detail?.manualQueueAt || detail?.dispatchPolicy === 'MANUAL') {
    return 'Operations team is manually assigning a driver — please do not cancel.';
  }
  return 'Searching for drivers…';
}

function BookingDetail({ detail }: { detail: any }) {
  const drivers: any[] = detail?.assignedDrivers ?? [];
  const offers: any[] = detail?.offers ?? [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, fontSize: 12 }}>
      <div>
        <div style={labelStyle}>Route & schedule</div>
        <div style={{ color: 'var(--text-secondary)' }}>{detail?.pickupLocation?.address || detail?.pickupAddress} → {detail?.dropLocation?.address || detail?.dropAddress}</div>
        <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>{formatDateTime(detail?.reportingTime)}{detail?.hasEscort ? ' · Security escort' : ''}</div>
        {detail?.distanceKm != null && <div style={{ color: 'var(--text-muted)' }}>{detail.distanceKm} km · charged {formatINR(Number(detail?.totalAmount ?? 0))}</div>}
        {(detail?.riders?.length || detail?.rider) && <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>Employees: {(detail.riders?.length ? detail.riders : [detail.rider]).map((rider: any) => rider.fullName).join(', ')}</div>}
        {detail?.dropoffLocations?.length > 1 && <div style={{ color: 'var(--text-muted)', marginTop: 4 }}>Drop-offs: {detail.dropoffLocations.map((stop: any) => stop.address).join(' → ')}</div>}
        {detail?.batchId && <div style={{ color: 'var(--text-muted)' }}>Batch: {detail.batchId}</div>}
      </div>
      <div>
        <div style={labelStyle}>Assigned drivers</div>
        {drivers.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>{driverEmptyText(detail)}</div>
        ) : (
          drivers.map((d: any) => (
            <div key={d.assignmentId || d.driverId} style={{ marginBottom: 6 }}>
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{d.driverName} {d.vehiclePlate ? `· ${d.vehiclePlate}` : ''}</div>
              <div style={{ color: 'var(--text-muted)' }}>{d.tripStatus ?? ''}{d.tripId ? ` · ` : ''}{d.tripId && <Link href={`/live/custom-booking-trips/${d.tripId}`} style={{ color: 'var(--brand-primary)' }}>Track trip →</Link>}</div>
            </div>
          ))
        )}
        {offers.length > 0 && (
          <div style={{ color: 'var(--text-muted)', marginTop: 6 }}>{offers.length} driver offer{offers.length > 1 ? 's' : ''} sent</div>
        )}
      </div>
    </div>
  );
}

export default function CustomBookingsPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton variant="table" />}>
      <CustomBookingsInner />
    </Suspense>
  );
}
