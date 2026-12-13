import { SCHOOL_INFO } from '@/constants/schoolInfo';
import {
  documentLogoHtml,
  principalSignatureHtml,
  escapeHtml,
} from '@/utils/documentBranding';
import { formatClassLabel } from '@/utils/studentApi';
import {
  buildOfficialSingleMarksheetHtml,
  getMarksheetGrade,
} from '@/utils/marksheetHtml';

const emptyBranding = {
  logoDataUrl: null,
  signatureDataUrl: null,
  principalSignatureDataUrl: null,
  teacherSignatureDataUrl: null,
  examInChargeSignatureDataUrl: null,
};

export function buildStudentMarksheetHtml(payload: {
  student: any;
  academicSession: string;
  result: any;
  branding?: any;
  watermarkText?: string | null;
}): string {
  const b = { ...emptyBranding, ...(payload.branding || {}) };
  const s = payload.student || {};
  const r = payload.result || {};
  const rawRows = Array.isArray(r.subjects) ? r.subjects : [];

  const subjects = rawRows.map((sub: any, idx: number) => {
    const name = String(sub.name || sub.subject || `Subject ${idx + 1}`);
    const maxMarks = Number(sub.fullMarks ?? sub.maxMarks ?? 100) || 100;
    const obtainedMarks = Number(sub.obtainedMarks ?? 0) || 0;
    return { name, obtainedMarks, maxMarks };
  });

  const computedTotal = subjects.reduce((sum: number, item: any) => sum + item.obtainedMarks, 0);
  const computedMax = subjects.reduce((sum: number, item: any) => sum + item.maxMarks, 0);
  const total = subjects.length > 0 ? computedTotal : Number(r.totalObtainedMarks ?? 0);
  const maxTotal = subjects.length > 0 ? computedMax : Number(r.totalFullMarks ?? 0);
  const percentage = maxTotal > 0 ? (total / maxTotal) * 100 : Number(r.percentage ?? 0);
  const grade = getMarksheetGrade(percentage).grade;
  const passed =
    typeof r.status === 'string'
      ? r.status.toUpperCase() === 'PASS'
      : percentage >= 30 &&
        subjects.every((sub: any) => sub.obtainedMarks >= Math.ceil(sub.maxMarks * 0.3));

  const rankNum = Number(r.rank);
  const totalStudentsNum = Number(r.totalRankedStudents);
  const totalStudents = Number.isFinite(totalStudentsNum) && totalStudentsNum > 0 ? totalStudentsNum : 1;
  const rank = Number.isFinite(rankNum) && rankNum > 0 ? rankNum : totalStudents;

  const watermarkText =
    payload.watermarkText === undefined ? 'DUPLICATE' : payload.watermarkText;

  return buildOfficialSingleMarksheetHtml(
    {
      student: {
        name: String(s.name ?? ''),
        fatherName: s.fatherName ?? null,
        motherName: s.motherName ?? null,
        class: s.class ?? null,
        section: s.section ?? null,
        admissionNo: s.admissionNo ?? null,
        rollNumber: s.rollNumber ?? null,
        dateOfBirth: s.dateOfBirth ?? null,
      },
      examName: String(r.examName || 'Examination'),
      className: String(r.className || s.class || ''),
      subjects,
      total,
      maxTotal,
      percentage,
      grade,
      rank,
      totalStudents,
      passed,
      customRemark: typeof r.remarks === 'string' ? r.remarks : null,
    },
    b,
    payload.academicSession,
    { watermarkText },
  );
}

function parseAdmitDate(value: unknown): Date | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const isoParts = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  const localParts = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  const date = isoParts
    ? new Date(Number(isoParts[1]), Number(isoParts[2]) - 1, Number(isoParts[3]))
    : localParts
      ? new Date(Number(localParts[3]), Number(localParts[2]) - 1, Number(localParts[1]))
      : new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  if (
    isoParts &&
    (date.getFullYear() !== Number(isoParts[1]) ||
      date.getMonth() !== Number(isoParts[2]) - 1 ||
      date.getDate() !== Number(isoParts[3]))
  ) {
    return null;
  }
  if (
    localParts &&
    (date.getFullYear() !== Number(localParts[3]) ||
      date.getMonth() !== Number(localParts[2]) - 1 ||
      date.getDate() !== Number(localParts[1]))
  ) {
    return null;
  }
  return date;
}

