'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { PageLoadingSkeleton, ContentLoadingSkeleton, LazyMount } from '@adhocx/ui/page-loading';
import { 
  ArrowLeft, Navigation, MapPin, Phone, User, Car, Clock, CheckCircle, 
  AlertCircle, TrendingUp, AlertTriangle, Info, Calendar, DollarSign,
  Route, Timer, Shield, MessageSquare, FileText
} from 'lucide-react';
import { LazyGoogleRouteMap } from '../../../../components/maps/LazyGoogleRouteMap';
import { apiRequest } from '../../../../lib/api/client';
import type { CustomBookingListItem } from '../../../../lib/api/types';

interface TripDetails {
  id: string;
  status: string;
  pickupAddress: string;
  dropAddress: string;
  pickupLatitude?: number;
  pickupLongitude?: number;
  dropLatitude?: number;
  dropLongitude?: number;
  driverName?: string;
  driverPhone?: string;
  vehiclePlate?: string;
  vehicleModel?: string;
  vendorName?: string;
  vendorPhone?: string;
  driver?: {
    id: string;
    fullName: string;
    phone?: string;
    vehiclePlate?: string;
    vehicleModel?: string;
    vehicleType?: string;
    rating?: number;
    trustScore?: number;
    totalTrips?: number;
    totalEarnings?: number;
  };
  requirement?: {
    id: string;
    vehicleType: string;
    pickupAddress: string;
    dropAddress: string;
    reportingTime?: string;
    distanceKm?: number;
    durationMinutes?: number;
    pickupLat?: number;
    pickupLng?: number;
    dropLat?: number;
    dropLng?: number;
    quantity?: number;
    chargeRupees?: number;
  };
  startedAt?: string;
  completedAt?: string;
  estimatedArrival?: string;
  actualDistance?: number;
  fareAmount?: number;
  events?: Array<{
    id: string;
    type: string;
    timestamp: string;
    latitude?: number;
    longitude?: number;
    notes?: string;
    metadata?: any;
  }>;
  currentLocation?: {
    lat: number;
    lng: number;
    speed?: number;
    heading?: number;
    recordedAt?: string;
  };
  statistics?: {
    totalDistance?: number;
    totalDuration?: number;
    averageSpeed?: number;
    stopsCount?: number;
    idleTime?: number;
  };
  exceptions?: Array<{
    id: string;
    type: string;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    timestamp: string;
    description: string;
    resolved: boolean;
  }>;
}

