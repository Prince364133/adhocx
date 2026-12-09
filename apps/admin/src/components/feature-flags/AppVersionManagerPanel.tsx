"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, Smartphone, ShieldAlert } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type {
  AppVersionConfigItem,
  AppVersionConfigsResponse,
} from "../../lib/api/types";
import {
  Button,
  Card,
  FeedbackBanner,
  KpiStrip,
  StatusBadge,
} from "../common";

const PLATFORMS = ["ANDROID_DRIVER", "ANDROID_VENDOR", "IOS"] as const;

export const AppVersionManagerPanel: React.FC = () => {
  const [data, setData] = useState<AppVersionConfigsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [platform, setPlatform] = useState<string>("ANDROID_DRIVER");
  const [latestVersionName, setLatestVersionName] = useState("1.0.45");
  const [latestVersionCode, setLatestVersionCode] = useState("52");
  const [minSupportedVersionCode, setMinSupportedVersionCode] = useState("25");
  const [forceUpdate, setForceUpdate] = useState(false);
  const [apkUrl, setApkUrl] = useState("");
  const [playStoreUrl, setPlayStoreUrl] = useState(
    "market://details?id=com.adhocx.app",
  );
  const [releaseNotesText, setReleaseNotesText] = useState(
    "Floating Assistive Driver HUD improvements\nPerformance & stability fixes",
  );

  const applyConfigToForm = useCallback(
    (cfg: AppVersionConfigItem | null, fallback?: AppVersionConfigsResponse["envFallback"]) => {
      if (cfg) {
        setLatestVersionName(cfg.latestVersionName);
        setLatestVersionCode(String(cfg.latestVersionCode));
        setMinSupportedVersionCode(String(cfg.minSupportedVersionCode));
        setForceUpdate(Boolean(cfg.forceUpdate));
        setApkUrl(cfg.apkUrl || "");
        setPlayStoreUrl(cfg.playStoreUrl || "");
        setReleaseNotesText((cfg.releaseNotes || []).join("\n"));
      } else if (fallback) {
        setLatestVersionName(fallback.latestVersionName);
        setLatestVersionCode(String(fallback.latestVersionCode));
        setMinSupportedVersionCode(String(fallback.minSupportedVersionCode));
        setForceUpdate(Boolean(fallback.forceUpdate));
      }
    },
    [],
  );

  const loadConfigs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAppVersions();
      setData(res);
      const match = res.configs.find((c) => c.platform === platform) || null;
      applyConfigToForm(match, res.envFallback);
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to load app release configurations.",
      });
    } finally {
      setLoading(false);
    }
  }, [platform, applyConfigToForm]);

  useEffect(() => {
    void loadConfigs();
  }, [loadConfigs]);

  const handleSelectPlatform = (nextPlatform: string) => {
    setPlatform(nextPlatform);
    const match = data?.configs.find((c) => c.platform === nextPlatform) || null;
    applyConfigToForm(match, data?.envFallback);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setAlert(null);
    try {
      const notes = releaseNotesText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const saved = await adminApi.saveAppVersion({
        platform,
        latestVersionName: latestVersionName.trim(),
        latestVersionCode: Number(latestVersionCode),
        minSupportedVersionCode: Number(minSupportedVersionCode),
        forceUpdate,
        apkUrl: apkUrl.trim() || undefined,
        playStoreUrl: playStoreUrl.trim() || undefined,
        releaseNotes: notes,
        isActive: true,
      });
      setAlert({
        type: "success",
        message: `Published release policy for ${saved.platform} (${saved.latestVersionName} / build ${saved.latestVersionCode}).`,
      });
      await loadConfigs();
    } catch (err: any) {
      setAlert({
        type: "error",
        message: err?.message || "Failed to update app version configuration.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      <KpiStrip
        columns={3}
        items={[
          {
            label: "Configured Channels",
            value: data?.configs.length ?? 0,
            subtext: "Persisted in AppVersionConfig DB",
            tone: "primary",
            icon: <Smartphone size={14} />,
          },
          {
            label: "Force-Update Active",
            value:
              data?.configs.filter((c) => c.forceUpdate).length ??
              (data?.envFallback.forceUpdate ? 1 : 0),
            subtext: "Minimum build gate enforced",
            tone: "warning",
            icon: <ShieldAlert size={14} />,
          },
          {
            label: "Runtime Fallback Build",
            value: data?.envFallback
              ? `${data.envFallback.latestVersionName} (${data.envFallback.latestVersionCode})`
              : "—",
            subtext: `Min supported: ${data?.envFallback.minSupportedVersionCode ?? "—"}`,
            tone: "info",
          },
        ]}
      />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "1rem",
        }}
      >
        <Card padding="lg">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-md font-bold text-primary m-0">
                Publish App Release & Force-Update Gate
              </h3>
              <p className="text-xs text-secondary mt-1 mb-0">
                Served live by GET /app/version and audited with before/after diffs.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadConfigs()}
              disabled={loading}
              leftIcon={<RefreshCw size={13} className={loading ? "animate-spin" : ""} />}
            >
              Sync
            </Button>
          </div>

          <form onSubmit={handleSave} className="flex flex-col gap-3">
            <div>
              <label className="form-label">Platform Channel</label>
              <select
                className="form-select"
                value={platform}
                onChange={(e) => handleSelectPlatform(e.target.value)}
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: "0.75rem",
              }}
            >
              <div>
                <label className="form-label">Latest Version Name</label>
                <input
                  className="form-input"
                  value={latestVersionName}
                  onChange={(e) => setLatestVersionName(e.target.value)}
                  placeholder="1.0.50"
                  required
                />
              </div>
              <div>
                <label className="form-label">Latest Build Code</label>
                <input
                  type="number"
                  min={1}
                  className="form-input tabular-nums"
                  value={latestVersionCode}
                  onChange={(e) => setLatestVersionCode(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="form-label">Min Supported Build</label>
                <input
                  type="number"
                  min={1}
                  className="form-input tabular-nums"
                  value={minSupportedVersionCode}
                  onChange={(e) => setMinSupportedVersionCode(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="form-label">Play Store URL</label>
              <input
                className="form-input"
                value={playStoreUrl}
                onChange={(e) => setPlayStoreUrl(e.target.value)}
                placeholder="market://details?id=com.adhocx.app"
              />
            </div>

            <div>
              <label className="form-label">Direct APK Download URL (Optional)</label>
              <input
                className="form-input"
                value={apkUrl}
                onChange={(e) => setApkUrl(e.target.value)}
                placeholder="https://.../adhocx-release.apk"
              />
            </div>

            <div>
              <label className="form-label">Release Notes (one bullet per line)</label>
              <textarea
                rows={3}
                className="form-textarea"
                value={releaseNotesText}
                onChange={(e) => setReleaseNotesText(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-primary cursor-pointer py-1">
              <input
                type="checkbox"
                checked={forceUpdate}
                onChange={(e) => setForceUpdate(e.target.checked)}
              />
              <span>Force Update all older clients immediately</span>
            </label>

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="primary"
                disabled={saving}
                leftIcon={<Save size={14} />}
              >
                {saving ? "Publishing..." : `Publish ${platform}`}
              </Button>
            </div>
          </form>
        </Card>

        <Card padding="lg">
          <h3 className="text-md font-bold text-primary m-0 mb-3">
            Active Release Matrix (`AppVersionConfig`)
          </h3>
          {data?.configs && data.configs.length > 0 ? (
            <div className="flex flex-col gap-3">
              {data.configs.map((cfg) => (
                <div
                  key={cfg.id}
                  className="rounded-md border border-subtle bg-card-elevated p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={cfg.platform} size="sm" />
                      <span className="font-bold text-primary text-sm tabular-nums">
                        v{cfg.latestVersionName} (Build {cfg.latestVersionCode})
                      </span>
                    </div>
                    <StatusBadge
                      status={cfg.forceUpdate ? "WARNING" : "ACTIVE"}
                      label={cfg.forceUpdate ? "Force Update ON" : "Soft Prompt"}
                      size="sm"
                    />
                  </div>
                  <div className="text-xs text-secondary tabular-nums">
                    Minimum Supported Build:{" "}
                    <strong className="text-primary">
                      {cfg.minSupportedVersionCode}
                    </strong>{" "}
                    · Updated{" "}
                    {cfg.updatedAt
                      ? new Date(cfg.updatedAt).toLocaleString("en-IN")
                      : "—"}
                  </div>
                  {cfg.releaseNotes?.length > 0 && (
                    <ul className="m-0 pl-4 text-xs text-muted">
                      {cfg.releaseNotes.slice(0, 3).map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-sm text-muted py-4">
              No database release configs saved yet. Mobile clients currently read runtime environment fallback (
              <span className="text-mono">
                {data?.envFallback.latestVersionName} / build{" "}
                {data?.envFallback.latestVersionCode}
              </span>
              ). Save the form on the left to persist a release config.
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
