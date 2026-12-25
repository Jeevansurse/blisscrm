import React, { useMemo, useState } from 'react';
import { CheckCircle2, Plus, Trash2, X } from 'lucide-react';
import { Product } from '../types';
import { formatINR, getTodayIST } from '../utils/istDate';
import { isValidNumericDraft, NumInput } from './NumInput';

export interface EditableOrderLine {
  productId: number;
  productName?: string;
  fragrance: string;
  qtyOuters: number;
  appliedRate: number;
  schemeApplied?: string | null;
}

export interface EditableOrderTarget {
  orderId: string;
  orderDate: string;
  accountName: string;
  accountZone: string;
  accountType: string;
  repName: string;
  dispatchStatus: string;
  approvalStatus?: string;
  remarks: string;
  originalTotalAmount?: number;
  currentTotalAmount?: number;
  alreadyCollectedAmount?: number;
  rateChangeReason?: string | null;
  invoiceNumber?: string | null;
  items: EditableOrderLine[];
}

interface OrderRateApprovalModalProps {
  order: EditableOrderTarget;
  products: Product[];
  canOverrideDelivered?: boolean;
  onClose: () => void;
  onSave: (payload: {
    orderId: string;
    items: Array<{
      productId: number;
      fragrance: string;
      qtyOuters: number;
      appliedRate: number;
      schemeApplied?: string | null;
    }>;
    remarks: string;
    rateChangeReason: string;
    approve: boolean;
    syncInvoiceAction?: 'sync' | 'cancel_old';
    extraCollectedAmount?: number;
    extraCollectedMode?: 'Cash' | 'UPI' | 'Cheque';
    extraCollectionDate?: string;
    verifyExtraPayment?: boolean;
  }) => Promise<void>;
}

