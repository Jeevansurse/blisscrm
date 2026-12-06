import React, { useState } from 'react';
import { AlertTriangle, Check, Factory, Save, UserPlus } from 'lucide-react';
import { BootstrapPayload, UserRole } from '../types';
import { formatINR } from '../utils/istDate';

interface ProductionAndPricingViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onLogBatch: (payload: any) => Promise<void>;
  onUpdateRawMaterial: (id: number, currentStock: number, minReorderLevel: number) => Promise<void>;
  onUpdatePrice: (
    id: number,
    priceWithScheme: number,
    priceWithoutScheme: number | null,
    notes: string
  ) => Promise<void>;
  onCreateUser: (payload: {
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    role: UserRole;
    assignedZone: string;
  }) => Promise<void>;
  onUpdateUserRole: (
    userId: string,
    role: UserRole,
    assignedZone: string,
    newPassword?: string,
    isActive?: boolean
  ) => Promise<void>;
}

export const ProductionAndPricingView: React.FC<ProductionAndPricingViewProps> = ({
  data,
  activeRole,
  actualRole,
  onLogBatch,
  onUpdateRawMaterial,
  onUpdatePrice,
  onCreateUser,
  onUpdateUserRole,
}) => {
  const [section, setSection] = useState<'batches' | 'materials' | 'pricing' | 'team'>('batches');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Batch entry form
  const [batchForm, setBatchForm] = useState({
    batchDate: data.dateIST,
    productId: data.products[0]?.id || 1,
    fragrance: data.products[0]?.fragrances?.[0] || 'Lavender + Lavender Gold',
    outersProduced: 25,
    wastageQty: '0.5',
    wastageNotes: '',
    rawMaterialConsumed: '45 kg bamboo sticks, 6L perfume oil, 700 zipper pouches',
  });
  const [loggingBatch, setLoggingBatch] = useState(false);

  // Raw material draft edits
  const [rmDrafts, setRmDrafts] = useState<Record<number, { stock: string; min: string }>>({});
  const [savingRmId, setSavingRmId] = useState<number | null>(null);

  // Pricing draft edits
  const [priceDrafts, setPriceDrafts] = useState<
    Record<number, { rate: string; without: string; notes: string }>
  >({});
  const [savingPriceId, setSavingPriceId] = useState<number | null>(null);

  // Team role edits & new user creation
  const [userDrafts, setUserDrafts] = useState<
    Record<string, { role: UserRole; zone: string; newPassword: string; isActive: boolean }>
  >({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [newUserForm, setNewUserForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    role: 'sales_rep' as UserRole,
    assignedZone: 'Badnapur & Karmad',
    password: '',
  });
  const [creatingUser, setCreatingUser] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  const selectedBatchProduct = data.products.find((p) => p.id === batchForm.productId);
  const canLogProduction =
    activeRole === 'superadmin' ||
    activeRole === 'admin' ||
    activeRole === 'production' ||
    activeRole === 'marketing_coordinator';
  const canEditMasterPricing =
    activeRole === 'superadmin' || activeRole === 'marketing_coordinator';
  const canManageTeam =
    activeRole === 'superadmin' ||
    activeRole === 'admin' ||
    activeRole === 'owner' ||
    activeRole === 'marketing_coordinator';
  const isSuperAdmin = actualRole === 'superadmin' && activeRole === 'superadmin';

  const roleLabels: Record<UserRole, string> = {
    superadmin: 'Super Admin',
    admin: 'Admin',
    owner: 'Owner (Chairman)',
    marketing_coordinator: 'Marketing Coordinator',
    sales_manager: 'Sales Manager',
    sales_rep: 'Field Sales Representative',
    production: 'Factory Supervisor',
    delivery: 'Delivery Person',
  };

  const handleLogBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingBatch) return;
    setLoggingBatch(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onLogBatch({
        ...batchForm,
        outersProduced: Number(batchForm.outersProduced),
        wastageQty: Number(batchForm.wastageQty) || 0,
      });
      setNotice(
        `Factory batch logged (+${batchForm.outersProduced} outers) and automatically credited to Finished Goods Inventory.`
      );
      setBatchForm((prev) => ({ ...prev, wastageNotes: '' }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not log production batch.');
    } finally {
      setLoggingBatch(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-Section Segmented Control */}
      <div className="inline-flex flex-wrap p-1 bg-zinc-200/70 rounded-xl gap-1">
        <button
          type="button"
          onClick={() => setSection('batches')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'batches'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Factory Batches ({data.productionBatches.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('materials')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'materials'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Raw Materials ({data.rawMaterials.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('pricing')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'pricing'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          3-Tier Master Pricing ({data.products.length} SKUs)
        </button>
        <button
          type="button"
          onClick={() => setSection('team')}
          className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
            section === 'team'
              ? 'bg-white text-zinc-900 shadow-xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Team &amp; Roles ({data.users.length})
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SECTION 1: FACTORY BATCHES */}
      {section === 'batches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canLogProduction && (
            <form
              onSubmit={handleLogBatch}
              className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-5 space-y-4"
            >
              <div>
                <h3 className="font-display text-base font-semibold text-zinc-900">
                  Log Daily Factory Batch
                </h3>
                <p className="text-xs text-zinc-500">
                  Credits IN_PRODUCTION outers directly to Finished Goods Inventory
                </p>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Batch Date (IST)</label>
                    <input
                      type="date"
                      value={batchForm.batchDate}
                      onChange={(e) => setBatchForm({ ...batchForm, batchDate: e.target.value })}
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-xs font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Outers Produced</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={batchForm.outersProduced}
                      onChange={(e) =>
                        setBatchForm({
                          ...batchForm,
                          outersProduced: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Bliss SKU</label>
                  <select
                    value={batchForm.productId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const prod = data.products.find((p) => p.id === pid);
                      setBatchForm({
                        ...batchForm,
                        productId: pid,
                        fragrance: prod?.fragrances?.[0] || 'Standard',
                      });
                    }}
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {data.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.productName} ({p.weightLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Fragrance Variant</label>
                  <select
                    value={batchForm.fragrance}
                    onChange={(e) => setBatchForm({ ...batchForm, fragrance: e.target.value })}
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                  >
                    {(selectedBatchProduct?.fragrances || ['Standard']).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Wastage (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      value={batchForm.wastageQty}
                      onChange={(e) => setBatchForm({ ...batchForm, wastageQty: e.target.value })}
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs text-zinc-500 mb-1">Wastage Notes</label>
                    <input
                      value={batchForm.wastageNotes}
                      onChange={(e) => setBatchForm({ ...batchForm, wastageNotes: e.target.value })}
                      placeholder="Broken sticks / pouch sealing reject"
                      className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1">Raw Material Consumed</label>
                  <input
                    value={batchForm.rawMaterialConsumed}
                    onChange={(e) =>
                      setBatchForm({ ...batchForm, rawMaterialConsumed: e.target.value })
                    }
                    className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loggingBatch}
                className="w-full min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Factory className="w-4 h-4" />
                {loggingBatch ? 'Recording Batch...' : 'Record Batch & Credit Stock'}
              </button>
            </form>
          )}

          <div
            className={`${
              canLogProduction ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-zinc-200 rounded-2xl p-5 space-y-4`}
          >
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Production Batch History
              </h3>
              <p className="text-xs text-zinc-500">
                Logged factory runs, fragrance batches, and wastage notes
              </p>
            </div>

            {data.productionBatches.length === 0 ? (
              <div className="py-10 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
                No production batches recorded yet. Log your first manufacturing run to credit
                finished goods inventory.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2.5 pr-3 font-medium">Date</th>
                      <th className="py-2.5 pr-3 font-medium">SKU / Fragrance</th>
                      <th className="py-2.5 pr-3 font-medium text-right">Outers</th>
                      <th className="py-2.5 pr-3 font-medium">Wastage</th>
                      <th className="py-2.5 font-medium">Raw Materials</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.productionBatches.map((b) => (
                      <tr key={b.id} className="hover:bg-zinc-50/70">
                        <td className="py-3 pr-3 font-mono-num text-zinc-600 whitespace-nowrap">
                          {b.batchDate}
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-zinc-900">{b.productName}</p>
                          <p className="text-zinc-500">{b.fragrance}</p>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-num font-bold text-emerald-700">
                          +{b.outersProduced}
                        </td>
                        <td className="py-3 pr-3 text-zinc-600">
                          <span className="font-mono-num">{b.wastageQty || 0} kg</span>
                          {b.wastageNotes ? ` · ${b.wastageNotes}` : ''}
                        </td>
                        <td className="py-3 text-zinc-500 max-w-[220px] truncate">
                          {b.rawMaterialConsumed || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: RAW MATERIALS TRACKER */}
      {section === 'materials' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Factory Raw Material Inventory
            </h3>
            <p className="text-xs text-zinc-500">
              Track unscented bamboo sticks, DEP &amp; fragrance oils, zipper pouches, latkan strips, and master cartons
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Raw Material</th>
                  <th className="py-2.5 pr-4 font-medium">Unit</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Current Stock</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Min Reorder</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  {canLogProduction && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.rawMaterials.map((rm) => {
                  const draft = rmDrafts[rm.id] || {
                    stock: String(Number(rm.currentStock)),
                    min: String(Number(rm.minReorderLevel)),
                  };
                  const isLow = Number(rm.currentStock) < Number(rm.minReorderLevel);
                  return (
                    <tr key={rm.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4 font-semibold text-zinc-900">{rm.materialName}</td>
                      <td className="py-3 pr-4 text-zinc-500">{rm.unit}</td>
                      <td className="py-3 pr-4 text-right">
                        {canLogProduction ? (
                          <input
                            type="number"
                            step="0.5"
                            value={draft.stock}
                            onChange={(e) =>
                              setRmDrafts((prev) => ({
                                ...prev,
                                [rm.id]: { ...draft, stock: e.target.value },
                              }))
                            }
                            className="w-24 border border-zinc-200 rounded-lg px-2 py-1.5 text-right font-mono-num"
                          />
                        ) : (
                          <span className="font-mono-num font-semibold text-zinc-900">
                            {Number(rm.currentStock)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-num text-zinc-600">
                        {Number(rm.minReorderLevel)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Reorder Needed
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-medium">Sufficient</span>
                        )}
                      </td>
                      {canLogProduction && (
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            disabled={savingRmId === rm.id}
                            onClick={async () => {
                              setSavingRmId(rm.id);
                              setNotice(null);
                              setErrorMsg(null);
                              try {
                                await onUpdateRawMaterial(
                                  rm.id,
                                  Number(draft.stock),
                                  Number(draft.min)
                                );
                                setNotice(`Updated stock for ${rm.materialName}.`);
                              } catch (err: any) {
                                setErrorMsg(err?.message || 'Could not update raw material.');
                              } finally {
                                setSavingRmId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Save className="w-3 h-3" />
                            {savingRmId === rm.id ? 'Saving' : 'Save'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: 3-TIER MASTER PRICING ENGINE */}
      {section === 'pricing' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Master Product Catalog &amp; 3-Tier Rate Card
              </h3>
              <p className="text-xs text-zinc-500">
                Auto-locked in Field Sales cart ·{' '}
                {canEditMasterPricing
                  ? 'Super Admin / Marketing Coordinator edit mode active'
                  : 'Read-only rate card'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">SKU / Category</th>
                  <th className="py-2.5 pr-4 font-medium">Pack &amp; Scheme</th>
                  <th className="py-2.5 pr-4 font-medium text-right">MRP</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Retailer (₹)</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Wholesaler (₹)</th>
                  <th className="py-2.5 font-medium text-right">Distributor (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.products.map((prod) => {
                  const tiers = (['retailer', 'wholesaler', 'distributor'] as const).map((t) =>
                    data.prices.find((pr) => pr.productId === prod.id && pr.tier === t)
                  );
                  return (
                    <tr key={prod.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-zinc-900">{prod.productName}</p>
                        <p className="text-zinc-500">
                          {prod.category} · {prod.fragrances.length} fragrances
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="text-zinc-800">
                          {prod.weightLabel}
                          {prod.stickCount ? ` · ${prod.stickCount} sticks` : ''}
                        </p>
                        <p className="text-amber-900 font-medium">{prod.schemeLabel || 'Standard'}</p>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono-num text-zinc-600">
                        {formatINR(prod.mrp)}
                      </td>
                      {tiers.map((pr, idx) => {
                        if (!pr) {
                          return (
                            <td key={idx} className="py-3 pr-4 text-right text-zinc-400">
                              —
                            </td>
                          );
                        }
                        const draft = priceDrafts[pr.id] || {
                          rate: String(Number(pr.priceWithScheme)),
                          without: pr.priceWithoutScheme !== null ? String(Number(pr.priceWithoutScheme)) : '',
                          notes: pr.notes || '',
                        };
                        return (
                          <td key={pr.id} className="py-3 pr-4 text-right align-top">
                            {canEditMasterPricing ? (
                              <div className="inline-flex flex-col items-end gap-1">
                                <div className="inline-flex items-center gap-1 justify-end">
                                  <input
                                    type="number"
                                    step="0.5"
                                    value={draft.rate}
                                    onChange={(e) =>
                                      setPriceDrafts((prev) => ({
                                        ...prev,
                                        [pr.id]: { ...draft, rate: e.target.value },
                                      }))
                                    }
                                    title="With-scheme outer rate"
                                    className="w-20 border border-zinc-200 rounded-lg px-2 py-1 text-right font-mono-num"
                                  />
                                  <input
                                    type="number"
                                    step="0.5"
                                    value={draft.without}
                                    placeholder="w/o"
                                    onChange={(e) =>
                                      setPriceDrafts((prev) => ({
                                        ...prev,
                                        [pr.id]: { ...draft, without: e.target.value },
                                      }))
                                    }
                                    title="Without-scheme unit rate (optional)"
                                    className="w-16 border border-zinc-200 rounded-lg px-2 py-1 text-right font-mono-num text-[11px]"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={draft.notes}
                                  placeholder="Notes"
                                  onChange={(e) =>
                                    setPriceDrafts((prev) => ({
                                      ...prev,
                                      [pr.id]: { ...draft, notes: e.target.value },
                                    }))
                                  }
                                  className="w-36 border border-zinc-200 rounded-lg px-2 py-0.5 text-[11px] text-right"
                                />
                                {priceDrafts[pr.id] && (
                                  <button
                                    type="button"
                                    disabled={savingPriceId === pr.id}
                                    onClick={async () => {
                                      setSavingPriceId(pr.id);
                                      setNotice(null);
                                      setErrorMsg(null);
                                      try {
                                        const withoutNum =
                                          draft.without.trim() === '' ? null : Number(draft.without);
                                        await onUpdatePrice(
                                          pr.id,
                                          Number(draft.rate),
                                          withoutNum,
                                          draft.notes
                                        );
                                        setPriceDrafts((prev) => {
                                          const copy = { ...prev };
                                          delete copy[pr.id];
                                          return copy;
                                        });
                                        setNotice(`Updated ${pr.tier} rate for ${prod.productName}.`);
                                      } catch (err: any) {
                                        setErrorMsg(err?.message || 'Could not update rate.');
                                      } finally {
                                        setSavingPriceId(null);
                                      }
                                    }}
                                    className="px-2 py-1 rounded bg-amber-800 text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    {savingPriceId === pr.id ? 'Saving' : 'Save'}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span className="font-mono-num font-semibold text-zinc-900">
                                  {formatINR(pr.priceWithScheme)}
                                </span>
                                {pr.notes && (
                                  <p className="text-[11px] text-zinc-400 mt-0.5">{pr.notes}</p>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 4: TEAM & ROLES */}
      {section === 'team' && (
        <div className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Team Directory &amp; Role Assignments
            </h3>
            <p className="text-xs text-zinc-500">
              8-role hierarchy: Super Admin · Admin · Owner · Marketing Coordinator · Sales Manager · Field Sales Representative · Factory Supervisor · Delivery Person
            </p>
          </div>

          {teamError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {teamError}
            </div>
          )}

          {canManageTeam && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (creatingUser) return;
                setTeamError(null);
                setCreatingUser(true);
                try {
                  await onCreateUser(newUserForm);
                  setNotice(`Added team member ${newUserForm.fullName}.`);
                  setNewUserForm({
                    fullName: '',
                    phone: '',
                    email: '',
                    role: 'sales_rep',
                    assignedZone: 'Badnapur & Karmad',
                    password: '',
                  });
                } catch (err: any) {
                  setTeamError(err?.message || 'Could not create team member.');
                } finally {
                  setCreatingUser(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200/80"
            >
              <input
                required
                value={newUserForm.fullName}
                onChange={(e) => setNewUserForm({ ...newUserForm, fullName: e.target.value })}
                placeholder="Full Name *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                required
                value={newUserForm.phone}
                onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })}
                placeholder="Mobile Number *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white font-mono-num"
              />
              <input
                type="email"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                placeholder="Email (optional)"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <select
                value={newUserForm.role}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, role: e.target.value as UserRole })
                }
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              >
                <option value="sales_rep">Field Sales Representative</option>
                <option value="delivery">Delivery Person</option>
                <option value="sales_manager">Sales Manager</option>
                <option value="production">Factory Supervisor</option>
                <option value="marketing_coordinator">Marketing Coordinator</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner (Chairman)</option>
                {isSuperAdmin && <option value="superadmin">Super Admin</option>}
              </select>
              <input
                value={newUserForm.assignedZone}
                onChange={(e) => setNewUserForm({ ...newUserForm, assignedZone: e.target.value })}
                placeholder="Default Zone (e.g. Badnapur & Karmad)"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <input
                type="password"
                required
                minLength={6}
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                placeholder="Initial Password (min 6 chars) *"
                className="sm:col-span-4 min-h-[40px] border border-zinc-200 rounded-lg px-3 text-xs bg-white"
              />
              <button
                type="submit"
                disabled={creatingUser}
                className="sm:col-span-12 min-h-[40px] rounded-lg bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {creatingUser ? 'Adding Team Member...' : 'Add Team Member'}
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2.5 pr-4 font-medium">Team Member</th>
                  <th className="py-2.5 pr-4 font-medium">Phone / Email</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 pr-4 font-medium">Default Zone</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  {canManageTeam && <th className="py-2.5 pr-4 font-medium">Reset Password</th>}
                  {canManageTeam && <th className="py-2.5 font-medium text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.users.map((u) => {
                  const draft = userDrafts[u.id] || {
                    role: u.role,
                    zone: u.assignedZone || '',
                    newPassword: '',
                    isActive: u.isActive,
                  };
                  const canEditThisUser =
                    canManageTeam && (u.role !== 'superadmin' || isSuperAdmin);
                  return (
                    <tr key={u.id} className="hover:bg-zinc-50/70">
                      <td className="py-3 pr-4 font-semibold text-zinc-900">
                        {u.fullName}
                        {!u.isActive && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px]">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 font-mono-num text-zinc-600">
                        <p>{u.phone}</p>
                        {u.email && <p className="text-[11px] text-zinc-400">{u.email}</p>}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <select
                            value={draft.role}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, role: e.target.value as UserRole },
                              }))
                            }
                            className="border border-zinc-200 rounded-lg px-2 py-1.5 bg-white text-xs"
                          >
                            {isSuperAdmin && <option value="superadmin">Super Admin</option>}
                            <option value="admin">Admin</option>
                            <option value="owner">Owner (Chairman)</option>
                            <option value="marketing_coordinator">Marketing Coordinator</option>
                            <option value="sales_manager">Sales Manager</option>
                            <option value="sales_rep">Field Sales Representative</option>
                            <option value="delivery">Delivery Person</option>
                            <option value="production">Factory Supervisor</option>
                          </select>
                        ) : (
                          <span className="text-zinc-700">
                            {roleLabels[u.role] || u.role}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <input
                            value={draft.zone}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, zone: e.target.value },
                              }))
                            }
                            className="border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs w-40"
                          />
                        ) : (
                          <span className="text-zinc-600">{u.assignedZone || '—'}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {canEditThisUser ? (
                          <button
                            type="button"
                            disabled={u.id === data.currentUser.id}
                            onClick={() =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, isActive: !draft.isActive },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-50 ${
                              draft.isActive
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-red-50 border-red-200 text-red-700'
                            }`}
                          >
                            {draft.isActive ? 'Active' : 'Inactive'}
                          </button>
                        ) : (
                          <span className={u.isActive ? 'text-emerald-700' : 'text-red-700'}>
                            {u.isActive ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>
                      {canManageTeam && (
                        <td className="py-3 pr-4">
                          {canEditThisUser ? (
                            <input
                              type="password"
                              value={draft.newPassword}
                              onChange={(e) =>
                                setUserDrafts((prev) => ({
                                  ...prev,
                                  [u.id]: { ...draft, newPassword: e.target.value },
                                }))
                              }
                              placeholder="Optional new password"
                              className="border border-zinc-200 rounded-lg px-2.5 py-1.5 text-xs w-40"
                            />
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      )}
                      {canManageTeam && (
                        <td className="py-3 text-right">
                          {canEditThisUser && (
                            <button
                              type="button"
                              disabled={savingUserId === u.id}
                              onClick={async () => {
                                setSavingUserId(u.id);
                                setNotice(null);
                                setTeamError(null);
                                try {
                                  await onUpdateUserRole(
                                    u.id,
                                    draft.role,
                                    draft.zone,
                                    draft.newPassword || undefined,
                                    draft.isActive
                                  );
                                  setUserDrafts((prev) => {
                                    const copy = { ...prev };
                                    delete copy[u.id];
                                    return copy;
                                  });
                                  setNotice(`Updated settings for ${u.fullName}.`);
                                } catch (err: any) {
                                  setTeamError(err?.message || 'Could not update user.');
                                } finally {
                                  setSavingUserId(null);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                            >
                              {savingUserId === u.id ? 'Saving' : 'Save'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
