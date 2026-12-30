import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Lock, PackageCheck, Truck } from 'lucide-react';
import { BootstrapPayload, UserRole } from '../types';
import { calculateSankrantiOffer, resolveOrderSankrantiEnabled } from '../utils/crmLogic';
import { formatINR, formatTimeIST } from '../utils/istDate';
import { NumInput } from './NumInput';
import { EditableOrderTarget, OrderRateApprovalModal } from './OrderRateApprovalModal';

interface InventoryAndDispatchViewProps {
  data: BootstrapPayload;
  activeRole: UserRole;
  actualRole: UserRole;
  onDispatchOrder: (
    orderId: string,
    status: 'Dispatched' | 'Cancelled',
    reason?: string
  ) => Promise<void>;
  onEditOrder: (
    orderId: string,
    payload: {
      items: Array<{
        productId: number;
        fragrance: string;
        qtyOuters: number;
        appliedRate?: number;
        schemeApplied?: string | null;
      }>;
      remarks?: string;
      rateChangeReason?: string;
      approve?: boolean;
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
  const [editingOrderTarget, setEditingOrderTarget] = useState<EditableOrderTarget | null>(null);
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
      (o) =>
        o.visitOutcome === 'Order Booked' &&
        (o.dispatchStatus === 'Pending' || o.dispatchStatus === 'Rescheduled')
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
      activeRole === 'production');
  const canEditPendingOrder =
    (activeRole === 'owner' || !isReadOnlyMonitor) &&
    ['superadmin', 'marketing_coordinator', 'sales_manager', 'owner'].includes(activeRole);

  const selectedSampleProduct = data.products.find((p) => p.id === sampleForm.productId);

  const handleDispatch = async (orderId: string, status: 'Dispatched' | 'Cancelled') => {
    let reason: string | undefined;
    if (status === 'Cancelled') {
      const input = window.prompt('Enter cancellation reason (min 3 characters):');
      if (input === null) return;
      if (input.trim().length < 3) {
        setErrorMsg('Please provide a clear reason (at least 3 characters) to cancel this order.');
        return;
      }
      reason = input.trim();
    }
    setDispatchBusyId(orderId);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onDispatchOrder(orderId, status, reason);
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
                    {order.approvalStatus === 'Pending Approval' ? (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-300 text-[11px] font-semibold inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Approval Pending by Sales Manager
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Approved
                      </span>
                    )}
                    {order.dispatchStatus === 'Rescheduled' && (
                      <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-200 text-[11px] font-semibold">
                        Rescheduled{order.rescheduledDate ? ` → ${order.rescheduledDate}` : ''}
                      </span>
                    )}
                    {(() => {
                      const sk = calculateSankrantiOffer(
                        order.accountType,
                        order.orderDate,
                        order.items,
                        resolveOrderSankrantiEnabled(
                          order.applySankrantiOffer,
                          data.sankrantiOfferEnabled !== false
                        )
                      );
                      return sk.totalFreeLatkanPcs > 0 ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300 text-[11px] font-bold">
                          +{sk.totalFreeLatkanPcs} FREE Latkan Pcs (Sankranti)
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <p className="text-xs text-zinc-500">
                    Booked by {order.repName} at {formatTimeIST(order.createdAt)}
                    {order.remarks ? ` · Remarks: ${order.remarks}` : ''}
                  </p>
                  <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-700 font-mono-num">
                    {order.items.map((it) => (
                      <span key={it.id}>
                        {it.productName} ({it.fragrance}) × {it.qtyOuters}
                      </span>
                    ))}
                  </div>
                </div>

                {(canOperateWarehouse || canEditPendingOrder) && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canEditPendingOrder && (
                      <button
                        type="button"
                        disabled={dispatchBusyId === order.id}
                        onClick={() =>
                          setEditingOrderTarget({
                            orderId: order.id,
                            orderDate: order.orderDate,
                            accountName: order.accountName,
                            accountZone: order.accountZone,
                            accountType: order.accountType,
                            repName: order.repName,
                            dispatchStatus: order.dispatchStatus,
                            approvalStatus: order.approvalStatus,
                            remarks: order.remarks || '',
                            originalTotalAmount: Number(order.originalTotalAmount ?? order.totalAmount),
                            currentTotalAmount: Number(order.totalAmount),
                            rateChangeReason: order.rateChangeReason || '',
                            items: order.items.map((it) => ({
                              productId: it.productId,
                              productName: it.productName,
                              fragrance: it.fragrance,
                              qtyOuters: it.qtyOuters,
                              appliedRate: Number(it.appliedRate),
                              schemeApplied: it.schemeApplied,
                            })),
                          })
                        }
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-xs font-semibold text-zinc-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Items / Rates
                      </button>
                    )}
                    {canOperateWarehouse && (
                      <>
                        <button
                          type="button"
                          disabled={dispatchBusyId === order.id || order.approvalStatus === 'Pending Approval'}
                          onClick={() => handleDispatch(order.id, 'Dispatched')}
                          title={
                            order.approvalStatus === 'Pending Approval'
                              ? 'Locked: Approval Pending by Sales Manager'
                              : 'Mark order Dispatched'
                          }
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                        >
                          {order.approvalStatus === 'Pending Approval' ? (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              Approval Pending
                            </>
                          ) : (
                            <>
                              <Truck className="w-3.5 h-3.5" />
                              Mark Dispatched
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={dispatchBusyId === order.id}
                          onClick={() => handleDispatch(order.id, 'Cancelled')}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-xs font-semibold text-zinc-600 cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </>
                    )}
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
                <NumInput
                  min={1}
                  value={sampleForm.qtyOuters}
                  onValueChange={(v) => setSampleForm({ ...sampleForm, qtyOuters: v })}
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

      {/* Modal: Pre-Dispatch Edit Order Rates, Items & Approval */}
      {editingOrderTarget && (
        <OrderRateApprovalModal
          order={editingOrderTarget}
          products={data.products}
          onClose={() => setEditingOrderTarget(null)}
          onSave={async ({ orderId, items, remarks, rateChangeReason, approve }) => {
            await onEditOrder(orderId, { items, remarks, rateChangeReason, approve });
            setNotice(
              approve
                ? `Updated & approved rates for ${editingOrderTarget.accountName}.`
                : `Updated pending order for ${editingOrderTarget.accountName}.`
            );
          }}
        />
      )}
    </div>
  );
};