export const OrderRateApprovalModal: React.FC<OrderRateApprovalModalProps> = ({
  order,
  products,
  canOverrideDelivered = false,
  onClose,
  onSave,
}) => {
  const [items, setItems] = useState<EditableOrderLine[]>(() =>
    order.items.map((it) => ({ ...it }))
  );
  const [remarks, setRemarks] = useState<string>(order.remarks || '');
  const [rateChangeReason, setRateChangeReason] = useState<string>(order.rateChangeReason || '');
  const [extraCashDraft, setExtraCashDraft] = useState<string>('');
  const [extraMode, setExtraMode] = useState<'Cash' | 'UPI' | 'Cheque'>('Cash');
  const [extraCollectionDate, setExtraCollectionDate] = useState<string>(() => getTodayIST());
  const [verifyExtraNow, setVerifyExtraNow] = useState<boolean>(true);
  const [syncInvoiceAction, setSyncInvoiceAction] = useState<'sync' | 'cancel_old'>('sync');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isDispatchedAlready = order.dispatchStatus === 'Dispatched';
  const isDeliveredOverride = order.dispatchStatus === 'Delivered' && canOverrideDelivered;
  const alreadyCollected = Math.max(0, Number(order.alreadyCollectedAmount || 0));
  const initialTotal = useMemo(
    () =>
      order.currentTotalAmount !== undefined
        ? order.currentTotalAmount
        : order.items.reduce(
            (sum, it) => sum + Math.max(1, it.qtyOuters) * Math.max(0, it.appliedRate),
            0
          ),
    [order]
  );
  const originalBookedTotal =
    order.originalTotalAmount !== undefined ? order.originalTotalAmount : initialTotal;
  const liveTotal = items.reduce(
    (sum, it) => sum + Math.max(1, it.qtyOuters) * Math.max(0, it.appliedRate),
    0
  );
  const itemsModified = useMemo(() => {
    if (items.length !== order.items.length) return true;
    return items.some((it, idx) => {
      const orig = order.items[idx];
      return (
        it.productId !== orig.productId ||
        it.fragrance !== orig.fragrance ||
        Number(it.qtyOuters) !== Number(orig.qtyOuters) ||
        Math.abs(Number(it.appliedRate) - Number(orig.appliedRate)) > 0.009
      );
    });
  }, [items, order.items]);
  const varianceFromOriginal = liveTotal - originalBookedTotal;
  const extraCashNum = isDeliveredOverride
    ? Math.round(Math.max(0, Number(extraCashDraft) || 0) * 100) / 100
    : 0;
  const remainingCashDue = Math.max(0, Math.round((liveTotal - alreadyCollected) * 100) / 100);
  const requiresReason = itemsModified || extraCashNum > 0;

  const submitWithApproval = async (approve: boolean) => {
    if (saving || items.length === 0) return;
    if (requiresReason && rateChangeReason.trim().length < 3) {
      setErrorMsg(
        'Please enter a Reason note explaining why rates, delivered quantity, or cash was adjusted.'
      );
      return;
    }
    if (isDeliveredOverride && extraCashNum > remainingCashDue + 1) {
      setErrorMsg(
        `Extra cash (${formatINR(extraCashNum)}) exceeds remaining order balance (${formatINR(remainingCashDue)}). Increase delivered quantity first.`
      );
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSave({
        orderId: order.orderId,
        items: items.map((it) => ({
          productId: it.productId,
          fragrance: it.fragrance,
          qtyOuters: Math.max(1, it.qtyOuters),
          appliedRate: Math.max(0, Number(it.appliedRate) || 0),
          schemeApplied: it.schemeApplied,
        })),
        remarks,
        rateChangeReason: rateChangeReason.trim(),
        approve,
        ...(order.invoiceNumber && canOverrideDelivered ? { syncInvoiceAction } : {}),
        ...(isDeliveredOverride && extraCashNum > 0
          ? {
              extraCollectedAmount: extraCashNum,
              extraCollectedMode: extraMode,
              extraCollectionDate,
              verifyExtraPayment: verifyExtraNow,
            }
          : {}),
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update order rates or approve.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white rounded-2xl border border-zinc-200 p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-zinc-900">
              {isDeliveredOverride
                ? `Post-Delivery Override (Qty & Cash) — ${order.accountName}`
                : `Review Rates & Approve — ${order.accountName}`}
            </h3>
            <p className="text-xs text-zinc-500 capitalize">
              {order.orderDate} · {order.accountZone} · {order.accountType} · Rep: {order.repName} ·{' '}
              <strong>{order.dispatchStatus}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {order.remarks && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
            <strong className="font-semibold">Rep / Old-Counter Remarks:</strong> {order.remarks}
          </div>
        )}

        {isDispatchedAlready && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-[11px] text-zinc-700">
            Order is already marked <strong>Dispatched</strong> — you can still adjust item rates &amp; approve before Delivery marks Delivered / collects cash.
          </div>
        )}

        {order.invoiceNumber && canOverrideDelivered && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2 text-xs text-blue-950">
            <p className="font-semibold">
              Linked Tax Invoice Already Generated: <span className="font-mono-num">{order.invoiceNumber}</span>
            </p>
            <div className="space-y-1.5 text-[11px]">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="syncInvoiceAction"
                  checked={syncInvoiceAction === 'sync'}
                  onChange={() => setSyncInvoiceAction('sync')}
                  className="mt-0.5 accent-blue-700"
                />
                <span>
                  <strong>Update &amp; sync {order.invoiceNumber} automatically</strong> — keeps the same invoice number, updates items/totals/GST &amp; Party Udhar immediately.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="syncInvoiceAction"
                  checked={syncInvoiceAction === 'cancel_old'}
                  onChange={() => setSyncInvoiceAction('cancel_old')}
                  className="mt-0.5 accent-red-700"
                />
                <span>
                  <strong>Cancel {order.invoiceNumber}</strong> — voids the old invoice so a brand-new bill number can be issued in Billing &amp; Accounts.
                </span>
              </label>
            </div>
          </div>
        )}

        {isDeliveredOverride && (
          <div className="rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2.5 text-[11px] text-purple-950 space-y-0.5">
            <p className="font-semibold">Post-Delivery Super Override (Super Admin / Coordinator)</p>
            <p>
              Editing quantities here automatically adjusts Factory Inventory (<code>OUT_DISPATCH</code>), updates Order Total &amp; Sankranti Offer, and logs a full audit entry for Chairman.
            </p>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        <div className="space-y-2.5">
          {items.map((item, idx) => {
            const prod = products.find((p) => p.id === item.productId);
            const productOptions =
              products.length > 0
                ? products
                : [
                    {
                      id: item.productId,
                      productName: item.productName || `SKU #${item.productId}`,
                      fragrances: [item.fragrance],
                      schemeLabel: item.schemeApplied || 'Standard',
                    },
                  ];
            const fragList = prod?.fragrances?.length
              ? prod.fragrances
              : [item.fragrance || 'Standard'];
            const lineTotal = Math.max(1, item.qtyOuters) * Math.max(0, item.appliedRate);

            return (
              <div
                key={`${item.productId}-${idx}`}
                className="grid grid-cols-12 gap-2 items-end bg-zinc-50 border border-zinc-200 rounded-xl p-2.5 text-xs"
              >
                <div className="col-span-12 sm:col-span-4">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">SKU</label>
                  <select
                    disabled={isDispatchedAlready}
                    value={item.productId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const nextProd = products.find((p) => p.id === pid);
                      setItems((prev) =>
                        prev.map((it, i) =>
                          i === idx
                            ? {
                                ...it,
                                productId: pid,
                                productName: nextProd?.productName || it.productName,
                                fragrance: nextProd?.fragrances?.[0] || 'Standard',
                                schemeApplied: nextProd?.schemeLabel || 'Standard',
                              }
                            : it
                        )
                      );
                    }}
                    className="w-full min-h-[36px] border border-zinc-200 rounded-lg px-2 bg-white disabled:opacity-60"
                  >
                    {productOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.productName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-5 sm:col-span-3">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Fragrance</label>
                  <select
                    disabled={isDispatchedAlready}
                    value={item.fragrance}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, fragrance: e.target.value } : it
                        )
                      )
                    }
                    className="w-full min-h-[36px] border border-zinc-200 rounded-lg px-2 bg-white disabled:opacity-60"
                  >
                    {fragList.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-3 sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Outers</label>
                  <NumInput
                    min={1}
                    disabled={isDispatchedAlready}
                    value={item.qtyOuters}
                    onValueChange={(v) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, qtyOuters: v } : it))
                      )
                    }
                    className="w-full min-h-[36px] border border-zinc-200 rounded-lg px-2 text-center font-mono-num bg-white disabled:opacity-60"
                  />
                </div>

                <div className="col-span-3 sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Rate (₹)</label>
                  <NumInput
                    decimal
                    min={0}
                    value={item.appliedRate}
                    onValueChange={(v) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, appliedRate: v } : it))
                      )
                    }
                    className="w-full min-h-[36px] border border-zinc-200 rounded-lg px-2 text-right font-mono-num bg-white font-semibold"
                  />
                </div>

                <div className="col-span-1 flex items-center justify-end pb-1">
                  <button
                    type="button"
                    disabled={isDispatchedAlready || items.length <= 1}
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-zinc-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="col-span-12 flex justify-between text-[11px] text-zinc-500 pt-0.5">
                  <span>{item.schemeApplied || 'Standard'}</span>
                  <span className="font-mono-num font-semibold text-zinc-900">
                    Line Total: {formatINR(lineTotal)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {!isDispatchedAlready && products[0] && (
          <button
            type="button"
            onClick={() =>
              setItems((prev) => [
                ...prev,
                {
                  productId: products[0].id,
                  productName: products[0].productName,
                  fragrance: products[0].fragrances?.[0] || 'Standard',
                  qtyOuters: 1,
                  appliedRate: Number(products[0].mrp || 0),
                  schemeApplied: products[0].schemeLabel || 'Standard',
                },
              ])
            }
            className="text-xs font-semibold text-amber-800 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add SKU Item
          </button>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-600 mb-1">
              {isDeliveredOverride ? 'Reason for Override' : 'Reason for Rate Change'}{' '}
              {requiresReason ? <span className="text-red-600 font-bold">* Required</span> : '(Optional)'}
            </label>
            <input
              value={rateChangeReason}
              onChange={(e) => setRateChangeReason(e.target.value)}
              placeholder={
                isDeliveredOverride
                  ? 'e.g. Shop took 3 outers instead of 1 at door, extra cash handed to Chairman'
                  : 'e.g. Old regular counter fixed rate ₹165'
              }
              className={`w-full min-h-[40px] border rounded-xl px-3 text-xs ${
                requiresReason && rateChangeReason.trim().length < 3
                  ? 'border-red-300 bg-red-50/40'
                  : 'border-zinc-200 bg-white'
              }`}
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-600 mb-1">
              Shop / Dispatch Remarks
            </label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Delivery or outlet notes..."
              className="w-full min-h-[40px] border border-zinc-200 rounded-xl px-3 text-xs"
            />
          </div>
        </div>

        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 grid grid-cols-3 gap-2 text-xs items-center">
          <div>
            <span className="block text-[10px] text-amber-900/70">Booked (Before)</span>
            <span className="font-mono-num font-semibold text-zinc-800">
              {formatINR(originalBookedTotal)}
            </span>
          </div>
          <div className="text-center">
            <span className="block text-[10px] text-amber-900/70">Difference</span>
            <span
              className={`font-mono-num font-bold ${
                varianceFromOriginal < 0
                  ? 'text-red-700'
                  : varianceFromOriginal > 0
                  ? 'text-emerald-700'
                  : 'text-zinc-600'
              }`}
            >
              {varianceFromOriginal === 0
                ? '₹0 (No change)'
                : `${varianceFromOriginal > 0 ? '+' : '-'}${formatINR(Math.abs(varianceFromOriginal))}`}
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[10px] text-amber-900/70">Final (After)</span>
            <span className="font-mono-num text-base font-bold text-amber-950">
              {formatINR(liveTotal)}
            </span>
          </div>
        </div>

        {order.invoiceNumber && canOverrideDelivered && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2 text-xs text-blue-950">
            <p className="font-semibold">
              Linked Tax Invoice Already Generated: <span className="font-mono-num">{order.invoiceNumber}</span>
            </p>
            <div className="space-y-1.5 text-[11px]">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="syncInvoiceAction"
                  checked={syncInvoiceAction === 'sync'}
                  onChange={() => setSyncInvoiceAction('sync')}
                  className="mt-0.5 accent-blue-700"
                />
                <span>
                  <strong>Update &amp; sync {order.invoiceNumber} automatically</strong> — keeps the same invoice number, updates items/totals/GST &amp; Party Udhar immediately.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="syncInvoiceAction"
                  checked={syncInvoiceAction === 'cancel_old'}
                  onChange={() => setSyncInvoiceAction('cancel_old')}
                  className="mt-0.5 accent-red-700"
                />
                <span>
                  <strong>Cancel {order.invoiceNumber}</strong> — voids the old invoice so a brand-new bill number can be issued in Billing &amp; Accounts.
                </span>
              </label>
            </div>
          </div>
        )}

        {isDeliveredOverride && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-emerald-950">
                  Extra Cash / Payment Adjustment (Tally Fix)
                </p>
                <p className="text-[11px] text-emerald-800 font-mono-num">
                  Already Logged: <strong>{formatINR(alreadyCollected)}</strong> · Balance on Updated Order:{' '}
                  <strong>{formatINR(remainingCashDue)}</strong>
                </p>
              </div>
              {remainingCashDue > 0 && (
                <button
                  type="button"
                  onClick={() => setExtraCashDraft(String(remainingCashDue))}
                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Fill Remaining ({formatINR(remainingCashDue)})
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-700 mb-1">
                  Extra Cash / Payment Received (₹)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={extraCashDraft}
                  onChange={(e) => {
                    if (isValidNumericDraft(e.target.value, true)) {
                      setExtraCashDraft(e.target.value);
                    }
                  }}
                  placeholder="0 (leave blank if no extra)"
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-3 bg-white font-mono-num text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-700 mb-1">Mode</label>
                <select
                  value={extraMode}
                  onChange={(e) => setExtraMode(e.target.value as 'Cash' | 'UPI' | 'Cheque')}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-white text-xs"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-700 mb-1">
                  Cashbox / Receipt Date
                </label>
                <input
                  type="date"
                  value={extraCollectionDate}
                  max={getTodayIST()}
                  onChange={(e) => setExtraCollectionDate(e.target.value || getTodayIST())}
                  className="w-full min-h-[38px] border border-zinc-200 rounded-lg px-2.5 bg-white font-mono-num text-xs"
                />
              </div>
            </div>
            {extraCashNum > 0 && (
              <label className="flex items-center gap-2 text-[11px] text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifyExtraNow}
                  onChange={(e) => setVerifyExtraNow(e.target.checked)}
                  className="h-4 w-4 accent-emerald-700"
                />
                <span>
                  Mark <strong>Verified</strong> immediately in Cash Tally (already handed over to Chairman)
                </span>
              </label>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 min-h-[40px] rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 cursor-pointer"
          >
            Cancel
          </button>
          {!isDeliveredOverride && (
            <button
              type="button"
              disabled={saving}
              onClick={() => submitWithApproval(false)}
              className="px-4 min-h-[40px] rounded-xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              Save Rates Only
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => submitWithApproval(true)}
            className="px-4 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'Saving...'
              : isDeliveredOverride
              ? 'Save Post-Delivery Override'
              : 'Save & Approve for Delivery'}
          </button>
        </div>
      </div>
    </div>
  );
};
