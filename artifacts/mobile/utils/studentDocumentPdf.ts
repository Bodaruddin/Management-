import { SCHOOL_INFO } from '@/constants/schoolInfo';
import {
  documentLogoHtml,
  examInChargeSignatureHtml,
  principalSignatureHtml,
  teacherSignatureHtml,
  escapeHtml,
} from '@/utils/documentBranding';
import { computeSubjectGrade, formatClassLabel } from '@/utils/studentApi';

const emptyBranding = {
  logoDataUrl: null,
  signatureDataUrl: null,
  principalSignatureDataUrl: null,
  teacherSignatureDataUrl: null,
  examInChargeSignatureDataUrl: null,
};

function goldCornerSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="46" height="46" viewBox="0 0 48 48">
    <path d="M2,2 L26,2 L26,6 L6,6 L6,26 L2,26 Z" fill="#c8a040"/>
    <path d="M9,9 L20,9 L20,11.5 L11.5,11.5 L11.5,20 L9,20 Z" fill="#0c1f4a"/>
    <circle cx="15" cy="15" r="2.2" fill="#c8a040"/>
  </svg>`;
}

function defaultCrestSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 115 115">
    <defs>
      <path id="ta" d="M 12,57.5 A 45.5,45.5 0 1,0 103,57.5"/>
      <path id="ba" d="M 18,57.5 A 39.5,39.5 0 0,0 97,57.5"/>
    </defs>
    <circle cx="57.5" cy="57.5" r="54" fill="#0c1f4a" stroke="#c8a040" stroke-width="3"/>
    <circle cx="57.5" cy="57.5" r="45" fill="none" stroke="#c8a040" stroke-width="1" stroke-dasharray="3,2"/>
    <text font-size="7.5" fill="#c8a040" font-family="Arial,sans-serif" font-weight="bold" letter-spacing="0.6">
      <textPath href="#ta" startOffset="50%" text-anchor="middle">DR. APJ KALAM JATIYA VIDYALAYA</textPath>
    </text>
    <text x="57.5" y="40" text-anchor="middle" font-size="7.5" fill="#c8a040" font-family="Arial,sans-serif" font-weight="bold" letter-spacing="1.4">ESTD 2016</text>
    <line x1="38" y1="45" x2="77" y2="45" stroke="#c8a040" stroke-width="0.8"/>
    <text x="57.5" y="65" text-anchor="middle" font-size="22" fill="#ffffff">★</text>
    <line x1="38" y1="71" x2="77" y2="71" stroke="#c8a040" stroke-width="0.8"/>
    <text font-size="8.5" fill="#c8a040" font-family="Arial,sans-serif" font-weight="bold" letter-spacing="2.5">
      <textPath href="#ba" startOffset="50%" text-anchor="middle">BUNDURA</textPath>
    </text>
  </svg>`;
}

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
  const logoHtml = b.logoDataUrl ? documentLogoHtml(b, 108, 108) : defaultCrestSvg();
  const principalSig = principalSignatureHtml(b, 124, 38);
  const teacherSig = teacherSignatureHtml(b, 124, 38);
  const examSig = examInChargeSignatureHtml(b, 124, 38);
  const classSecLabel = formatClassLabel(s.class, s.section);

  const qrPayload = encodeURIComponent(
    `${SCHOOL_INFO.name} | ${s.name || ''} | ${classSecLabel} | Roll:${s.rollNumber || ''} | ${r.examName || ''} | ${r.totalObtainedMarks ?? 0}/${r.totalFullMarks ?? 0} (${r.percentage ?? 0}%) | ${r.status || ''}`,
  );
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${qrPayload}`;

  const totalPassMarks = rows.reduce((sum: number, sub: any) => sum + (Number(sub.passMarks) || 0), 0);

  const subjectRowsHtml = rows
    .map((sub: any, idx: number) => {
      const subName = sub.name || sub.subject || `Subject ${idx + 1}`;
      const fullMarks = Number(sub.fullMarks ?? 100);
      const passMarks = Number(sub.passMarks ?? Math.ceil(fullMarks * 0.3));
      const obtainedMarks = Number(sub.obtainedMarks ?? 0);
      const passed = typeof sub.passed === 'boolean' ? sub.passed : obtainedMarks >= passMarks;
      const grade = sub.grade || computeSubjectGrade(obtainedMarks, fullMarks, passed);
      return `
      <tr>
        <td style="text-align:center;color:#475569;font-weight:600;">${idx + 1}</td>
        <td class="subj-cell">${escapeHtml(subName)}</td>
        <td>${escapeHtml(fullMarks)}</td>
        <td>${escapeHtml(passMarks)}</td>
        <td class="obt">${escapeHtml(obtainedMarks)}</td>
        <td class="grd" style="color:${passed ? '#0c1f4a' : '#b91c1c'};">${escapeHtml(grade)}</td>
        <td>
          <span class="pill ${passed ? 'pill-pass' : 'pill-fail'}">${passed ? 'PASS' : 'FAIL'}</span>
        </td>
      </tr>`;
    })
    .join('');

  const remarksText =
    r.remarks ||
    (r.status === 'PASS'
      ? Number(r.percentage || 0) >= 85
        ? 'Outstanding academic performance! Keep up the dedication and excellence.'
        : Number(r.percentage || 0) >= 60
          ? 'Good performance! Continue working hard to reach even greater heights.'
          : 'Promoted / Passed. Consistent practice will further strengthen results.'
      : 'Needs improvement in marked subjects. Regular revision and teacher guidance recommended.');

  const rankDisplay = r.rank ? `#${r.rank}` : '—';
  const zoomVal = Math.min(0.98, 1020 / (880 + rows.length * 29));

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Marksheet – ${escapeHtml(s.name)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4 portrait; margin: 0; }
  body {
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    background: #ffffff;
    color: #0c1f4a;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .page {
    width: 794px;
    margin: 0 auto;
    background: #fdfefb;
    border: 5px solid #0c1f4a;
    border-radius: 10px;
    padding: 9px;
    position: relative;
  }
  .corner { position: absolute; width: 46px; height: 46px; pointer-events: none; z-index: 10; }
  .corner.tl { top: 5px; left: 5px; }
  .corner.tr { top: 5px; right: 5px; transform: rotate(90deg); }
  .corner.bl { bottom: 5px; left: 5px; transform: rotate(-90deg); }
  .corner.br { bottom: 5px; right: 5px; transform: rotate(180deg); }
  .inner {
    border: 1.5px solid #c8a040;
    border-radius: 6px;
    padding: 14px 16px;
    zoom: ${zoomVal.toFixed(3)};
  }
  .hdr {
    display: table;
    width: 100%;
    table-layout: fixed;
    padding-bottom: 10px;
    border-bottom: 3px solid #0c1f4a;
  }
  .hdr-left { display: table-cell; width: 122px; vertical-align: middle; text-align: center; }
  .hdr-center { display: table-cell; vertical-align: middle; text-align: center; padding: 0 8px; }
  .hdr-right { display: table-cell; width: 146px; vertical-align: top; text-align: center; }
  .school-h1 { font-size: 24px; font-weight: 900; color: #0c1f4a; line-height: 1.18; letter-spacing: 0.4px; }
  .tagline-row { display: flex; align-items: center; gap: 8px; margin: 6px 0 5px; }
  .tline { flex: 1; height: 1.5px; background: #c8a040; }
  .tagline-txt { font-size: 10px; font-weight: 800; color: #0c1f4a; letter-spacing: 2.6px; white-space: nowrap; }
  .addr { font-size: 11.5px; font-weight: 600; color: #334155; }
  .contact { font-size: 10.5px; color: #475569; margin-top: 2px; }
  .session-box { background: #0c1f4a; color: #ffffff; border-radius: 7px; padding: 6px 10px; border: 1px solid #c8a040; }
  .session-lbl { font-size: 8.5px; letter-spacing: 1.2px; font-weight: 700; color: #e8c96a; }
  .session-val { font-size: 18px; font-weight: 900; margin-top: 1px; color: #ffffff; }
  .ms-title { font-size: 19px; font-weight: 900; color: #0c1f4a; letter-spacing: 1px; margin-top: 6px; }
  .exam-banner {
    margin: 10px auto 0;
    background: linear-gradient(90deg, #0c1f4a 0%, #1d3c7a 50%, #0c1f4a 100%);
    color: #ffffff;
    text-align: center;
    padding: 6px 18px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 1.2px;
    border: 1.5px solid #c8a040;
    width: fit-content;
    text-transform: uppercase;
  }
  .info-wrap { display: flex; gap: 10px; margin-top: 10px; align-items: stretch; }
  .info-box { flex: 1; border: 1.5px solid #c8a040; border-radius: 8px; display: flex; background: #fdfcf5; overflow: hidden; }
  .info-col { flex: 1; padding: 9px 12px; }
  .info-col + .info-col { border-left: 1px solid #e8d9a8; }
  .irow { display: flex; align-items: center; margin-bottom: 5px; font-size: 11.5px; line-height: 1.3; }
  .irow:last-child { margin-bottom: 0; }
  .irow .lbl { font-weight: 700; color: #0c1f4a; width: 96px; flex-shrink: 0; }
  .irow .colon { font-weight: 800; color: #c8a040; margin-right: 6px; }
  .irow .val { font-weight: 700; color: #1e293b; flex: 1; }
  .qr-card {
    width: 104px;
    border: 1.5px solid #c8a040;
    border-radius: 8px;
    background: #f5f7fc;
    padding: 6px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .qr-card img { width: 78px; height: 78px; display: block; }
  .qr-card span { font-size: 8px; font-weight: 800; color: #0c1f4a; letter-spacing: 0.7px; margin-top: 3px; text-transform: uppercase; }
  .perf-title {
    background: #0c1f4a;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 14px;
    border-radius: 7px 7px 0 0;
    margin-top: 12px;
  }
  .pt-line { flex: 1; height: 1px; background: rgba(200,160,64,0.55); }
  .pt-txt { font-size: 11.5px; font-weight: 800; color: #ffffff; letter-spacing: 2.2px; }
  table.mt { width: 100%; border-collapse: collapse; font-size: 12.5px; border: 1.5px solid #0c1f4a; border-top: none; }
  table.mt th { background: #143066; color: #ffffff; padding: 7px 8px; font-size: 11px; font-weight: 700; text-align: center; border-right: 1px solid rgba(255,255,255,0.16); }
  table.mt th.subj-hdr { text-align: left; padding-left: 12px; }
  table.mt td { padding: 6.5px 8px; text-align: center; border-bottom: 1px solid #dde4f0; border-right: 1px solid #dde4f0; font-weight: 500; }
  table.mt td.subj-cell { text-align: left; padding-left: 12px; font-weight: 700; color: #0c1f4a; }
  table.mt td.obt { font-weight: 800; color: #1e3a8a; font-size: 13px; }
  table.mt td.grd { font-weight: 800; }
  table.mt tr:nth-child(even) td { background: #f6f8fd; }
  table.mt tr.total-row td { background: #e8edf8 !important; font-weight: 900; font-size: 13px; color: #0c1f4a; border-top: 2px solid #0c1f4a; border-bottom: none; padding: 8px; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 10px; font-weight: 800; }
  .pill-pass { background: #dcfce7; color: #166534; }
  .pill-fail { background: #fee2e2; color: #991b1b; }
  .summary { display: grid; grid-template-columns: repeat(5, 1fr) 1.35fr; gap: 8px; margin-top: 12px; }
  .sc { border: 1.5px solid #d7dfee; border-radius: 12px; padding: 9px 6px; text-align: center; background: #ffffff; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .sc .sl { font-size: 8.5px; font-weight: 800; color: #475569; letter-spacing: 0.5px; text-transform: uppercase; }
  .sc .sv { font-size: 17px; font-weight: 900; color: #0c1f4a; margin-top: 4px; }
  .sc .ss { font-size: 8.5px; color: #64748b; margin-top: 2px; }
  .gs-mini { width: 100%; border-collapse: collapse; margin-top: 3px; }
  .gs-mini td { font-size: 8px; padding: 1.5px 3px; border-bottom: 1px solid #f1f5f9; text-align: left; color: #475569; }
  .gs-mini td:last-child { text-align: right; font-weight: 800; color: #0c1f4a; }
  .rem { display: flex; align-items: stretch; margin-top: 10px; border-radius: 7px; overflow: hidden; border: 1.5px solid #cfd8ea; background: #ffffff; }
  .rem-tag { background: #0c1f4a; color: #ffffff; padding: 8px 26px 8px 14px; font-size: 11.5px; font-weight: 800; letter-spacing: 0.6px; display: flex; align-items: center; clip-path: polygon(0 0, 100% 0, 88% 100%, 0 100%); }
  .rem-txt { padding: 8px 14px; font-size: 12px; color: #1e293b; font-weight: 600; flex: 1; display: flex; align-items: center; }
  .sigs { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 22px; padding: 0 12px; text-align: center; }
  .sig-col { width: 28%; display: flex; flex-direction: column; align-items: center; }
  .sig-box { height: 42px; display: flex; align-items: flex-end; justify-content: center; width: 100%; }
  .sig-line { width: 100%; border-top: 1.5px solid #0c1f4a; margin-top: 4px; padding-top: 5px; font-size: 11.5px; font-weight: 800; color: #0c1f4a; }
  .footer { background: #0c1f4a; border-radius: 6px; margin-top: 14px; padding: 7px 16px; text-align: center; }
  .footer-quote { font-size: 9.5px; color: #e8c96a; letter-spacing: 2px; font-weight: 700; text-transform: uppercase; }
</style>
</head>
<body>
  <div class="page">
    <div class="corner tl">${goldCornerSvg()}</div>
    <div class="corner tr">${goldCornerSvg()}</div>
    <div class="corner bl">${goldCornerSvg()}</div>
    <div class="corner br">${goldCornerSvg()}</div>

    <div class="inner">
      <div class="hdr">
        <div class="hdr-left">${logoHtml}</div>
        <div class="hdr-center">
          <div class="school-h1">${escapeHtml(SCHOOL_INFO.name)}</div>
          <div class="tagline-row">
            <div class="tline"></div>
            <span class="tagline-txt">DISCIPLINE &nbsp;•&nbsp; KNOWLEDGE &nbsp;•&nbsp; VALUES</span>
            <div class="tline"></div>
          </div>
          <div class="addr">${escapeHtml(SCHOOL_INFO.address)}</div>
          <div class="contact">Contact: ${escapeHtml(SCHOOL_INFO.contact)} &nbsp;|&nbsp; Email: ${escapeHtml(SCHOOL_INFO.email)}</div>
        </div>
        <div class="hdr-right">
          <div class="session-box">
            <div class="session-lbl">ACADEMIC SESSION</div>
            <div class="session-val">${escapeHtml(payload.academicSession)}</div>
          </div>
          <div class="ms-title">MARKSHEET</div>
        </div>
      </div>

      <div class="exam-banner">${escapeHtml(r.examName || 'EXAMINATION')} — STATEMENT OF MARKS</div>

      <div class="info-wrap">
        <div class="info-box">
          <div class="info-col">
            <div class="irow"><span class="lbl">Student Name</span><span class="colon">:</span><span class="val" style="color:#0c1f4a;">${escapeHtml(s.name)}</span></div>
            <div class="irow"><span class="lbl">Father's Name</span><span class="colon">:</span><span class="val">${escapeHtml(s.fatherName || '—')}</span></div>
            <div class="irow"><span class="lbl">Mother's Name</span><span class="colon">:</span><span class="val">${escapeHtml(s.motherName || '—')}</span></div>
            <div class="irow"><span class="lbl">Date of Birth</span><span class="colon">:</span><span class="val">${escapeHtml(s.dateOfBirth || '—')}</span></div>
          </div>
          <div class="info-col">
            <div class="irow"><span class="lbl">Class / Sec</span><span class="colon">:</span><span class="val">${escapeHtml(classSecLabel)}</span></div>
            <div class="irow"><span class="lbl">Roll No.</span><span class="colon">:</span><span class="val" style="color:#1e3a8a;">${escapeHtml(s.rollNumber || '—')}</span></div>
            <div class="irow"><span class="lbl">Admission No.</span><span class="colon">:</span><span class="val">${escapeHtml(s.admissionNo || '—')}</span></div>
            <div class="irow"><span class="lbl">Exam Date</span><span class="colon">:</span><span class="val">${escapeHtml(r.examDate || '—')}</span></div>
          </div>
        </div>
        <div class="qr-card">
          <img src="${qrUrl}" alt="QR Code" />
          <span>Verified Result</span>
        </div>
      </div>

      <div class="perf-title">
        <div class="pt-line"></div>
        <span class="pt-txt">ACADEMIC PERFORMANCE</span>
        <div class="pt-line"></div>
      </div>

      <table class="mt">
        <thead>
          <tr>
            <th style="width:7%;">Sl.</th>
            <th class="subj-hdr">Subject</th>
            <th style="width:12%;">Full Marks</th>
            <th style="width:12%;">Pass Marks</th>
            <th style="width:13%;">Obtained</th>
            <th style="width:10%;">Grade</th>
            <th style="width:12%;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${subjectRowsHtml}
          <tr class="total-row">
            <td colspan="2" style="text-align:right;padding-right:14px;">GRAND TOTAL</td>
            <td>${escapeHtml(r.totalFullMarks)}</td>
            <td>${escapeHtml(totalPassMarks)}</td>
            <td style="color:#1e3a8a;">${escapeHtml(r.totalObtainedMarks)}</td>
            <td>${escapeHtml(r.grade)}</td>
            <td><span class="pill ${r.status === 'PASS' ? 'pill-pass' : 'pill-fail'}">${escapeHtml(r.status)}</span></td>
          </tr>
        </tbody>
      </table>

      <div class="summary">
        <div class="sc">
          <div class="sl">Total Marks</div>
          <div class="sv">${escapeHtml(r.totalObtainedMarks)}</div>
          <div class="ss">Out of ${escapeHtml(r.totalFullMarks)}</div>
        </div>
        <div class="sc">
          <div class="sl">Percentage</div>
          <div class="sv">${escapeHtml(r.percentage)}%</div>
          <div class="ss">Aggregate</div>
        </div>
        <div class="sc">
          <div class="sl">Overall Grade</div>
          <div class="sv" style="color:#1d4ed8;">${escapeHtml(r.grade)}</div>
          <div class="ss">Merit Band</div>
        </div>
        <div class="sc">
          <div class="sl">Class Rank</div>
          <div class="sv">${escapeHtml(rankDisplay)}</div>
          <div class="ss">${r.totalRankedStudents ? `of ${escapeHtml(r.totalRankedStudents)}` : 'Position'}</div>
        </div>
        <div class="sc">
          <div class="sl">Result</div>
          <div style="margin-top:6px;">
            <span class="pill ${r.status === 'PASS' ? 'pill-pass' : 'pill-fail'}" style="font-size:12px;padding:4px 12px;">${escapeHtml(r.status)}</span>
          </div>
          <div class="ss" style="margin-top:4px;">Final Status</div>
        </div>
        <div class="sc" style="padding:6px 8px;">
          <div class="sl">Grading Scale</div>
          <table class="gs-mini">
            <tr><td>90%–100%</td><td>A+</td></tr>
            <tr><td>80%–89%</td><td>A</td></tr>
            <tr><td>70%–79%</td><td>B+</td></tr>
            <tr><td>60%–69%</td><td>B</td></tr>
            <tr><td>50%–59%</td><td>C</td></tr>
            <tr><td>30%–49%</td><td>D</td></tr>
          </table>
        </div>
      </div>

      <div class="rem">
        <div class="rem-tag">REMARKS</div>
        <div class="rem-txt">${escapeHtml(remarksText)}</div>
      </div>

      <div class="sigs">
        <div class="sig-col">
          <div class="sig-box">${teacherSig}</div>
          <div class="sig-line">Class Teacher</div>
        </div>
        <div class="sig-col">
          <div class="sig-box">${examSig}</div>
          <div class="sig-line">Exam In-Charge</div>
        </div>
        <div class="sig-col">
          <div class="sig-box">${principalSig}</div>
          <div class="sig-line">Principal</div>
        </div>
      </div>

      <div class="footer">
        <div class="footer-quote">Knowledge Builds a Better Tomorrow &nbsp;•&nbsp; ${escapeHtml(SCHOOL_INFO.name)}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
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
