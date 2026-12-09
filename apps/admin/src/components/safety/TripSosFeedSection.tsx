"use client";

import React, { useMemo, useState } from "react";
import { ExternalLink, MapPin, Phone, ShieldAlert, Truck } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { TripSosAlertItem } from "../../lib/api/types";
import { Button, Card, Drawer, StatusBadge } from "../common";

interface TripSosFeedSectionProps {
  alerts: TripSosAlertItem[];
  activeStatusTab: string;
  searchQuery: string;
  onRefresh: () => Promise<void> | void;
  onFeedback: (msg: { type: "success" | "error"; message: string }) => void;
}

export const TripSosFeedSection: React.FC<TripSosFeedSectionProps> = ({
  alerts,
  activeStatusTab,
  searchQuery,
  onRefresh,
  onFeedback,
}) => {
  const [selected, setSelected] = useState<TripSosAlertItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      const s = String(a.status || "").toUpperCase();
      if (activeStatusTab === "ACTIVE" && s !== "NEW" && s !== "ACKNOWLEDGED")
        return false;
      if (activeStatusTab === "ACKNOWLEDGED" && s !== "ACKNOWLEDGED") return false;
      if (
        activeStatusTab === "RESOLVED" &&
        s !== "RESOLVED" &&
        s !== "FALSE_ALARM"
      )
        return false;
      if (
        activeStatusTab === "INVESTIGATING" ||
        activeStatusTab === "ESCALATED"
      )
        return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const fields = [
          a.id,
          a.tripId,
          a.driver?.fullName,
          a.driver?.phone,
          a.driver?.vehiclePlate,
          a.vendor?.organizationName,
          a.vendor?.fullName,
          a.pickupAddress,
          a.dropAddress,
          a.triggeredByRole,
        ];
        return fields.some((f) => String(f || "").toLowerCase().includes(q));
      }
      return true;
    });
  }, [alerts, activeStatusTab, searchQuery]);

  const handleAcknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await adminApi.acknowledgeTripSosAlert(id, notes || undefined);
      onFeedback({
        type: "success",
        message: `Marketplace Trip SOS ${id.slice(0, 8)} acknowledged.`,
      });
      await onRefresh();
    } catch (err: any) {
      onFeedback({
        type: "error",
        message: err?.message || "Failed to acknowledge trip SOS alert.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (
    id: string,
    outcome: "RESOLVED" | "FALSE_ALARM",
  ) => {
    setBusyId(id);
    try {
      await adminApi.resolveTripSosAlert(
        id,
        notes || `Closed (${outcome}) by Admin Command`,
        outcome,
      );
      onFeedback({
        type: "success",
        message: `Marketplace Trip SOS ${id.slice(0, 8)} marked ${outcome}.`,
      });
      setSelected(null);
      setNotes("");
      await onRefresh();
    } catch (err: any) {
      onFeedback({
        type: "error",
        message: err?.message || "Failed to resolve trip SOS alert.",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (filtered.length === 0) return null;

  return (
    <section
      aria-label="Marketplace Trip SOS Incidents"
      style={{ display: "flex", flexDirection: "column", gap: "12px", marginBottom: "24px" }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Truck size={16} className="text-brand" />
          <h3 className="text-md font-bold text-primary m-0">
            Marketplace Trip SOS Incidents ({filtered.length})
          </h3>
        </div>
        <span className="text-xs text-muted">
          Persisted from POST /trips/:id/sos
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))",
          gap: "14px",
        }}
      >
        {filtered.map((item) => {
          const isOpen =
            item.status !== "RESOLVED" && item.status !== "FALSE_ALARM";
          return (
            <Card key={item.id} padding="md">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert
                      size={16}
                      style={{
                        color: isOpen
                          ? "var(--color-danger)"
                          : "var(--color-success)",
                      }}
                    />
                    <span className="text-xs font-mono font-bold text-primary">
                      TRIP-SOS-{item.id.slice(0, 8).toUpperCase()}
                    </span>
                  </div>
                  <StatusBadge
                    status={item.status}
                    size="sm"
                    showPulse={item.status === "NEW"}
                  />
                </div>

                <div className="text-xs text-secondary">
                  <div>
                    <strong className="text-primary">Driver:</strong>{" "}
                    {item.driver?.fullName || "Unassigned"}{" "}
                    {item.driver?.vehiclePlate
                      ? `(${item.driver.vehiclePlate})`
                      : ""}
                  </div>
                  <div>
                    <strong className="text-primary">Vendor:</strong>{" "}
                    {item.vendor?.organizationName ||
                      item.vendor?.fullName ||
                      "Direct"}
                  </div>
                  {(item.pickupAddress || item.dropAddress) && (
                    <div className="truncate mt-0.5 text-muted">
                      {item.pickupAddress || "Origin"} →{" "}
                      {item.dropAddress || "Destination"}
                    </div>
                  )}
                  {item.notes && (
                    <div className="text-xs text-primary mt-1">{item.notes}</div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-subtle flex-wrap">
                  <span className="text-2xs text-muted tabular-nums">
                    {new Date(item.createdAt).toLocaleString("en-IN")} ·{" "}
                    {item.triggeredByRole}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.status === "NEW" && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={busyId === item.id}
                        onClick={() => void handleAcknowledge(item.id)}
                      >
                        Ack
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setSelected(item)}
                    >
                      Inspect
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Drawer
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={
          selected
            ? `Marketplace Trip SOS — ${selected.id.slice(0, 8).toUpperCase()}`
            : "Trip SOS"
        }
        subtitle={
          selected ? `Trip ID: ${selected.tripId} · Role: ${selected.triggeredByRole}` : ""
        }
        width="600px"
      >
        {selected && (
          <div className="flex flex-col gap-4">
            <Card padding="md">
              <div className="flex items-center justify-between mb-2">
                <StatusBadge status={selected.status} size="md" />
                <span className="text-xs text-muted tabular-nums">
                  {new Date(selected.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
              <div className="text-sm text-secondary flex flex-col gap-1.5">
                <div>
                  <strong className="text-primary">Driver:</strong>{" "}
                  {selected.driver?.fullName || "—"}{" "}
                  {selected.driver?.phone && (
                    <span className="inline-flex items-center gap-1 text-mono text-xs ml-1">
                      <Phone size={12} /> {selected.driver.phone}
                    </span>
                  )}
                </div>
                <div>
                  <strong className="text-primary">Vehicle:</strong>{" "}
                  {selected.driver?.vehiclePlate || "—"}{" "}
                  {selected.driver?.vehicleModel || ""}
                </div>
                <div>
                  <strong className="text-primary">Route:</strong>{" "}
                  {selected.pickupAddress || "—"} → {selected.dropAddress || "—"}
                </div>
                {selected.latitude != null && selected.longitude != null && (
                  <div className="flex items-center gap-2 mt-1">
                    <MapPin size={14} className="text-danger" />
                    <span className="text-mono text-xs tabular-nums">
                      {selected.latitude}, {selected.longitude}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<ExternalLink size={12} />}
                      onClick={() =>
                        window.open(
                          `https://www.google.com/maps?q=${selected.latitude},${selected.longitude}`,
                          "_blank",
                        )
                      }
                    >
                      Maps
                    </Button>
                  </div>
                )}
              </div>
            </Card>

            {selected.status !== "RESOLVED" &&
              selected.status !== "FALSE_ALARM" && (
                <Card padding="md">
                  <label className="form-label">Resolution / Command Notes</label>
                  <textarea
                    rows={3}
                    className="form-textarea mb-3"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Document driver/vendor contact & resolution details..."
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    {selected.status === "NEW" && (
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={busyId === selected.id}
                        onClick={() => void handleAcknowledge(selected.id)}
                      >
                        Acknowledge
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="primary"
                      isLoading={busyId === selected.id}
                      onClick={() => void handleResolve(selected.id, "RESOLVED")}
                    >
                      Resolve Safely
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      isLoading={busyId === selected.id}
                      onClick={() => void handleResolve(selected.id, "FALSE_ALARM")}
                    >
                      False Alarm
                    </Button>
                  </div>
                </Card>
              )}
          </div>
        )}
      </Drawer>
    </section>
  );
};
