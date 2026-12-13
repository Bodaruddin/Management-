import { SCHOOL_INFO } from '@/constants/schoolInfo';
import {
  escapeHtml,
  documentLogoHtml,
  principalSignatureHtml,
  teacherSignatureHtml,
  examInChargeSignatureHtml,
  type DocumentBrandingLike,
} from '@/utils/documentBranding';

export const EMPTY_MARKSHEET_BRANDING: DocumentBrandingLike = {
  logoDataUrl: null,
  signatureDataUrl: null,
  principalSignatureDataUrl: null,
  teacherSignatureDataUrl: null,
  examInChargeSignatureDataUrl: null,
};

export interface SingleMarksheetSubjectInput {
  name: string;
  obtainedMarks: number;
  maxMarks: number;
}

export interface SingleMarksheetHtmlInput {
  student: {
    name: string;
    fatherName?: string | null;
    motherName?: string | null;
    class?: string | null;
    section?: string | null;
    admissionNo?: string | null;
    rollNumber?: string | null;
    dateOfBirth?: string | null;
  };
  examName: string;
  className: string;
  subjects: SingleMarksheetSubjectInput[];
  total: number;
  maxTotal: number;
  percentage: number;
  grade: string;
  rank: number;
  totalStudents: number;
  passed: boolean;
  customRemark?: string | null;
}

export interface MarksheetHtmlOptions {
  /** Optional diagonal watermark stamped across the page (e.g. "DUPLICATE" for student downloads). */
  watermarkText?: string | null;
}

export function getMarksheetAcademicYear(): string {
  const y = new Date().getFullYear();
  return new Date().getMonth() >= 3 ? `${y}–${y + 1}` : `${y - 1}–${y}`;
}

export function formatMarksheetAcademicYear(raw?: string | null): string {
  const clean = String(raw ?? '').trim();
  const shortMatch = clean.match(/^(\d{4})[-–](\d{2})$/);
  if (shortMatch) {
    const startYear = Number(shortMatch[1]);
    return `${startYear}–${startYear + 1}`;
  }
  if (clean) return clean.replace(/-/g, '–');
  return getMarksheetAcademicYear();
}