function fmtAdmitDate(d: unknown): string {
  const date = parseAdmitDate(d);
  if (!date) return '—';
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function calcAdmitAge(dob: unknown): number {
  const b = parseAdmitDate(dob);
  if (!b) return 0;
  const t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--;
  return Math.max(0, a);
}

function getAdmitNoDeterministic(studentId: string, examId: string): string {
  const hash = Math.abs(
    (studentId + examId)
      .split('')
      .reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0),
  );
  return `AC${hash.toString().padStart(8, '0').slice(0, 8)}`;
}

function formatAdmitAcademicYear(raw?: string): string {
  const clean = String(raw ?? '').trim();
  const shortMatch = clean.match(/^(\d{4})[-–](\d{2})$/);
  if (shortMatch) {
    const startYear = Number(shortMatch[1]);
    return `${startYear}–${startYear + 1}`;
  }
  if (clean) return clean.replace(/-/g, '–');
  const y = new Date().getFullYear();
  return new Date().getMonth() >= 3 ? `${y}–${y + 1}` : `${y - 1}–${y}`;
}

function buildAdmitSignatureHtml(
  label: string,
  branding: typeof emptyBranding,
  color: string,
  kind: 'principal' | 'student',
): string {
  const signature = kind === 'principal' ? principalSignatureHtml(branding, 112, 34) : '';
  return `<div style="text-align:center;flex:1;min-width:0">
    <div style="height:48px;margin:0 10px 2px;display:flex;align-items:flex-end;justify-content:center;border-bottom:1.5px solid ${color};overflow:hidden">
      ${signature}
    </div>
    <div style="font-size:10px;color:${color};font-weight:700;margin-top:5px;line-height:1.2">${escapeHtml(label)}</div>
  </div>`;
}

const ADMIN_ADMIT_INSTRUCTIONS = [
  'Bring this Admit Card to the examination hall. Entry is not permitted without it.',
  'Report at least 15 minutes before the scheduled examination time.',
  'Mobile phones, smartwatches, and electronic devices are strictly prohibited.',
  'Books, notes, or any written material are not allowed inside the hall.',
];

