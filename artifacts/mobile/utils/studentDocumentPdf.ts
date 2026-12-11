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
  const logo = b.logoDataUrl ? documentLogoHtml(b, 68, 68) : defaultCrestSvg();
  const principalSig = principalSignatureHtml(b, 120, 38);
  const examSig = examInChargeSignatureHtml(b, 120, 38);
  const classSecLabel = formatClassLabel(s.class, s.section);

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
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: #fff; color: #0F172A; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 190mm; margin: 0 auto; padding: 12mm; box-sizing: border-box; border: 4px solid #0c1f4a; border-radius: 12px; background: #fdfefb; }
  .top { display: flex; align-items: center; gap: 12px; border-bottom: 2.5px solid #c8a040; padding-bottom: 10px; }
  .title { flex: 1; text-align: center; }
  .title h1 { margin: 0; font-size: 19px; color: #0c1f4a; }
  .title p { margin: 3px 0 0; font-size: 11px; color: #475569; }
  .badge { margin: 12px auto; text-align: center; background: #0c1f4a; color: #FDE68A; padding: 7px 20px; border-radius: 999px; font-weight: 800; font-size: 13px; width: fit-content; letter-spacing: 0.8px; border: 1.5px solid #c8a040; }
  .student-wrap { display: flex; gap: 14px; align-items: flex-start; margin-top: 10px; }
  .meta { flex: 1; border-collapse: collapse; font-size: 12.5px; }
  .meta td { padding: 6px 9px; border: 1px solid #CBD5E1; }
  .meta .lbl { background: #EFF6FF; font-weight: 700; color: #0c1f4a; width: 28%; }
  .photo-box { width: 96px; height: 112px; border: 1.5px solid #0c1f4a; border-radius: 8px; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #F8FAFC; font-size: 11px; color: #64748B; text-align: center; }
  .photo-box img { width: 100%; height: 100%; object-fit: cover; }
  .sched { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
  .sched th { background: #0c1f4a; color: #fff; padding: 8px; border: 1px solid #0c1f4a; }
  .sched td { padding: 7px 8px; border: 1px solid #CBD5E1; }
  .rules { margin-top: 14px; padding: 10px 14px; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; font-size: 11.5px; line-height: 1.6; }
  .sigs { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 30px; text-align: center; font-size: 12px; }
  .sig-col { width: 38%; }
  .sig-box { height: 42px; display: flex; align-items: flex-end; justify-content: center; }
  .sig-line { border-top: 1.5px solid #0c1f4a; margin-top: 5px; padding-top: 4px; font-weight: 700; color: #0c1f4a; }
  .verified { margin-top: 16px; text-align: center; font-size: 10.5px; color: #047857; font-weight: 700; }
</style>
</head>
<body>
  <div class="page">
    <div class="top">
      <div style="width:72px;">${logo}</div>
      <div class="title">
        <h1>${escapeHtml(SCHOOL_INFO.name)}</h1>
        <p>${escapeHtml(SCHOOL_INFO.address)}</p>
        <p>Academic Session: ${escapeHtml(payload.academicSession)}</p>
      </div>
      <div style="width:72px;"></div>
    </div>

    <div class="badge">EXAMINATION ADMIT CARD — ${escapeHtml(e.name)}</div>

    <div class="student-wrap">
      <table class="meta">
        <tr><td class="lbl">Student Name</td><td style="font-weight:700;">${escapeHtml(s.name)}</td></tr>
        <tr><td class="lbl">Father's Name</td><td>${escapeHtml(s.fatherName || '—')}</td></tr>
        <tr><td class="lbl">Class & Section</td><td>${escapeHtml(classSecLabel)}</td></tr>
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
        <div class="sig-box">${examSig}</div>
        <div class="sig-line">Exam In-Charge</div>
      </div>
      <div class="sig-col">
        <div class="sig-box">${principalSig}</div>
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
