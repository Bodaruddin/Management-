import { SCHOOL_INFO } from '@/constants/schoolInfo';
import {
  documentLogoHtml,
  examInChargeSignatureHtml,
  principalSignatureHtml,
  teacherSignatureHtml,
  escapeHtml,
} from '@/utils/documentBranding';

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
}): string {
  const b = { ...emptyBranding, ...(payload.branding || {}) };
  const s = payload.student || {};
  const r = payload.result || {};
  const rows = Array.isArray(r.subjects) ? r.subjects : [];
  const logo = documentLogoHtml(b, 68, 68);
  const principalSig = principalSignatureHtml(b, 118, 36);
  const teacherSig = teacherSignatureHtml(b, 118, 36);
  const examSig = examInChargeSignatureHtml(b, 118, 36);

  const subjectRowsHtml = rows
    .map(
      (sub: any, idx: number) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="font-weight:600;color:#0F172A;">${escapeHtml(sub.name)}</td>
        <td style="text-align:center;">${escapeHtml(sub.fullMarks)}</td>
        <td style="text-align:center;">${escapeHtml(sub.passMarks)}</td>
        <td style="text-align:center;font-weight:700;color:#1E3A8A;">${escapeHtml(sub.obtainedMarks)}</td>
        <td style="text-align:center;font-weight:700;">${escapeHtml(sub.grade)}</td>
        <td style="text-align:center;color:${sub.passed ? '#047857' : '#DC2626'};font-weight:700;">${sub.passed ? 'PASS' : 'FAIL'}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Marksheet - ${escapeHtml(s.name)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: #ffffff; color: #0F172A; }
  .page {
    width: 190mm; min-height: 274mm; margin: 0 auto; padding: 12mm; box-sizing: border-box;
    border: 3px double #1E3A8A; border-radius: 10px; position: relative; background: #fff;
  }
  .top { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #C8A040; padding-bottom: 12px; }
  .school-title { flex: 1; text-align: center; }
  .school-title h1 { margin: 0; font-size: 20px; color: #0F2456; letter-spacing: 0.4px; }
  .school-title p { margin: 4px 0 0; font-size: 11.5px; color: #475569; }
  .ribbon {
    margin: 14px auto; text-align: center; background: #1E3A8A; color: #fff;
    padding: 8px 18px; border-radius: 999px; font-weight: 800; font-size: 13px; letter-spacing: 0.8px;
    width: fit-content;
  }
  .meta { width: 100%; border-collapse: collapse; margin: 12px 0 16px; font-size: 12.5px; }
  .meta td { padding: 6px 10px; border: 1px solid #CBD5E1; }
  .meta .lbl { background: #F1F5F9; font-weight: 700; color: #334155; width: 18%; }
  .marks { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  .marks th { background: #1E3A8A; color: #fff; padding: 9px 8px; border: 1px solid #1E3A8A; }
  .marks td { padding: 8px; border: 1px solid #CBD5E1; }
  .marks tr:nth-child(even) td { background: #F8FAFC; }
  .summary-grid { display: flex; gap: 10px; margin-top: 16px; }
  .summary-box {
    flex: 1; border: 1px solid #CBD5E1; border-radius: 8px; padding: 10px; text-align: center;
    background: #F8FAFC;
  }
  .summary-box .k { font-size: 11px; color: #64748B; text-transform: uppercase; font-weight: 700; }
  .summary-box .v { font-size: 17px; font-weight: 800; color: #0F2456; margin-top: 4px; }
  .sigs { display: flex; justify-content: space-between; margin-top: 42px; text-align: center; font-size: 12px; }
  .sig-col { width: 30%; }
  .sig-line { border-top: 1px solid #334155; margin-top: 6px; padding-top: 5px; font-weight: 700; color: #1E293B; }
  .footer-note { margin-top: 22px; text-align: center; font-size: 10.5px; color: #64748B; }
</style>
</head>
<body>
  <div class="page">
    <div class="top">
      <div style="width:74px;">${logo}</div>
      <div class="school-title">
        <h1>${escapeHtml(SCHOOL_INFO.name)}</h1>
        <p>${escapeHtml(SCHOOL_INFO.address)}</p>
        <p>Contact: ${escapeHtml(SCHOOL_INFO.contact)} | Email: ${escapeHtml(SCHOOL_INFO.email)}</p>
      </div>
      <div style="width:74px;"></div>
    </div>

    <div class="ribbon">STATEMENT OF MARKS — ${escapeHtml(r.examName || 'EXAMINATION')} (${escapeHtml(payload.academicSession)})</div>

    <table class="meta">
      <tr>
        <td class="lbl">Student Name</td>
        <td style="font-weight:700;">${escapeHtml(s.name)}</td>
        <td class="lbl">Class / Sec</td>
        <td>${escapeHtml(s.class)}${s.section ? ` (${escapeHtml(s.section)})` : ''}</td>
      </tr>
      <tr>
        <td class="lbl">Father's Name</td>
        <td>${escapeHtml(s.fatherName || '—')}</td>
        <td class="lbl">Roll No.</td>
        <td style="font-weight:700;">${escapeHtml(s.rollNumber || '—')}</td>
      </tr>
      <tr>
        <td class="lbl">Mother's Name</td>
        <td>${escapeHtml(s.motherName || '—')}</td>
        <td class="lbl">Admission No.</td>
        <td>${escapeHtml(s.admissionNo || '—')}</td>
      </tr>
    </table>

    <table class="marks">
      <thead>
        <tr>
          <th style="width:8%;">Sl.</th>
          <th style="text-align:left;">Subject</th>
          <th style="width:12%;">Full Marks</th>
          <th style="width:12%;">Pass Marks</th>
          <th style="width:14%;">Obtained</th>
          <th style="width:10%;">Grade</th>
          <th style="width:12%;">Status</th>
        </tr>
      </thead>
      <tbody>
        ${subjectRowsHtml}
      </tbody>
    </table>

    <div class="summary-grid">
      <div class="summary-box">
        <div class="k">Total Marks</div>
        <div class="v">${escapeHtml(r.totalObtainedMarks)} / ${escapeHtml(r.totalFullMarks)}</div>
      </div>
      <div class="summary-box">
        <div class="k">Percentage</div>
        <div class="v">${escapeHtml(r.percentage)}%</div>
      </div>
      <div class="summary-box">
        <div class="k">Grade</div>
        <div class="v">${escapeHtml(r.grade)}</div>
      </div>
      <div class="summary-box">
        <div class="k">Result</div>
        <div class="v" style="color:${r.status === 'PASS' ? '#047857' : '#DC2626'};">${escapeHtml(r.status)}</div>
      </div>
    </div>

    ${r.remarks ? `<p style="margin-top:14px;font-size:12.5px;"><strong>Remarks:</strong> ${escapeHtml(r.remarks)}</p>` : ''}

    <div class="sigs">
      <div class="sig-col">
        ${teacherSig}
        <div class="sig-line">Class Teacher</div>
      </div>
      <div class="sig-col">
        ${examSig}
        <div class="sig-line">Exam In-Charge</div>
      </div>
      <div class="sig-col">
        ${principalSig}
        <div class="sig-line">Principal</div>
      </div>
    </div>

    <div class="footer-note">Digitally verified official marksheet generated from Student Portal • ${escapeHtml(SCHOOL_INFO.name)}</div>
  </div>
</body>
</html>`;
}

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
  const schedule = Array.isArray(e.schedule) ? e.schedule : [];
  const subjects = Array.isArray(e.subjects) ? e.subjects : [];
  const logo = documentLogoHtml(b, 64, 64);
  const principalSig = principalSignatureHtml(b, 118, 36);
  const examSig = examInChargeSignatureHtml(b, 118, 36);

  const scheduleRows = (schedule.length > 0
    ? schedule
    : subjects.map((sub: any) => ({
        subject: typeof sub === 'string' ? sub : sub.name,
        date: e.date || 'As Scheduled',
        time: '09:00 AM',
      }))
  )
    .map(
      (row: any, idx: number) => `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td style="font-weight:700;color:#0F172A;">${escapeHtml(row.subject || row.name)}</td>
        <td style="text-align:center;">${escapeHtml(row.date || 'TBA')}</td>
        <td style="text-align:center;">${escapeHtml(row.time || 'TBA')}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Admit Card - ${escapeHtml(s.name)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: #fff; color: #0F172A; }
  .page {
    width: 190mm; margin: 0 auto; padding: 12mm; box-sizing: border-box;
    border: 3px solid #1E3A8A; border-radius: 12px;
  }
  .top { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #C8A040; padding-bottom: 10px; }
  .title { flex: 1; text-align: center; }
  .title h1 { margin: 0; font-size: 19px; color: #0F2456; }
  .title p { margin: 3px 0 0; font-size: 11px; color: #475569; }
  .badge {
    margin: 12px auto; text-align: center; background: #0F2456; color: #FDE68A;
    padding: 7px 20px; border-radius: 999px; font-weight: 800; font-size: 13px; width: fit-content;
    letter-spacing: 0.8px;
  }
  .student-wrap { display: flex; gap: 14px; align-items: flex-start; margin-top: 10px; }
  .meta { flex: 1; border-collapse: collapse; font-size: 12.5px; }
  .meta td { padding: 6px 9px; border: 1px solid #CBD5E1; }
  .meta .lbl { background: #EFF6FF; font-weight: 700; color: #1E3A8A; width: 26%; }
  .photo-box {
    width: 96px; height: 112px; border: 1.5px solid #1E3A8A; border-radius: 8px;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
    background: #F8FAFC; font-size: 11px; color: #64748B; text-align: center;
  }
  .photo-box img { width: 100%; height: 100%; object-fit: cover; }
  .sched { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
  .sched th { background: #1E3A8A; color: #fff; padding: 8px; border: 1px solid #1E3A8A; }
  .sched td { padding: 7px 8px; border: 1px solid #CBD5E1; }
  .rules {
    margin-top: 14px; padding: 10px 14px; background: #F8FAFC; border: 1px solid #E2E8F0;
    border-radius: 8px; font-size: 11.5px; line-height: 1.6;
  }
  .sigs { display: flex; justify-content: space-between; margin-top: 34px; text-align: center; font-size: 12px; }
  .sig-col { width: 38%; }
  .sig-line { border-top: 1px solid #334155; margin-top: 6px; padding-top: 4px; font-weight: 700; }
  .verified { margin-top: 16px; text-align: center; font-size: 10.5px; color: #047857; font-weight: 700; }
</style>
</head>
<body>
  <div class="page">
    <div class="top">
      <div style="width:70px;">${logo}</div>
      <div class="title">
        <h1>${escapeHtml(SCHOOL_INFO.name)}</h1>
        <p>${escapeHtml(SCHOOL_INFO.address)}</p>
        <p>Academic Session: ${escapeHtml(payload.academicSession)}</p>
      </div>
      <div style="width:70px;"></div>
    </div>

    <div class="badge">EXAMINATION ADMIT CARD — ${escapeHtml(e.name)}</div>

    <div class="student-wrap">
      <table class="meta">
        <tr><td class="lbl">Student Name</td><td style="font-weight:700;">${escapeHtml(s.name)}</td></tr>
        <tr><td class="lbl">Father's Name</td><td>${escapeHtml(s.fatherName || '—')}</td></tr>
        <tr><td class="lbl">Class & Section</td><td>${escapeHtml(s.class)}${s.section ? ` (${escapeHtml(s.section)})` : ''}</td></tr>
        <tr><td class="lbl">Roll Number</td><td style="font-weight:800;color:#1E3A8A;">${escapeHtml(s.rollNumber || '—')}</td></tr>
        <tr><td class="lbl">Admission No.</td><td>${escapeHtml(s.admissionNo || '—')}</td></tr>
      </table>
      <div class="photo-box">
        ${s.photo ? `<img src="${escapeHtml(s.photo)}" alt="Student" />` : 'Student<br/>Photo'}
      </div>
    </div>

    <table class="sched">
      <thead>
        <tr>
          <th style="width:10%;">Sl.</th>
          <th style="text-align:left;">Subject</th>
          <th style="width:24%;">Exam Date</th>
          <th style="width:24%;">Timing</th>
        </tr>
      </thead>
      <tbody>${scheduleRows}</tbody>
    </table>

    <div class="rules">
      <strong>Important Instructions for Candidates:</strong><br/>
      1. Bring this Admit Card to the examination hall for every paper.<br/>
      2. Report to the school campus at least 20 minutes before examination start time.<br/>
      3. Electronic gadgets and unauthorized materials are strictly prohibited.
    </div>

    <div class="sigs">
      <div class="sig-col">
        ${examSig}
        <div class="sig-line">Exam In-Charge</div>
      </div>
      <div class="sig-col">
        ${principalSig}
        <div class="sig-line">Principal</div>
      </div>
    </div>

    <div class="verified">Fee Clearance & Eligibility Verified by School Server (${escapeHtml(payload.verifiedAt ? new Date(payload.verifiedAt).toLocaleDateString() : new Date().toLocaleDateString())})</div>
  </div>
</body>
</html>`;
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
  .page { width: 186mm; margin: 0 auto; padding: 12mm; border: 2px solid #1E3A8A; border-radius: 10px; box-sizing: border-box; }
  .top { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #C8A040; padding-bottom: 10px; }
  .title { flex: 1; text-align: center; }
  .title h1 { margin: 0; font-size: 18px; color: #0F2456; }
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
      <tr><td class="lbl">Class & Roll No.</td><td>${escapeHtml(s.class)} • Roll ${escapeHtml(s.rollNumber || '—')}</td></tr>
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
