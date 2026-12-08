import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform, Alert, Linking, Image } from 'react-native';
import { SCHOOL_INFO } from '@/constants/schoolInfo';
import { DocumentBranding, FeeRecord, SalaryRecord, Student, Teacher } from '@/context/AppContext';
import { printEscPosBase64ToBluetooth } from '@/utils/bluetoothPrinter';

// ─── Multi-Size & Multi-Printer Receipt Types ─────────────────────────────────
export type ReceiptPaperSize = '58mm' | '80mm' | 'a5' | 'a4';
export type ReceiptPrinterType = 'wifi' | 'bluetooth';
export type BluetoothPrintMode = 'direct_bt' | 'app_pdf' | 'rawbt_escpos' | 'system_print';

export interface ReceiptPaperOption {
  id: ReceiptPaperSize;
  label: string;
  shortLabel: string;
  subtitle: string;
  dimensionsLabel: string;
  widthPt: number;
  heightPt: number;
  recommendedFor: 'bluetooth' | 'wifi' | 'both';
}

export const RECEIPT_PAPER_OPTIONS: ReceiptPaperOption[] = [
  {
    id: '58mm',
    label: '58mm Thermal',
    shortLabel: '58mm',
    subtitle: '2" Mini Thermal Roll',
    dimensionsLabel: '58 mm width',
    widthPt: 164,
    heightPt: 480,
    recommendedFor: 'bluetooth',
  },
  {
    id: '80mm',
    label: '80mm Thermal',
    shortLabel: '80mm',
    subtitle: '3" POS Thermal Roll',
    dimensionsLabel: '80 mm width',
    widthPt: 227,
    heightPt: 560,
    recommendedFor: 'both',
  },
  {
    id: 'a5',
    label: 'A5 Half Page',
    shortLabel: 'A5',
    subtitle: 'Compact Office Sheet',
    dimensionsLabel: '148 × 210 mm',
    widthPt: 420,
    heightPt: 595,
    recommendedFor: 'wifi',
  },
  {
    id: 'a4',
    label: 'A4 Full Page',
    shortLabel: 'A4',
    subtitle: 'Standard Full Sheet',
    dimensionsLabel: '210 × 297 mm',
    widthPt: 595,
    heightPt: 842,
    recommendedFor: 'wifi',
  },
];

export interface FeeReceiptPrintOptions {
  paperSize: ReceiptPaperSize;
  printerType: ReceiptPrinterType;
  bluetoothMode?: BluetoothPrintMode;
  bluetoothAddress?: string;
  bluetoothName?: string;
  action?: 'print' | 'share_pdf';
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getReceiptNumber(record: FeeRecord): string {
  return (
    record.receiptNumber ??
    'FR-' +
      new Date().getFullYear() +
      '-' +
      String(Math.abs(record.id.split('').reduce((a, c) => a + c.charCodeAt(0), 0)))
        .slice(-6)
        .padStart(6, '0')
  );
}

function formatDate(dateStr: string): string {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December',
  ];
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function formatMonth(dateStr: string): string {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December',
  ];
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${months[d.getMonth()]} ${d.getFullYear()}`;
}

function toWords(num: number): string {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  if (num === 0) return 'Zero Rupees Only';
  const convert = (n: number): string => {
    if (n < 20) return ones[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    if (n < 1000) return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + convert(n % 100) : '');
    if (n < 100000) return convert(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + convert(n % 1000) : '');
    if (n < 10000000) return convert(Math.floor(n / 100000)) + ' Lakh' + (n % 100000 ? ' ' + convert(n % 100000) : '');
    return convert(Math.floor(n / 10000000)) + ' Crore' + (n % 10000000 ? ' ' + convert(n % 10000000) : '');
  };
  return convert(Math.round(num)) + ' Rupees Only';
}

function schoolLogoHtml(branding?: DocumentBranding, size = 74): string {
  const source = branding?.logoDataUrl
    ? null
    : Image.resolveAssetSource(require('../assets/images/school-logo.png'));
  const uri = branding?.logoDataUrl ?? source?.uri ?? '';
  return uri
    ? `<img src="${uri}" alt="${escapeHtml(SCHOOL_INFO.name)} logo" width="${size}" height="${size}" style="width:${size}px;height:${size}px;object-fit:contain;display:block" />`
    : `<div style="width:${size}px;height:${size}px;border-radius:50%;background:#0b2b55;color:#f6c65b;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;text-align:center;line-height:1.15">${escapeHtml(SCHOOL_INFO.name.split(' ').slice(0, 3).join(' '))}</div>`;
}

// ─── Thermal Receipt HTML (58mm & 80mm for Bluetooth / Wi-Fi POS Printers) ───
function buildThermalFeeReceiptHTML(
  record: FeeRecord,
  size: '58mm' | '80mm',
  student?: Student,
): string {
  const is58 = size === '58mm';
  const receiptNo = getReceiptNumber(record);
  const dateStr = formatDate(record.date || new Date().toISOString().split('T')[0]);
  const monthStr = formatMonth(record.date || new Date().toISOString().split('T')[0]);
  const amtWords = toWords(record.amount);
  const fatherName = student?.fatherName ?? '—';
  const rollNo = student?.rollNumber ?? '—';
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const paymentMode = record.paymentMethod || 'Cash';
  const particulars = record.description || record.feeTypeName || 'Fee';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
@page { size: ${is58 ? '58mm' : '80mm'} auto; margin: ${is58 ? '2mm' : '3mm'}; }
body {
  font-family: 'Courier New', Courier, monospace, Arial, sans-serif;
  background: #ffffff;
  color: #000000;
  width: ${is58 ? '54mm' : '74mm'};
  margin: 0 auto;
  padding: ${is58 ? '2px 2px 10px' : '4px 4px 12px'};
  font-size: ${is58 ? '10px' : '11.5px'};
  line-height: 1.35;
}
.center { text-align: center; }
.bold { font-weight: 700; }
.sch-name {
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '12px' : '14px'};
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  line-height: 1.2;
}
.sch-sub {
  font-size: ${is58 ? '8.5px' : '10px'};
  margin-top: 2px;
}
.title-box {
  margin: 6px 0;
  padding: 3px 0;
  border-top: 1.5px dashed #000;
  border-bottom: 1.5px dashed #000;
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '11px' : '13px'};
  font-weight: 900;
  letter-spacing: 1px;
  text-align: center;
}
.sep {
  border-top: 1px dashed #000;
  margin: 6px 0;
}
.sep-solid {
  border-top: 1.5px solid #000;
  margin: 6px 0;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 3px;
}
.row:last-child { margin-bottom: 0; }
.lbl { font-weight: 700; flex-shrink: 0; }
.val { text-align: right; word-break: break-word; }
.item-hdr {
  display: flex;
  justify-content: space-between;
  font-weight: 700;
  border-bottom: 1px dashed #000;
  padding-bottom: 3px;
  margin-bottom: 4px;
}
.total-box {
  border-top: 1.5px solid #000;
  border-bottom: 1.5px solid #000;
  padding: 5px 0;
  margin: 6px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '12px' : '14px'};
  font-weight: 900;
}
.words {
  font-size: ${is58 ? '8.5px' : '9.5px'};
  margin-bottom: 4px;
}
.sig {
  margin-top: 18px;
  display: flex;
  justify-content: space-between;
  font-size: ${is58 ? '8px' : '9px'};
}
.sig-col {
  text-align: center;
  width: 46%;
}
.sig-line {
  border-top: 1px solid #000;
  margin-bottom: 2px;
}
.footer {
  margin-top: 8px;
  padding-top: 5px;
  border-top: 1px dashed #000;
  text-align: center;
  font-size: ${is58 ? '8px' : '9px'};
}
</style>
</head>
<body>
  <div class="center">
    <div class="sch-name">${escapeHtml(SCHOOL_INFO.name)}</div>
    <div class="sch-sub">${escapeHtml(SCHOOL_INFO.address)}</div>
    <div class="sch-sub">Ph: ${escapeHtml(SCHOOL_INFO.contact)}</div>
  </div>

  <div class="title-box">FEE RECEIPT</div>

  <div class="row"><span class="lbl">Receipt No:</span><span class="val bold">${escapeHtml(receiptNo)}</span></div>
  <div class="row"><span class="lbl">Date:</span><span class="val">${escapeHtml(dateStr)}</span></div>
  <div class="row"><span class="lbl">Month:</span><span class="val">${escapeHtml(monthStr)}</span></div>

  <div class="sep"></div>

  <div class="row"><span class="lbl">Student:</span><span class="val bold">${escapeHtml(record.studentName)}</span></div>
  ${student?.fatherName ? `<div class="row"><span class="lbl">Father:</span><span class="val">${escapeHtml(fatherName)}</span></div>` : ''}
  <div class="row"><span class="lbl">Class:</span><span class="val">${escapeHtml(record.class)}</span></div>
  ${student?.rollNumber ? `<div class="row"><span class="lbl">Roll No:</span><span class="val">${escapeHtml(rollNo)}</span></div>` : ''}

  <div class="sep"></div>

  <div class="item-hdr">
    <span>Particulars</span>
    <span>Amount (Rs)</span>
  </div>
  <div class="row">
    <span>${escapeHtml(particulars)}</span>
    <span class="val bold">${amtFmt}</span>
  </div>

  <div class="total-box">
    <span>TOTAL PAID</span>
    <span>Rs. ${amtFmt}</span>
  </div>

  <div class="words"><span class="bold">In Words:</span> ${escapeHtml(amtWords)}</div>

  <div class="sep"></div>

  <div class="row"><span class="lbl">Pay Mode:</span><span class="val bold">${escapeHtml(paymentMode)}</span></div>
  <div class="row"><span class="lbl">Received By:</span><span class="val">${escapeHtml(record.collectedBy ?? 'Admin')}</span></div>

  <div class="sig">
    <div class="sig-col">
      <div class="sig-line"></div>
      <div>Receiver</div>
    </div>
    <div class="sig-col">
      <div class="sig-line"></div>
      <div>Authorised</div>
    </div>
  </div>

  <div class="footer">
    <div>Fees once paid will not be refunded.</div>
    <div class="bold" style="margin-top:2px;">Thank You!</div>
  </div>
</body>
</html>`;
}