export function fmtMarksheetDate(d: unknown): string {
  const raw = String(d ?? '').trim();
  if (!raw) return '—';
  const isoParts = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (isoParts) return `${isoParts[3]} / ${isoParts[2]} / ${isoParts[1]}`;
  const localParts = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (localParts) {
    return `${localParts[1].padStart(2, '0')} / ${localParts[2].padStart(2, '0')} / ${localParts[3]}`;
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(`${raw}T00:00:00`)
    : new Date(raw);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getDate()).padStart(2, '0')} / ${String(date.getMonth() + 1).padStart(2, '0')} / ${date.getFullYear()}`;
}

export function getMarksheetGrade(pct: number): { grade: string; color: string; points: string } {
  if (pct >= 90) return { grade: 'A+', color: '#059669', points: '10.0' };
  if (pct >= 80) return { grade: 'A', color: '#10B981', points: '9.0' };
  if (pct >= 70) return { grade: 'B+', color: '#2563EB', points: '8.0' };
  if (pct >= 60) return { grade: 'B', color: '#3B82F6', points: '7.0' };
  if (pct >= 50) return { grade: 'C', color: '#F59E0B', points: '6.0' };
  if (pct >= 30) return { grade: 'D', color: '#F97316', points: '5.0' };
  return { grade: 'F', color: '#EF4444', points: '0.0' };
}

export function getMarksheetRemark(percentage: number): string {
  if (percentage >= 90) return 'Excellent performance! Keep up the hard work and continue to shine.';
  if (percentage >= 80) return 'Very good performance. Continue striving for excellence.';
  if (percentage >= 70) return 'Good performance. Continue to work hard to improve further.';
  if (percentage >= 60) return 'Satisfactory performance. More effort is needed in some subjects.';
  if (percentage >= 50) return 'Average performance. Significant improvement is required.';
  if (percentage >= 30) return 'Below average. Needs to put in considerably more effort.';
  return 'Failed. Student must repeat the academic year.';
}

export function marksheetRankSuffix(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return 'th';
  const mod10 = n % 10;
  return mod10 === 1 ? 'st' : mod10 === 2 ? 'nd' : mod10 === 3 ? 'rd' : 'th';
}

export function marksheetSubjectIcon(sub: string): string {
  const s = sub.toLowerCase();
  if (s.includes('english')) return '📖';
  if (s.includes('assamese') || s.includes('hindi') || s.includes('bengali') || s.includes('sanskrit') || s.includes('urdu')) return '🎖';
  if (s.includes('math')) return '🧮';
  if (s.includes('general science') || s.includes('natural science') || s.includes('evs')) return '⚛';
  if (s.includes('social') || s.includes('history') || s.includes('geography') || s.includes('civics') || s.includes('sst')) return '🌐';
  if (s.includes('computer') || s.includes('information') || s.includes(' it ') || s === 'it') return '🖥';
  if (s.includes('science')) return '🔬';
  if (s.includes('art') || s.includes('drawing') || s.includes('craft')) return '🎨';
  if (s.includes('music')) return '🎵';
  if (s.includes('physical') || s.includes('sport') || s.includes('pe')) return '⚽';
  return '📚';
}

function displayNameHtml(value: unknown): string {
  return escapeHtml(String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase())
    .replace(/ /g, '&nbsp;');
}

function displayDateHtml(value: unknown): string {
  return escapeHtml(fmtMarksheetDate(value));
}

function marksheetSignatureHtml(
  kind: 'teacher' | 'exam' | 'principal',
  branding: DocumentBranding,
): string {
  const html = kind === 'teacher'
    ? teacherSignatureHtml(branding, 132, 42)
    : kind === 'exam'
      ? examInChargeSignatureHtml(branding, 132, 42)
      : principalSignatureHtml(branding, 132, 42);
  return html || '<span class="cursive">&#160;</span>';
}

function buildWatermarkOverlayHtml(watermarkText?: string | null): string {
  const label = String(watermarkText ?? '').trim().toUpperCase();
  if (!label) return '';
  const safeLabel = escapeHtml(label);
  return `<div class="duplicate-watermark" aria-hidden="true">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 794 1123" preserveAspectRatio="xMidYMid meet">
      <g transform="translate(397, 250) rotate(-32)">
        <text x="0" y="0" text-anchor="middle" font-family="'Archivo Black', Arial, Helvetica, sans-serif" font-size="48" font-weight="900" letter-spacing="12" fill="#b91c1c" fill-opacity="0.075">${safeLabel}</text>
      </g>
      <g transform="translate(397, 560) rotate(-32)">
        <rect x="-305" y="-66" width="610" height="132" rx="16" fill="none" stroke="#b91c1c" stroke-opacity="0.22" stroke-width="5"/>
        <rect x="-295" y="-56" width="590" height="112" rx="11" fill="none" stroke="#b91c1c" stroke-opacity="0.16" stroke-width="2" stroke-dasharray="10,6"/>
        <text x="0" y="28" text-anchor="middle" font-family="'Archivo Black', Arial, Helvetica, sans-serif" font-size="82" font-weight="900" letter-spacing="12" fill="#b91c1c" fill-opacity="0.16" stroke="#b91c1c" stroke-opacity="0.22" stroke-width="1.2">${safeLabel}</text>
      </g>
      <g transform="translate(397, 885) rotate(-32)">
        <text x="0" y="0" text-anchor="middle" font-family="'Archivo Black', Arial, Helvetica, sans-serif" font-size="48" font-weight="900" letter-spacing="12" fill="#b91c1c" fill-opacity="0.075">${safeLabel}</text>
      </g>
    </svg>
  </div>`;
}

/**
 * Shared Admin-grade single-exam marksheet HTML generator used by BOTH the
 * Admin Panel (without watermark) and the Student Panel (with "DUPLICATE" watermark).
 */
export function buildOfficialSingleMarksheetHtml(
  data: SingleMarksheetHtmlInput,
  branding: Partial<DocumentBranding> = EMPTY_MARKSHEET_BRANDING,
  academicSession: string = getMarksheetAcademicYear(),
  options: MarksheetHtmlOptions = {},
): string {
  const { student, examName, className, subjects, total, maxTotal, percentage, grade, rank, totalStudents, passed } = data;
  const b = { ...EMPTY_MARKSHEET_BRANDING, ...(branding || {}) };
  const acYear = formatMarksheetAcademicYear(academicSession);
  const pctFmt = percentage.toFixed(2);
  const issueDate = displayDateHtml(
    new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }),
  );
  const verifyData = encodeURIComponent(
    `${student.name}|Roll:${student.rollNumber || ''}|Class:${className}|Exam:${examName}|Marks:${total}/${maxTotal}|Grade:${grade}|${passed ? 'PASS' : 'FAIL'}`,
  );

  const subjectRows = subjects.map(sub => {
    const obtained = Number(sub.obtainedMarks ?? 0);
    const subMax = Number(sub.maxMarks ?? 100) || 100;
    const subPctVal = (obtained / subMax) * 100;
    const subPct = subPctVal.toFixed(2);
    const sg = getMarksheetGrade(subPctVal);
    const icon = marksheetSubjectIcon(sub.name);
    return `<tr>
      <td>${icon}&nbsp; ${escapeHtml(sub.name.toUpperCase())}</td>
      <td>${subMax}</td>
      <td class="obt">${obtained}</td>
      <td>${subMax}</td>
      <td>${subPct}</td>
      <td style="font-weight:800;color:#0c1f4a">${sg.grade}</td>
    </tr>`;
  }).join('');

  const remark = (data.customRemark && data.customRemark.trim()) || getMarksheetRemark(percentage);
  const safeRank = rank > 0 ? rank : 1;
  const safeTotalStudents = totalStudents > 0 ? totalStudents : 1;

  const cornerSvg = () =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><polyline points="2,32 2,6 6,2 32,2" fill="none" stroke="#c8a040" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><polygon points="6,2 10,6 6,10 2,6" fill="#c8a040"/><line x1="8" y1="2" x2="22" y2="2" stroke="#c8a040" stroke-width="1.2" opacity="0.6"/><line x1="2" y1="8" x2="2" y2="22" stroke="#c8a040" stroke-width="1.2" opacity="0.6"/></svg>`;

  const _innerContentH = 910 + subjects.length * 27;
  const _innerZoomVal = Math.min(0.98, 1020 / _innerContentH);
  const _innerZoomCss = `zoom:${_innerZoomVal.toFixed(3)};`;
  const watermarkOverlay = buildWatermarkOverlayHtml(options.watermarkText);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Marksheet – ${escapeHtml(student.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&family=Archivo+Black&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Poppins', Arial, sans-serif;
    background: #fff;
    padding: 0;
    margin: 0;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  @page { size: A4 portrait; margin: 0; }
  @media print { html, body { background: #fff; padding: 0; margin: 0; height: 297mm; overflow: hidden; } .page { page-break-after: avoid; break-after: avoid; } }
  /* ---------- page shell ---------- */
  .page { width:794px; height:auto; margin:0 auto; background:#fdfefb; border:5px solid #0c1f4a; border-radius:10px; padding:9px; position:relative; box-sizing:border-box; display:flex; flex-direction:column; }
  .corner { position:absolute; width:48px; height:48px; pointer-events:none; z-index:10; }
  .corner.tl { top:5px; left:5px; transform:rotate(0deg); transform-origin:50% 50%; }
  .corner.tr { top:5px; right:5px; transform:rotate(90deg); transform-origin:50% 50%; }
  .corner.bl { bottom:5px; left:5px; transform:rotate(-90deg); transform-origin:50% 50%; }
  .corner.br { bottom:5px; right:5px; transform:rotate(180deg); transform-origin:50% 50%; }
  .duplicate-watermark { position:absolute; top:0; left:0; right:0; bottom:0; z-index:25; pointer-events:none; overflow:hidden; display:flex; align-items:center; justify-content:center; }
  .duplicate-watermark svg { width:100%; height:100%; display:block; }
  .inner { border:1.5px solid #c8a040; border-radius:6px; padding:12px; overflow:hidden; display:flex; flex-direction:column; ${_innerZoomCss} }

  /* ---------- header ---------- */
  .hdr { display:table; width:100%; table-layout:fixed; padding-bottom:10px; border-bottom:3px solid #0c1f4a; }
  .badge-wrap { display:table-cell; width:136px; vertical-align:top; }
  .hdr-center { display:table-cell; width:auto; vertical-align:top; text-align:center; }
  .school-h1 { font-family:'Archivo Black',sans-serif; font-size:28px; color:#0c1f4a; line-height:1.2; letter-spacing:0.4px; }
  .tagline-row { display:flex; align-items:center; gap:8px; margin:5px 0 4px; }
  .tline { flex:1; height:1.5px; background:#c8a040; }
  .tagline-txt { font-size:10.5px; font-weight:700; color:#0c1f4a; letter-spacing:3.5px; white-space:nowrap; }
  .addr { font-size:12px; font-weight:600; color:#0c1f4a; display:flex; align-items:center; justify-content:center; gap:5px; }
  .hdr-right { display:table-cell; width:158px; vertical-align:top; text-align:center; }
  .session-box { background:#0c1f4a; color:#fff !important; border-radius:6px; padding:7px 12px; display:block; min-width:140px; text-align:center; }
  .session-lbl { display:block; color:#fff !important; font-size:9px; letter-spacing:1.5px; font-weight:600; }
  .session-val { display:block; color:#fff !important; font-size:22px; font-weight:800; line-height:1.2; }
  .ms-title { font-family:'Archivo Black',sans-serif; font-size:24px; color:#0c1f4a; margin-top:6px; letter-spacing:0.5px; white-space:nowrap; }

  /* ---------- info box ---------- */
  .info-box { border:1.5px solid #c8a040; border-radius:8px; display:flex; gap:0; margin-top:8px; overflow:hidden; background:#fdfcf5; }
  .info-col { flex:1; padding:8px 12px; }
  .info-col + .info-col { border-left:1px solid #e8d9a8; }
  .irow { display:flex; align-items:center; gap:6px; height:17px; margin-bottom:1px; font-size:11px; line-height:1; }
  .irow:last-child { margin-bottom:0; }
  .irow .ic { width:18px; height:17px; display:flex; align-items:center; justify-content:center; flex-shrink:0; font-size:11px; }
  .irow .lbl { font-weight:600; color:#0c1f4a; min-width:88px; flex-shrink:0; }
  .irow .colon { font-weight:700; color:#c8a040; margin:0 4px; flex-shrink:0; }
  .irow .val { font-weight:700; color:#1a1a2e; white-space:nowrap; flex-shrink:1; overflow:hidden; text-overflow:ellipsis; }
  .irow .name-value { word-spacing:2px; }
  /* ---------- QR card ---------- */
  .qr-card { margin:6px auto 0; border:2px solid #c8a040; border-radius:10px; padding:8px 10px; display:block; width:112px; text-align:center; background:#f5f7fc; box-shadow:0 3px 10px rgba(200,160,64,0.2); }
  .qr-card img { display:block; width:88px; height:88px; margin:0 auto; }
  .qr-card span { display:block; white-space:nowrap; font-size:8px; font-weight:700; color:#0c1f4a; letter-spacing:0.8px; text-transform:uppercase; }

  /* ---------- marks table ---------- */
  .perf-title { background:#0c1f4a; display:flex; align-items:center; gap:10px; padding:7px 14px; border-radius:6px 6px 0 0; margin-top:10px; }
  .pt-line { flex:1; height:1px; background:rgba(200,160,64,0.5); }
  .pt-txt { font-size:12.5px; font-weight:700; color:#fff; letter-spacing:2.5px; }
  table.mt { width:100%; border-collapse:collapse; font-size:13px; border:1.5px solid #0c1f4a; border-top:none; border-radius:0 0 6px 6px; overflow:hidden; }
  table.mt th { background:#0c1f4a; color:#fff; padding:6px 8px; font-size:11px; font-weight:700; letter-spacing:0.4px; text-align:center; border-right:1px solid rgba(255,255,255,0.15); }
  table.mt th.subj-hdr { text-align:left; padding-left:14px; }
  table.mt th.exam-group { color:#e8c96a; font-size:10px; letter-spacing:1px; border-right:1px solid rgba(255,255,255,0.25); }
  table.mt th.sub-hdr { background:#122d60; font-size:10px; color:rgba(255,255,255,0.85); font-weight:600; }
  table.mt td { padding:5px 8px; text-align:center; border-bottom:1px solid #dde4f0; border-right:1px solid #dde4f0; font-weight:500; }
  table.mt td:first-child { text-align:left; padding-left:14px; font-weight:600; color:#0c1f4a; }
  table.mt td.obt { font-weight:800; color:#0c1f4a; }
  table.mt tr:nth-child(even) td { background:#f5f7fc; }
  table.mt tr.tr { background:#e8edf8 !important; }
  table.mt tr.tr td { font-weight:800; font-size:14px; border-top:2px solid #0c1f4a; border-bottom:none; }

  /* ---------- summary cards ---------- */
  .summary { display:grid; grid-template-columns:repeat(6,1fr); gap:7px; margin-top:10px; page-break-inside:avoid; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .sc { border:1.5px solid #e2e8f0; border-radius:14px; padding:10px 6px 8px; text-align:center; background:#fff; box-shadow:0 6px 22px rgba(12,31,74,0.10), 0 1px 5px rgba(12,31,74,0.06); display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .sc .si { display:flex; justify-content:center; align-items:center; margin:0 auto 8px; width:50px; height:50px; border-radius:50%; flex-shrink:0; }
  .sc .si svg { width:34px; height:34px; }
  .sc .sl { font-size:8.5px; font-weight:700; color:#0c1f4a; letter-spacing:0.4px; line-height:1.5; text-transform:uppercase; }
  .sc .sv { font-family:'Archivo Black',sans-serif; font-size:20px; color:#0c1f4a; margin-top:4px; line-height:1.1; }
  .sc .ss { font-size:8px; color:#64748b; margin-top:2px; line-height:1.4; }
  .sc .result { display:inline-block; margin-top:3px; padding:3px 10px; border-radius:20px; font-size:10px; font-weight:700; }
  .sc .pass { background:#d4edda; color:#1a7a40; }
  .sc .fail { background:#f8d7da; color:#b02020; }
  .gs-mini { width:100%; margin-top:4px; border-collapse:collapse; }
  .gs-mini td { font-size:8.5px; padding:2px 3px; border-bottom:1px solid #f0f4f8; text-align:left; color:#475569; }
  .gs-mini td:last-child { text-align:right; font-weight:800; color:#0c1f4a; font-size:10px; padding-right:4px; }
  @media print { .summary { display:grid !important; grid-template-columns:repeat(6,1fr) !important; } }

  /* ---------- remarks ---------- */
  .rem { display:flex; align-items:stretch; margin-top:8px; border-radius:6px; overflow:hidden; border:1.5px solid #d0d8ea; }
  .rem-tag { background:#0c1f4a; color:#fff; padding:9px 20px 9px 14px; font-size:12.5px; font-weight:700; letter-spacing:0.5px; display:flex; align-items:center; clip-path:polygon(0 0,100% 0,90% 100%,0 100%); padding-right:36px; }
  .rem-txt { padding:9px 16px; font-size:13px; color:#222; display:flex; align-items:center; font-weight:500; flex:1; }

  /* ---------- signatures ---------- */
  .sigs { display:flex; justify-content:space-around; margin-top:6px; text-align:center; flex-shrink:0; }
  .sig-block .cursive { font-family:'Brush Script MT','Segoe Script',cursive; font-size:30px; color:#0c1f4a; display:block; border-bottom:1.5px solid #333; padding-bottom:4px; margin-bottom:6px; min-width:160px; line-height:1.4; }
  .sig-block .role { font-size:12px; font-weight:700; color:#0c1f4a; letter-spacing:0.3px; }

  /* ---------- footer ---------- */
  .footer { position:relative; z-index:11; background:#0c1f4a; border-radius:0 0 6px 6px; margin-top:6px; padding:8px 22px; text-align:center; flex-shrink:0; }
  .footer-quote { font-size:10px; color:#c8a040; letter-spacing:2.5px; font-weight:700; font-family:'Poppins',Arial,sans-serif; text-transform:uppercase; }
</style>
</head>
<body>
<div class="page">

  <!-- Gold corner ornaments (rotated via CSS, no inline transforms) -->
  <div class="corner tl">${cornerSvg()}</div>
  <div class="corner tr">${cornerSvg()}</div>
  <div class="corner bl">${cornerSvg()}</div>
  <div class="corner br">${cornerSvg()}</div>

  ${watermarkOverlay}

  <div class="inner">

    <!-- ══ HEADER ══ -->
    <div class="hdr">

      <!-- Circular crest badge via SVG -->
      <div class="badge-wrap">
        ${b.logoDataUrl ? documentLogoHtml(b, 130, 130) : `<svg xmlns="http://www.w3.org/2000/svg" width="130" height="130" viewBox="0 0 115 115">
          <defs>
            <path id="ta" d="M 12,57.5 A 45.5,45.5 0 1,0 103,57.5"/>
            <path id="ba" d="M 18,57.5 A 39.5,39.5 0 0,0 97,57.5"/>
          </defs>
          <circle cx="57.5" cy="57.5" r="55" fill="#0c1f4a" stroke="#c8a040" stroke-width="3"/>
          <circle cx="57.5" cy="57.5" r="46" fill="none" stroke="#c8a040" stroke-width="1" stroke-dasharray="3,2"/>
          <text font-size="8" fill="#c8a040" font-family="Poppins,Arial" font-weight="bold" letter-spacing="0.8">
            <textPath href="#ta" startOffset="50%" text-anchor="middle">DR. APJ KALAM JATIYA VIDYALAYA</textPath>
          </text>
          <text x="57.5" y="38" text-anchor="middle" font-size="7.5" fill="#c8a040" font-family="Poppins,Arial" font-weight="bold" letter-spacing="1.5">ESTD  2016</text>
          <line x1="38" y1="43" x2="77" y2="43" stroke="#c8a040" stroke-width="0.8"/>
          <text x="57.5" y="64" text-anchor="middle" font-size="24" fill="white">📖</text>
          <line x1="38" y1="70" x2="77" y2="70" stroke="#c8a040" stroke-width="0.8"/>
          <text font-size="9" fill="#c8a040" font-family="Poppins,Arial" font-weight="bold" letter-spacing="3">
            <textPath href="#ba" startOffset="50%" text-anchor="middle">BUNDURA</textPath>
          </text>
        </svg>`}
      </div>

      <!-- School name & tagline -->
      <div class="hdr-center">
        <div class="school-h1">${escapeHtml(SCHOOL_INFO.name)}</div>
        <div class="tagline-row">
          <div class="tline"></div>
          <span class="tagline-txt">DISCIPLINE &nbsp;•&nbsp; KNOWLEDGE &nbsp;•&nbsp; VALUES</span>
          <div class="tline"></div>
        </div>
        <div class="addr">📍 ${escapeHtml(SCHOOL_INFO.address)}</div>
      </div>

      <!-- Session + title + QR -->
      <div class="hdr-right">
        <div class="session-box">
          <div class="session-lbl">ACADEMIC SESSION</div>
          <div class="session-val">${escapeHtml(acYear)}</div>
        </div>
        <div class="ms-title">MARKSHEET</div>
        <div class="qr-card">
          <img src="https://api.qrserver.com/v1/create-qr-code/?size=88x88&color=0c1f4a&bgcolor=FFFFFF&data=${verifyData}" width="88" height="88" style="border-radius:4px;display:block" alt="QR Code"/>
          <span>Scan to Verify</span>
        </div>
      </div>
    </div>

    <!-- ══ STUDENT INFO ══ -->
    <div class="info-box">
      <div class="info-col">
        <div class="irow"><span class="ic">👤</span><span class="lbl">Student Name</span><span class="colon">:</span><span class="val name-value">${displayNameHtml(student.name)}</span></div>
        <div class="irow"><span class="ic">👨</span><span class="lbl">Father's Name</span><span class="colon">:</span><span class="val name-value">${displayNameHtml(student.fatherName || '—')}</span></div>
        <div class="irow"><span class="ic">👩</span><span class="lbl">Mother's Name</span><span class="colon">:</span><span class="val name-value">${displayNameHtml(student.motherName || '—')}</span></div>
        <div class="irow"><span class="ic">🎓</span><span class="lbl">Class</span><span class="colon">:</span><span class="val">${escapeHtml(className || student.class || '—')}</span></div>
        <div class="irow"><span class="ic">📘</span><span class="lbl">Section</span><span class="colon">:</span><span class="val">${escapeHtml(String(student.section ?? '').trim() || '—')}</span></div>
      </div>
      <div class="info-col">
        <div class="irow"><span class="ic">🪪</span><span class="lbl">Adm. No.</span><span class="colon">:</span><span class="val">${escapeHtml(student.admissionNo || '—')}</span></div>
        <div class="irow"><span class="ic">📋</span><span class="lbl">Roll No.</span><span class="colon">:</span><span class="val">${escapeHtml(student.rollNumber || '—')}</span></div>
        <div class="irow"><span class="ic">📅</span><span class="lbl">D.O.B.</span><span class="colon">:</span><span class="val">${displayDateHtml(student.dateOfBirth)}</span></div>
        <div class="irow"><span class="ic">📝</span><span class="lbl">Exam Type</span><span class="colon">:</span><span class="val">Regular</span></div>
        <div class="irow"><span class="ic">📅</span><span class="lbl">Issue Date</span><span class="colon">:</span><span class="val">${issueDate}</span></div>
      </div>
    </div>

    <!-- ══ ACADEMIC PERFORMANCE ══ -->
    <div class="perf-title">
      <div class="pt-line"></div>
      <div class="pt-txt">ACADEMIC PERFORMANCE</div>
      <div class="pt-line"></div>
    </div>
    <table class="mt">
      <thead>
        <tr>
          <th class="subj-hdr" rowspan="2" style="width:22%">SUBJECTS</th>
          <th class="exam-group" colspan="2" style="border-right:1px solid rgba(255,255,255,0.3)">${escapeHtml(examName.toUpperCase())}</th>
          <th rowspan="2" style="width:10%">MAX<br>MARKS</th>
          <th rowspan="2" style="width:9%">%</th>
          <th rowspan="2" style="width:9%">GRADE</th>
        </tr>
        <tr>
          <th class="sub-hdr" style="width:12%">TOTAL</th>
          <th class="sub-hdr" style="width:12%;border-right:1px solid rgba(255,255,255,0.3)">OBTAINED</th>
        </tr>
      </thead>
      <tbody>
        ${subjectRows}
        <tr class="tr">
          <td>TOTAL (ALL SUBJECTS)</td>
          <td>${maxTotal}</td>
          <td class="obt">${total}</td>
          <td>${maxTotal}</td>
          <td>${pctFmt}</td>
          <td style="font-size:16px;font-weight:900;color:#0c1f4a">${escapeHtml(grade)}</td>
        </tr>
      </tbody>
    </table>

    <!-- ══ SUMMARY CARDS ══ -->
    <div class="summary">

      <!-- Card 1: Total Marks -->
      <div class="sc" style="border-color:#bfdbfe;border-top:3px solid #1e40af">
        <div class="si" style="background:#dbeafe">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#1e40af" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <rect x="8" y="2" width="8" height="4" rx="1"/>
            <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
            <path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>
          </svg>
        </div>
        <div class="sl">TOTAL MARKS<br>(ALL SUBJECTS)</div>
        <div class="sv" style="color:#1e40af">${maxTotal}</div>
      </div>

      <!-- Card 2: Total Obtained Marks -->
      <div class="sc" style="border-color:#a7f3d0;border-top:3px solid #059669">
        <div class="si" style="background:#dcfce7">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <path d="m9 12 2 2 4-4"/>
          </svg>
        </div>
        <div class="sl">TOTAL OBTAINED<br>MARKS</div>
        <div class="sv" style="color:#059669">${total}</div>
      </div>

      <!-- Card 3: Percentage -->
      <div class="sc" style="border-color:#bfdbfe;border-top:3px solid #2563eb">
        <div class="si" style="background:#eff6ff">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="5" x2="5" y2="19"/>
            <circle cx="6.5" cy="6.5" r="2.5"/>
            <circle cx="17.5" cy="17.5" r="2.5"/>
          </svg>
        </div>
        <div class="sl">PERCENTAGE</div>
        <div class="sv" style="color:#2563eb;font-size:17px">${pctFmt}%</div>
      </div>

      <!-- Card 4: Overall Grade -->
      <div class="sc" style="border-color:#fcd34d;border-top:3px solid #d97706">
        <div class="si" style="background:#fef3c7">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="8" r="6"/>
            <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11"/>
          </svg>
        </div>
        <div class="sl">OVERALL GRADE</div>
        <div class="sv" style="color:#d97706;font-size:26px">${escapeHtml(grade)}</div>
        <span class="result ${passed ? 'pass' : 'fail'}">${passed ? 'PASS' : 'FAIL'}</span>
      </div>

      <!-- Card 5: Position / Rank -->
      <div class="sc" style="border-color:#fed7aa;border-top:3px solid #ea580c">
        <div class="si" style="background:#ffedd5">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#ea580c" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
            <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
            <path d="M4 22h16"/>
            <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
            <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
            <path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/>
          </svg>
        </div>
        <div class="sl">POSITION / RANK</div>
        <div class="sv" style="color:#ea580c;font-size:22px">${safeRank}<sup style="font-size:11px">${marksheetRankSuffix(safeRank)}</sup></div>
        <div class="ss">Out of ${safeTotalStudents} Students</div>
      </div>

      <!-- Card 6: Grade Scale -->
      <div class="sc" style="border-color:#ddd6fe;border-top:3px solid #7c3aed">
        <div class="si" style="background:#f3e8ff">
           <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 3v18h18"/>
            <path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>
          </svg>
        </div>
        <div class="sl">GRADE SCALE</div>
        <table class="gs-mini">
          <tr><td>&#x2265;90%</td><td>A+</td></tr>
          <tr><td>80–89%</td><td>A</td></tr>
          <tr><td>70–79%</td><td>B+</td></tr>
          <tr><td>60–69%</td><td>B</td></tr>
          <tr><td>50–59%</td><td>C</td></tr>
          <tr><td>30–49%</td><td>D</td></tr>
          <tr><td>&lt;30%</td><td>F</td></tr>
        </table>
      </div>

    </div>

    <!-- ══ REMARKS ══ -->
    <div class="rem">
      <div class="rem-tag">REMARKS</div>
      <div class="rem-txt">${escapeHtml(remark)}</div>
    </div>

    <!-- ══ SIGNATURES ══ -->
    <div class="sigs">
      <div class="sig-block">
        ${marksheetSignatureHtml('teacher', b)}
        <div class="role">Class Teacher</div>
      </div>
      <div class="sig-block">
        ${marksheetSignatureHtml('principal', b)}
        <div class="role">Principal</div>
      </div>
    </div>

    <div class="footer">
      <div class="footer-quote">Education is the most powerful weapon which you can use to change the world.</div>
    </div>

  </div><!-- /inner -->

</div><!-- /page -->
</body>
</html>`;
}
