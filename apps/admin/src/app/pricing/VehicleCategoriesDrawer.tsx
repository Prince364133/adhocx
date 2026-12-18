'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Car,
  Truck,
  Bus,
  Bike,
  Users,
  Plus,
  Edit2,
  Trash2,
  X,
  Settings,
  RefreshCw,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { Drawer } from '../../components/common/Drawer';
import { Button } from '../../components/common/Button';
import { FeedbackBanner } from '../../components/common/FeedbackBanner';
import { StatusBadge } from '../../components/common/StatusBadge';
import { adminApi } from '../../lib/api/client';
import { VehicleCategory } from '../../lib/api/types';

export interface VehicleCategoriesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onCategoriesUpdated?: () => void;
}

const COMMON_CAPACITY_PRESETS = [
  '3 Passengers',
  '4 + 1 Passengers',
  '6 Passengers',
  '7 + 1 Passengers',
  '12+ Passengers',
];

export function VehicleCategoriesDrawer({
  isOpen,
  onClose,
  onCategoriesUpdated,
}: VehicleCategoriesDrawerProps) {
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [alert, setAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add Category form state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newCategory, setNewCategory] = useState({
    vehicleType: '',
    categoryLabel: '',
    seatingCapacity: '4 + 1 Passengers',
    description: '',
    iconKey: 'car',
  });

  // Edit Category state
  const [editingVehicleType, setEditingVehicleType] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    categoryLabel: '',
    seatingCapacity: '',
    description: '',
    iconKey: 'car',
  });

  // Action busy state
  const [busyCategory, setBusyCategory] = useState<string | null>(null);

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminApi.getPricingTiers();
      setCategories(data);
    } catch (err: any) {
      setAlert({
        type: 'error',
        message: err?.message || 'Failed to load vehicle categories from database.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setAlert(null);
      setIsAddOpen(false);
      setEditingVehicleType(null);
      fetchCategories();
    }
  }, [isOpen, fetchCategories]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const slug = newCategory.vehicleType.trim().toUpperCase().replace(/\s+/g, '_');
    const label = newCategory.categoryLabel.trim();
    const capacity = newCategory.seatingCapacity.trim();

    if (!slug) {
      setAlert({ type: 'error', message: 'Vehicle identifier code is required (e.g. HATCHBACK).' });
      return;
    }
    if (!label) {
      setAlert({ type: 'error', message: 'Category display label is required (e.g. Hatchback).' });
      return;
    }
    if (!capacity) {
      setAlert({ type: 'error', message: 'Seating capacity is required (e.g. 4 + 1 Passengers).' });
      return;
    }

    if (categories.some((c) => c.vehicleType?.toUpperCase() === slug)) {
      setAlert({ type: 'error', message: `Vehicle category code "${slug}" already exists.` });
      return;
    }

    setCreating(true);
    setAlert(null);
    try {
      const created = await adminApi.createPricingTier({
        vehicleType: slug,
        categoryLabel: label,
        seatingCapacity: capacity,
        description: newCategory.description.trim() || `${label} fleet category`,
        iconKey: newCategory.iconKey || 'car',
      });

      setAlert({
        type: 'success',
        message: `Vehicle category "${created.categoryLabel || created.vehicleType}" registered in PostgreSQL successfully!`,
      });
      setIsAddOpen(false);
      setNewCategory({
        vehicleType: '',
        categoryLabel: '',
        seatingCapacity: '4 + 1 Passengers',
        description: '',
        iconKey: 'car',
      });
      await fetchCategories();
      onCategoriesUpdated?.();
    } catch (err: any) {
      setAlert({
        type: 'error',
        message: err?.message || 'Failed to create vehicle category in database.',
      });
    } finally {
      setCreating(false);
    }
  };

  const startEditing = (cat: VehicleCategory) => {
    setEditingVehicleType(cat.vehicleType);
    setEditForm({
      categoryLabel: cat.categoryLabel || '',
      seatingCapacity: cat.seatingCapacity || '',
      description: cat.description || '',
      iconKey: cat.iconKey || 'car',
    });
    setAlert(null);
  };

  const cancelEditing = () => {
    setEditingVehicleType(null);
    setAlert(null);
  };

  const handleSaveEdit = async (vehicleType: string) => {
    if (!editForm.categoryLabel.trim()) {
      setAlert({ type: 'error', message: 'Display label cannot be empty.' });
      return;
    }
    if (!editForm.seatingCapacity.trim()) {
      setAlert({ type: 'error', message: 'Seating capacity cannot be empty.' });
      return;
    }

    setSavingEdit(true);
    setAlert(null);
    try {
      await adminApi.updatePricingTier(vehicleType, {
        categoryLabel: editForm.categoryLabel.trim(),
        seatingCapacity: editForm.seatingCapacity.trim(),
        description: editForm.description.trim(),
        iconKey: editForm.iconKey,
      });

      setAlert({
        type: 'success',
        message: `Vehicle category "${vehicleType}" updated successfully in database.`,
      });
      setEditingVehicleType(null);
      await fetchCategories();
      onCategoriesUpdated?.();
    } catch (err: any) {
      setAlert({
        type: 'error',
        message: err?.message || 'Failed to update vehicle category.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (cat: VehicleCategory) => {
    const isCurrentlyActive = cat.isActive !== false;
    setBusyCategory(cat.vehicleType);
    setAlert(null);
    try {
      if (isCurrentlyActive) {
        await adminApi.deletePricingTier(cat.vehicleType);
        setAlert({
          type: 'success',
          message: `Vehicle category "${cat.categoryLabel || cat.vehicleType}" deactivated.`,
        });
      } else {
        await adminApi.updatePricingTier(cat.vehicleType, { isActive: true });
        setAlert({
          type: 'success',
          message: `Vehicle category "${cat.categoryLabel || cat.vehicleType}" reactivated.`,
        });
      }
      await fetchCategories();
      onCategoriesUpdated?.();
    } catch (err: any) {
      setAlert({
        type: 'error',
        message: err?.message || 'Failed to change category status.',
      });
    } finally {
      setBusyCategory(null);
    }
  };

  const getVehicleIcon = (key?: string | null, size = 20) => {
    switch (key?.toLowerCase()) {
      case 'truck':
      case 'suv':
        return <Truck size={size} />;
      case 'bus':
      case 'van':
      case 'traveller':
        return <Bus size={size} />;
      case 'bike':
      case 'scooter':
        return <Bike size={size} />;
      case 'car':
      case 'sedan':
      case 'hatchback':
      default:
        return <Car size={size} />;
    }
  };

  const activeCount = categories.filter((c) => c.isActive !== false).length;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title="Vehicle Categories & Fleet Capacities"
      subtitle="View, manage, and add fleet categories and passenger capacities directly in PostgreSQL."
      width="620px"
      icon={<Settings size={20} color="var(--brand-primary)" />}
    >
      <div className="admin-static-ea6ce9b396">
        {alert && (
          <FeedbackBanner
            type={alert.type}
            message={alert.message}
            onDismiss={() => setAlert(null)}
          />
        )}

        {/* Top Summary Bar */}
        <div
          className="admin-static-dd62647ba4"
        >
          <div>
            <div className="admin-static-9036a9debc">
              Database Categories
            </div>
            <div className="admin-static-80aa4712b4">
              {loading ? 'Loading...' : `${activeCount} Active ${activeCount === 1 ? 'Tier' : 'Tiers'}`}
              {categories.length > activeCount && (
                <span className="admin-static-80702a9c78">
                  ({categories.length - activeCount} inactive)
                </span>
              )}
            </div>
          </div>

          <div className="admin-static-62d18a3e1f">
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchCategories}
              loading={loading}
              leftIcon={<RefreshCw size={14} />}
              title="Refresh from PostgreSQL"
            >
              Refresh
            </Button>
            <Button
              variant={isAddOpen ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setIsAddOpen(!isAddOpen)}
              leftIcon={isAddOpen ? <X size={14} /> : <Plus size={14} />}
            >
              {isAddOpen ? 'Cancel' : 'Add Category'}
            </Button>
          </div>
        </div>

        {/* Add New Category Panel */}
        {isAddOpen && (
          <form
            onSubmit={handleCreateCategory}
            className="admin-static-00ff85caf1"
          >
            <div className="admin-static-e309777fad">
              <div className="admin-static-62d18a3e1f">
                <Sparkles size={17} color="var(--brand-primary)" />
                <span className="admin-static-c7df890e6b">
                  New Vehicle Category
                </span>
              </div>
              <span className="admin-static-7b7f155e1e">
                PERSISTED TO POSTGRESQL
              </span>
            </div>

            <div className="admin-static-3c45864d19">
              <div>
                <label className="admin-static-61d40c2184">
                  Category Code (ID) *
                </label>
                <input
                  type="text"
                  placeholder="e.g. HATCHBACK, EV"
                  value={newCategory.vehicleType}
                  onChange={(e) => setNewCategory({ ...newCategory, vehicleType: e.target.value.toUpperCase() })}
                  required
                  className="admin-static-baa59a2582"
                />
                <span className="admin-static-ec6a7cedf9">Uppercase unique key</span>
              </div>

              <div>
                <label className="admin-static-61d40c2184">
                  Display Label *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Hatchback, Mini"
                  value={newCategory.categoryLabel}
                  onChange={(e) => setNewCategory({ ...newCategory, categoryLabel: e.target.value })}
                  required
                  className="admin-static-2bab78b5ed"
                />
                <span className="admin-static-ec6a7cedf9">Shown in UI and apps</span>
              </div>
            </div>

            <div>
              <label className="admin-static-61d40c2184">
                Seating Capacity *
              </label>
              <input
                type="text"
                placeholder="e.g. 4 + 1 Passengers or 4 Passengers"
                value={newCategory.seatingCapacity}
                onChange={(e) => setNewCategory({ ...newCategory, seatingCapacity: e.target.value })}
                required
                className="admin-static-2bab78b5ed"
              />
              {/* Capacity Quick Presets */}
              <div className="admin-static-72f1cf9cdb">
                {COMMON_CAPACITY_PRESETS.map((preset) => (
                  <button
                    type="button"
                    key={preset}
                    onClick={() => setNewCategory({ ...newCategory, seatingCapacity: preset })}
                    className="admin-static-54f4839bac" style={{background: newCategory.seatingCapacity === preset ? 'var(--brand-primary)' : 'var(--bg-surface-elevated)', color: newCategory.seatingCapacity === preset ? '#fff' : 'var(--text-secondary)'}}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="admin-static-3c45864d19">
              <div>
                <label className="admin-static-61d40c2184">
                  Vehicle Icon
                </label>
                <div className="admin-static-aca896eff6">
                  {(['car', 'truck', 'bus', 'bike'] as const).map((key) => {
                    const isSelected = newCategory.iconKey === key;
                    return (
                      <button
                        type="button"
                        key={key}
                        onClick={() => setNewCategory({ ...newCategory, iconKey: key })}
                        className="admin-static-2b7af427fa" style={{border: isSelected ? '2px solid var(--brand-primary)' : '1px solid var(--border)', background: isSelected ? 'rgba(91, 66, 243, 0.12)' : 'var(--bg-surface)', color: isSelected ? 'var(--brand-primary)' : 'var(--text-secondary)'}}
                      >
                        {getVehicleIcon(key, 18)}
                        <span>{key === 'truck' ? 'SUV' : key}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="admin-static-61d40c2184">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Budget 4-seat transit"
                  value={newCategory.description}
                  onChange={(e) => setNewCategory({ ...newCategory, description: e.target.value })}
                  className="admin-static-d81884c4da"
                />
              </div>
            </div>

            <div className="admin-static-f0a29fc542">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setIsAddOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={creating}
                leftIcon={<Plus size={14} />}
              >
                Save Category to Database
              </Button>
            </div>
          </form>
        )}

        {/* Existing Categories List */}
        <div className="admin-static-c7d922e78b">
          <div className="admin-static-e309777fad">
            <span className="admin-static-51fb581986">
              Configured Categories & Capacities
            </span>
            <span className="admin-static-576e21a9b3">
              {categories.length} registered in PostgreSQL
            </span>
          </div>

          {loading && categories.length === 0 ? (
            <div className="admin-static-e24eb0dc60">
              Loading categories...
            </div>
          ) : categories.length === 0 ? (
            <div
              className="admin-static-f70ea11d47"
            >
              <Car size={32} className="admin-static-ef9be22ae5" />
              <div className="admin-static-da07a1759a">
                No vehicle categories found
              </div>
              <p className="admin-static-a5ea812aaf">
                Click "+ Add Category" above to register your first vehicle category.
              </p>
            </div>
          ) : (
            categories.map((cat) => {
              const isEditing = editingVehicleType === cat.vehicleType;
              const isActive = cat.isActive !== false;
              const isBusy = busyCategory === cat.vehicleType;

              return (
                <div
                  key={cat.vehicleType}
                  className="admin-static-ae5fa8d571" style={{border: `1px solid ${isActive ? 'var(--border)' : 'var(--border-subtle)'}`, opacity: isActive ? 1 : 0.65}}
                >
                  {isEditing ? (
                    // Inline Edit Form
                    <div className="admin-static-25e8a97f37">
                      <div className="admin-static-e309777fad">
                        <span className="admin-static-e58971bf42">
                          Editing Category: {cat.vehicleType}
                        </span>
                        <span className="admin-static-a8a909bc54">CODE CANNOT BE CHANGED</span>
                      </div>

                      <div className="admin-static-a70d802c91">
                        <div>
                          <label className="admin-static-a910832789">
                            Display Label
                          </label>
                          <input
                            type="text"
                            value={editForm.categoryLabel}
                            onChange={(e) => setEditForm({ ...editForm, categoryLabel: e.target.value })}
                            className="admin-static-7ebf774edd"
                          />
                        </div>

                        <div>
                          <label className="admin-static-a910832789">
                            Seating Capacity
                          </label>
                          <input
                            type="text"
                            value={editForm.seatingCapacity}
                            onChange={(e) => setEditForm({ ...editForm, seatingCapacity: e.target.value })}
                            placeholder="e.g. 4 Passengers"
                            className="admin-static-7ebf774edd"
                          />
                        </div>
                      </div>

                      <div className="admin-static-cf2c1b59f4">
                        <div>
                          <label className="admin-static-a910832789">
                            Description
                          </label>
                          <input
                            type="text"
                            value={editForm.description}
                            onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                            className="admin-static-acbb1a3f62"
                          />
                        </div>

                        <div className="admin-static-878f991688">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={cancelEditing}
                            disabled={savingEdit}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            loading={savingEdit}
                            onClick={() => handleSaveEdit(cat.vehicleType)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    // Normal Display View
                    <div className="admin-static-f1d935359a">
                      {/* Left: Icon & Details */}
                      <div className="admin-static-0942c8a5e9">
                        <div
                          className="admin-static-d1595bca8d" style={{background: isActive ? 'rgba(91, 66, 243, 0.1)' : 'var(--bg-surface-elevated)', color: isActive ? 'var(--brand-primary)' : 'var(--text-muted)'}}
                        >
                          {getVehicleIcon(cat.iconKey, 22)}
                        </div>

                        <div>
                          <div className="admin-static-62d18a3e1f">
                            <span className="admin-static-20d0847b72">
                              {cat.categoryLabel || cat.vehicleType}
                            </span>
                            <span
                              className="admin-static-1b40f1c6e5"
                            >
                              {cat.vehicleType}
                            </span>
                            <StatusBadge
                              status={isActive ? 'APPROVED' : 'REJECTED'}
                              label={isActive ? 'ACTIVE' : 'INACTIVE'}
                            />
                          </div>

                          <div className="admin-static-e5584b2eb6">
                            {cat.description || `${cat.categoryLabel} vehicle service`}
                          </div>
                        </div>
                      </div>

                      {/* Right: Prominent Capacity Badge & Actions */}
                      <div className="admin-static-545809ba4f">
                        {/* Seating Capacity Badge */}
                        <div
                          className="admin-static-eb981ab891"
                          title="Fleet Seating Capacity"
                        >
                          <Users size={16} />
                          <span>{cat.seatingCapacity || '4 Passengers'}</span>
                        </div>

                        {/* Action Buttons */}
                        <div className="admin-static-d2c317a453">
                          <button
                            onClick={() => startEditing(cat)}
                            title="Edit Category"
                            className="admin-static-b7b555a8bf"
                          >
                            <Edit2 size={13} />
                            <span>Edit</span>
                          </button>

                          <button
                            onClick={() => handleToggleActive(cat)}
                            disabled={isBusy}
                            title={isActive ? 'Deactivate Category' : 'Reactivate Category'}
                            className="admin-static-32d001eece" style={{color: isActive ? 'var(--color-danger)' : 'var(--color-success)', cursor: isBusy ? 'not-allowed' : 'pointer'}}
                          >
                            {isActive ? <Trash2 size={13} /> : <RotateCcw size={13} />}
                            <span>{isActive ? 'Deactivate' : 'Reactivate'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </Drawer>
  );
}
