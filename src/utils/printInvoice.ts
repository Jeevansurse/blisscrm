import companyLogoUrl from '../assets/company-logo.png';
import upiQrUrl from '../assets/upi-qr.jpg';
import { BillingSettings, DocType, InvoiceRecord } from '../types';
import { amountInWordsINR, formatINR } from './istDate';

const DOC_BADGE_LABELS: Record<DocType, string> = {
  TAX_INVOICE: 'TAX INVOICE (GST)',
  ESTIMATE: 'ESTIMATE / QUOTE',
  CHALLAN: 'DELIVERY CHALLAN',
  CREDIT_NOTE: 'GST CREDIT NOTE',
};

function formatTaxBreakdownINR(amount: number | string): string {
  const num = Number(amount || 0);
  if (Math.abs(num - Math.round(num)) < 0.005) {
    return formatINR(num);
  }
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escapeHtml(val: string | number | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function fetchImageAsDataUrl(path: string): Promise<string | null> {
  try {
    const res = await fetch(path, { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function buildInvoicePrintHtml(
  inv: InvoiceRecord,
  settings?: BillingSettings | null,
  assets?: { logoUrl?: string | null; qrUrl?: string | null }
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const resolveUrl = (u: string) =>
    u.startsWith('data:') || u.startsWith('http') ? u : `${origin}${u.startsWith('/') ? '' : '/'}${u}`;
  const logoSrc = assets?.logoUrl || resolveUrl(companyLogoUrl);
  const qrSrc = assets?.qrUrl || resolveUrl(upiQrUrl);

  const badgeText =
    inv.docType === 'TAX_INVOICE'
      ? 'TAX INVOICE'
      : DOC_BADGE_LABELS[inv.docType];

  const badgeBg = inv.taxMode === 'NONE' ? '#18181b' : inv.docType === 'CREDIT_NOTE' ? '#991b1b' : '#92400e';
  const showGstCol = inv.taxMode !== 'NONE';
  const isInclusiveGst = inv.taxMode === 'CGST_SGST_INCLUSIVE' || inv.taxMode === 'IGST_INCLUSIVE';
  const segmentLabel =
    inv.segment ||
    (inv.partyTier === 'wholesaler' || inv.partyTier === 'distributor' ? 'B2B' : 'B2C');
  const totalOuters = inv.items.reduce((sum, it) => sum + Number(it.qty || 0), 0);

  const taxRegimeText =
    inv.taxMode === 'NONE'
      ? 'Exclusive of GST (Non-GST)'
      : inv.taxMode === 'IGST'
      ? 'IGST (5% Extra)'
      : inv.taxMode === 'IGST_INCLUSIVE'
      ? '5% IGST Included (Inter-State)'
      : inv.taxMode === 'CGST_SGST_INCLUSIVE'
      ? '5% GST Included (CGST 2.5% + SGST 2.5%)'
      : 'CGST + SGST (2.5% + 2.5% Extra)';

  const isCompactList = inv.items.length > 5;

  const itemsHtml = inv.items
    .map(
      (it, idx) => `
      <tr>
        <td class="num center">${idx + 1}</td>
        <td>
          <span class="item-name">${escapeHtml(it.itemName)}</span>
          <span class="item-sub"> &middot; ${escapeHtml(it.fragrance)}${
        it.schemeApplied ? ` (${escapeHtml(it.schemeApplied)})` : ''
      }</span>
        </td>
        <td class="num">${escapeHtml(it.hsnCode || '33074100')}</td>
        <td class="num right">${escapeHtml(it.qty)} ${escapeHtml(it.unitLabel || 'Outer')}</td>
        <td class="num right">${escapeHtml(formatINR(it.rate))}</td>
        ${showGstCol ? `<td class="num right">${escapeHtml(it.gstPct)}%</td>` : ''}
        <td class="num right bold">${escapeHtml(formatINR(it.lineTotal))}</td>
      </tr>`
    )
    .join('');

  const renderCopy = (copyTitle: 'CUSTOMER COPY' | 'OFFICE COPY') => `
  <section class="copy-block">
    <div class="header">
      <div class="brand-wrap">
        <img class="logo" src="${escapeHtml(logoSrc)}" alt="A I Enterprises" />
        <div>
          <h1 class="company-name">${escapeHtml(settings?.companyName || 'A I Enterprises')}</h1>
          <div class="brand-sub">Bliss Premium Agarbatti</div>
          <p class="meta-line">${escapeHtml(
            settings?.address || 'Chhatrapati Sambhajinagar, Maharashtra (GST State Code: 27)'
          )}</p>
          <p class="meta-line">Web: aiienterprises.in &middot; Email: sales@blisspremiumagarbatti.com${
            settings?.phone ? ` &middot; Ph: ${escapeHtml(settings.phone)}` : ''
          }</p>
          <p class="meta-line bold" style="color:#27272a">HSN: ${escapeHtml(
            settings?.defaultHsn || '33074100'
          )}${settings?.gstin ? ` &middot; GSTIN: ${escapeHtml(settings.gstin)}` : ''}</p>
        </div>
      </div>
      <div class="doc-box">
        <div class="badge-row">
          <span class="copy-pill">${copyTitle}</span>
          <span class="badge">${escapeHtml(badgeText)}</span>
        </div>
        <div class="doc-no num">${escapeHtml(inv.docNumber)}</div>
        <div class="meta-line num"><strong>Ref:</strong> ${escapeHtml(inv.orderRef || 'DIRECT')}</div>
        <div class="meta-line num">Date: ${escapeHtml(inv.docDate)}${
    inv.dueDate ? ` &middot; Due: ${escapeHtml(inv.dueDate)}` : ''
  }</div>
      </div>
    </div>

    <div class="bill-grid">
      <div class="bill-left">
        <span class="box-label">Bill To / Consignee (${escapeHtml(segmentLabel)}):</span>
        <span class="party-title">${escapeHtml(inv.partyName)}</span>
        <p class="meta-line">${
          inv.partyAddress ? `${escapeHtml(inv.partyAddress)} &middot; ` : ''
        }Zone: ${escapeHtml(inv.partyZone)} &middot; Ph: ${escapeHtml(inv.partyPhone)}${
    inv.partyGstin ? ` &middot; <strong>GSTIN: ${escapeHtml(inv.partyGstin)}</strong>` : ''
  }</p>
      </div>
      <div class="bill-right">
        <p class="meta-line" style="color:#18181b"><strong>Booked By:</strong> ${escapeHtml(
          inv.bookedByName || 'Office / Direct'
        )}</p>
        <p class="meta-line"><strong>Supply State:</strong> Code ${escapeHtml(
          inv.buyerStateCode || '27'
        )} &middot; ${escapeHtml(taxRegimeText)}</p>
        ${inv.reason ? `<p class="meta-line" style="color:#991b1b"><strong>Reason:</strong> ${escapeHtml(inv.reason)}</p>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="center" style="width:26px">#</th>
          <th>Product Description</th>
          <th style="width:62px">HSN</th>
          <th class="right" style="width:68px">Qty</th>
          <th class="right" style="width:60px">Rate</th>
          ${showGstCol ? `<th class="right" style="width:42px">GST%</th>` : ''}
          <th class="right" style="width:72px">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="summary-bar">
      <div>
        <span class="box-label">Total Outers:</span>
        <span class="num bold" style="font-size:11px;margin-left:4px">${escapeHtml(totalOuters)} Outers</span>
      </div>
      <div class="right">
        <span class="box-label">In Words:</span>
        <span class="bold" style="font-size:10px;margin-left:4px">${escapeHtml(
          amountInWordsINR(inv.grandTotal)
        )}</span>
      </div>
    </div>

    <div class="footer-row">
      <div class="qr-area">
        <div class="qr-card">
          <img class="qr-img" src="${escapeHtml(qrSrc)}" alt="A I Enterprises UPI QR" />
          <span class="qr-cap">Scan &amp; Pay</span>
        </div>
        <div>
          ${
            settings?.bankName
              ? `<p class="meta-line"><strong>Bank:</strong> ${escapeHtml(settings.bankName)} &middot; A/C: ${escapeHtml(
                  settings.accountNumber
                )} &middot; IFSC: ${escapeHtml(settings.ifscCode)}</p>`
              : ''
          }
          ${
            settings?.upiId
              ? `<p class="meta-line"><strong>UPI ID:</strong> ${escapeHtml(settings.upiId)}</p>`
              : ''
          }
          ${inv.notes ? `<p class="meta-line"><strong>Notes:</strong> ${escapeHtml(inv.notes)}</p>` : ''}
          <p class="meta-line" style="font-size:8.5px;color:#71717a;margin-top:2px">
            Terms: Goods once sold will not be taken back. Subject to Chhatrapati Sambhajinagar jurisdiction.
          </p>
        </div>
      </div>

      <div class="totals num">
        ${
          isInclusiveGst
            ? `<div class="tot-line"><span style="color:#71717a">Taxable Value:</span><span>${escapeHtml(
                formatTaxBreakdownINR(inv.taxableAmount)
              )}</span></div>`
            : `<div class="tot-line"><span style="color:#71717a">Subtotal:</span><span>${escapeHtml(
                formatINR(inv.subtotal)
              )}</span></div>`
        }
        ${
          inv.discountAmount > 0
            ? `<div class="tot-line" style="color:#15803d"><span>Discount:</span><span>-${escapeHtml(
                formatINR(inv.discountAmount)
              )}</span></div>`
            : ''
        }
        ${
          inv.freightCharge > 0
            ? `<div class="tot-line"><span style="color:#71717a">Freight:</span><span>${escapeHtml(
                formatINR(inv.freightCharge)
              )}</span></div>`
            : ''
        }
        ${
          showGstCol && inv.cgstAmount > 0
            ? `<div class="tot-line"><span style="color:#71717a">CGST (2.5%):</span><span>${escapeHtml(
                formatTaxBreakdownINR(inv.cgstAmount)
              )}</span></div>`
            : ''
        }
        ${
          showGstCol && inv.sgstAmount > 0
            ? `<div class="tot-line"><span style="color:#71717a">SGST (2.5%):</span><span>${escapeHtml(
                formatTaxBreakdownINR(inv.sgstAmount)
              )}</span></div>`
            : ''
        }
        ${
          showGstCol && inv.igstAmount > 0
            ? `<div class="tot-line"><span style="color:#71717a">IGST:</span><span>${escapeHtml(
                formatTaxBreakdownINR(inv.igstAmount)
              )}</span></div>`
            : ''
        }
        ${
          inv.roundOff !== 0
            ? `<div class="tot-line"><span style="color:#71717a">Round Off:</span><span>${escapeHtml(
                inv.roundOff
              )}</span></div>`
            : ''
        }
        <div class="tot-grand"><span>Grand Total:</span><span>${escapeHtml(
          formatINR(inv.grandTotal)
        )}</span></div>
      </div>
    </div>

    <div class="sign-row">
      <div class="sign-box">
        <div class="bold" style="color:#27272a;font-size:9.5px">Receiver's Signature</div>
        <div style="font-size:8.5px;color:#71717a">Shop Stamp / Sign with Date</div>
      </div>
      <div class="sign-box right">
        <div class="bold" style="color:#18181b;font-size:9.5px">For A I Enterprises</div>
        <div style="font-size:8.5px;color:#71717a">Authorised Signatory</div>
      </div>
    </div>
  </section>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(inv.docNumber)} - ${escapeHtml(inv.partyName)}</title>
  <style>
    @page { size: A4 portrait; margin: 6mm 8mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #18181b;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
      font-size: ${isCompactList ? '9px' : '10px'};
      line-height: 1.28;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 760px;
      margin: 0 auto;
    }
    .copy-block {
      break-inside: avoid;
      page-break-inside: avoid;
      padding: 4px 0;
    }
    .tear-divider {
      margin: 8px 0;
      border-top: 1.5px dashed #52525b;
      text-align: center;
      height: 8px;
      position: relative;
    }
    .tear-divider span {
      position: relative;
      top: -8px;
      background: #ffffff;
      padding: 0 10px;
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      color: #52525b;
    }
    .num {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .right { text-align: right; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      border-bottom: 1.5px solid #27272a;
      padding-bottom: 6px;
      margin-bottom: 6px;
    }
    .brand-wrap {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .logo {
      width: 40px;
      height: 40px;
      object-fit: contain;
      border: 1px solid #e4e4e7;
      border-radius: 7px;
      padding: 2px;
      background: #ffffff;
      flex-shrink: 0;
    }
    .company-name {
      margin: 0;
      font-size: 13.5px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #18181b;
    }
    .brand-sub {
      margin: 0 0 1px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #92400e;
    }
    .meta-line {
      margin: 0;
      font-size: 9.2px;
      color: #52525b;
      line-height: 1.3;
    }
    .doc-box {
      text-align: right;
      flex-shrink: 0;
    }
    .badge-row {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .copy-pill {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #27272a;
      background: #f4f4f5;
      color: #18181b;
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.05em;
    }
    .badge {
      display: inline-block;
      padding: 2.5px 7px;
      border-radius: 4px;
      background: ${badgeBg};
      color: #ffffff;
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    .doc-no {
      margin: 2px 0 1px;
      font-size: 12.5px;
      font-weight: 800;
      color: #18181b;
    }
    .bill-grid {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      background: #fafafa;
      border: 1px solid #e4e4e7;
      border-radius: 6px;
      padding: 5px 8px;
      margin-bottom: 6px;
    }
    .bill-left { flex: 1.7; }
    .bill-right {
      flex: 1;
      border-left: 1px solid #e4e4e7;
      padding-left: 8px;
    }
    .box-label {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #71717a;
    }
    .party-title {
      font-size: 11px;
      font-weight: 700;
      color: #18181b;
      margin-left: 4px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #d4d4d8;
      margin-bottom: 5px;
    }
    th, td {
      padding: ${isCompactList ? '2.5px 5px' : '3.5px 6px'};
      border-bottom: 1px solid #e4e4e7;
      border-right: 1px solid #e4e4e7;
      vertical-align: middle;
      font-size: ${isCompactList ? '9px' : '9.5px'};
    }
    th:last-child, td:last-child { border-right: none; }
    thead tr {
      background: #f4f4f5;
      border-bottom: 1px solid #d4d4d8;
      color: #27272a;
      font-weight: 700;
    }
    .item-name { font-weight: 600; color: #18181b; }
    .item-sub { font-size: 8.5px; color: #71717a; }
    .summary-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      background: #fafafa;
      border: 1px solid #d4d4d8;
      border-radius: 6px;
      padding: 4px 8px;
      margin-bottom: 6px;
    }
    .footer-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 6px;
    }
    .qr-area {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      flex: 1.5;
    }
    .qr-card {
      border: 1px solid #d4d4d8;
      border-radius: 6px;
      padding: 3px;
      text-align: center;
      background: #ffffff;
      flex-shrink: 0;
    }
    .qr-img {
      width: 54px;
      height: 54px;
      object-fit: contain;
      display: block;
    }
    .qr-cap {
      display: block;
      margin-top: 1px;
      font-size: 7.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #52525b;
    }
    .totals {
      width: 185px;
      flex-shrink: 0;
    }
    .tot-line {
      display: flex;
      justify-content: space-between;
      padding: 1px 0;
      font-size: 9.5px;
    }
    .tot-grand {
      display: flex;
      justify-content: space-between;
      margin-top: 3px;
      padding-top: 3px;
      border-top: 1.5px solid #27272a;
      font-size: 11.5px;
      font-weight: 800;
      color: #18181b;
    }
    .sign-row {
      display: flex;
      justify-content: space-between;
      gap: 20px;
      padding-top: 14px;
      margin-top: 2px;
    }
    .sign-box {
      flex: 1;
      padding-top: 4px;
      border-top: 1px dashed #a1a1aa;
    }
    .sign-box.right { text-align: right; }
  </style>
</head>
<body>
  <div class="sheet">
    ${renderCopy('CUSTOMER COPY')}
    <div class="tear-divider"><span>- - - - - - - - - - - - CUT HERE - - - - - - - - - - - -</span></div>
    ${renderCopy('OFFICE COPY')}
  </div>
</body>
</html>`;
}

async function waitForIframeImagesAndPaint(doc: Document, win: Window): Promise<void> {
  const imgs = Array.from(doc.images || []);
  await Promise.race([
    Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            const done = () => {
              if (typeof img.decode === 'function') {
                img.decode().catch(() => {}).finally(resolve);
              } else {
                resolve();
              }
            };
            if (img.complete && img.naturalWidth > 0) {
              done();
            } else {
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            }
          })
      )
    ),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
  ]);

  await new Promise<void>((resolve) => {
    win.requestAnimationFrame(() => {
      win.requestAnimationFrame(() => resolve());
    });
  });
}

export async function printInvoiceViaIframe(
  inv: InvoiceRecord,
  settings?: BillingSettings | null,
  assets?: { logoUrl?: string | null; qrUrl?: string | null }
): Promise<void> {
  const [resolvedLogo, resolvedQr] = await Promise.all([
    assets?.logoUrl ? Promise.resolve(assets.logoUrl) : fetchImageAsDataUrl(companyLogoUrl),
    assets?.qrUrl ? Promise.resolve(assets.qrUrl) : fetchImageAsDataUrl(upiQrUrl),
  ]);

  const html = buildInvoicePrintHtml(inv, settings, {
    logoUrl: resolvedLogo,
    qrUrl: resolvedQr,
  });
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  await waitForIframeImagesAndPaint(doc, win);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  win.addEventListener('afterprint', cleanup, { once: true });
  win.focus();
  win.print();
  window.setTimeout(cleanup, 60000);
}
