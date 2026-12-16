import companyLogoUrl from '../assets/company-logo.png';
import upiQrUrl from '../assets/upi-qr.jpg';
import { BillingSettings, DocType, InvoiceRecord } from '../types';
import { amountInWordsINR, formatINR } from './istDate';

const DOC_BADGE_LABELS: Record<DocType, string> = {
  TAX_INVOICE: 'TAX INVOICE (GST)',
  ESTIMATE: 'ESTIMATE / QUOTE',
  CHALLAN: 'DELIVERY CHALLAN',
};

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
      ? inv.taxMode === 'NONE'
        ? 'BILL OF SUPPLY (NON-GST)'
        : 'TAX INVOICE (GST)'
      : DOC_BADGE_LABELS[inv.docType];

  const badgeBg = inv.taxMode === 'NONE' ? '#18181b' : '#92400e';
  const showGstCol = inv.taxMode !== 'NONE';
  const totalOuters = inv.items.reduce((sum, it) => sum + Number(it.qty || 0), 0);

  const taxRegimeText =
    inv.taxMode === 'NONE'
      ? 'Exclusive of GST (Non-GST)'
      : inv.taxMode === 'IGST'
      ? 'IGST (5%)'
      : 'CGST + SGST (2.5% + 2.5%)';

  const itemsHtml = inv.items
    .map(
      (it, idx) => `
      <tr>
        <td class="num center">${idx + 1}</td>
        <td>
          <div class="item-name">${escapeHtml(it.itemName)}</div>
          <div class="item-sub">${escapeHtml(it.fragrance)}${
        it.schemeApplied ? ` &middot; ${escapeHtml(it.schemeApplied)}` : ''
      }</div>
        </td>
        <td class="num">${escapeHtml(it.hsnCode || '33074100')}</td>
        <td class="num right">${escapeHtml(it.qty)} ${escapeHtml(it.unitLabel || 'Outer')}</td>
        <td class="num right">${escapeHtml(formatINR(it.rate))}</td>
        ${showGstCol ? `<td class="num right">${escapeHtml(it.gstPct)}%</td>` : ''}
        <td class="num right bold">${escapeHtml(formatINR(it.lineTotal))}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(inv.docNumber)} - ${escapeHtml(inv.partyName)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #18181b;
      font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 100%;
      max-width: 760px;
      margin: 0 auto;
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
      gap: 16px;
      border-bottom: 2px solid #27272a;
      padding-bottom: 12px;
      margin-bottom: 12px;
    }
    .brand-wrap {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .logo {
      width: 58px;
      height: 58px;
      object-fit: contain;
      border: 1px solid #e4e4e7;
      border-radius: 10px;
      padding: 2px;
      background: #ffffff;
      flex-shrink: 0;
    }
    .company-name {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #18181b;
    }
    .brand-sub {
      margin: 1px 0 3px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #92400e;
    }
    .meta-line {
      margin: 1px 0;
      font-size: 11px;
      color: #52525b;
    }
    .doc-box {
      text-align: right;
      flex-shrink: 0;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 5px;
      background: ${badgeBg};
      color: #ffffff;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }
    .doc-no {
      margin: 5px 0 2px;
      font-size: 16px;
      font-weight: 800;
      color: #18181b;
    }
    .bill-grid {
      display: flex;
      justify-content: space-between;
      gap: 14px;
      background: #fafafa;
      border: 1px solid #e4e4e7;
      border-radius: 10px;
      padding: 10px 12px;
      margin-bottom: 12px;
    }
    .bill-left { flex: 1.8; }
    .bill-right {
      flex: 1;
      border-left: 1px solid #e4e4e7;
      padding-left: 12px;
    }
    .box-label {
      margin: 0 0 3px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #71717a;
    }
    .party-title {
      margin: 0 0 2px;
      font-size: 14px;
      font-weight: 700;
      color: #18181b;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #d4d4d8;
      margin-bottom: 10px;
    }
    th, td {
      padding: 7px 8px;
      border-bottom: 1px solid #e4e4e7;
      border-right: 1px solid #e4e4e7;
      vertical-align: top;
      font-size: 11.5px;
    }
    th:last-child, td:last-child { border-right: none; }
    thead tr {
      background: #f4f4f5;
      border-bottom: 1px solid #d4d4d8;
      color: #27272a;
      font-weight: 700;
    }
    .item-name { font-weight: 600; color: #18181b; }
    .item-sub { font-size: 10.5px; color: #71717a; }
    .summary-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      background: #fafafa;
      border: 1px solid #d4d4d8;
      border-radius: 10px;
      padding: 8px 12px;
      margin-bottom: 12px;
    }
    .footer-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-bottom: 18px;
    }
    .qr-area {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      flex: 1.5;
    }
    .qr-card {
      border: 1px solid #d4d4d8;
      border-radius: 10px;
      padding: 5px;
      text-align: center;
      background: #ffffff;
      flex-shrink: 0;
    }
    .qr-img {
      width: 84px;
      height: 84px;
      object-fit: contain;
      display: block;
    }
    .qr-cap {
      display: block;
      margin-top: 3px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #52525b;
    }
    .totals {
      width: 220px;
      flex-shrink: 0;
    }
    .tot-line {
      display: flex;
      justify-content: space-between;
      padding: 2px 0;
      font-size: 11.5px;
    }
    .tot-grand {
      display: flex;
      justify-content: space-between;
      margin-top: 5px;
      padding-top: 6px;
      border-top: 2px solid #27272a;
      font-size: 14px;
      font-weight: 800;
      color: #18181b;
    }
    .sign-row {
      display: flex;
      justify-content: space-between;
      gap: 24px;
      padding-top: 14px;
      border-top: 1px solid #e4e4e7;
    }
    .sign-box {
      flex: 1;
      padding-top: 28px;
      border-top: 1px dashed #a1a1aa;
    }
    .sign-box.right { text-align: right; }
  </style>
</head>
<body>
  <div class="sheet">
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
          <p class="meta-line bold" style="color:#27272a">HSN Classification: ${escapeHtml(
            settings?.defaultHsn || '33074100'
          )}${settings?.gstin ? ` &middot; GSTIN: ${escapeHtml(settings.gstin)}` : ''}</p>
        </div>
      </div>
      <div class="doc-box">
        <span class="badge">${escapeHtml(badgeText)}</span>
        <div class="doc-no num">${escapeHtml(inv.docNumber)}</div>
        <div class="meta-line num"><strong>Order Ref:</strong> ${escapeHtml(inv.orderRef || 'DIRECT')}</div>
        <div class="meta-line num">Date: ${escapeHtml(inv.docDate)}${
    inv.dueDate ? ` &middot; Due: ${escapeHtml(inv.dueDate)}` : ''
  }</div>
      </div>
    </div>

    <div class="bill-grid">
      <div class="bill-left">
        <p class="box-label">Bill To / Consignee</p>
        <p class="party-title">${escapeHtml(inv.partyName)}</p>
        ${inv.partyAddress ? `<p class="meta-line" style="color:#3f3f46">${escapeHtml(inv.partyAddress)}</p>` : ''}
        <p class="meta-line">Zone: ${escapeHtml(inv.partyZone)} &middot; Ph: ${escapeHtml(inv.partyPhone)}${
    inv.partyGstin ? ` &middot; GSTIN: ${escapeHtml(inv.partyGstin)}` : ''
  }</p>
      </div>
      <div class="bill-right">
        <p class="box-label">Order Metadata</p>
        <p class="meta-line" style="color:#18181b"><strong>Booked By:</strong> ${escapeHtml(
          inv.bookedByName || 'Office / Direct'
        )}</p>
        <p class="meta-line"><strong>Place of Supply:</strong> Maharashtra (27)</p>
        <p class="meta-line"><strong>Tax Regime:</strong> ${escapeHtml(taxRegimeText)}</p>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="center" style="width:34px">#</th>
          <th>Product Description</th>
          <th style="width:76px">HSN</th>
          <th class="right" style="width:82px">Qty</th>
          <th class="right" style="width:76px">Rate</th>
          ${showGstCol ? `<th class="right" style="width:52px">GST%</th>` : ''}
          <th class="right" style="width:88px">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemsHtml}
      </tbody>
    </table>

    <div class="summary-bar">
      <div>
        <div class="box-label" style="margin-bottom:1px">Total Outers / Boxes</div>
        <div class="num bold" style="font-size:14px">${escapeHtml(totalOuters)} Outers</div>
      </div>
      <div class="right">
        <div class="box-label" style="margin-bottom:1px">Grand Total (In Words)</div>
        <div class="bold" style="font-size:12px">${escapeHtml(amountInWordsINR(inv.grandTotal))}</div>
      </div>
    </div>

    <div class="footer-row">
      <div class="qr-area">
        <div class="qr-card">
          <img class="qr-img" src="${escapeHtml(qrSrc)}" alt="A I Enterprises UPI QR" />
          <span class="qr-cap">Scan &amp; Pay UPI</span>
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
          <p class="meta-line" style="font-size:10px;color:#71717a;margin-top:4px">
            Terms: Goods once sold will not be taken back. Subject to Chhatrapati Sambhajinagar jurisdiction.
          </p>
        </div>
      </div>

      <div class="totals num">
        <div class="tot-line"><span style="color:#71717a">Subtotal:</span><span>${escapeHtml(
          formatINR(inv.subtotal)
        )}</span></div>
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
            ? `<div class="tot-line"><span style="color:#71717a">CGST:</span><span>${escapeHtml(
                formatINR(inv.cgstAmount)
              )}</span></div>`
            : ''
        }
        ${
          showGstCol && inv.sgstAmount > 0
            ? `<div class="tot-line"><span style="color:#71717a">SGST:</span><span>${escapeHtml(
                formatINR(inv.sgstAmount)
              )}</span></div>`
            : ''
        }
        ${
          showGstCol && inv.igstAmount > 0
            ? `<div class="tot-line"><span style="color:#71717a">IGST:</span><span>${escapeHtml(
                formatINR(inv.igstAmount)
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
        <div class="bold" style="color:#27272a">Receiver's Signature</div>
        <div style="font-size:10px;color:#71717a">Shop Stamp / Sign with Date</div>
      </div>
      <div class="sign-box right">
        <div class="bold" style="color:#18181b">For A I Enterprises</div>
        <div style="font-size:10px;color:#71717a">Authorised Signatory</div>
      </div>
    </div>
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