// ─── A5 Half-Page Branded Receipt HTML ────────────────────────────────────────
function buildA5FeeReceiptHTML(
  record: FeeRecord,
  student?: Student,
  branding?: DocumentBranding,
): string {
  const receiptNo = getReceiptNumber(record);
  const dateStr = formatDate(record.date || new Date().toISOString().split('T')[0]);
  const monthStr = formatMonth(record.date || new Date().toISOString().split('T')[0]);
  const amtWords = toWords(record.amount);
  const fatherName = student?.fatherName ?? '—';
  const rollNo = student?.rollNumber ?? '—';
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const paymentMode = record.paymentMethod || 'Cash';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
@page { size: A5 portrait; margin: 7mm; }
body { font-family: Arial, sans-serif; background: #fff; color: #17233d; font-size: 10px; }
.page { width: 100%; max-width: 520px; margin: 0 auto; padding: 12px 14px; background: #fff; border: 1px solid #d8e1ee; border-top: 6px solid #0b2b55; }
.hdr { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; }
.logo-wrap { width: 54px; height: 54px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; overflow: hidden; }
.school-info { flex: 1; }
.sch-name { font-size: 13.5px; font-weight: 900; color: #0b2b55; text-transform: uppercase; line-height: 1.18; }
.sch-row { margin-top: 3px; font-size: 8.5px; color: #59677c; }
.rhs { flex-shrink: 0; min-width: 118px; text-align: right; }
.rhs-title { color: #0b2b55; font-size: 14px; font-weight: 900; letter-spacing: 0.7px; margin-bottom: 5px; }
.meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; text-align: center; }
.meta-box { border: 1px solid #d7e1ee; border-radius: 4px; overflow: hidden; }
.meta-label { background: #0b2b55; color: #fff; font-size: 6.5px; font-weight: 800; padding: 3px 2px; }
.meta-value { color: #17233d; font-size: 8px; font-weight: 700; padding: 4px 2px; white-space: nowrap; }
.rule { height: 2.5px; background: linear-gradient(90deg,#0b2b55 0%,#0b2b55 78%,#d9a832 78%,#d9a832 100%); margin-bottom: 10px; }
.stu-card { border: 1px solid #d8e1ee; border-radius: 7px; display: flex; align-items: center; gap: 10px; padding: 9px 11px; margin-bottom: 10px; background: #f8fafd; }
.stu-fields { flex: 1; }
.f-row { display: flex; font-size: 9.5px; margin-bottom: 3.5px; }
.f-row:last-child { margin-bottom: 0; }
.f-lbl { font-weight: 800; color: #65748a; width: 88px; flex-shrink: 0; text-transform: uppercase; font-size: 7.8px; }
.f-sep { margin: 0 5px; color: #b48627; }
.f-val { color: #17233d; font-weight: 700; }
.mo-box { flex-shrink: 0; min-width: 78px; text-align: center; }
.mo-lbl { background: #d9a832; color: #0b2b55; font-size: 7px; font-weight: 900; padding: 3px 0; }
.mo-val { border: 1px solid #d9a832; border-top: none; font-size: 8.5px; font-weight: 700; padding: 5px 4px; }
.fee-tbl { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid #d8e1ee; border-radius: 6px; overflow: hidden; }
.fee-tbl .sec-hdr th { background: #0b2b55; color: #fff; text-align: left; font-size: 9px; font-weight: 800; letter-spacing: 1.2px; padding: 6px 9px; }
.fee-tbl .col-hdr th { background: #edf2f8; color: #0b2b55; font-size: 8.5px; font-weight: 800; padding: 6px 8px; border-bottom: 1px solid #d8e1ee; }
.fee-tbl .col-hdr th:first-child { text-align: center; width: 36px; }
.fee-tbl .col-hdr th:nth-child(3), .fee-tbl .col-hdr th:nth-child(4) { text-align: right; width: 92px; }
.fee-tbl td { border-bottom: 1px solid #e7edf5; padding: 7px 8px; font-size: 9.5px; }
.fee-tbl tr:last-child td { border-bottom: none; }
.fee-tbl td:first-child { text-align: center; color: #738197; }
.fee-tbl td:nth-child(3), .fee-tbl td:nth-child(4) { text-align: right; }
.words-lbl { font-size: 7.5px; color: #738197; text-transform: uppercase; margin-bottom: 2px; }
.words-val { font-weight: 800; font-size: 9.5px; }
.total-wrap { display: flex; height: 100%; }
.total-lbl { background: #d9a832; color: #0b2b55; font-size: 7.5px; font-weight: 900; padding: 7px 7px; display: flex; align-items: center; white-space: nowrap; }
.total-amt { background: #e8f5ee; color: #087443; font-size: 12.5px; font-weight: 900; padding: 7px 9px; display: flex; align-items: center; flex: 1; justify-content: flex-end; }
.bottom { display: flex; gap: 8px; margin-top: 10px; }
.b-box { flex: 1; border: 1px solid #d8e1ee; border-radius: 6px; overflow: hidden; }
.b-hdr { padding: 6px 9px; background: #f8fafd; border-bottom: 1px solid #e4ebf4; font-size: 8.5px; font-weight: 900; color: #0b2b55; }
.b-body { padding: 7px 9px; }
.p-row { display: flex; font-size: 8.8px; margin-bottom: 4px; }
.p-row:last-child { margin-bottom: 0; }
.p-lbl { font-weight: 700; color: #738197; width: 76px; flex-shrink: 0; }
.p-val { color: #17233d; font-weight: 600; }
.note { font-size: 8.2px; color: #526176; margin-bottom: 3px; }
.sig-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; padding-top: 10px; border-top: 1px solid #d8e1ee; }
.sig-col { text-align: center; min-width: 110px; }
.sig-name { font-size: 9.5px; font-style: italic; font-weight: 700; margin-bottom: 2px; }
.sig-line { width: 105px; border-top: 1px solid #526176; margin: 0 auto 4px; }
.sig-lbl { font-size: 7.5px; color: #738197; text-transform: uppercase; }
.footer { text-align: center; margin-top: 10px; padding-top: 7px; border-top: 1px solid #e2e9f2; color: #8a96a8; font-size: 7.5px; }
</style>
</head>
<body>
<div class="page">
  <div class="hdr">
    <div class="logo-wrap">${schoolLogoHtml(branding, 54)}</div>
    <div class="school-info">
      <div class="sch-name">${escapeHtml(SCHOOL_INFO.name)}</div>
      <div class="sch-row">${escapeHtml(SCHOOL_INFO.address)}</div>
      <div class="sch-row">Contact: ${escapeHtml(SCHOOL_INFO.contact)} · ${escapeHtml(SCHOOL_INFO.email)}</div>
    </div>
    <div class="rhs">
      <div class="rhs-title">FEE RECEIPT</div>
      <div class="meta-grid">
        <div class="meta-box"><div class="meta-label">RECEIPT NO.</div><div class="meta-value">${escapeHtml(receiptNo)}</div></div>
        <div class="meta-box"><div class="meta-label">DATE</div><div class="meta-value">${escapeHtml(dateStr)}</div></div>
      </div>
    </div>
  </div>
  <div class="rule"></div>
  <div class="stu-card">
    <div class="stu-fields">
      <div class="f-row"><span class="f-lbl">Student Name</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(record.studentName)}</span></div>
      <div class="f-row"><span class="f-lbl">Father's Name</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(fatherName)}</span></div>
      <div class="f-row"><span class="f-lbl">Class &amp; Section</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(record.class)}</span></div>
      <div class="f-row"><span class="f-lbl">Roll No.</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(rollNo)}</span></div>
    </div>
    <div class="mo-box">
      <div class="mo-lbl">MONTH</div>
      <div class="mo-val">${escapeHtml(monthStr)}</div>
    </div>
  </div>
  <table class="fee-tbl">
    <tr class="sec-hdr"><th colspan="4">FEE DETAILS</th></tr>
    <tr class="col-hdr">
      <th>#</th>
      <th style="text-align:left;">Particulars</th>
      <th>Due (₹)</th>
      <th>Paid (₹)</th>
    </tr>
    <tr>
      <td>1</td>
      <td>${escapeHtml(record.description || record.feeTypeName || 'Fee')}</td>
      <td>${amtFmt}</td>
      <td>${amtFmt}</td>
    </tr>
    <tr>
      <td colspan="2">
        <div class="words-lbl">Amount in Words:</div>
        <div class="words-val">${escapeHtml(amtWords)}</div>
      </td>
      <td colspan="2" style="padding:0;border-left:1px solid #d8e1ee;">
        <div class="total-wrap">
          <div class="total-lbl">TOTAL PAID</div>
          <div class="total-amt">₹ ${amtFmt}</div>
        </div>
      </td>
    </tr>
  </table>
  <div class="bottom">
    <div class="b-box">
      <div class="b-hdr">PAYMENT INFORMATION</div>
      <div class="b-body">
        <div class="p-row"><span class="p-lbl">Pay Mode:</span><span class="p-val">${escapeHtml(paymentMode)}</span></div>
        <div class="p-row"><span class="p-lbl">Pay Date:</span><span class="p-val">${escapeHtml(dateStr)}</span></div>
        <div class="p-row"><span class="p-lbl">Received By:</span><span class="p-val">${escapeHtml(record.collectedBy ?? 'Admin')}</span></div>
      </div>
    </div>
    <div class="b-box">
      <div class="b-hdr">IMPORTANT NOTES</div>
      <div class="b-body">
        <div class="note">• Computer generated receipt.</div>
        <div class="note">• Fees once paid will not be refunded.</div>
        <div class="note">• Keep this receipt for future reference.</div>
      </div>
    </div>
  </div>
  <div class="sig-row">
    <div class="sig-col">
      <div class="sig-name">${escapeHtml(record.collectedBy ?? 'Admin')}</div>
      <div class="sig-line"></div>
      <div class="sig-lbl">Receiver's Signature</div>
    </div>
    <div class="sig-col">
      <div class="sig-line"></div>
      <div class="sig-lbl">Authorised Signature</div>
    </div>
  </div>
  <div class="footer">
    <strong>${escapeHtml(SCHOOL_INFO.name)}</strong> · ${escapeHtml(SCHOOL_INFO.email)}
  </div>
</div>
</body>
</html>`;
}

// ─── A4 Full-Page Fee Receipt HTML ────────────────────────────────────────────
function buildA4FeeReceiptHTML(
  record: FeeRecord,
  student?: Student,
  branding?: DocumentBranding,
): string {
  const receiptNo = getReceiptNumber(record);
  const dateStr = formatDate(record.date || new Date().toISOString().split('T')[0]);
  const monthStr = formatMonth(record.date || new Date().toISOString().split('T')[0]);
  const amtWords = toWords(record.amount);
  const fatherName = student?.fatherName ?? '—';
  const rollNo = student?.rollNumber ?? '—';
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const paymentMode = record.paymentMethod || 'Cash';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
@page { size:A4 portrait; margin:12mm; }
body { font-family:Arial,sans-serif; background:#f4f7fb; color:#17233d; font-size:13px; }
.page { max-width:760px; margin:0 auto; padding:24px 22px; background:#fff; border-top:8px solid #0b2b55; border-bottom:1px solid #d8e1ee; }
.eyebrow { color:#b48627; font-size:9px; font-weight:800; letter-spacing:2px; text-transform:uppercase; margin-bottom:5px; }
.rule { height:3px; background:linear-gradient(90deg,#0b2b55 0%,#0b2b55 78%,#d9a832 78%,#d9a832 100%); margin-top:15px; }
.hdr { display:flex; align-items:center; gap:16px; padding-bottom:16px; }
.logo-wrap { width:88px; height:88px; flex-shrink:0; display:flex; align-items:center; justify-content:center; border-radius:50%; overflow:hidden; background:#fff; }
.school-info { flex:1; }
.sch-name { font-size:20px; font-weight:900; color:#0b2b55; text-transform:uppercase; line-height:1.2; letter-spacing:.2px; }
.sch-row { display:flex; align-items:center; gap:7px; margin-top:6px; font-size:10.5px; color:#59677c; }
.sch-icon { color:#b48627; font-size:11px; width:14px; text-align:center; }
.rhs { flex-shrink:0; min-width:170px; text-align:right; }
.rhs-title { color:#0b2b55; font-size:22px; font-weight:900; letter-spacing:1px; margin-bottom:9px; }
.meta-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; text-align:center; }
.meta-box { border:1px solid #d7e1ee; border-radius:5px; overflow:hidden; }
.meta-label { background:#0b2b55; color:#fff; font-size:8px; font-weight:800; padding:5px 4px; letter-spacing:.8px; }
.meta-value { color:#17233d; font-size:10px; font-weight:700; padding:6px 4px; white-space:nowrap; }
.section-kicker { color:#738197; font-size:9px; font-weight:800; letter-spacing:1.5px; text-transform:uppercase; margin-bottom:8px; }
.stu-card { border:1px solid #d8e1ee; border-radius:9px; display:flex; align-items:center; gap:16px; padding:15px 17px; margin:18px 0; background:#f8fafd; }
.stu-avatar { width:62px; height:62px; border-radius:50%; background:linear-gradient(145deg,#d9a832,#0b2b55); flex-shrink:0; display:flex; align-items:center; justify-content:center; color:#fff; font-size:25px; font-weight:800; }
.stu-fields { flex:1; }
.f-row { display:flex; font-size:11.5px; margin-bottom:6px; }
.f-row:last-child { margin-bottom:0; }
.f-lbl { font-weight:800; color:#65748a; width:116px; flex-shrink:0; text-transform:uppercase; font-size:9px; letter-spacing:.3px; }
.f-sep { margin:0 7px; color:#b48627; }
.f-val { color:#17233d; font-weight:700; }
.rupee-circle { width:52px; height:52px; border-radius:50%; border:2px solid #d9a832; display:flex; align-items:center; justify-content:center; font-size:22px; font-weight:800; color:#0b2b55; background:#fff; flex-shrink:0; }
.mo-box { flex-shrink:0; min-width:104px; text-align:center; }
.mo-lbl { background:#d9a832; color:#0b2b55; font-size:8px; font-weight:900; padding:5px 0; letter-spacing:1px; }
.mo-val { border:1px solid #d9a832; border-top:none; font-size:10.5px; font-weight:700; padding:7px 6px; color:#17233d; }
.fee-tbl { width:100%; border-collapse:separate; border-spacing:0; overflow:hidden; border:1px solid #d8e1ee; border-radius:8px; }
.fee-tbl .sec-hdr th { background:#0b2b55; color:#fff; text-align:left; font-size:11px; font-weight:800; letter-spacing:1.8px; padding:10px 13px; }
.fee-tbl .col-hdr th { background:#edf2f8; color:#0b2b55; font-size:10px; font-weight:800; padding:8px 10px; border-bottom:1px solid #d8e1ee; }
.fee-tbl .col-hdr th:first-child { text-align:center; width:50px; }
.fee-tbl .col-hdr th:nth-child(3), .fee-tbl .col-hdr th:nth-child(4) { text-align:right; width:130px; }
.fee-tbl td { border-bottom:1px solid #e7edf5; padding:10px; font-size:11.5px; }
.fee-tbl tr:last-child td { border-bottom:none; }
.fee-tbl td:first-child { text-align:center; color:#738197; }
.fee-tbl td:nth-child(3), .fee-tbl td:nth-child(4) { text-align:right; }
.words-cell { padding:11px 12px !important; }
.words-lbl { font-size:9px; color:#738197; margin-bottom:4px; text-transform:uppercase; letter-spacing:.6px; }
.words-val { font-weight:800; font-size:12px; color:#17233d; }
.total-wrap { display:flex; height:100%; }
.total-lbl { background:#d9a832; color:#0b2b55; font-size:9px; font-weight:900; padding:11px 10px; display:flex; align-items:center; letter-spacing:.4px; white-space:nowrap; }
.total-amt { background:#e8f5ee; color:#087443; font-size:16px; font-weight:900; padding:11px 13px; display:flex; align-items:center; flex:1; justify-content:flex-end; }
.bottom { display:flex; gap:12px; margin-top:15px; }
.b-box { flex:1; border:1px solid #d8e1ee; border-radius:8px; overflow:hidden; }
.b-hdr { display:flex; align-items:center; gap:8px; padding:9px 12px; background:#f8fafd; border-bottom:1px solid #e4ebf4; }
.b-icon { width:22px; height:22px; border-radius:50%; background:#e5edf7; color:#0b2b55; display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:900; }
.b-title-green, .b-title-blue { color:#0b2b55; font-size:10px; font-weight:900; letter-spacing:.8px; }
.b-body { padding:10px 12px 12px; }
.p-row { display:flex; font-size:10.5px; margin-bottom:6px; }
.p-row:last-child { margin-bottom:0; }
.p-lbl { font-weight:700; color:#738197; width:102px; flex-shrink:0; }
.p-sep { margin:0 5px; color:#b48627; }
.p-val { color:#17233d; font-weight:600; }
.note { font-size:10px; color:#526176; margin-bottom:6px; display:flex; gap:6px; }
.note:last-child { margin-bottom:0; }
.note-dot { color:#b48627; flex-shrink:0; font-weight:900; }
.sig-row { display:flex; justify-content:space-between; align-items:flex-end; margin-top:30px; padding-top:17px; border-top:1px solid #d8e1ee; }
.sig-col { text-align:center; min-width:150px; }
.sig-name { font-size:12px; font-style:italic; font-weight:700; color:#17233d; margin-bottom:3px; }
.sig-line { width:140px; border-top:1.5px solid #526176; margin:0 auto 6px; }
.sig-lbl { font-size:9px; color:#738197; margin-top:4px; text-transform:uppercase; letter-spacing:.4px; }
.stamp-ring { width:76px; height:76px; border-radius:50%; border:2px dashed #d9a832; display:flex; align-items:center; justify-content:center; margin:0 auto; }
.stamp-inner { width:65px; height:65px; border-radius:50%; border:1px solid #0b2b55; display:flex; align-items:center; justify-content:center; }
.stamp-txt { font-size:5px; font-weight:800; color:#0b2b55; text-transform:uppercase; text-align:center; line-height:1.35; }
.footer { text-align:center; margin-top:21px; padding-top:11px; border-top:1px solid #e2e9f2; color:#8a96a8; font-size:9px; line-height:1.5; }
.footer strong { color:#0b2b55; }
</style>
</head>
<body>
<div class="page">
  <!-- HEADER -->
  <div class="hdr">
    <div class="logo-wrap">${schoolLogoHtml(branding, 88)}</div>
    <div class="school-info">
      <div class="sch-name">${escapeHtml(SCHOOL_INFO.name)}</div>
      <div class="sch-row"><span class="sch-icon">📍</span><span>${escapeHtml(SCHOOL_INFO.address)}</span></div>
      <div class="sch-row"><span class="sch-icon">📞</span><span>Contact - ${escapeHtml(SCHOOL_INFO.contact)}</span></div>
      <div class="sch-row"><span class="sch-icon">✉</span><span>Email - ${escapeHtml(SCHOOL_INFO.email)}</span></div>
    </div>
    <div class="rhs">
      <div class="rhs-title">FEE RECEIPT</div>
      <div class="meta-grid">
        <div class="meta-box"><div class="meta-label">RECEIPT NO.</div><div class="meta-value">${escapeHtml(receiptNo)}</div></div>
        <div class="meta-box"><div class="meta-label">DATE</div><div class="meta-value">${escapeHtml(dateStr)}</div></div>
      </div>
    </div>
  </div>
  <div class="rule"></div>

  <!-- STUDENT CARD -->
  <div class="stu-card">
    <div class="stu-avatar">S</div>
    <div class="stu-fields">
      <div class="f-row"><span class="f-lbl">Student Name</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(record.studentName)}</span></div>
      <div class="f-row"><span class="f-lbl">Father's Name</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(fatherName)}</span></div>
      <div class="f-row"><span class="f-lbl">Class &amp; Section</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(record.class)}</span></div>
      <div class="f-row"><span class="f-lbl">Roll No.</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(rollNo)}</span></div>
    </div>
    <div class="rupee-circle">₹</div>
    <div class="mo-box">
      <div class="mo-lbl">MONTH</div>
      <div class="mo-val">${escapeHtml(monthStr)}</div>
    </div>
  </div>

  <!-- FEE DETAILS TABLE -->
  <table class="fee-tbl">
    <tr class="sec-hdr"><th colspan="4">FEE DETAILS</th></tr>
    <tr class="col-hdr">
      <th>S.No.</th>
      <th style="text-align:left;">Particulars</th>
      <th>Due Amount (₹)</th>
      <th>Paid Amount (₹)</th>
    </tr>
    <tr>
      <td>1</td>
      <td>${escapeHtml(record.description || record.feeTypeName || 'Fee')}</td>
      <td>${amtFmt}</td>
      <td>${amtFmt}</td>
    </tr>
    <tr class="foot-row">
      <td colspan="2" class="words-cell">
        <div class="words-lbl">Amount in Words:</div>
        <div class="words-val">${escapeHtml(amtWords)}</div>
      </td>
      <td colspan="2" style="padding:0;border:1px solid #ddd;">
        <div class="total-wrap">
          <div class="total-lbl">TOTAL AMOUNT PAID</div>
          <div class="total-amt">₹ ${amtFmt}</div>
        </div>
      </td>
    </tr>
  </table>

  <!-- PAYMENT INFO + NOTES -->
  <div class="bottom">
    <div class="b-box">
      <div class="b-hdr">
        <span class="b-icon">₹</span>
        <span class="b-title-green">PAYMENT INFORMATION</span>
      </div>
      <div class="b-body">
        <div class="p-row"><span class="p-lbl">Payment Mode</span><span class="p-sep">:</span><span class="p-val">${escapeHtml(paymentMode)}</span></div>
        <div class="p-row"><span class="p-lbl">Payment Date</span><span class="p-sep">:</span><span class="p-val">${escapeHtml(dateStr)}</span></div>
        <div class="p-row"><span class="p-lbl">Received By</span><span class="p-sep">:</span><span class="p-val">${escapeHtml(record.collectedBy ?? 'Admin')}</span></div>
      </div>
    </div>
    <div class="b-box">
      <div class="b-hdr">
        <span class="b-icon">i</span>
        <span class="b-title-blue">IMPORTANT NOTES</span>
      </div>
      <div class="b-body">
        <div class="note"><span class="note-dot">•</span><span>This receipt is computer generated.</span></div>
        <div class="note"><span class="note-dot">•</span><span>Fees once paid will not be refunded.</span></div>
        <div class="note"><span class="note-dot">•</span><span>Please keep this receipt for future reference.</span></div>
        <div class="note"><span class="note-dot">•</span><span>For any queries, contact the school office.</span></div>
      </div>
    </div>
  </div>

  <!-- SIGNATURES -->
  <div class="sig-row">
    <div class="sig-col">
      <div class="sig-name">${escapeHtml(record.collectedBy ?? 'Admin')}</div>
      <div class="sig-line"></div>
      <div class="sig-lbl">Receiver's Signature</div>
    </div>
    <div class="sig-col">
      <div class="stamp-ring">
        <div class="stamp-inner">
          <div class="stamp-txt">DR. A.P.J<br/>ABDUL KALAM<br/>JATIYA<br/>VIDYALAYA<br/>BUNDURA</div>
        </div>
      </div>
    </div>
    <div class="sig-col">
      <div class="sig-line"></div>
      <div class="sig-lbl">Authorised Signature<br/>(Principal)</div>
    </div>
  </div>

  <div class="footer">
    <p>This is a computer-generated receipt.</p>
    <p><strong>${escapeHtml(SCHOOL_INFO.name)}</strong> · ${escapeHtml(SCHOOL_INFO.email)}</p>
  </div>
</div>
</body>
</html>`;
}

export function buildFeeReceiptHTML(
  record: FeeRecord,
  student?: Student,
  branding?: DocumentBranding,
  paperSize: ReceiptPaperSize = 'a4',
): string {
  if (paperSize === '58mm' || paperSize === '80mm') {
    return buildThermalFeeReceiptHTML(record, paperSize, student);
  }
  if (paperSize === 'a5') {
    return buildA5FeeReceiptHTML(record, student, branding);
  }
  return buildA4FeeReceiptHTML(record, student, branding);
}

// ─── ESC/POS Thermal Commands Builder (58mm = 32 cols, 80mm = 48 cols) ───────
function bytesToBase64(bytes: number[]): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] ?? 0;
    const b2 = bytes[i + 1];
    const b3 = bytes[i + 2];
    const c1 = b1 >> 2;
    const c2 = ((b1 & 3) << 4) | ((b2 ?? 0) >> 4);
    const c3 = b2 === undefined ? 64 : (((b2 & 15) << 2) | ((b3 ?? 0) >> 6));
    const c4 = b3 === undefined ? 64 : (b3 & 63);
    out +=
      chars[c1] +
      chars[c2] +
      (c3 === 64 ? '=' : chars[c3]) +
      (c4 === 64 ? '=' : chars[c4]);
  }
  return out;
}

function toAscii(str: string): string {
  return String(str ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapText(text: string, width: number): string[] {
  const words = toAscii(text).split(' ').filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatRow(left: string, right: string, width: number): string {
  const l = toAscii(left);
  const r = toAscii(right);
  const space = width - l.length - r.length;
  if (space >= 1) return l + ' '.repeat(space) + r;
  const maxLeft = Math.max(4, width - r.length - 1);
  return l.slice(0, maxLeft) + ' ' + r;
}

function buildEscPosFeeReceiptBase64(
  record: FeeRecord,
  paperSize: ReceiptPaperSize,
  student?: Student,
): string {
  const cols = paperSize === '58mm' ? 32 : 48;
  const dash = '-'.repeat(cols);
  const eq = '='.repeat(cols);

  const receiptNo = getReceiptNumber(record);
  const dateStr = formatDate(record.date || new Date().toISOString().split('T')[0]);
  const monthStr = formatMonth(record.date || new Date().toISOString().split('T')[0]);
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const amtWords = toWords(record.amount);
  const paymentMode = record.paymentMethod || 'Cash';
  const particulars = record.description || record.feeTypeName || 'Fee';

  const bytes: number[] = [];
  const push = (...arr: number[]) => bytes.push(...arr);
  const pushText = (line: string) => {
    const clean = toAscii(line);
    for (let i = 0; i < clean.length; i += 1) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
    bytes.push(0x0a);
  };

  // ESC @ (Initialize)
  push(0x1b, 0x40);
  // Center + Bold
  push(0x1b, 0x61, 0x01);
  push(0x1b, 0x45, 0x01);
  for (const line of wrapText(SCHOOL_INFO.name.toUpperCase(), cols)) pushText(line);
  push(0x1b, 0x45, 0x00);
  for (const line of wrapText(SCHOOL_INFO.address, cols)) pushText(line);
  pushText(`Ph: ${SCHOOL_INFO.contact}`);
  pushText(dash);
  push(0x1b, 0x45, 0x01);
  pushText('FEE RECEIPT');
  push(0x1b, 0x45, 0x00);
  pushText(dash);

  // Left align details
  push(0x1b, 0x61, 0x00);
  pushText(formatRow('Receipt No:', receiptNo, cols));
  pushText(formatRow('Date:', dateStr, cols));
  pushText(formatRow('Month:', monthStr, cols));
  pushText(dash);
  pushText(formatRow('Student:', record.studentName, cols));
  if (student?.fatherName) pushText(formatRow('Father:', student.fatherName, cols));
  pushText(formatRow('Class:', record.class, cols));
  if (student?.rollNumber) pushText(formatRow('Roll No:', student.rollNumber, cols));
  pushText(dash);

  push(0x1b, 0x45, 0x01);
  pushText(formatRow('Particulars', 'Amount', cols));
  push(0x1b, 0x45, 0x00);
  pushText(formatRow(particulars, `Rs.${amtFmt}`, cols));
  pushText(eq);

  // Bold Total
  push(0x1b, 0x45, 0x01);
  pushText(formatRow('TOTAL PAID:', `Rs.${amtFmt}`, cols));
  push(0x1b, 0x45, 0x00);
  pushText(eq);

  for (const line of wrapText(`In Words: ${amtWords}`, cols)) pushText(line);
  pushText(dash);
  pushText(formatRow('Pay Mode:', paymentMode, cols));
  pushText(formatRow('Received By:', record.collectedBy ?? 'Admin', cols));
  pushText(dash);

  // Center footer
  push(0x1b, 0x61, 0x01);
  pushText('Fees once paid will not be refunded.');
  push(0x1b, 0x45, 0x01);
  pushText('Thank You!');
  push(0x1b, 0x45, 0x00);

  // Feed 4 lines + partial cut (GS V 66 0)
  push(0x1b, 0x64, 0x04);
  push(0x1d, 0x56, 0x42, 0x00);

  return bytesToBase64(bytes);
}

// ─── Public: Print / Share Fee Receipt with Paper Size & Printer Selection ────
export async function printFeeReceiptWithOptions(
  record: FeeRecord,
  options: FeeReceiptPrintOptions,
  student?: Student,
  branding?: DocumentBranding,
): Promise<void> {
  const paper =
    RECEIPT_PAPER_OPTIONS.find((item) => item.id === options.paperSize) ??
    RECEIPT_PAPER_OPTIONS[3];
  const html = buildFeeReceiptHTML(record, student, branding, paper.id);
  const safeName = record.studentName.replace(/\s+/g, '_');
  const filename = `FeeReceipt_${safeName}_${paper.shortLabel}_${record.receiptNumber ?? record.id.slice(-6)}`;

  if (Platform.OS === 'web') {
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.print();
    }
    return;
  }

  // Share / Save sized PDF
  if (options.action === 'share_pdf') {
    await generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
    return;
  }

  // Wi-Fi / Network / AirPrint Printer (direct system print dialog)
  if (options.printerType === 'wifi') {
    try {
      await Print.printAsync({
        html,
        width: paper.widthPt,
        height: paper.heightPt,
      });
    } catch {
      Alert.alert(
        'Printer Unavailable',
        'Could not open the Wi-Fi print dialog. Would you like to share or save the PDF receipt instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Share PDF',
            onPress: () => {
              void generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
            },
          },
        ],
      );
    }
    return;
  }

  // Bluetooth Printer options
  const btMode: BluetoothPrintMode = options.bluetoothMode ?? 'direct_bt';

  if (btMode === 'direct_bt') {
    const base64 = buildEscPosFeeReceiptBase64(record, paper.id, student);
    await deliverDirectBluetoothReceipt({
      base64,
      address: options.bluetoothAddress,
      printerName: options.bluetoothName,
      html,
      filename,
      paper,
    });
    return;
  }

  if (btMode === 'rawbt_escpos') {
    const base64 = buildEscPosFeeReceiptBase64(record, paper.id, student);
    const rawbtUrl = `rawbt:base64,${base64}`;
    try {
      await Linking.openURL(rawbtUrl);
      return;
    } catch {
      Alert.alert(
        'RawBT App Not Found',
        'Direct ESC/POS Bluetooth printing uses the RawBT driver app on Android. Send the thermal-sized PDF to your installed Bluetooth printer app instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Send to Bluetooth App',
            onPress: () => {
              void generateAndSharePdf(
                html,
                `Print via Bluetooth (${paper.shortLabel})`,
                paper.widthPt,
                paper.heightPt,
              );
            },
          },
          {
            text: 'System Print',
            onPress: () => {
              void Print.printAsync({ html, width: paper.widthPt, height: paper.heightPt });
            },
          },
        ],
      );
      return;
    }
  }

  if (btMode === 'system_print') {
    try {
      await Print.printAsync({
        html,
        width: paper.widthPt,
        height: paper.heightPt,
      });
    } catch {
      await generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
    }
    return;
  }

  // Default Bluetooth mode ('app_pdf'): generates exact thermal/page width PDF and opens Android chooser
  // so user can pick Bluetooth Print, RawBT, Thermer, NokoPrint, PrinterShare, etc.
  await generateAndSharePdf(
    html,
    `Bluetooth Print (${paper.shortLabel}) - ${filename}`,
    paper.widthPt,
    paper.heightPt,
  );
}

// ─── Public: Backward-compatible default A4 Print / Share ─────────────────────
export async function printFeeReceipt(
  record: FeeRecord,
  student?: Student,
  branding?: DocumentBranding,
) {
  await printFeeReceiptWithOptions(
    record,
    { paperSize: 'a4', printerType: 'wifi', action: 'share_pdf' },
    student,
    branding,
  );
}

// ─── Public: Share receipt via WhatsApp (text message) ───────────────────────
export async function shareReceiptWhatsApp(
  record: FeeRecord,
  student?: Student,
  branding?: DocumentBranding,
) {
  const receiptNo = record.receiptNumber ?? record.id.slice(-8).toUpperCase();
  const dateStr = formatDate(record.date || new Date().toISOString().split('T')[0]);
  const monthStr = formatMonth(record.date || new Date().toISOString().split('T')[0]);
  const amtWords = toWords(record.amount);
  const paymentMode = record.paymentMethod || 'Cash';

  const text = `🏫 *${SCHOOL_INFO.name}*
📍 ${SCHOOL_INFO.address}  |  📞 ${SCHOOL_INFO.contact}

🧾 *FEE RECEIPT*
━━━━━━━━━━━━━━━━━━━━
📋 Receipt No : *${receiptNo}*
📅 Date       : *${dateStr}*
━━━━━━━━━━━━━━━━━━━━

👤 *Student Details*
• Name    : ${record.studentName}
${student?.fatherName ? `• Father  : ${student.fatherName}\n` : ''}• Class   : ${record.class}
${student?.rollNumber ? `• Roll No : ${student.rollNumber}\n` : ''}
💳 *Fee Details*
• Particulars : ${record.description || record.feeTypeName || 'Fee'}
• Month       : ${monthStr}
• Amount Paid : *₹${record.amount.toLocaleString('en-IN')}*
• In Words    : _${amtWords}_

✅ *Payment Received*
• Mode         : ${paymentMode}
• Received By  : ${record.collectedBy ?? 'Admin'}

━━━━━━━━━━━━━━━━━━━━
_This is a computer generated receipt._
_${SCHOOL_INFO.email}_`;

  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could not open WhatsApp', 'Share the PDF receipt instead?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Share PDF', onPress: () => printFeeReceipt(record, student, branding) },
    ]);
  }
}

// ─── Salary Receipt Helpers & Multi-Size Templates (58mm / 80mm / A5 / A4) ───
function getSalaryReceiptNumber(record: SalaryRecord): string {
  return record.receiptNumber ?? record.id.slice(-8).toUpperCase();
}

function buildThermalSalaryReceiptHTML(
  record: SalaryRecord,
  size: '58mm' | '80mm',
  teacher?: Teacher,
): string {
  const is58 = size === '58mm';
  const receiptNo = getSalaryReceiptNumber(record);
  const dateStr = record.paidDate ? formatDate(record.paidDate) : '—';
  const periodStr = `${record.month} ${record.year}`;
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const amtWords = toWords(record.amount);
  const statusLabel = record.status === 'paid' ? 'PAID' : 'PENDING';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
@page { size: ${is58 ? '58mm' : '80mm'} auto; margin: ${is58 ? '2mm' : '3mm'}; }
body {
  font-family: 'Courier New', Courier, monospace, Arial, sans-serif;
  background: #ffffff;
  color: #000000;
  width: ${is58 ? '54mm' : '74mm'};
  margin: 0 auto;
  padding: ${is58 ? '2px 2px 10px' : '4px 4px 12px'};
  font-size: ${is58 ? '10px' : '11.5px'};
  line-height: 1.35;
}
.center { text-align: center; }
.bold { font-weight: 700; }
.sch-name {
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '12px' : '14px'};
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  line-height: 1.2;
}
.sch-sub {
  font-size: ${is58 ? '8.5px' : '10px'};
  margin-top: 2px;
}
.title-box {
  margin: 6px 0;
  padding: 3px 0;
  border-top: 1.5px dashed #000;
  border-bottom: 1.5px dashed #000;
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '11px' : '13px'};
  font-weight: 900;
  letter-spacing: 1px;
  text-align: center;
}
.sep {
  border-top: 1px dashed #000;
  margin: 6px 0;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: 3px;
}
.row:last-child { margin-bottom: 0; }
.lbl { font-weight: 700; flex-shrink: 0; }
.val { text-align: right; word-break: break-word; }
.item-hdr {
  display: flex;
  justify-content: space-between;
  font-weight: 700;
  border-bottom: 1px dashed #000;
  padding-bottom: 3px;
  margin-bottom: 4px;
}
.total-box {
  border-top: 1.5px solid #000;
  border-bottom: 1.5px solid #000;
  padding: 5px 0;
  margin: 6px 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: Arial, sans-serif;
  font-size: ${is58 ? '12px' : '14px'};
  font-weight: 900;
}
.words {
  font-size: ${is58 ? '8.5px' : '9.5px'};
  margin-bottom: 4px;
}
.sig {
  margin-top: 18px;
  display: flex;
  justify-content: space-between;
  font-size: ${is58 ? '8px' : '9px'};
}
.sig-col {
  text-align: center;
  width: 46%;
}
.sig-line {
  border-top: 1px solid #000;
  margin-bottom: 2px;
}
.footer {
  margin-top: 8px;
  padding-top: 5px;
  border-top: 1px dashed #000;
  text-align: center;
  font-size: ${is58 ? '8px' : '9px'};
}
</style>
</head>
<body>
  <div class="center">
    <div class="sch-name">${escapeHtml(SCHOOL_INFO.name)}</div>
    <div class="sch-sub">${escapeHtml(SCHOOL_INFO.address)}</div>
    <div class="sch-sub">Ph: ${escapeHtml(SCHOOL_INFO.contact)}</div>
  </div>

  <div class="title-box">SALARY RECEIPT</div>

  <div class="row"><span class="lbl">Receipt No:</span><span class="val bold">${escapeHtml(receiptNo)}</span></div>
  <div class="row"><span class="lbl">Pay Period:</span><span class="val bold">${escapeHtml(periodStr)}</span></div>
  <div class="row"><span class="lbl">Paid Date:</span><span class="val">${escapeHtml(dateStr)}</span></div>

  <div class="sep"></div>

  <div class="row"><span class="lbl">Teacher:</span><span class="val bold">${escapeHtml(record.teacherName)}</span></div>
  ${teacher?.subject ? `<div class="row"><span class="lbl">Subject:</span><span class="val">${escapeHtml(teacher.subject)}</span></div>` : ''}
  ${teacher?.mobileNumber ? `<div class="row"><span class="lbl">Mobile:</span><span class="val">${escapeHtml(teacher.mobileNumber)}</span></div>` : ''}

  <div class="sep"></div>

  <div class="item-hdr">
    <span>Particulars</span>
    <span>Amount (Rs)</span>
  </div>
  <div class="row">
    <span>Salary (${escapeHtml(periodStr)})</span>
    <span class="val bold">${amtFmt}</span>
  </div>

  <div class="total-box">
    <span>NET PAID</span>
    <span>Rs. ${amtFmt}</span>
  </div>

  <div class="words"><span class="bold">In Words:</span> ${escapeHtml(amtWords)}</div>

  <div class="sep"></div>

  <div class="row"><span class="lbl">Pay Mode:</span><span class="val">Cash / Bank</span></div>
  <div class="row"><span class="lbl">Status:</span><span class="val bold">${statusLabel}</span></div>

  <div class="sig">
    <div class="sig-col">
      <div class="sig-line"></div>
      <div>Teacher</div>
    </div>
    <div class="sig-col">
      <div class="sig-line"></div>
      <div>Authorised</div>
    </div>
  </div>

  <div class="footer">
    <div>Computer-generated salary receipt.</div>
    <div class="bold" style="margin-top:2px;">Thank You!</div>
  </div>
</body>
</html>`;
}

function buildA5SalaryReceiptHTML(
  record: SalaryRecord,
  teacher?: Teacher,
  branding?: DocumentBranding,
): string {
  const receiptNo = getSalaryReceiptNumber(record);
  const dateStr = record.paidDate ? formatDate(record.paidDate) : '—';
  const periodStr = `${record.month} ${record.year}`;
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const amtWords = toWords(record.amount);
  const statusLabel = record.status === 'paid' ? 'PAID' : 'PENDING';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
@page { size: A5 portrait; margin: 7mm; }
body { font-family: Arial, sans-serif; background: #fff; color: #17233d; font-size: 10px; }
.page { width: 100%; max-width: 520px; margin: 0 auto; padding: 12px 14px; background: #fff; border: 1px solid #d8e1ee; border-top: 6px solid #0b2b55; }
.hdr { display: flex; align-items: center; gap: 10px; padding-bottom: 10px; }
.logo-wrap { width: 54px; height: 54px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; overflow: hidden; }
.school-info { flex: 1; }
.sch-name { font-size: 13.5px; font-weight: 900; color: #0b2b55; text-transform: uppercase; line-height: 1.18; }
.sch-row { margin-top: 3px; font-size: 8.5px; color: #59677c; }
.rhs { flex-shrink: 0; min-width: 118px; text-align: right; }
.rhs-title { color: #0b2b55; font-size: 13.5px; font-weight: 900; letter-spacing: 0.6px; margin-bottom: 5px; }
.meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; text-align: center; }
.meta-box { border: 1px solid #d7e1ee; border-radius: 4px; overflow: hidden; }
.meta-label { background: #0b2b55; color: #fff; font-size: 6.5px; font-weight: 800; padding: 3px 2px; }
.meta-value { color: #17233d; font-size: 8px; font-weight: 700; padding: 4px 2px; white-space: nowrap; }
.rule { height: 2.5px; background: linear-gradient(90deg,#0b2b55 0%,#0b2b55 78%,#d9a832 78%,#d9a832 100%); margin-bottom: 10px; }
.stu-card { border: 1px solid #d8e1ee; border-radius: 7px; display: flex; align-items: center; gap: 10px; padding: 9px 11px; margin-bottom: 10px; background: #f8fafd; }
.stu-fields { flex: 1; }
.f-row { display: flex; font-size: 9.5px; margin-bottom: 3.5px; }
.f-row:last-child { margin-bottom: 0; }
.f-lbl { font-weight: 800; color: #65748a; width: 88px; flex-shrink: 0; text-transform: uppercase; font-size: 7.8px; }
.f-sep { margin: 0 5px; color: #b48627; }
.f-val { color: #17233d; font-weight: 700; }
.mo-box { flex-shrink: 0; min-width: 82px; text-align: center; }
.mo-lbl { background: #d9a832; color: #0b2b55; font-size: 7px; font-weight: 900; padding: 3px 4px; }
.mo-val { border: 1px solid #d9a832; border-top: none; font-size: 8.5px; font-weight: 700; padding: 5px 4px; }
.fee-tbl { width: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid #d8e1ee; border-radius: 6px; overflow: hidden; }
.fee-tbl .sec-hdr th { background: #0b2b55; color: #fff; text-align: left; font-size: 9px; font-weight: 800; letter-spacing: 1.2px; padding: 6px 9px; }
.fee-tbl .col-hdr th { background: #edf2f8; color: #0b2b55; font-size: 8.5px; font-weight: 800; padding: 6px 8px; border-bottom: 1px solid #d8e1ee; }
.fee-tbl .col-hdr th:first-child { text-align: center; width: 36px; }
.fee-tbl .col-hdr th:nth-child(3), .fee-tbl .col-hdr th:nth-child(4) { text-align: right; width: 92px; }
.fee-tbl td { border-bottom: 1px solid #e7edf5; padding: 7px 8px; font-size: 9.5px; }
.fee-tbl tr:last-child td { border-bottom: none; }
.fee-tbl td:first-child { text-align: center; color: #738197; }
.fee-tbl td:nth-child(3), .fee-tbl td:nth-child(4) { text-align: right; }
.words-lbl { font-size: 7.5px; color: #738197; text-transform: uppercase; margin-bottom: 2px; }
.words-val { font-weight: 800; font-size: 9.5px; }
.total-wrap { display: flex; height: 100%; }
.total-lbl { background: #d9a832; color: #0b2b55; font-size: 7.5px; font-weight: 900; padding: 7px 7px; display: flex; align-items: center; white-space: nowrap; }
.total-amt { background: #e8f5ee; color: #087443; font-size: 12.5px; font-weight: 900; padding: 7px 9px; display: flex; align-items: center; flex: 1; justify-content: flex-end; }
.bottom { display: flex; gap: 8px; margin-top: 10px; }
.b-box { flex: 1; border: 1px solid #d8e1ee; border-radius: 6px; overflow: hidden; }
.b-hdr { padding: 6px 9px; background: #f8fafd; border-bottom: 1px solid #e4ebf4; font-size: 8.5px; font-weight: 900; color: #0b2b55; }
.b-body { padding: 7px 9px; }
.p-row { display: flex; font-size: 8.8px; margin-bottom: 4px; }
.p-row:last-child { margin-bottom: 0; }
.p-lbl { font-weight: 700; color: #738197; width: 72px; flex-shrink: 0; }
.p-val { color: #17233d; font-weight: 600; }
.note { font-size: 8.2px; color: #526176; margin-bottom: 3px; }
.sig-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; padding-top: 10px; border-top: 1px solid #d8e1ee; }
.sig-col { text-align: center; min-width: 110px; }
.sig-line { width: 105px; border-top: 1px solid #526176; margin: 0 auto 4px; }
.sig-lbl { font-size: 7.5px; color: #738197; text-transform: uppercase; }
.footer { text-align: center; margin-top: 10px; padding-top: 7px; border-top: 1px solid #e2e9f2; color: #8a96a8; font-size: 7.5px; }
</style>
</head>
<body>
<div class="page">
  <div class="hdr">
    <div class="logo-wrap">${schoolLogoHtml(branding, 54)}</div>
    <div class="school-info">
      <div class="sch-name">${escapeHtml(SCHOOL_INFO.name)}</div>
      <div class="sch-row">${escapeHtml(SCHOOL_INFO.address)}</div>
      <div class="sch-row">Contact: ${escapeHtml(SCHOOL_INFO.contact)} · ${escapeHtml(SCHOOL_INFO.email)}</div>
    </div>
    <div class="rhs">
      <div class="rhs-title">SALARY RECEIPT</div>
      <div class="meta-grid">
        <div class="meta-box"><div class="meta-label">RECEIPT NO.</div><div class="meta-value">${escapeHtml(receiptNo)}</div></div>
        <div class="meta-box"><div class="meta-label">PAY DATE</div><div class="meta-value">${escapeHtml(dateStr)}</div></div>
      </div>
    </div>
  </div>
  <div class="rule"></div>
  <div class="stu-card">
    <div class="stu-fields">
      <div class="f-row"><span class="f-lbl">Teacher Name</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(record.teacherName)}</span></div>
      ${teacher?.subject ? `<div class="f-row"><span class="f-lbl">Subject</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(teacher.subject)}</span></div>` : ''}
      ${teacher?.mobileNumber ? `<div class="f-row"><span class="f-lbl">Mobile</span><span class="f-sep">:</span><span class="f-val">${escapeHtml(teacher.mobileNumber)}</span></div>` : ''}
    </div>
    <div class="mo-box">
      <div class="mo-lbl">PAY PERIOD</div>
      <div class="mo-val">${escapeHtml(periodStr)}</div>
    </div>
  </div>
  <table class="fee-tbl">
    <tr class="sec-hdr"><th colspan="4">SALARY PAYMENT DETAILS</th></tr>
    <tr class="col-hdr">
      <th>SL</th>
      <th>PARTICULARS</th>
      <th>STATUS</th>
      <th>AMOUNT (₹)</th>
    </tr>
    <tr>
      <td>01</td>
      <td>Monthly Salary — ${escapeHtml(periodStr)}</td>
      <td style="color:#087443;font-weight:700">${statusLabel}</td>
      <td style="font-weight:700">${amtFmt}</td>
    </tr>
    <tr>
      <td colspan="2">
        <div class="words-lbl">Amount in Words:</div>
        <div class="words-val">${escapeHtml(amtWords)}</div>
      </td>
      <td colspan="2" style="padding:0;border-left:1px solid #d8e1ee;">
        <div class="total-wrap">
          <div class="total-lbl">NET PAID</div>
          <div class="total-amt">₹ ${amtFmt}</div>
        </div>
      </td>
    </tr>
  </table>
  <div class="bottom">
    <div class="b-box">
      <div class="b-hdr">PAYMENT INFORMATION</div>
      <div class="b-body">
        <div class="p-row"><span class="p-lbl">Pay Period:</span><span class="p-val">${escapeHtml(periodStr)}</span></div>
        <div class="p-row"><span class="p-lbl">Pay Date:</span><span class="p-val">${escapeHtml(dateStr)}</span></div>
        <div class="p-row"><span class="p-lbl">Pay Mode:</span><span class="p-val">Cash / Bank Transfer</span></div>
      </div>
    </div>
    <div class="b-box">
      <div class="b-hdr">IMPORTANT NOTES</div>
      <div class="b-body">
        <div class="note">• Official salary payment receipt.</div>
        <div class="note">• Salary payment completed successfully.</div>
        <div class="note">• Keep this receipt for your records.</div>
      </div>
    </div>
  </div>
  <div class="sig-row">
    <div class="sig-col">
      <div class="sig-line"></div>
      <div class="sig-lbl">Teacher's Signature</div>
    </div>
    <div class="sig-col">
      <div class="sig-line"></div>
      <div class="sig-lbl">Authorised Signature</div>
    </div>
  </div>
  <div class="footer">
    <strong>${escapeHtml(SCHOOL_INFO.name)}</strong> · ${escapeHtml(SCHOOL_INFO.email)}
  </div>
</div>
</body>
</html>`;
}

function buildA4SalaryReceiptHTML(
  record: SalaryRecord,
  teacher?: Teacher,
  branding?: DocumentBranding,
): string {
  const receiptNo = getSalaryReceiptNumber(record);
  const amtWords = toWords(record.amount);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: Arial, sans-serif; color: #17233d; background: #f4f7fb; }
  .page { max-width: 760px; margin: 0 auto; padding: 24px 22px; background: #fff; border-top: 8px solid #0b2b55; border-bottom: 1px solid #d8e1ee; }
  .header { display: flex; align-items: center; gap: 16px; padding-bottom: 16px; }
  .logo-wrap { width: 88px; height: 88px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; overflow: hidden; background: #fff; }
  .school-copy { flex: 1; }
  .eyebrow { color: #b48627; font-size: 9px; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 5px; }
  .school-name { font-size: 20px; font-weight: 900; color: #0b2b55; text-transform: uppercase; line-height: 1.2; }
  .school-sub { font-size: 10.5px; color: #59677c; margin-top: 7px; }
  .slip-title { color: #0b2b55; font-size: 22px; font-weight: 900; letter-spacing: 1px; text-align: right; white-space: nowrap; }
  .rule { height: 3px; background: linear-gradient(90deg,#0b2b55 0%,#0b2b55 78%,#d9a832 78%,#d9a832 100%); }
  .receipt-meta { display: flex; justify-content: space-between; align-items: center; margin: 14px 0 16px; padding: 10px 13px; border: 1px solid #d8e1ee; border-radius: 8px; background: #f8fafd; }
  .meta-label { color: #738197; font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: .8px; }
  .meta-value { color: #17233d; font-size: 12px; font-weight: 800; margin-top: 3px; }
  .paid-pill { color: #087443; background: #e8f5ee; border: 1px solid #b9e1ca; border-radius: 999px; padding: 6px 12px; font-size: 9px; font-weight: 900; letter-spacing: .7px; }
  .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
  .info-box { border: 1px solid #d8e1ee; border-radius: 9px; padding: 13px 14px; background: #fff; }
  .info-box h3 { color: #0b2b55; font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 2px solid #d9a832; }
  .info-row { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; margin-bottom: 7px; }
  .info-row:last-child { margin-bottom: 0; }
  .info-label { color: #738197; }
  .info-value { font-weight: 700; color: #17233d; text-align: right; }
  .salary-section { background: linear-gradient(135deg, #0b2b55 0%, #124d83 100%); border-radius: 12px; padding: 26px 20px; text-align: center; margin: 6px 0 24px; position: relative; overflow: hidden; }
  .salary-section:after { content: ''; position: absolute; width: 180px; height: 180px; border: 1px solid rgba(217,168,50,.28); border-radius: 50%; right: -65px; top: -105px; }
  .salary-label { color: #d9a832; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.8px; margin-bottom: 7px; }
  .salary-value { color: #fff; font-size: 40px; font-weight: 900; letter-spacing: .5px; }
  .period { color: rgba(255,255,255,.76); font-size: 11px; margin-top: 7px; }
  .words-pill { color: rgba(255,255,255,.88); font-size: 10.5px; margin-top: 6px; font-style: italic; }
  .status-badge { display: inline-block; background: #18a66d; color: #fff; font-size: 9px; font-weight: 900; padding: 6px 15px; border-radius: 20px; margin-top: 12px; letter-spacing: .7px; }
  .closing { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 24px; }
  .closing-box { border: 1px solid #d8e1ee; border-radius: 8px; padding: 12px 14px; background: #f8fafd; }
  .closing-label { color: #738197; font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: .7px; }
  .closing-value { color: #17233d; font-size: 11px; font-weight: 700; margin-top: 5px; }
  .footer { border-top: 1px solid #e2e9f2; padding-top: 13px; text-align: center; font-size: 9px; color: #8a96a8; line-height: 1.5; }
  .footer strong { color: #0b2b55; }
</style></head><body>
<div class="page">
<div class="header">
  <div class="logo-wrap">${schoolLogoHtml(branding, 88)}</div>
  <div class="school-copy">
    <div class="eyebrow">Official Salary Receipt</div>
    <div class="school-name">${escapeHtml(SCHOOL_INFO.name)}</div>
    <div class="school-sub">${escapeHtml(SCHOOL_INFO.address)} · ${escapeHtml(SCHOOL_INFO.contact)} · ${escapeHtml(SCHOOL_INFO.email)}</div>
  </div>
  <div class="slip-title">SALARY<br/>RECEIPT</div>
</div>
<div class="rule"></div>
<div class="receipt-meta">
  <div><div class="meta-label">Receipt number</div><div class="meta-value">${escapeHtml(receiptNo)}</div></div>
  <div><div class="meta-label">Pay period</div><div class="meta-value">${escapeHtml(record.month)} ${record.year}</div></div>
  <div class="paid-pill">✓ PAID</div>
</div>
<div class="info-grid">
  <div class="info-box">
    <h3>Teacher Details</h3>
    <div class="info-row"><span class="info-label">Name</span><span class="info-value">${escapeHtml(record.teacherName)}</span></div>
    ${teacher ? `<div class="info-row"><span class="info-label">Subject</span><span class="info-value">${escapeHtml(teacher.subject)}</span></div>` : ''}
    ${teacher ? `<div class="info-row"><span class="info-label">Mobile</span><span class="info-value">${escapeHtml(teacher.mobileNumber)}</span></div>` : ''}
  </div>
  <div class="info-box">
    <h3>Pay Period</h3>
    <div class="info-row"><span class="info-label">Month</span><span class="info-value">${escapeHtml(record.month)} ${record.year}</span></div>
    <div class="info-row"><span class="info-label">Mode</span><span class="info-value">Cash / Bank Transfer</span></div>
    <div class="info-row"><span class="info-label">Status</span><span class="info-value" style="color:#059669;font-weight:700">PAID</span></div>
  </div>
</div>
<div class="salary-section">
  <div class="salary-label">Net salary paid</div>
  <div class="salary-value">₹${record.amount.toLocaleString('en-IN')}</div>
  <div class="period">Payment for ${escapeHtml(record.month)} ${record.year}</div>
  <div class="words-pill">${escapeHtml(amtWords)}</div>
  <div class="status-badge">PAYMENT RECEIVED</div>
</div>
<div class="closing">
  <div class="closing-box">
    <div class="closing-label">Payment date</div>
    <div class="closing-value">${record.paidDate ? formatDate(record.paidDate) : '—'}</div>
  </div>
  <div class="closing-box">
    <div class="closing-label">Payment status</div>
    <div class="closing-value">Salary payment completed successfully</div>
  </div>
</div>
<div class="footer">
  <p>This is a computer-generated salary receipt. No signature required.</p>
  <p><strong>${escapeHtml(SCHOOL_INFO.name)}</strong> · ${escapeHtml(SCHOOL_INFO.email)}</p>
</div>
</div>
</body></html>`;
}

export function buildSalaryReceiptHTML(
  record: SalaryRecord,
  teacher?: Teacher,
  branding?: DocumentBranding,
  paperSize: ReceiptPaperSize = 'a4',
): string {
  if (paperSize === '58mm' || paperSize === '80mm') {
    return buildThermalSalaryReceiptHTML(record, paperSize, teacher);
  }
  if (paperSize === 'a5') {
    return buildA5SalaryReceiptHTML(record, teacher, branding);
  }
  return buildA4SalaryReceiptHTML(record, teacher, branding);
}

export function buildEscPosSalaryReceiptBase64(
  record: SalaryRecord,
  paperSize: ReceiptPaperSize,
  teacher?: Teacher,
): string {
  const cols = paperSize === '58mm' ? 32 : 48;
  const dash = '-'.repeat(cols);
  const eq = '='.repeat(cols);

  const receiptNo = getSalaryReceiptNumber(record);
  const dateStr = record.paidDate ? formatDate(record.paidDate) : '-';
  const periodStr = `${record.month} ${record.year}`;
  const amtFmt = record.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const amtWords = toWords(record.amount);
  const statusLabel = record.status === 'paid' ? 'PAID' : 'PENDING';

  const bytes: number[] = [];
  const push = (...arr: number[]) => bytes.push(...arr);
  const pushText = (line: string) => {
    const clean = toAscii(line);
    for (let i = 0; i < clean.length; i += 1) {
      bytes.push(clean.charCodeAt(i) & 0x7f);
    }
    bytes.push(0x0a);
  };

  // ESC @ (Initialize)
  push(0x1b, 0x40);
  // Center + Bold
  push(0x1b, 0x61, 0x01);
  push(0x1b, 0x45, 0x01);
  for (const line of wrapText(SCHOOL_INFO.name.toUpperCase(), cols)) pushText(line);
  push(0x1b, 0x45, 0x00);
  for (const line of wrapText(SCHOOL_INFO.address, cols)) pushText(line);
  pushText(`Ph: ${SCHOOL_INFO.contact}`);
  pushText(dash);
  push(0x1b, 0x45, 0x01);
  pushText('SALARY RECEIPT');
  push(0x1b, 0x45, 0x00);
  pushText(dash);

  // Left align details
  push(0x1b, 0x61, 0x00);
  pushText(formatRow('Receipt No:', receiptNo, cols));
  pushText(formatRow('Pay Period:', periodStr, cols));
  pushText(formatRow('Paid Date:', dateStr, cols));
  pushText(dash);
  pushText(formatRow('Teacher:', record.teacherName, cols));
  if (teacher?.subject) pushText(formatRow('Subject:', teacher.subject, cols));
  if (teacher?.mobileNumber) pushText(formatRow('Mobile:', teacher.mobileNumber, cols));
  pushText(dash);

  push(0x1b, 0x45, 0x01);
  pushText(formatRow('Particulars', 'Amount', cols));
  push(0x1b, 0x45, 0x00);
  pushText(formatRow(`Salary ${periodStr}`, `Rs.${amtFmt}`, cols));
  pushText(eq);

  // Bold Total
  push(0x1b, 0x45, 0x01);
  pushText(formatRow('NET SALARY PAID:', `Rs.${amtFmt}`, cols));
  push(0x1b, 0x45, 0x00);
  pushText(eq);

  for (const line of wrapText(`In Words: ${amtWords}`, cols)) pushText(line);
  pushText(dash);
  pushText(formatRow('Pay Mode:', 'Cash / Bank', cols));
  pushText(formatRow('Status:', statusLabel, cols));
  pushText(dash);

  // Center footer
  push(0x1b, 0x61, 0x01);
  pushText('Computer-generated salary receipt.');
  push(0x1b, 0x45, 0x01);
  pushText('Thank You!');
  push(0x1b, 0x45, 0x00);

  // Feed 4 lines + partial cut (GS V 66 0)
  push(0x1b, 0x64, 0x04);
  push(0x1d, 0x56, 0x42, 0x00);

  return bytesToBase64(bytes);
}

// ─── Public: Print / Share Salary Receipt with Paper Size & Printer Selection ─
export async function printSalaryReceiptWithOptions(
  record: SalaryRecord,
  options: FeeReceiptPrintOptions,
  teacher?: Teacher,
  branding?: DocumentBranding,
): Promise<void> {
  const paper =
    RECEIPT_PAPER_OPTIONS.find((item) => item.id === options.paperSize) ??
    RECEIPT_PAPER_OPTIONS[3];
  const html = buildSalaryReceiptHTML(record, teacher, branding, paper.id);
  const safeName = record.teacherName.replace(/\s+/g, '_');
  const filename = `SalaryReceipt_${safeName}_${record.month}_${record.year}_${paper.shortLabel}`;

  if (Platform.OS === 'web') {
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.print();
    }
    return;
  }

  // Share / Save sized PDF
  if (options.action === 'share_pdf') {
    await generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
    return;
  }

  // Wi-Fi / Network / AirPrint Printer (direct system print dialog)
  if (options.printerType === 'wifi') {
    try {
      await Print.printAsync({
        html,
        width: paper.widthPt,
        height: paper.heightPt,
      });
    } catch {
      Alert.alert(
        'Printer Unavailable',
        'Could not open the Wi-Fi print dialog. Would you like to share or save the PDF receipt instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Share PDF',
            onPress: () => {
              void generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
            },
          },
        ],
      );
    }
    return;
  }

  // Bluetooth Printer options
  const btMode: BluetoothPrintMode = options.bluetoothMode ?? 'direct_bt';

  if (btMode === 'direct_bt') {
    const base64 = buildEscPosSalaryReceiptBase64(record, paper.id, teacher);
    await deliverDirectBluetoothReceipt({
      base64,
      address: options.bluetoothAddress,
      printerName: options.bluetoothName,
      html,
      filename,
      paper,
    });
    return;
  }

  if (btMode === 'rawbt_escpos') {
    const base64 = buildEscPosSalaryReceiptBase64(record, paper.id, teacher);
    const rawbtUrl = `rawbt:base64,${base64}`;
    try {
      await Linking.openURL(rawbtUrl);
      return;
    } catch {
      Alert.alert(
        'RawBT App Not Found',
        'Direct ESC/POS Bluetooth printing uses the RawBT driver app on Android. Send the thermal-sized PDF to your installed Bluetooth printer app instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Send to Bluetooth App',
            onPress: () => {
              void generateAndSharePdf(
                html,
                `Print via Bluetooth (${paper.shortLabel})`,
                paper.widthPt,
                paper.heightPt,
              );
            },
          },
          {
            text: 'System Print',
            onPress: () => {
              void Print.printAsync({ html, width: paper.widthPt, height: paper.heightPt });
            },
          },
        ],
      );
      return;
    }
  }

  if (btMode === 'system_print') {
    try {
      await Print.printAsync({
        html,
        width: paper.widthPt,
        height: paper.heightPt,
      });
    } catch {
      await generateAndSharePdf(html, filename, paper.widthPt, paper.heightPt);
    }
    return;
  }

  // Default Bluetooth mode ('app_pdf'): generates exact thermal/page width PDF and opens Android chooser
  await generateAndSharePdf(
    html,
    `Bluetooth Print (${paper.shortLabel}) - ${filename}`,
    paper.widthPt,
    paper.heightPt,
  );
}

// ─── Public: Backward-compatible default A4 Salary Receipt Share ──────────────
export async function printSalarySlip(
  record: SalaryRecord,
  teacher?: Teacher,
  branding?: DocumentBranding,
) {
  await printSalaryReceiptWithOptions(
    record,
    { paperSize: 'a4', printerType: 'wifi', action: 'share_pdf' },
    teacher,
    branding,
  );
}

// ─── Public: Send a salary receipt message to the teacher's registered number ──
export async function shareSalaryReceiptWhatsApp(
  record: SalaryRecord,
  teacher: Teacher,
): Promise<void> {
  const digits = teacher.mobileNumber.replace(/\D/g, '');
  if (!digits) {
    Alert.alert(
      'Mobile number missing',
      'Add a registered mobile number for this teacher before sharing the receipt.',
    );
    return;
  }
  const phone = digits.length === 10 ? `91${digits}` : digits;
  const text = [
    `Salary receipt for ${record.month} ${record.year}`,
    `Teacher: ${teacher.name}`,
    `Amount: ₹${record.amount.toLocaleString('en-IN')}`,
    `Status: ${record.status === 'paid' ? 'Paid' : 'Pending'}`,
    record.paidDate ? `Paid date: ${formatDate(record.paidDate)}` : '',
    record.receiptNumber ? `Receipt: ${record.receiptNumber}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    await Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`);
  } catch {
    Alert.alert(
      'Unable to open WhatsApp',
      'Please check that WhatsApp is installed and try again.',
    );
  }
}

// ─── Internal: send ESC/POS bytes directly to a paired Android Bluetooth printer
async function deliverDirectBluetoothReceipt(params: {
  base64: string;
  address?: string;
  printerName?: string;
  html: string;
  filename: string;
  paper: ReceiptPaperOption;
}): Promise<void> {
  const { base64, address, printerName, html, filename, paper } = params;
  if (!address) {
    throw new Error('Select a paired Bluetooth printer first, or pair your printer in Bluetooth Settings.');
  }
  try {
    await printEscPosBase64ToBluetooth(address, base64);
    Alert.alert(
      'Printed Successfully',
      `Receipt sent to ${printerName || address} (${paper.shortLabel}).`,
    );
  } catch (err) {
    const reason =
      err instanceof Error && err.message
        ? err.message
        : 'Could not connect to the Bluetooth printer.';
    Alert.alert(
      'Bluetooth Print Failed',
      `${reason}\n\nMake sure the printer is powered on, loaded with paper, and paired in phone Bluetooth Settings.`,
      [
        { text: 'OK', style: 'cancel' },
        {
          text: 'Send to BT App',
          onPress: () => {
            void generateAndSharePdf(
              html,
              `Bluetooth Print (${paper.shortLabel}) - ${filename}`,
              paper.widthPt,
              paper.heightPt,
            );
          },
        },
      ],
    );
    throw err;
  }
}

// ─── Internal: generate sized PDF and open share sheet / print dialog ─────────
async function generateAndSharePdf(
  html: string,
  filename: string,
  width?: number,
  height?: number,
) {
  if (Platform.OS === 'web') {
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.print();
    }
    return;
  }
  try {
    const { uri } = await Print.printToFileAsync({
      html,
      base64: false,
      ...(width && height ? { width, height } : {}),
    });
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        dialogTitle: filename,
        UTI: 'com.adobe.pdf',
      });
    } else {
      await Print.printAsync({ uri });
    }
  } catch {
    Alert.alert('Error', 'Could not generate receipt. Please try again.');
  }
}

async function printOrShare(html: string, filename: string) {
  await generateAndSharePdf(html, filename);
}