function CustomBookingTripTrackingContent() {
  const params = useParams();
  const router = useRouter();
  const tripId = params?.tripId as string;

  const [tripDetails, setTripDetails] = useState<TripDetails | null>(null);
  const [bookingDetails, setBookingDetails] = useState<CustomBookingListItem | null>(null);
  const [tracking, setTracking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'map' | 'driver' | 'vehicle' | 'route' | 'timeline' | 'stats' | 'exceptions'>('overview');

  useEffect(() => {
    if (!tripId) {
      setError('Trip ID is required');
      setLoading(false);
      return;
    }

    loadTripData();
  }, [tripId]);

  const loadTripData = async () => {
    try {
      setLoading(true);
      setError(null);

      // Fetch trip details from the trips API
      const tripData = await apiRequest<TripDetails>(`/trips/${tripId}`);
      setTripDetails(tripData);

      // Try to get tracking data for live location
      try {
        const trackingData = await apiRequest<any>(`/corporate/trips/routes/${tripId}/tracking`);
        setTracking(trackingData);
      } catch (trackingErr) {
        console.warn('Tracking data not available for this trip type:', trackingErr);
      }

      // Find booking details by trip ID to get additional context
      try {
        const bookingsResponse = await apiRequest<{ items: CustomBookingListItem[] }>('/corporate/custom-bookings/bookings?limit=100');
        const booking = bookingsResponse.items.find((b) => 
          b.drivers?.some((d: any) => d.tripId === tripId)
        );
        
        if (booking) {
          setBookingDetails(booking);
        }
      } catch (bookingErr) {
        console.warn('Could not fetch booking details:', bookingErr);
      }
    } catch (err: any) {
      console.error('Failed to load trip data:', err);
      if (err.status === 403) {
        setError('You do not have permission to view this trip');
      } else if (err.status === 404) {
        setError('Trip not found');
      } else {
        setError(err.message || 'Failed to load trip details');
      }
    } finally {
      setLoading(false);
    }
  };

  // Poll for live updates every 15 seconds
  useEffect(() => {
    if (!tripId || !tripDetails) return;

    const interval = setInterval(() => {
      // Refresh trip details
      apiRequest<TripDetails>(`/trips/${tripId}`)
        .then((data) => setTripDetails(data))
        .catch((err) => console.warn('Failed to refresh trip data:', err));

      // Refresh tracking data
      apiRequest<any>(`/corporate/trips/routes/${tripId}/tracking`)
        .then((data) => setTracking(data))
        .catch((err) => console.warn('Failed to refresh tracking:', err));
    }, 15000);

    return () => clearInterval(interval);
  }, [tripId, tripDetails]);

  if (loading) {
    return <PageLoadingSkeleton variant="map" />;
  }

  if (error) {
    return (
      <div className="surface-card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <AlertCircle size={48} color="#EF4444" style={{ marginBottom: '16px' }} />
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
          Error Loading Trip
        </h2>
        <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
          {error}
        </p>
        <button
          onClick={() => router.back()}
          style={{
            padding: '10px 20px',
            backgroundColor: '#5728B2',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Go Back
        </button>
      </div>
    );
  }

  if (!tripDetails) {
    return (
      <div className="surface-card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <Navigation size={48} color="#9CA3AF" style={{ marginBottom: '16px' }} />
        <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
          Trip Not Found
        </h2>
        <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '20px' }}>
          The requested trip could not be found.
        </p>
        <button
          onClick={() => router.back()}
          style={{
            padding: '10px 20px',
            backgroundColor: '#5728B2',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Go Back
        </button>
      </div>
    );
  }

  // Extract trip data
  const driverName = tripDetails.driverName || tripDetails.driver?.fullName || bookingDetails?.drivers?.[0]?.driverName || 'Unknown Driver';
  const driverPhone = tripDetails.driverPhone || tripDetails.driver?.phone || bookingDetails?.drivers?.[0]?.driverPhone || '—';
  const vehiclePlate = tripDetails.vehiclePlate || tripDetails.driver?.vehiclePlate || bookingDetails?.drivers?.[0]?.vehiclePlate || '—';
  const vehicleModel = tripDetails.vehicleModel || tripDetails.driver?.vehicleModel || '—';
  const vehicleType = tripDetails.driver?.vehicleType || tripDetails.requirement?.vehicleType || '—';
  const pickupAddress = tripDetails.pickupAddress || tripDetails.requirement?.pickupAddress || bookingDetails?.pickupAddress || '—';
  const dropAddress = tripDetails.dropAddress || tripDetails.requirement?.dropAddress || bookingDetails?.dropAddress || '—';
  const status = tripDetails.status || bookingDetails?.status || 'UNKNOWN';
  const distanceKm = tripDetails.actualDistance ? (tripDetails.actualDistance / 1000).toFixed(1) : 
                   tripDetails.requirement?.distanceKm ? tripDetails.requirement.distanceKm.toFixed(1) : '—';
  const fareAmount = tripDetails.fareAmount ? `₹${tripDetails.fareAmount.toFixed(2)}` : '—';
  
  // Get pickup/drop coordinates
  const pickupLat = tripDetails.pickupLatitude || tripDetails.requirement?.pickupLat || 0;
  const pickupLng = tripDetails.pickupLongitude || tripDetails.requirement?.pickupLng || 0;
  const dropLat = tripDetails.dropLatitude || tripDetails.requirement?.dropLat || 0;
  const dropLng = tripDetails.dropLongitude || tripDetails.requirement?.dropLng || 0;

  // Calculate trip duration
  const tripDuration = tripDetails.startedAt && tripDetails.completedAt 
    ? Math.round((new Date(tripDetails.completedAt).getTime() - new Date(tripDetails.startedAt).getTime()) / 60000)
    : null;

  // Get current location
  const currentLocation = tracking?.position || tripDetails.currentLocation;
  const gpsState = tracking?.gpsState || (tripDetails.currentLocation ? 'LIVE' : 'OFFLINE');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header with Back Button */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button
            onClick={() => router.back()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 16px',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={16} />
            Back to Bookings
          </button>
          <div>
            <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
              Trip Tracking
            </h1>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px' }}>
              {tripId} • {status.replace(/_/g, ' ')}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              padding: '4px 12px',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: gpsState === 'LIVE' ? '#DCFCE7' : gpsState === 'STALE' ? '#FEF3C7' : '#F1F5F9',
              color: gpsState === 'LIVE' ? '#16A34A' : gpsState === 'STALE' ? '#D97706' : '#64748B',
              border: `1px solid ${gpsState === 'LIVE' ? '#86EFAC' : gpsState === 'STALE' ? '#FCD34D' : '#CBD5E1'}`,
            }}
          >
            GPS: {gpsState}
          </span>
        </div>
      </div>

      {/* Tab Navigation */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', marginBottom: '20px', overflowX: 'auto' }}>
        {[
          { id: 'overview', label: 'Overview', icon: Info },
          { id: 'map', label: 'Live Map', icon: Navigation },
          { id: 'driver', label: 'Driver', icon: User },
          { id: 'vehicle', label: 'Vehicle', icon: Car },
          { id: 'route', label: 'Route', icon: MapPin },
          { id: 'timeline', label: 'Timeline', icon: Clock },
          { id: 'stats', label: 'Statistics', icon: TrendingUp },
          { id: 'exceptions', label: 'Exceptions', icon: AlertTriangle },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 16px',
              fontSize: '13px',
              fontWeight: 700,
              border: 'none',
              backgroundColor: 'transparent',
              color: activeTab === tab.id ? '#5728B2' : '#64748B',
              borderBottom: `2px solid ${activeTab === tab.id ? '#5728B2' : 'transparent'}`,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
            {/* Trip Summary Card */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <FileText size={20} color="#5728B2" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Trip Summary
                </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Trip ID</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{tripId}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Status</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#5728B2' }}>{status.replace(/_/g, ' ')}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Distance</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{distanceKm} km</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Fare</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#5728B2' }}>{fareAmount}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Duration</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tripDuration ? `${tripDuration} min` : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Current Status Card */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <CheckCircle size={20} color="#16A34A" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Current Status
                </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      backgroundColor: status === 'COMPLETED' ? '#16A34A' : status === 'IN_PROGRESS' ? '#D97706' : '#64748B',
                    }}
                  />
                  <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {status.replace(/_/g, ' ')}
                  </span>
                </div>
                {tripDetails.startedAt && (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Started: {new Date(tripDetails.startedAt).toLocaleString()}
                  </div>
                )}
                {tripDetails.completedAt && (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Completed: {new Date(tripDetails.completedAt).toLocaleString()}
                  </div>
                )}
                {tripDetails.estimatedArrival && (
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    ETA: {new Date(tripDetails.estimatedArrival).toLocaleTimeString()}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Live Map Tab */}
        {activeTab === 'map' && (
          <div className="surface-card" style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Navigation size={15} color="#5728B2" />
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Live Map
                </span>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {gpsState}
              </span>
            </div>

            <LazyMount
              minHeight={400}
              fallback={<ContentLoadingSkeleton kind="map" height={400} label="Preparing map…" />}
            >
              <LazyGoogleRouteMap
                height={400}
                office={null}
                stops={[
                  {
                    id: 'pickup',
                    stopSequence: 1,
                    stopType: 'PICKUP',
                    employeeName: null,
                    employeePhone: null,
                    addressText: pickupAddress,
                    lat: pickupLat,
                    lng: pickupLng,
                    plannedEta: null,
                    dwellBufferSeconds: null,
                    status: 'PENDING',
                  },
                  {
                    id: 'drop',
                    stopSequence: 2,
                    stopType: 'DROP',
                    employeeName: null,
                    employeePhone: null,
                    addressText: dropAddress,
                    lat: dropLat,
                    lng: dropLng,
                    plannedEta: null,
                    dwellBufferSeconds: null,
                    status: 'PENDING',
                  },
                ]}
                livePosition={currentLocation ? {
                  lat: currentLocation.lat,
                  lng: currentLocation.lng,
                  recordedAt: currentLocation.recordedAt,
                  gpsState: gpsState,
                } : null}
              />
            </LazyMount>

            {/* Location Info */}
            {currentLocation && (
              <div style={{ marginTop: '16px', padding: '12px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Last Updated:</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    {currentLocation.recordedAt ? new Date(currentLocation.recordedAt).toLocaleTimeString() : '—'}
                  </span>
                </div>
                {currentLocation.speed && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginTop: '4px' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Speed:</span>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{currentLocation.speed} km/h</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Driver Details Tab */}
        {activeTab === 'driver' && (
          <div className="surface-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <User size={20} color="#5728B2" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Driver Details
              </h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '20px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Name</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{driverName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Phone</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Phone size={12} />
                    {driverPhone}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Rating</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#D97706' }}>
                    {tripDetails.driver?.rating ? `★ ${tripDetails.driver.rating.toFixed(1)}` : '—'}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Trust Score</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tripDetails.driver?.trustScore ? `${tripDetails.driver.trustScore}%` : '—'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Total Trips</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tripDetails.driver?.totalTrips || '—'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Total Earnings</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#5728B2' }}>
                    {tripDetails.driver?.totalEarnings ? `₹${tripDetails.driver.totalEarnings.toFixed(0)}` : '—'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Vehicle Details Tab */}
        {activeTab === 'vehicle' && (
          <div className="surface-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <Car size={20} color="#5728B2" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Vehicle Details
              </h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '20px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>License Plate</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{vehiclePlate}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Model</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{vehicleModel}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Type</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{vehicleType}</span>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Capacity</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tripDetails.requirement?.quantity || '—'} passengers
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Status</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: status === 'COMPLETED' ? '#16A34A' : '#D97706' }}>
                    {status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Last Service</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>—</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pickup and Drop Details Tab */}
        {activeTab === 'route' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
            {/* Pickup Details */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <MapPin size={20} color="#16A34A" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Pickup Details
                </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Address</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', textAlign: 'right', maxWidth: '60%' }}>
                    {pickupAddress}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Coordinates</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {pickupLat && pickupLng ? `${pickupLat.toFixed(6)}, ${pickupLng.toFixed(6)}` : '—'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Scheduled Time</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tripDetails.requirement?.reportingTime ? new Date(tripDetails.requirement.reportingTime).toLocaleString() : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Drop Details */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <MapPin size={20} color="#EF4444" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Drop Details
                </h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Address</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', textAlign: 'right', maxWidth: '60%' }}>
                    {dropAddress}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Coordinates</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {dropLat && dropLng ? `${dropLat.toFixed(6)}, ${dropLng.toFixed(6)}` : '—'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600 }}>Estimated Distance</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {distanceKm} km
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Trip Timeline Tab */}
        {activeTab === 'timeline' && (
          <div className="surface-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <Clock size={20} color="#5728B2" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Trip Timeline
              </h3>
            </div>
            {tripDetails.events && tripDetails.events.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {tripDetails.events.map((event, index) => (
                  <div key={event.id || index} style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        backgroundColor: '#5728B2',
                        marginTop: '6px',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {event.type.replace(/_/g, ' ')}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          {new Date(event.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      {event.notes && (
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {event.notes}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                No timeline events available for this trip.
              </div>
            )}
          </div>
        )}

        {/* Trip Statistics Tab */}
        {activeTab === 'stats' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '20px' }}>
            {/* Distance Stats */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <Route size={20} color="#5728B2" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Distance
                </h3>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {distanceKm} km
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                Total distance traveled
              </div>
            </div>

            {/* Duration Stats */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <Timer size={20} color="#5728B2" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Duration
                </h3>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {tripDuration ? `${tripDuration} min` : '—'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                Total trip time
              </div>
            </div>

            {/* Fare Stats */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <DollarSign size={20} color="#5728B2" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Fare
                </h3>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#5728B2' }}>
                {fareAmount}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                Total trip cost
              </div>
            </div>

            {/* Performance Stats */}
            <div className="surface-card" style={{ padding: '20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
                <TrendingUp size={20} color="#5728B2" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Performance
                </h3>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)' }}>
                {tripDetails.driver?.rating ? `★ ${tripDetails.driver.rating.toFixed(1)}` : '—'}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                Driver rating
              </div>
            </div>
          </div>
        )}

        {/* Exceptional Situations Tab */}
        {activeTab === 'exceptions' && (
          <div className="surface-card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
              <AlertTriangle size={20} color="#D97706" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Exceptional Situations
              </h3>
            </div>
            {tripDetails.exceptions && tripDetails.exceptions.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {tripDetails.exceptions.map((exception) => (
                  <div
                    key={exception.id}
                    style={{
                      padding: '12px',
                      backgroundColor: exception.severity === 'CRITICAL' ? '#FEF2F2' : exception.severity === 'HIGH' ? '#FEF3C7' : '#F0F9FF',
                      borderRadius: '8px',
                      border: `1px solid ${exception.severity === 'CRITICAL' ? '#FECACA' : exception.severity === 'HIGH' ? '#FCD34D' : '#BAE6FD'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {exception.type.replace(/_/g, ' ')}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '4px',
                          backgroundColor: exception.severity === 'CRITICAL' ? '#DC2626' : exception.severity === 'HIGH' ? '#D97706' : '#0284C7',
                          color: 'white',
                        }}
                      >
                        {exception.severity}
                      </span>
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {exception.description}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {new Date(exception.timestamp).toLocaleString()}
                      {exception.resolved && ' • Resolved'}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '13px' }}>
                No exceptional situations reported for this trip.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function CustomBookingTripTrackingPage() {
  return (
    <Suspense fallback={<PageLoadingSkeleton variant="map" />}>
      <CustomBookingTripTrackingContent />
    </Suspense>
  );
}
