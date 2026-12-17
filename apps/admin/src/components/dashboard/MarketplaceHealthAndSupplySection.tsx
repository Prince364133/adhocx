"use client";

import React, { useState } from "react";
import {
  Building2,
  Car,
  Clock,
  HelpCircle,
  Layers,
  MapPin,
  Store,
  Truck,
  Users,
} from "lucide-react";
import type { BusinessDashboardData } from "../../lib/api/types";

interface MarketplaceHealthAndSupplySectionProps {
  data: BusinessDashboardData | null;
  alertsSlot?: React.ReactNode;
}

export const MarketplaceHealthAndSupplySection: React.FC<
  MarketplaceHealthAndSupplySectionProps
> = ({ data, alertsSlot }) => {
  const [supplyDimension, setSupplyDimension] = useState<
    "CATEGORY" | "LOCATION" | "SHIFT"
  >("CATEGORY");

  if (!data) return null;

  const { overview, marketplaceHealth, demandSupply } = data;
  const d = marketplaceHealth.drivers;
  const totalAvailPool = Math.max(
    1,
    d.availableNow + d.busyNow + d.inactiveOrOffline,
  );
  const availPct = ((d.availableNow / totalAvailPool) * 100).toFixed(1);
  const busyPct = ((d.busyNow / totalAvailPool) * 100).toFixed(1);
  const offlinePct = ((d.inactiveOrOffline / totalAvailPool) * 100).toFixed(1);

  return (
    <>
      {/* Section 2: Marketplace Health */}
      <section className="dash-section" aria-label="Marketplace Health">
        <div className="dash-section-header">
          <h2 className="dash-section-heading">Marketplace Health</h2>
        </div>

        {/* 5-Cell Joined Strip */}
        <div className="dash-joined-strip cols-5">
          <div className="dash-joined-cell">
            <div className="dash-kpi-label">
              <Car size={14} />
              <span>Drivers</span>
            </div>
            <div className="dash-joined-val">
              {overview.activeDrivers.toLocaleString("en-IN")}{" "}
              <span className="dash-joined-val-muted">
                / {overview.totalDrivers.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="dash-kpi-sub">
              Active / Total Drivers
              <br />
              Active in the last 14 days.
            </div>
          </div>

          <div className="dash-joined-cell">
            <div className="dash-kpi-label">
              <Layers size={14} />
              <span>Fleets</span>
            </div>
            <div className="dash-joined-val">
              {marketplaceHealth.fleets.active.toLocaleString("en-IN")}{" "}
              <span className="dash-joined-val-muted">
                / {marketplaceHealth.fleets.total.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="dash-kpi-sub">
              Active / Total Fleets
              <br />
              <span className="is-warning">
                {marketplaceHealth.fleets.noActiveDrivers} fleet without active drivers.
              </span>
            </div>
          </div>

          <div className="dash-joined-cell">
            <div className="dash-kpi-label">
              <Store size={14} />
              <span>Vendors</span>
            </div>
            <div className="dash-joined-val">
              {marketplaceHealth.vendors.active.toLocaleString("en-IN")}{" "}
              <span className="dash-joined-val-muted">
                / {marketplaceHealth.vendors.total.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="dash-kpi-sub">
              Active / Total Vendors
              <br />
              {marketplaceHealth.vendors.inactive} inactive vendors.
            </div>
          </div>

          <div className="dash-joined-cell">
            <div className="dash-kpi-label">
              <Building2 size={14} />
              <span>Corporate Clients</span>
            </div>
            <div className="dash-joined-val">
              {marketplaceHealth.corporates.active.toLocaleString("en-IN")}{" "}
              <span className="dash-joined-val-muted">
                / {marketplaceHealth.corporates.total.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="dash-kpi-sub">
              Active / Total Corporate Clients
              <br />
              <span className="is-warning">
                {marketplaceHealth.corporates.noRecentBookings} dormant client.
              </span>
            </div>
          </div>

          <div className="dash-joined-cell">
            <div className="dash-kpi-label">
              <Users size={14} />
              <span>Corporate Employees</span>
            </div>
            <div className="dash-joined-val">
              {overview.totalEmployees.toLocaleString("en-IN")}
            </div>
            <div className="dash-kpi-sub">Registered corporate commuters.</div>
          </div>
        </div>

        {/* Driver Readiness + Live Driver Availability Split Panel */}
        <div className="dash-split-panel">
          <div className="dash-split-left">
            <div className="dash-split-eyebrow">DRIVER READINESS</div>
            <div className="dash-mini-metrics-4">
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Registered Drivers</span>
                <span className="dash-mini-metric-val">
                  {d.registered.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Verified Drivers</span>
                <span className="dash-mini-metric-val">
                  {d.verified.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Pending KYC</span>
                <span className="dash-mini-metric-val is-warning">
                  {d.pendingKyc.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="dash-mini-metric">
                <span className="dash-mini-metric-label">Zero-Trip Drivers</span>
                <span className="dash-mini-metric-val is-warning">
                  {d.zeroCompletedTrips.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </div>

          <div className="dash-split-right">
            <div className="dash-card-header">
              <span className="font-bold text-sm text-primary">
                Live driver availability
              </span>
              <div className="flex items-center gap-2">
                <span className="dash-section-meta">
                  {d.verified.toLocaleString("en-IN")} verified drivers
                </span>
                <span className="dash-live-pill">
                  <span className="dash-live-dot" />
                  Live
                </span>
              </div>
            </div>

            <div className="dash-segmented-bar" aria-label="Driver availability distribution">
              <div
                style={{
                  width: `${availPct}%`,
                  background: "var(--color-success)",
                }}
              />
              <div
                style={{
                  width: `${busyPct}%`,
                  background: "var(--brand-primary)",
                }}
              />
              <div
                style={{
                  width: `${offlinePct}%`,
                  background: "var(--border-strong, #94a3b8)",
                }}
              />
            </div>

            <div className="dash-segmented-legend">
              <div className="dash-legend-stat">
                <span className="dash-legend-stat-top">
                  <span className="dash-live-dot" />
                  Available now
                </span>
                <div className="dash-legend-stat-val">
                  {d.availableNow}
                  <span className="dash-legend-stat-pct">{availPct}%</span>
                </div>
              </div>

              <div className="dash-legend-stat">
                <span className="dash-legend-stat-top">
                  <span
                    className="dash-live-dot"
                    style={{ background: "var(--brand-primary)" }}
                  />
                  Busy on trip
                </span>
                <div className="dash-legend-stat-val">
                  {d.busyNow}
                  <span className="dash-legend-stat-pct">{busyPct}%</span>
                </div>
              </div>

              <div className="dash-legend-stat">
                <span className="dash-legend-stat-top">
                  <span
                    className="dash-live-dot"
                    style={{ background: "var(--text-muted)" }}
                  />
                  Offline or idle
                </span>
                <div className="dash-legend-stat-val">
                  {d.inactiveOrOffline}
                  <span className="dash-legend-stat-pct">{offlinePct}%</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Business Alerts */}
      {alertsSlot}

      {/* Section 4: Demand & Supply */}
      <section className="dash-card" aria-label="Demand and Supply">
        <div className="dash-card-header">
          <h2 className="dash-section-heading">Demand &amp; Supply</h2>
          <span className="dash-live-pill">
            <span className="dash-live-dot" />
            Live
          </span>
        </div>

        {/* 4-Cell Joined Coverage Strip */}
        <div className="dash-joined-strip cols-4">
          <div className="dash-joined-cell">
            <span className="dash-kpi-label">Open Demand</span>
            <div className="dash-joined-val">
              {demandSupply.openDemandQty} cabs
            </div>
          </div>
          <div className="dash-joined-cell">
            <span className="dash-kpi-label">Available Drivers</span>
            <div className="dash-joined-val is-success">
              {demandSupply.availableDriversNow}
            </div>
          </div>
          <div className="dash-joined-cell">
            <span className="dash-kpi-label">Coverage Ratio</span>
            <div className="dash-joined-val">
              {demandSupply.supplyCoverageRatio.toFixed(2)}×
            </div>
          </div>
          <div className="dash-joined-cell">
            <span className="dash-kpi-label">Unfulfilled</span>
            <div className="dash-joined-val text-warning">
              {demandSupply.unfulfilledRequirementsCount} requirements
            </div>
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="dash-underline-tabs" role="tablist">
          {(
            [
              { id: "CATEGORY", label: "Vehicle Type" },
              { id: "LOCATION", label: "Corridors" },
              { id: "SHIFT", label: "IST Shifts" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={supplyDimension === t.id}
              onClick={() => setSupplyDimension(t.id)}
              className={`dash-underline-tab ${
                supplyDimension === t.id ? "is-active" : ""
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Dimension Table */}
        {supplyDimension === "CATEGORY" && (
          <div className="dash-table-wrap">
            {demandSupply.byVehicleCategory.length === 0 ? (
              <div className="dash-kpi-sub">
                No vehicle category demand or supply recorded in this period.
              </div>
            ) : (
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="is-right">Demand</th>
                    <th className="is-right">Online Drivers / Total Drivers</th>
                    <th className="is-right">Coverage Ratio</th>
                  </tr>
                </thead>
                <tbody>
                  {demandSupply.byVehicleCategory.map((row) => {
                    const isUnassigned =
                      row.category.toLowerCase() === "unassigned";
                    const isSuv = row.category.toLowerCase().includes("suv");
                    return (
                      <tr key={row.category}>
                        <td>
                          <div className="flex items-center gap-2.5 font-semibold">
                            <span
                              className={`dash-cat-badge ${
                                isUnassigned
                                  ? "is-neutral"
                                  : isSuv
                                    ? "is-orange"
                                    : ""
                              }`}
                            >
                              {isUnassigned ? (
                                <HelpCircle size={14} />
                              ) : isSuv ? (
                                <Truck size={14} />
                              ) : (
                                <Car size={14} />
                              )}
                            </span>
                            <span>{row.category}</span>
                          </div>
                        </td>
                        <td className="is-right font-semibold tabular-nums">
                          {row.demandQty}
                        </td>
                        <td className="is-right text-secondary tabular-nums">
                          {row.availableDrivers} / {row.totalDrivers}
                        </td>
                        <td className="is-right font-semibold tabular-nums">
                          {row.demandQty === 0
                            ? `${row.coverageRatio.toFixed(2)}× (No open demand)`
                            : `${row.coverageRatio.toFixed(2)}×`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <div className="dash-kpi-sub mt-2">
              Online / total drivers shows currently online drivers out of verified profiles.
            </div>
          </div>
        )}

        {supplyDimension === "LOCATION" && (
          <div className="dash-table-wrap">
            {demandSupply.byLocation.length === 0 ? (
              <div className="dash-kpi-sub">
                No pickup corridor data logged in this period.
              </div>
            ) : (
              <table className="dash-table">
                <thead>
                  <tr>
                    <th>Corridor</th>
                    <th className="is-right">Fulfilled / Demand</th>
                    <th className="is-right">Fulfilment Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {demandSupply.byLocation.map((loc) => (
                    <tr key={loc.corridor}>
                      <td>
                        <div className="flex items-center gap-2 font-medium">
                          <MapPin size={14} className="text-brand" />
                          <span>{loc.corridor}</span>
                        </div>
                      </td>
                      <td className="is-right tabular-nums text-secondary">
                        {loc.fulfilledCount} / {loc.demandCount}
                      </td>
                      <td className="is-right font-bold tabular-nums">
                        {loc.fulfilmentRatePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {supplyDimension === "SHIFT" && (
          <div className="dash-table-wrap">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>Shift</th>
                  <th>Window</th>
                  <th className="is-right">Demand</th>
                  <th className="is-right">Bookings</th>
                </tr>
              </thead>
              <tbody>
                {demandSupply.byShift.map((sh) => (
                  <tr key={sh.shift}>
                    <td>
                      <div className="flex items-center gap-2 font-semibold">
                        <Clock size={14} className="text-brand" />
                        <span>{sh.shift}</span>
                      </div>
                    </td>
                    <td className="text-secondary">{sh.windowLabel}</td>
                    <td className="is-right font-semibold tabular-nums">
                      {sh.demandCount}
                    </td>
                    <td className="is-right font-semibold text-brand tabular-nums">
                      {sh.bookingCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
