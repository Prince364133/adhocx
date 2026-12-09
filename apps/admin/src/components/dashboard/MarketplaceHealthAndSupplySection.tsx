"use client";

import React, { useState } from "react";
import { Activity, AlertCircle, MapPin, ShieldCheck, Truck, Clock } from "lucide-react";
import { SegmentedTabs, StatusBadge } from "../common";
import type { BusinessDashboardData } from "../../lib/api/types";

interface MarketplaceHealthAndSupplySectionProps {
  data: BusinessDashboardData | null;
}

export const MarketplaceHealthAndSupplySection: React.FC<
  MarketplaceHealthAndSupplySectionProps
> = ({ data }) => {
  const [supplyDimension, setSupplyDimension] = useState<
    "CATEGORY" | "LOCATION" | "SHIFT"
  >("CATEGORY");

  if (!data) return null;

  const { marketplaceHealth, demandSupply, thresholds } = data;
  const d = marketplaceHealth.drivers;

  return (
    <div
      className="grid gap-4"
      style={{ gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))" }}
    >
      {/* Section 2: Marketplace Health */}
      <section
        className="card flex flex-col gap-4"
        style={{ padding: "1.1rem 1.25rem" }}
        aria-label="Section 2: Marketplace Health"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="dashboard-section-title flex items-center gap-2">
              <ShieldCheck size={17} color="var(--text-brand)" />
              <span>2. Marketplace Health</span>
            </h2>
            <p className="dashboard-section-subtitle">
              Participant verification, online supply availability, dormant pools & zero-trip leakage.
            </p>
          </div>
          <span className="badge badge-info">Live Supply Snapshot</span>
        </div>

        {/* Drivers Funnel Row */}
        <div className="p-3.5 rounded-md bg-card-elevated border border-subtle flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-xs font-bold uppercase text-muted">
            <span>Driver Supply Funnel</span>
            <span className="text-primary">
              {d.registered.toLocaleString("en-IN")} Registered
            </span>
          </div>
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: "repeat(auto-fit, minmax(115px, 1fr))" }}
          >
            {[
              { label: "Verified", value: d.verified, tone: "text-success" },
              { label: "Available Now", value: d.availableNow, tone: "text-brand" },
              { label: "Busy On Trip", value: d.busyNow, tone: "text-info" },
              { label: "Offline / Idle", value: d.inactiveOrOffline, tone: "text-secondary" },
              { label: "Pending KYC", value: d.pendingKyc, tone: "text-warning" },
              { label: "Zero-Trip Drivers", value: d.zeroCompletedTrips, tone: "text-danger" },
            ].map((item) => (
              <div
                key={item.label}
                className="p-2.5 rounded-sm bg-card border border-subtle flex flex-col gap-0.5"
              >
                <span className="text-xs text-muted">{item.label}</span>
                <strong className={`text-base font-bold ${item.tone}`}>
                  {item.value.toLocaleString("en-IN")}
                </strong>
              </div>
            ))}
          </div>
        </div>

        {/* Partners Active vs Inactive Breakdown */}
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}
        >
          <div className="p-3 rounded-md bg-card-elevated border border-subtle flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-muted">Fleets</div>
            <div className="text-base font-bold text-primary">
              {marketplaceHealth.fleets.active} Active{" "}
              <span className="text-xs font-normal text-muted">
                / {marketplaceHealth.fleets.total}
              </span>
            </div>
            <div className="text-xs text-warning">
              {marketplaceHealth.fleets.noActiveDrivers} with no active drivers
            </div>
          </div>

          <div className="p-3 rounded-md bg-card-elevated border border-subtle flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-muted">Vendors</div>
            <div className="text-base font-bold text-primary">
              {marketplaceHealth.vendors.active} Active{" "}
              <span className="text-xs font-normal text-muted">
                / {marketplaceHealth.vendors.total}
              </span>
            </div>
            <div className="text-xs text-secondary">
              {marketplaceHealth.vendors.inactive} inactive in period
            </div>
          </div>

          <div className="p-3 rounded-md bg-card-elevated border border-subtle flex flex-col gap-1.5">
            <div className="text-xs font-semibold text-muted">Corporate Clients</div>
            <div className="text-base font-bold text-primary">
              {marketplaceHealth.corporates.active} Active{" "}
              <span className="text-xs font-normal text-muted">
                / {marketplaceHealth.corporates.total}
              </span>
            </div>
            <div className="text-xs text-danger">
              {marketplaceHealth.corporates.noRecentBookings} dormant (&gt;
              {thresholds.idleCorporateDays}d)
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Demand & Supply Analysis */}
      <section
        className="card flex flex-col gap-4"
        style={{ padding: "1.1rem 1.25rem" }}
        aria-label="Section 3: Demand and Supply Balance"
      >
        <div className="flex items-start justify-between flex-wrap gap-2">
          <div>
            <h2 className="dashboard-section-title flex items-center gap-2">
              <Activity size={17} color="var(--text-brand)" />
              <span>3. Demand &amp; Supply</span>
            </h2>
            <p className="dashboard-section-subtitle">
              Real-time supply coverage ratio across vehicle categories, corridors, and IST shifts.
            </p>
          </div>
          <SegmentedTabs
            tabs={[
              { id: "CATEGORY", label: "Vehicle Type" },
              { id: "LOCATION", label: "Corridors" },
              { id: "SHIFT", label: "IST Shifts" },
            ]}
            activeTab={supplyDimension}
            onChange={(tab) =>
              setSupplyDimension(tab as "CATEGORY" | "LOCATION" | "SHIFT")
            }
          />
        </div>

        {/* Coverage Headline Strip */}
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
        >
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-xs text-muted">Open Demand</div>
            <div className="text-base font-bold text-warning">
              {demandSupply.openDemandQty} cabs
            </div>
          </div>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-xs text-muted">Available Drivers</div>
            <div className="text-base font-bold text-success">
              {demandSupply.availableDriversNow}
            </div>
          </div>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-xs text-muted">Coverage Ratio</div>
            <div
              className={`text-base font-bold ${
                demandSupply.openDemandQty > 0 &&
                demandSupply.supplyCoverageRatio < thresholds.minSupplyRatio
                  ? "text-danger"
                  : "text-brand"
              }`}
            >
              {demandSupply.supplyCoverageRatio.toFixed(2)}x
            </div>
          </div>
          <div className="p-2.5 rounded-sm bg-card-elevated border border-subtle">
            <div className="text-xs text-muted">Unfulfilled</div>
            <div className="text-base font-bold text-danger">
              {demandSupply.unfulfilledRequirementsCount} reqs
            </div>
          </div>
        </div>

        {/* Dimension View */}
        {supplyDimension === "CATEGORY" && (
          <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
            {demandSupply.byVehicleCategory.length === 0 ? (
              <div className="text-xs text-muted p-3 bg-card-elevated rounded-sm">
                No vehicle category demand or supply recorded in this period.
              </div>
            ) : (
              demandSupply.byVehicleCategory.map((row) => (
                <div
                  key={row.category}
                  className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-semibold text-primary">
                    <Truck size={14} className="text-brand" />
                    <span>{row.category}</span>
                  </div>
                  <div className="flex items-center gap-3 text-secondary">
                    <span>Demand: <strong className="text-primary">{row.demandQty}</strong></span>
                    <span>Online: <strong className="text-success">{row.availableDrivers}</strong>/{row.totalDrivers}</span>
                    <StatusBadge
                      status={
                        row.demandQty > 0 && row.coverageRatio < thresholds.minSupplyRatio
                          ? "WARNING"
                          : "HEALTHY"
                      }
                      label={`${row.coverageRatio.toFixed(2)}x`}
                      size="sm"
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {supplyDimension === "LOCATION" && (
          <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
            {demandSupply.byLocation.length === 0 ? (
              <div className="text-xs text-muted p-3 bg-card-elevated rounded-sm">
                No pickup corridor data logged in this period.
              </div>
            ) : (
              demandSupply.byLocation.map((loc) => (
                <div
                  key={loc.corridor}
                  className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-medium text-primary truncate">
                    <MapPin size={14} className="text-brand flex-shrink-0" />
                    <span className="truncate">{loc.corridor}</span>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-muted">
                      {loc.fulfilledCount}/{loc.demandCount} fulfilled
                    </span>
                    <span
                      className={`font-bold ${
                        loc.fulfilmentRatePct >= 80
                          ? "text-success"
                          : loc.fulfilmentRatePct >= 50
                            ? "text-warning"
                            : "text-danger"
                      }`}
                    >
                      {loc.fulfilmentRatePct}%
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {supplyDimension === "SHIFT" && (
          <div className="flex flex-col gap-2">
            {demandSupply.byShift.map((sh) => (
              <div
                key={sh.shift}
                className="p-2.5 rounded-sm bg-card-elevated border border-subtle flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Clock size={14} className="text-brand" />
                  <strong className="text-primary">{sh.shift}</strong>
                  <span className="text-muted">({sh.windowLabel})</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-secondary">
                    Demand: <strong className="text-primary">{sh.demandCount}</strong>
                  </span>
                  <span className="text-brand font-semibold">
                    Bookings: {sh.bookingCount}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {demandSupply.openDemandQty > 0 &&
          demandSupply.supplyCoverageRatio < thresholds.minSupplyRatio && (
            <div
              className="p-2.5 rounded-sm text-xs text-warning flex items-center gap-2"
              style={{
                background: "var(--color-warning-bg)",
                border: "1px solid var(--color-warning-border)",
              }}
            >
              <AlertCircle size={14} />
              <span>
                Supply coverage ({demandSupply.supplyCoverageRatio.toFixed(2)}x) is below{" "}
                {thresholds.minSupplyRatio}x minimum operational buffer.
              </span>
            </div>
          )}
      </section>
    </div>
  );
};