export function buildStudentAdmitCardHtml(payload: {
  student: any;
  exam: any;
  academicSession: string;
  branding?: any;
  verifiedAt?: string;
}): string {
  const b = { ...emptyBranding, ...(payload.branding || {}) };
  const s = payload.student || {};
  const e = payload.exam || {};
  const rawSchedule: any[] = Array.isArray(e.schedule) ? e.schedule : [];
  const rawSubjects: string[] = Array.isArray(e.subjects)
    ? e.subjects.map((sub: any) => (typeof sub === 'string' ? sub : String(sub?.name || sub?.subject || ''))).filter(Boolean)
    : [];

  const subjectNames =
    rawSubjects.length > 0
      ? rawSubjects
      : rawSchedule.map((row: any) => String(row?.subject || row?.name || '')).filter(Boolean);

  const schedule = subjectNames
    .map((subject, originalIndex) => {
      const configured = rawSchedule.find(
        (item: any) => String(item?.subject || item?.name || '').toLowerCase() === subject.toLowerCase(),
      );
      const legacyTime =
        typeof configured?.time === 'string'
          ? configured.time.split(/\s+[–—-]\s+/)
          : [];
      return {
        subject,
        date: configured?.date || e.date || '—',
        startTime: configured?.startTime || legacyTime[0] || '—',
        endTime: configured?.endTime || legacyTime[1] || '—',
        maxMarks: configured?.maxMarks ?? e.maxMarks ?? 100,
        originalIndex,
      };
    })
    .sort((a, bRow) => {
      const aTime = parseAdmitDate(a.date)?.getTime() ?? Number.POSITIVE_INFINITY;
      const bTime = parseAdmitDate(bRow.date)?.getTime() ?? Number.POSITIVE_INFINITY;
      return aTime - bTime || a.originalIndex - bRow.originalIndex;
    })
    .map(({ originalIndex: _originalIndex, ...row }, idx) => ({
      ...row,
      serialNo: idx + 1,
    }));

  const acYear = formatAdmitAcademicYear(payload.academicSession);
  const admitNo = getAdmitNoDeterministic(String(s.id || ''), String(e.id || ''));
  const studentName = String(s.name || '');
  const studentClass = String(s.class || '');
  const studentClassDisplay = s.section ? `${studentClass} (${s.section})` : studentClass || '—';
  const studentRoll = String(s.rollNumber || '');
  const examName = String(e.name || 'Examination');

  const qrData = encodeURIComponent(
    `${studentName}|Class:${studentClass}|Roll:${studentRoll}|${examName}|${admitNo}`,
  );
  const logo = b.logoDataUrl
    ? documentLogoHtml(b, 62, 62)
    : `<span style="color:#102C55;font-size:18px;font-weight:800;font-family:Arial">DAK</span>`;

  const ageVal = calcAdmitAge(s.dateOfBirth);
  const candidateDetailsHtml = [
    ['Father’s Name', s.fatherName || '—'],
    ['Mother’s Name', s.motherName || '—'],
    ['Date of Birth', fmtAdmitDate(s.dateOfBirth)],
    ['Roll Number', studentRoll || '—'],
    ['Age', `${ageVal} Years`],
  ]
    .map(
      ([label, value]) => `
    <div style="display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #EEF2F7;font-size:11px">
      <span style="color:#728198;width:92px">${escapeHtml(label)}</span>
      <strong style="color:#1D3557">${escapeHtml(value)}</strong>
    </div>`,
    )
    .join('');

  const scheduleRowsHtml = schedule
    .map(
      (row, i) => `
    <tr style="background:${i % 2 === 0 ? '#F9FBFD' : '#fff'}">
      <td style="width:42px;padding:7px 8px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#64748B;text-align:center;font-weight:700">${row.serialNo}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#1E293B;font-weight:600">${escapeHtml(row.subject)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${escapeHtml(fmtAdmitDate(row.date))}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${escapeHtml(row.startTime)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151">${escapeHtml(row.endTime)}</td>
      <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#374151;text-align:center">${escapeHtml(row.maxMarks)}</td>
    </tr>`,
    )
    .join('');

  const signaturesHtml = [
    { label: 'Principal / Head', kind: 'principal' as const },
    { label: "Student's Signature", kind: 'student' as const },
  ]
    .map((sig) => buildAdmitSignatureHtml(sig.label, b, '#102C55', sig.kind))
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<title>Admit Card – ${escapeHtml(studentName)}</title>
<style>
  @page{size:A4;margin:0}
  *{margin:0;padding:0;box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;background:#DFE7F1;color:#10213F;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .pg{width:calc(210mm - 16mm);height:calc(297mm - 16mm);background:#fff;margin:8mm auto;position:relative;overflow:hidden;padding:0;box-sizing:border-box;page-break-inside:avoid;break-inside:avoid}
  .inner{position:absolute;inset:0;border:1px solid #D8C28B;pointer-events:none;z-index:10}
  .section{margin:0 40px 20px;border:1px solid #CBD7E5;border-radius:4px;overflow:hidden}
  @media print{body{background:#fff;margin:0;padding:0}.pg{border:0;overflow:hidden;page-break-after:avoid;break-after:avoid}.section{break-inside:avoid;page-break-inside:avoid}tr{break-inside:avoid;page-break-inside:avoid}}
</style></head><body><div class="pg page"><div class="inner"></div>
  <header style="background:#102C55;color:#fff;padding:28px 40px 24px;position:relative">
    <div style="position:absolute;right:36px;top:26px;width:90px;height:90px;border:1px solid rgba(221,195,119,.4);border-radius:50%"></div>
    <div style="position:absolute;right:50px;top:40px;width:62px;height:62px;border:1px solid rgba(221,195,119,.25);border-radius:50%"></div>
    <div style="display:flex;align-items:center;gap:18px;position:relative">
      <div style="width:68px;height:68px;border:1px solid #D9BD70;border-radius:12px;background:#F8F1DF;display:flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden">${logo}</div>
      <div style="flex:1">
        <div style="font-size:10px;letter-spacing:2px;color:#D9BD70;font-weight:700;margin-bottom:6px">EXAMINATION DOCUMENT</div>
        <div style="font-size:18px;font-weight:800;letter-spacing:.25px">${escapeHtml(SCHOOL_INFO.name)}</div>
        <div style="font-size:10.5px;color:#C8D4E4;margin-top:6px">${escapeHtml(SCHOOL_INFO.address)}</div>
      </div>
    </div>
    <div style="margin-top:24px;display:flex;justify-content:space-between;align-items:end;position:relative">
      <div><div style="font-size:14px;font-weight:800;color:#C8D4E4;letter-spacing:1.2px">${escapeHtml(examName)} · ${escapeHtml(acYear)}</div><div style="font-size:29px;font-weight:800;margin-top:7px">ADMIT CARD</div></div>
    </div>
  </header>
  <div style="height:6px;background:#D9BD70"></div>
  <section style="margin:18px 40px 14px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
    ${[
      ['CANDIDATE', studentName || '—'],
      ['CLASS / SECTION', studentClassDisplay],
      ['ADMIT NUMBER', admitNo],
    ]
      .map(
        ([label, value]) => `
      <div style="padding:12px 14px;border:1px solid #D8E1ED;background:#F6F9FC;border-radius:3px">
        <div style="font-size:9px;color:#728198;letter-spacing:1.2px;font-weight:700">${escapeHtml(label)}</div>
        <div style="margin-top:6px;font-size:14px;color:#102C55;font-weight:800">${escapeHtml(value)}</div>
      </div>`,
      )
      .join('')}
  </section>
  <section class="section" style="margin-bottom:14px">
    <div style="padding:11px 15px;background:#EDF3F9;border-bottom:1px solid #CBD7E5;display:flex;justify-content:space-between;align-items:center">
      <div style="color:#102C55;font-size:12px;font-weight:800;letter-spacing:1px">CANDIDATE DETAILS</div>
      <div style="font-size:9px;color:#728198;letter-spacing:1.1px">IDENTITY VERIFIED BY SCHOOL</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;padding:14px 16px;column-gap:32px">${candidateDetailsHtml}</div>
  </section>
  <section class="section">
    <div style="padding:11px 15px;background:#102C55;color:#fff;display:flex;justify-content:space-between;align-items:center">
      <div style="font-size:12px;font-weight:800;letter-spacing:1px">EXAMINATION SCHEDULE</div>
      <div style="color:#D9BD70;font-size:9px;letter-spacing:1.1px">REPORT 15 MINUTES EARLY</div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:10.5px">
      <thead><tr style="background:#F5F8FB">${['S.No', 'Subject', 'Date', 'Start', 'End', 'Marks'].map((h, i) => `<th style="text-align:${i === 0 ? 'center' : 'left'};${i === 0 ? 'width:42px;' : ''}padding:8px 10px;color:#5E6F87;font-size:9px;letter-spacing:.7px;text-transform:uppercase">${h}</th>`).join('')}</tr></thead>
      <tbody>${scheduleRowsHtml}</tbody>
    </table>
  </section>
  <section style="margin:0 40px 12px;padding:10px 16px;border-left:4px solid #D9BD70;background:#F8F5ED;break-inside:avoid;page-break-inside:avoid">
    <div style="color:#102C55;font-size:11px;font-weight:800;letter-spacing:.8px;margin-bottom:8px">CANDIDATE INSTRUCTIONS</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;column-gap:24px">
      ${ADMIN_ADMIT_INSTRUCTIONS.map(
        (ins, i) =>
          `<div style="display:flex;gap:7px;color:#50627A;font-size:10.5px;line-height:1.55;margin-bottom:4px"><span style="color:#B18B35;font-weight:800">${String(i + 1).padStart(2, '0')}</span>${escapeHtml(ins)}</div>`,
      ).join('')}
    </div>
  </section>
  <footer class="admit-footer" style="position:absolute;left:40px;right:40px;bottom:28px;padding:0;display:flex;align-items:flex-end;gap:20px;z-index:2">
    <div style="width:92px;height:92px;padding:5px;border:1px solid #BFCDDD;border-radius:3px;display:flex;align-items:center;justify-content:center;flex-direction:column;flex:0 0 auto;color:#102C55;font-size:8px;font-weight:800;letter-spacing:.4px;line-height:1;background:#F6F9FC;box-sizing:border-box">
      <img src="https://api.qrserver.com/v1/create-qr-code/?size=82x82&color=102c55&bgcolor=f6f9fc&data=${qrData}" width="80" height="80" style="display:block;width:80px;height:80px;object-fit:contain;flex:0 0 auto" alt="QR" onerror="this.style.display='none'" />
      <span style="font-size:8px;margin-top:2px">QR VERIFY</span>
    </div>
    <div style="flex:1;display:flex;align-items:flex-end;gap:28px;padding-bottom:2px">${signaturesHtml}</div>
  </footer>
  <div style="position:absolute;left:40px;right:40px;bottom:8px;padding:7px 0 0;border-top:1px solid #D9BD70;display:flex;justify-content:space-between;color:#8290A3;font-size:8px;z-index:2">
    <span>Issued by the Examination Office · ${escapeHtml(admitNo)}</span><span>School seal &amp; signature required</span>
  </div>
</div></body></html>`;
}

export function buildStudentFeeReceiptHtml(payload: {
  student: any;
  payment: any;
  summary: any;
  branding?: any;
}): string {
  const b = { ...emptyBranding, ...(payload.branding || {}) };
  const s = payload.student || {};
  const p = payload.payment || {};
  const sum = payload.summary || {};
  const logo = documentLogoHtml(b, 58, 58);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Fee Receipt - ${escapeHtml(p.receiptNumber || p.receiptNo || p.id)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0F172A; }
  .page { width: 186mm; margin: 0 auto; padding: 12mm; border: 2px solid #0c1f4a; border-radius: 10px; box-sizing: border-box; }
  .top { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #c8a040; padding-bottom: 10px; }
  .title { flex: 1; text-align: center; }
  .title h1 { margin: 0; font-size: 18px; color: #0c1f4a; }
  .title p { margin: 3px 0 0; font-size: 11px; color: #475569; }
  .pill { margin: 12px auto; background: #047857; color: #fff; padding: 6px 18px; border-radius: 999px; font-weight: 800; font-size: 12.5px; width: fit-content; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  td { padding: 8px 10px; border: 1px solid #CBD5E1; }
  .lbl { background: #F1F5F9; font-weight: 700; width: 30%; color: #334155; }
  .amt { font-size: 18px; font-weight: 800; color: #047857; }
</style>
</head>
<body>
  <div class="page">
    <div class="top">
      <div style="width:64px;">${logo}</div>
      <div class="title">
        <h1>${escapeHtml(SCHOOL_INFO.name)}</h1>
        <p>${escapeHtml(SCHOOL_INFO.address)}</p>
      </div>
      <div style="width:64px;"></div>
    </div>
    <div class="pill">OFFICIAL FEE PAYMENT RECEIPT</div>
    <table>
      <tr><td class="lbl">Receipt Number</td><td style="font-weight:700;">${escapeHtml(p.receiptNumber || p.receiptNo || p.id)}</td></tr>
      <tr><td class="lbl">Student Name</td><td style="font-weight:700;">${escapeHtml(s.name)}</td></tr>
      <tr><td class="lbl">Class & Roll No.</td><td>${escapeHtml(formatClassLabel(s.class, s.section))} • Roll ${escapeHtml(s.rollNumber || '—')}</td></tr>
      <tr><td class="lbl">Payment Date</td><td>${escapeHtml(p.date || '—')}</td></tr>
      <tr><td class="lbl">Fee Description</td><td>${escapeHtml(p.feeTypeName || p.month || 'School Fee')}</td></tr>
      <tr><td class="lbl">Payment Mode</td><td>${escapeHtml(p.paymentMethod || p.mode || 'Cash')}</td></tr>
      <tr><td class="lbl">Amount Paid</td><td class="amt">₹${Number(p.amount || 0).toLocaleString('en-IN')}</td></tr>
      <tr><td class="lbl">Account Summary</td><td>Total Applicable: ₹${Number(sum.totalApplicableFees || 0).toLocaleString('en-IN')} | Paid: ₹${Number(sum.totalPaid || 0).toLocaleString('en-IN')} | Pending: ₹${Number(sum.pendingAmount || 0).toLocaleString('en-IN')}</td></tr>
    </table>
    <p style="margin-top:20px;font-size:11px;color:#64748B;text-align:center;">Computer-generated school fee receipt • ${escapeHtml(SCHOOL_INFO.name)}</p>
  </div>
</body>
</html>`;
}
