import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, PackageCheck, Plus, Trash2, Truck, X } from 'lucide-react';
import { BootstrapPayload, OrderRecord, UserRole } from '../types';
import { formatINR, formatTimeIST } from '../utils/istDate';

interface InventoryAndDispatchViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onDispatchOrder: (orderId: string, status: 'Dispatched' | 'Cancelled') => Promise<void>;
  onEditOrder: (
    orderId: string,
    payload: {
      items: Array<{
        productId: number;
        fragrance: string;
        qtyOuters: number;
        schemeApplied?: string | null;
      }>;
      remarks?: string;
    }
  ) => Promise<void>;
  onLogMovement: (payload: any) => Promise<void>;
}

export const InventoryAndDispatchView: React.FC<InventoryAndDispatchViewProps> = ({
  data,
  activeRole,
  actualRole,
  onDispatchOrder,
  onEditOrder,
  onLogMovement,
}) => {
  const [dispatchBusyId, setDispatchBusyId] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<{
    order: OrderRecord;
    items: Array<{ productId: number; fragrance: string; qtyOuters: number; schemeApplied?: string | null }>;
    remarks: string;
  } | null>(null);
  const [savingOrderEdit, setSavingOrderEdit] = useState(false);
  const [sampleForm, setSampleForm] = useState({
    productId: data.products[0]?.id || 1,
    fragrance: data.products[0]?.fragrances?.[0] || 'Lavender',
    qtyOuters: 1,
    referenceNote: '8:00 AM Briefing — Promotional sample kit issued',
  });
  const [savingSample, setSavingSample] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pendingOrders = useMemo(() => {
    if (data.pendingDispatchOrders && data.pendingDispatchOrders.length > 0) {
      return data.pendingDispatchOrders;
    }
    return data.orders.filter(
      (o) => o.visitOutcome === 'Order Booked' && o.dispatchStatus === 'Pending'
    );
  }, [data.pendingDispatchOrders, data.orders]);

  const lowStockCount = data.stockSummary.filter((s) => s.isLowStock).length;
  const totalAvailableOuters = data.stockSummary.reduce(
    (sum, s) => sum + Math.max(0, s.availableStock),
    0
  );
  const totalReservedOuters = data.stockSummary.reduce((sum, s) => sum + s.reserved, 0);

  const isReadOnlyMonitor =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    actualRole === 'owner' ||
    actualRole === 'admin';
  const canOperateWarehouse =
    !isReadOnlyMonitor &&
    (activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator' ||
      activeRole === 'sales_manager' ||
      activeRole === 'production');
  const canEditPendingOrder =
    !isReadOnlyMonitor &&
    (activeRole === 'superadmin' ||
      activeRole === 'marketing_coordinator' ||
      activeRole === 'sales_manager');

  const selectedSampleProduct = data.products.find((p) => p.id === sampleForm.productId);

  const handleDispatch = async (orderId: string, status: 'Dispatched' | 'Cancelled') => {
    setDispatchBusyId(orderId);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onDispatchOrder(orderId, status);
      setNotice(
        status === 'Dispatched'
          ? 'Order marked Dispatched — reserved stock permanently deducted as OUT_DISPATCH.'
          : 'Order cancelled — reserved stock returned to available warehouse balance.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update dispatch status.');
    } finally {
      setDispatchBusyId(null);
    }
  };

  const handleSampleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSample) return;
    setSavingSample(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onLogMovement({
        productId: sampleForm.productId,
        fragrance: sampleForm.fragrance,
        movementType: 'SAMPLE_ISSUED',
        qtyOuters: Number(sampleForm.qtyOuters) || 1,
        referenceNote: sampleForm.referenceNote,
      });
      setNotice('Promotional sample / scheme issue recorded in inventory ledger.');
      setSampleForm((prev) => ({ ...prev, qtyOuters: 1 }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not record sample issue.');
    } finally {
      setSavingSample(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top 3 Stock Summary Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Available Finished Goods</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-zinc-900">
            {totalAvailableOuters} <span className="text-sm font-normal text-zinc-500">outers</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">Across {data.products.length} active SKUs</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Reserved for Field Orders</p>
          <p className="mt-2 font-mono-num text-2xl font-bold text-amber-800">
            {totalReservedOuters} <span className="text-sm font-normal text-zinc-500">outers</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">{pendingOrders.length} pending dispatch orders</p>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-zinc-500">Low-Stock Reorder Alerts</p>
          <p
            className={`mt-2 font-mono-num text-2xl font-bold ${
              lowStockCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount} <span className="text-sm font-normal text-zinc-500">SKUs</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {lowStockCount > 0 ? 'Below minimum outer threshold' : 'All SKUs above reorder threshold'}
          </p>
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {/* Pending Dispatch Queue */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              Warehouse Dispatch Queue ({pendingOrders.length} Pending)
            </h3>
            <p className="text-xs text-zinc-500">
              Dispatching releases RESERVED_ORDER and permanently deducts OUT_DISPATCH from stock.
            </p>
          </div>
        </div>

        {pendingOrders.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 rounded-xl">
            No pending field orders awaiting dispatch across all dates.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {pendingOrders.map((order) => (
              <div
                key={order.id}
                className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-zinc-900">{order.accountName}</span>
                    <span className="text-zinc-400">·</span>
                    <span className="text-xs text-zinc-600 capitalize">
                      {order.accountZone} ({order.accountType})
                    </span>
                    <span className="text-zinc-400">·</span>
                    <span className="font-mono-num font-bold text-zinc-900">
                      {formatINR(order.totalAmount)}
                    </span>
                    {order.orderDate !== data.dateIST && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-mono-num font-semibold">
                        Booked {order.orderDate}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">
                    Booked by {order.repName} at {formatTimeIST(order.createdAt)}
                  </p>
                  <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-700 font-mono-num">
                    {order.items.map((it) => (
                      <span key={it.id}>
                        {it.productName} ({it.fragrance}) × {it.qtyOuters}
                      </span>
                    ))}
                  </div>
                </div>

                {canOperateWarehouse && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canEditPendingOrder && (
                      <button
                        type="button"
                        disabled={dispatchBusyId === order.id}
                        onClick={() =>
                          setEditingOrder({
                            order,
                            items: order.items.map((it) => ({
                              productId: it.productId,
                              fragrance: it.fragrance,
                              qtyOuters: it.qtyOuters,
                              schemeApplied: it.schemeApplied,
                            })),
                            remarks: order.remarks || '',
                          })
                        }
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-xs font-semibold text-zinc-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Items
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={dispatchBusyId === order.id}
                      onClick={() => handleDispatch(order.id, 'Dispatched')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Mark Dispatched
                    </button>
                    <button
                      type="button"
                      disabled={dispatchBusyId === order.id}
                      onClick={() => handleDispatch(order.id, 'Cancelled')}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-xs font-semibold text-zinc-600 cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Finished Goods Stock Matrix */}
      <section className="bg-white border border-zinc-200 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold text-zinc-900">
            Finished Goods Inventory Matrix
          </h3>
          <p className="text-xs text-zinc-500">
            Real-time outer balance calculated from IN_PRODUCTION, RESERVED_ORDER, OUT_DISPATCH &amp; SAMPLE_ISSUED
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-500">
                <th className="py-2.5 pr-4 font-medium">SKU / Category</th>
                <th className="py-2.5 pr-4 font-medium text-right">In Production</th>
                <th className="py-2.5 pr-4 font-medium text-right">Reserved</th>
                <th className="py-2.5 pr-4 font-medium text-right">Dispatched</th>
                <th className="py-2.5 pr-4 font-medium text-right">Samples</th>
                <th className="py-2.5 pr-4 font-medium text-right">Available</th>
                <th className="py-2.5 font-medium">Reorder Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {data.stockSummary.map((row) => (
                <tr key={row.productId} className="hover:bg-zinc-50/70">
                  <td className="py-3 pr-4">
                    <p className="font-semibold text-zinc-900">{row.productName}</p>
                    <p className="text-zinc-500">
                      {row.category} · {row.weightLabel}
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-num text-zinc-700">
                    {row.inProduction}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-num text-amber-800 font-medium">
                    {row.reserved}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-num text-zinc-700">
                    {row.dispatched}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-num text-zinc-600">
                    {row.sampleIssued}
                  </td>
                  <td className="py-3 pr-4 text-right font-mono-num font-bold text-zinc-900">
                    {row.availableStock}
                  </td>
                  <td className="py-3 whitespace-nowrap">
                    {row.isLowStock ? (
                      <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Low Stock (Min {row.minStockOuters})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Healthy (Min {row.minStockOuters})
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 8:00 AM Briefing Sample Issue & Ledger Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {canOperateWarehouse && (
          <form
            onSubmit={handleSampleSubmit}
            className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-5 space-y-4"
          >
            <div>
              <h3 className="font-display text-base font-semibold text-zinc-900">
                Issue 8:00 AM Briefing Samples
              </h3>
              <p className="text-xs text-zinc-500">
                Track promotional samples &amp; free scheme pieces handed to field reps
              </p>
            </div>
            <div className="space-y-3">
              <select
                value={sampleForm.productId}
                onChange={(e) => {
                  const pid = Number(e.target.value);
                  const prod = data.products.find((p) => p.id === pid);
                  setSampleForm({
                    ...sampleForm,
                    productId: pid,
                    fragrance: prod?.fragrances?.[0] || 'Standard',
                  });
                }}
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
              >
                {data.products
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.productName} ({p.weightLabel})
                    </option>
                  ))}
              </select>

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={sampleForm.fragrance}
                  onChange={(e) => setSampleForm({ ...sampleForm, fragrance: e.target.value })}
                  className="col-span-2 min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm bg-white"
                >
                  {(selectedSampleProduct?.fragrances || ['Standard']).map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={sampleForm.qtyOuters}
                  onChange={(e) =>
                    setSampleForm({ ...sampleForm, qtyOuters: Math.max(1, Number(e.target.value)) })
                  }
                  className="min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm font-mono-num"
                  placeholder="Outers"
                />
              </div>

              <input
                value={sampleForm.referenceNote}
                onChange={(e) => setSampleForm({ ...sampleForm, referenceNote: e.target.value })}
                placeholder="Issued to rep / purpose"
                className="w-full min-h-[42px] border border-zinc-200 rounded-xl px-3 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingSample}
              className="w-full min-h-[44px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <PackageCheck className="w-4 h-4" />
              {savingSample ? 'Logging...' : 'Log SAMPLE_ISSUED Entry'}
            </button>
          </form>
        )}

        <div
          className={`${
            canOperateWarehouse ? 'lg:col-span-7' : 'lg:col-span-12'
          } bg-white border border-zinc-200 rounded-2xl p-5 space-y-3`}
        >
          <h3 className="font-display text-base font-semibold text-zinc-900">
            Recent Inventory Ledger Movements
          </h3>
          <div className="divide-y divide-zinc-100 max-h-[360px] overflow-y-auto pr-1">
            {data.inventoryLedger.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-zinc-900 truncate">
                    {entry.productName} · {entry.fragrance}
                  </p>
                  <p className="text-zinc-500 truncate">
                    {entry.movementType.replace('_', ' ')} · {entry.referenceNote || 'System ledger'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`font-mono-num font-bold ${
                      entry.movementType === 'IN_PRODUCTION'
                        ? 'text-emerald-700'
                        : entry.movementType === 'RESERVED_ORDER'
                        ? 'text-amber-800'
                        : 'text-zinc-900'
                    }`}
                  >
                    {entry.movementType === 'IN_PRODUCTION' ? '+' : ''}
                    {entry.qtyOuters} outers
                  </span>
                  <p className="font-mono-num text-[11px] text-zinc-400">
                    {formatTimeIST(entry.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Modal: Pre-Dispatch Edit Order Quantities */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (editingOrder.items.length === 0 || savingOrderEdit) return;
              setSavingOrderEdit(true);
              setNotice(null);
              setErrorMsg(null);
              try {
                await onEditOrder(editingOrder.order.id, {
                  items: editingOrder.items,
                  remarks: editingOrder.remarks,
                });
                setNotice(
                  `Updated pending order for ${editingOrder.order.accountName} & adjusted RESERVED_ORDER stock.`
                );
                setEditingOrder(null);
              } catch (err: any) {
                setErrorMsg(err?.message || 'Could not update pending order.');
              } finally {
                setSavingOrderEdit(false);
              }
            }}
            className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-zinc-900">
                  Edit Pending Order Before Dispatch
                </h3>
                <p className="text-xs text-zinc-500">
                  {editingOrder.order.accountName} · Tier: {editingOrder.order.accountType} (server recalculates tier rates &amp; stock reservation)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {editingOrder.items.map((item, idx) => {
                const prod = data.products.find((p) => p.id === item.productId);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80"
                  >
                    <select
                      value={item.productId}
                      onChange={(e) => {
                        const pid = Number(e.target.value);
                        const nextProd = data.products.find((p) => p.id === pid);
                        setEditingOrder((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        productId: pid,
                                        fragrance: nextProd?.fragrances?.[0] || 'Standard',
                                        schemeApplied: nextProd?.schemeLabel || 'Standard',
                                      }
                                    : it
                                ),
                              }
                            : prev
                        );
                      }}
                      className="col-span-5 min-h-[36px] border border-zinc-200 rounded-lg px-2 bg-white"
                    >
                      {data.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.productName}
                        </option>
                      ))}
                    </select>
                    <select
                      value={item.fragrance}
                      onChange={(e) =>
                        setEditingOrder((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx ? { ...it, fragrance: e.target.value } : it
                                ),
                              }
                            : prev
                        )
                      }
                      className="col-span-4 min-h-[36px] border border-zinc-200 rounded-lg px-2 bg-white"
                    >
                      {(prod?.fragrances?.length ? prod.fragrances : [item.fragrance]).map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      required
                      value={item.qtyOuters}
                      onChange={(e) =>
                        setEditingOrder((prev) =>
                          prev
                            ? {
                                ...prev,
                                items: prev.items.map((it, i) =>
                                  i === idx
                                    ? { ...it, qtyOuters: Math.max(1, Number(e.target.value)) }
                                    : it
                                ),
                              }
                            : prev
                        )
                      }
                      className="col-span-2 min-h-[36px] border border-zinc-200 rounded-lg px-2 text-center font-mono-num bg-white"
                    />
                    <button
                      type="button"
                      disabled={editingOrder.items.length <= 1}
                      onClick={() =>
                        setEditingOrder((prev) =>
                          prev
                            ? { ...prev, items: prev.items.filter((_, i) => i !== idx) }
                            : prev
                        )
                      }
                      className="col-span-1 p-1.5 text-zinc-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}

              {data.products[0] && (
                <button
                  type="button"
                  onClick={() =>
                    setEditingOrder((prev) =>
                      prev
                        ? {
                            ...prev,
                            items: [
                              ...prev.items,
                              {
                                productId: data.products[0].id,
                                fragrance: data.products[0].fragrances?.[0] || 'Standard',
                                qtyOuters: 1,
                                schemeApplied: data.products[0].schemeLabel || 'Standard',
                              },
                            ],
                          }
                        : prev
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Another SKU
                </button>
              )}

              <div>
                <label className="block text-zinc-500 mb-1">Remarks</label>
                <input
                  value={editingOrder.remarks}
                  onChange={(e) =>
                    setEditingOrder((prev) => (prev ? { ...prev, remarks: e.target.value } : prev))
                  }
                  placeholder="Dispatch notes / adjusted qty reason"
                  className="w-full min-h-[38px] border border-zinc-200 rounded-xl px-3 bg-white"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingOrderEdit || editingOrder.items.length === 0}
                className="flex-1 min-h-[40px] rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {savingOrderEdit ? 'Saving Order...' : 'Save Order Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
