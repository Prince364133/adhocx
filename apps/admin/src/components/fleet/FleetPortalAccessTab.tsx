"use client";

import React, { useCallback, useEffect, useState } from "react";
import { KeyRound, Shield, Trash2, UserPlus } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { AdminFleetPortalUserItem } from "../../lib/api/types";
import { Button, ConfirmDialog, StatusBadge } from "../common";

interface Props {
  fleetId: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail?: string;
  onNotify: (type: "success" | "error", message: string) => void;
}

export const FleetPortalAccessTab: React.FC<Props> = ({
  fleetId,
  ownerName,
  ownerPhone,
  ownerEmail,
  onNotify,
}) => {
  const [users, setUsers] = useState<AdminFleetPortalUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [fullName, setFullName] = useState(ownerName);
  const [phone, setPhone] = useState(ownerPhone);
  const [email, setEmail] = useState(ownerEmail || "");
  const [role, setRole] = useState<"FLEET_OWNER" | "FLEET_MANAGER">("FLEET_OWNER");
  const [permissions, setPermissions] = useState<string[]>(["MANAGE_DRIVERS", "VIEW_LIVE_OPS"]);
  const [password, setPassword] = useState("");

  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editRole, setEditRole] = useState<"FLEET_OWNER" | "FLEET_MANAGER">("FLEET_MANAGER");
  const [editPermissions, setEditPermissions] = useState<string[]>([]);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteTargetUser, setDeleteTargetUser] = useState<AdminFleetPortalUserItem | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await adminApi.listFleetPortalUsers(fleetId);
      setUsers(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to load Fleet Portal users.",
      );
    } finally {
      setLoading(false);
    }
  }, [fleetId, onNotify]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || password.trim().length < 8) {
      onNotify("error", "Name, valid phone, and password (min 8 chars) are required.");
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.createFleetPortalUser(fleetId, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        role,
        ...(role === "FLEET_MANAGER" ? { permissions } : {}),
        password: password.trim(),
      });
      setShowForm(false);
      setPassword("");
      onNotify("success", "Fleet Portal account provisioned.");
      await loadUsers();
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to create portal user.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (user: AdminFleetPortalUserItem) => {
    const nextStatus = user.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setUpdatingId(user.id);
    try {
      await adminApi.updateFleetPortalUser(fleetId, user.id, { status: nextStatus });
      onNotify(
        "success",
        `Portal user "${user.fullName}" marked ${nextStatus}.`,
      );
      await loadUsers();
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to update user status.",
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTargetUser) return;
    setDeletingUser(true);
    try {
      const target = deleteTargetUser;
      const res = await adminApi.deleteFleetPortalUser(fleetId, target.id);
      setDeleteTargetUser(null);
      onNotify(
        "success",
        res?.message || `Portal user "${target.fullName}" permanently deleted from database.`,
      );
      await loadUsers();
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to delete portal user from database.",
      );
    } finally {
      setDeletingUser(false);
    }
  };

  const handleResetPassword = async (userId: string) => {
    if (resetPassword.trim().length < 8) {
      onNotify("error", "New password must be at least 8 characters.");
      return;
    }
    setUpdatingId(userId);
    try {
      await adminApi.updateFleetPortalUser(fleetId, userId, {
        password: resetPassword.trim(),
      });
      setResetTargetId(null);
      setResetPassword("");
      onNotify("success", "Portal user password updated.");
    } catch (err: unknown) {
      onNotify(
        "error",
        err instanceof Error ? err.message : "Failed to reset password.",
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="admin-static-022625b12b">
      <div className="admin-static-99ebfe3d87">
        <div className="admin-static-57a1f478d3">
          <Shield size={14} /> Portal Admin Accounts ({users.length})
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            if (!showForm && users.length > 0) {
              setRole("FLEET_MANAGER");
              setFullName("");
              setPhone("");
              setEmail("");
            } else if (!showForm) {
              setRole("FLEET_OWNER");
              setFullName(ownerName);
              setPhone(ownerPhone);
              setEmail(ownerEmail || "");
            }
            setShowForm((prev) => !prev);
          }}
        >
          <UserPlus size={13} className="admin-static-1ac2df864b" />
          {showForm ? "Cancel" : "Provision User"}
        </Button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreateUser}
          className="admin-static-def9a617d4"
        >
          <div className="admin-static-7165868144">
            <input
              type="text"
              placeholder="Full Name *"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="form-input"
            />
            <input
              type="tel"
              placeholder="Phone (+91...) *"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="form-input"
            />
          </div>
          <div className="admin-static-7165868144">
            <input
              type="email"
              placeholder="Email (optional)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="form-input"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as "FLEET_OWNER" | "FLEET_MANAGER")}
              className="form-input"
            >
              <option value="FLEET_OWNER">FLEET_OWNER (Full Control)</option>
              <option value="FLEET_MANAGER">FLEET_MANAGER (Operations)</option>
            </select>
          </div>
          {role === "FLEET_MANAGER" && (
            <div className="admin-static-3833081cf9">
              {[
                { key: "VIEW_EARNINGS", label: "View Earnings" },
                { key: "MANAGE_DRIVERS", label: "Manage Drivers" },
                { key: "VIEW_LIVE_OPS", label: "View Live Ops" },
              ].map((p) => {
                const checked = permissions.includes(p.key);
                return (
                  <label key={p.key} className="admin-static-3e6bbe1530">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setPermissions((prev) =>
                          checked ? prev.filter((x) => x !== p.key) : [...prev, p.key],
                        )
                      }
                    />
                    {p.label}
                  </label>
                );
              })}
            </div>
          )}
          <input
            type="password"
            placeholder="Initial Password (min 8 chars) *"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="form-input"
          />
          <div className="admin-static-406e13d184">
            <Button type="submit" variant="primary" size="sm" isLoading={submitting}>
              Create Portal Credentials
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="admin-static-3dcdcc7210">
          Loading Portal users...
        </div>
      ) : users.length === 0 ? (
        <div
          className="admin-static-b080903c23"
        >
          No Fleet Portal users have been provisioned yet. Click &quot;Provision User&quot; to grant Fleet Owner login access.
        </div>
      ) : (
        <div className="admin-static-89086d4ee3">
          {users.map((u) => (
            <div
              key={u.id}
              className="admin-static-be773af139"
            >
              <div className="admin-static-c98fe9f1ab">
                <div>
                  <div className="admin-static-d636ca0586">
                    {u.fullName} · <span className="admin-static-6350d3f665">{u.role}</span>
                  </div>
                  <div className="admin-static-04bbaf154f">
                    {u.phone} {u.email ? `· ${u.email}` : ""}
                  </div>
                  <div className="admin-static-6af2c1359a">
                    Last login: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("en-IN") : "Never signed in"}
                  </div>
                  {u.role === "FLEET_MANAGER" && (
                    <div className="admin-static-da6f7e00bf">
                      Permissions: {(u.permissions || []).length > 0 ? u.permissions.join(", ") : "Standard ops only"}
                    </div>
                  )}
                </div>
                <StatusBadge status={u.status} size="sm" />
              </div>

              <div className="admin-static-d0cb022ba4">
                {u.role === "FLEET_MANAGER" && (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={updatingId === u.id}
                    onClick={async () => {
                      setUpdatingId(u.id);
                      try {
                        const hasEarnings = (u.permissions || []).includes("VIEW_EARNINGS");
                        const nextPerms = hasEarnings
                          ? (u.permissions || []).filter((p) => p !== "VIEW_EARNINGS")
                          : [...(u.permissions || []), "VIEW_EARNINGS"];
                        await adminApi.updateFleetPortalUser(fleetId, u.id, { permissions: nextPerms });
                        await loadUsers();
                      } finally {
                        setUpdatingId(null);
                      }
                    }}
                  >
                    {(u.permissions || []).includes("VIEW_EARNINGS") ? "Revoke Earnings Access" : "Grant VIEW_EARNINGS"}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={updatingId === u.id}
                  onClick={() => handleToggleStatus(u)}
                >
                  {u.status === "ACTIVE" ? "Deactivate Access" : "Activate Access"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (editTargetId === u.id) {
                      setEditTargetId(null);
                    } else {
                      setEditTargetId(u.id);
                      setEditFullName(u.fullName);
                      setEditRole((u.role as "FLEET_OWNER" | "FLEET_MANAGER") || "FLEET_MANAGER");
                      setEditPermissions(Array.isArray(u.permissions) ? u.permissions : []);
                    }
                  }}
                >
                  Edit Role & Permissions
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setResetTargetId(resetTargetId === u.id ? null : u.id);
                    setResetPassword("");
                  }}
                >
                  <KeyRound size={12} className="admin-static-1ac2df864b" />
                  Reset Password
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTargetUser(u)}
                  title="Permanently delete Fleet Portal user from database"
                >
                  <Trash2 size={12} className="admin-static-1ac2df864b" />
                  Delete
                </Button>
              </div>

              {editTargetId === u.id && (
                <div
                  className="admin-static-b64acc4e79"
                >
                  <div className="admin-static-daca1bce76">
                    <input
                      type="text"
                      value={editFullName}
                      onChange={(e) => setEditFullName(e.target.value)}
                      placeholder="Full Name"
                      className="form-input"
                    />
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as "FLEET_OWNER" | "FLEET_MANAGER")}
                      className="form-input"
                    >
                      <option value="FLEET_OWNER">FLEET_OWNER</option>
                      <option value="FLEET_MANAGER">FLEET_MANAGER</option>
                    </select>
                  </div>
                  {editRole === "FLEET_MANAGER" && (
                    <div className="admin-static-a0e3896822">
                      {[
                        { key: "VIEW_EARNINGS", label: "View Earnings" },
                        { key: "MANAGE_DRIVERS", label: "Manage Drivers" },
                        { key: "VIEW_LIVE_OPS", label: "View Live Ops" },
                      ].map((p) => {
                        const checked = editPermissions.includes(p.key);
                        return (
                          <label key={p.key} className="admin-static-3e6bbe1530">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setEditPermissions((prev) =>
                                  checked ? prev.filter((x) => x !== p.key) : [...prev, p.key],
                                )
                              }
                            />
                            {p.label}
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <div className="admin-static-86a19e91f5">
                    <Button variant="ghost" size="sm" onClick={() => setEditTargetId(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={updatingId === u.id}
                      onClick={async () => {
                        setUpdatingId(u.id);
                        try {
                          await adminApi.updateFleetPortalUser(fleetId, u.id, {
                            fullName: editFullName.trim() || undefined,
                            role: editRole,
                            permissions: editRole === "FLEET_MANAGER" ? editPermissions : [],
                          });
                          setEditTargetId(null);
                          onNotify("success", "Portal user updated.");
                          await loadUsers();
                        } catch (err: unknown) {
                          onNotify("error", err instanceof Error ? err.message : "Failed to update user.");
                        } finally {
                          setUpdatingId(null);
                        }
                      }}
                    >
                      Save Changes
                    </Button>
                  </div>
                </div>
              )}

              {resetTargetId === u.id && (
                <div className="admin-static-cc158a9aad">
                  <input
                    type="password"
                    placeholder="New password (min 8 chars)"
                    minLength={8}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    className={"admin-static-83725d2c6e form-input"}

                  />
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={updatingId === u.id}
                    onClick={() => handleResetPassword(u.id)}
                  >
                    Save Password
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTargetUser)}
        onClose={() => {
          if (!deletingUser) setDeleteTargetUser(null);
        }}
        onConfirm={handleConfirmDeleteUser}
        variant="danger"
        title={`Permanently Delete Portal User "${deleteTargetUser?.fullName}"?`}
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently remove "${deleteTargetUser?.fullName}" (${deleteTargetUser?.phone}) from the database? They will immediately lose all Fleet Portal access.`}
        confirmLabel="Permanently Delete"
        isLoading={deletingUser}
      />
    </div>
  );
};
