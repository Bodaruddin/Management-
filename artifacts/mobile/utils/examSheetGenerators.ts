import { SCHOOL_INFO } from '@/constants/schoolInfo';
import type { DocumentBranding, Student } from '@/context/AppContext';
import { documentLogoHtml } from '@/utils/documentBranding';

export interface SeatLabelEntry {
  classLabel: string;
  rollNo: string;
  session: string;
}

export interface SeatLabelsOptions {
  examTitle: string;
  entries: SeatLabelEntry[];
  tagline?: string;
  branding: DocumentBranding;
}

export interface ExamAttendanceSheetOptions {
  examination: string;
  className: string;
  subject: string;
  date: string;
  time: string;
  roomNo: string;
  students: Pick<Student, 'rollNumber' | 'name'>[];
  branding: DocumentBranding;
  rowsPerPage?: number;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getDefaultSeatSession(): string {
  const now = new Date();
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y} - ${String((y + 1) % 100).padStart(2, '0')}`;
}

export function formatShortAddress(address: string): string {
  // Turn "Bundura Ati, P.O- Laopani, Pin- 782425, Nagaon (Assam)" into crisp header address
  return address
    .replace(/\bP\.O\.?-?\s*/gi, '')
    .replace(/\bPin-?\s*\d+,?\s*/gi, '')
    .replace(/\(Assam\)/gi, 'Assam')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSchoolNameLines(name: string): [string, string] {
  const clean = name.trim();
  const idx = clean.toUpperCase().indexOf('JATIYA VIDYALAYA');
  if (idx > 0) {
    return [clean.slice(0, idx).trim(), clean.slice(idx).trim()];
  }
  const words = clean.split(/\s+/);
  if (words.length <= 3) return [clean, ''];
  const mid = Math.ceil(words.length * 0.6);
  return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
}

function fallbackCrestSvg(size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 80 80" style="display:block">
    <circle cx="40" cy="40" r="37" fill="#FFFFFF" stroke="#0B3A82" stroke-width="3.5"/>
    <circle cx="40" cy="40" r="30" fill="#F0F7FF" stroke="#0B3A82" stroke-width="1.5"/>
    <path d="M23 30c6-3 12-2 17 2 5-4 11-5 17-2v21c-6-3-12-2-17 2-5-4-11-5-17-2V30z" fill="#0B3A82"/>
    <path d="M26 33c4.5-2 9-1.5 13 1.5v15c-4-2.5-8.5-3-13-1V33zm28 0c-4.5-2-9-1.5-13 1.5v15c4-2.5 8.5-3 13-1V33z" fill="#FFFFFF"/>
    <path d="M18 58h44l-4 7H22l-4-7z" fill="#0B3A82"/>
    <circle cx="40" cy="21" r="3" fill="#F5B800"/>
  </svg>`;
}

/**
 * Generates an array of A4 Portrait HTML pages (15 seat labels per page, 3×5 grid),
 * matching the classic navy-and-sky-blue school seat label sheet design.
 */
export function buildSeatLabelPagesHtml(options: SeatLabelsOptions): string[] {
  const {
    examTitle,
    entries,
    tagline = 'Knowledge Builds a Better Tomorrow',
    branding,
  } = options;

  const LABELS_PER_PAGE = 15;
  const safeEntries: SeatLabelEntry[] = entries.length > 0
    ? entries
    : Array.from({ length: LABELS_PER_PAGE }, () => ({
        classLabel: 'V/VI/VII/VIII',
        rollNo: '',
        session: getDefaultSeatSession(),
      }));

  const [schoolLine1, schoolLine2] = splitSchoolNameLines(SCHOOL_INFO.name);
  const shortAddrUpper = formatShortAddress(SCHOOL_INFO.address).toUpperCase();
  // Define the school logo ONCE in CSS instead of repeating a large base64 <img> 15 times,
  // preventing Android WebView / ExpoPrint OutOfMemoryError on multi-megabyte logos.
  const safeLogoUrl = branding.logoDataUrl
    ? branding.logoDataUrl.replace(/["\\\r\n]/g, '')
    : '';
  const logoCssRule = safeLogoUrl
    ? `.label-logo-img {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background-image: url("${safeLogoUrl}");
    background-size: contain;
    background-repeat: no-repeat;
    background-position: center;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }`
    : '';
  const logoMarkup = safeLogoUrl
    ? '<div class="label-logo-img" role="img" aria-label="School Logo"></div>'
    : fallbackCrestSvg(44);
  const cleanExamTitle = escapeHtml((examTitle || '2nd TERM EXAM').trim());
  const cleanTagline = escapeHtml((tagline || 'Knowledge Builds a Better Tomorrow').trim());

  const pages: string[] = [];
  for (let start = 0; start < safeEntries.length; start += LABELS_PER_PAGE) {
    const chunk = safeEntries.slice(start, start + LABELS_PER_PAGE);
    const cardsHtml = chunk
      .map(entry => {
        const cls = escapeHtml(entry.classLabel.trim());
        const roll = escapeHtml(entry.rollNo.trim());
        const sess = escapeHtml(entry.session.trim());
        return `<div class="label-card">
          <div class="label-top">
            <div class="label-logo">${logoMarkup}</div>
            <div class="label-school">
              <div class="school-l1">${escapeHtml(schoolLine1)}</div>
              ${schoolLine2 ? `<div class="school-l2">${escapeHtml(schoolLine2)}</div>` : ''}
              <div class="school-addr">${escapeHtml(shortAddrUpper)}</div>
            </div>
          </div>
          <div class="exam-ribbon">
            <span class="ribbon-star">&#10022;</span>
            <span class="ribbon-title">${cleanExamTitle}</span>
            <span class="ribbon-star">&#10022;</span>
          </div>
          <div class="meta-table">
            <div class="meta-row meta-head">
              <div class="meta-cell col-cls">CLASS</div>
              <div class="meta-cell col-roll">ROLL NO</div>
              <div class="meta-cell col-sess">SESSION</div>
            </div>
            <div class="meta-row meta-val">
              <div class="meta-cell col-cls">${cls}</div>
              <div class="meta-cell col-roll">${roll}</div>
              <div class="meta-cell col-sess">${sess}</div>
            </div>
          </div>
          <div class="label-foot">
            <span class="foot-line"></span>
            <span class="foot-text">${cleanTagline}</span>
            <span class="foot-line"></span>
          </div>
        </div>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Seat Labels – ${cleanExamTitle}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,600;0,700;0,800;1,700&family=Archivo+Black&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4 portrait; margin: 0; }
  html, body {
    background: #ffffff;
    font-family: 'Poppins', Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    margin: 0;
    padding: 0;
  }
  .page {
    width: 210mm;
    height: 297mm;
    margin: 0 auto;
    padding: 8mm 7mm;
    background: #ffffff;
    box-sizing: border-box;
    overflow: hidden;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(5, 1fr);
    column-gap: 4mm;
    row-gap: 5.5mm;
    width: 100%;
    height: 100%;
  }
  .label-card {
    border: 2px solid #0B3A82;
    border-radius: 10px;
    background: #ffffff;
    padding: 6px 7px 5px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .label-top {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .label-logo {
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  ${logoCssRule}
  .label-school {
    flex: 1;
    text-align: center;
    min-width: 0;
  }
  .school-l1 {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 9.8px;
    line-height: 1.12;
    color: #092C6B;
    letter-spacing: -0.1px;
  }
  .school-l2 {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 10.6px;
    line-height: 1.15;
    color: #092C6B;
    letter-spacing: 0.1px;
  }
  .school-addr {
    font-size: 5.9px;
    font-weight: 800;
    color: #0B3A82;
    margin-top: 2px;
    letter-spacing: 0.05px;
    line-height: 1.15;
  }
  .exam-ribbon {
    background: #0A2E73;
    border-radius: 6px;
    padding: 3.5px 7px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 3px;
  }
  .ribbon-star {
    color: #C7E4FF;
    font-size: 12px;
    line-height: 1;
    flex-shrink: 0;
  }
  .ribbon-title {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 11.5px;
    color: #ffffff;
    letter-spacing: 0.4px;
    text-align: center;
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding: 0 3px;
  }
  .meta-table {
    border: 1.4px solid #0B3A82;
    border-radius: 6px;
    overflow: hidden;
    margin-top: 4px;
  }
  .meta-row {
    display: flex;
    width: 100%;
  }
  .meta-head {
    background: #BFE3FA;
    border-bottom: 1.3px solid #0B3A82;
  }
  .meta-val {
    background: #ffffff;
    min-height: 29px;
  }
  .meta-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    border-right: 1.3px solid #0B3A82;
    padding: 2px 3px;
  }
  .meta-cell:last-child {
    border-right: none;
  }
  .col-cls { width: 34%; }
  .col-roll { width: 35%; }
  .col-sess { width: 31%; }
  .meta-head .meta-cell {
    font-size: 7.5px;
    font-weight: 800;
    color: #092C6B;
    letter-spacing: 0.2px;
    padding: 3px 2px;
  }
  .meta-val .meta-cell {
    font-size: 10.5px;
    font-weight: 800;
    color: #092C6B;
    letter-spacing: -0.1px;
  }
  .meta-val .col-roll {
    font-size: 12.5px;
    font-weight: 800;
  }
  .label-foot {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 3px;
    padding: 0 2px;
  }
  .foot-line {
    flex: 1;
    height: 1px;
    background: #3B6DB3;
  }
  .foot-text {
    font-size: 6.8px;
    font-style: italic;
    font-weight: 700;
    color: #0B3A82;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="page">
    <div class="grid">${cardsHtml}</div>
  </div>
</body>
</html>`;
    pages.push(html);
  }

  return pages;
}

/**
 * Generates an array of A4 Portrait HTML pages for the Exam Attendance Sheet
 * (30 rows per page, navy + gold decorative header & bottom wave, sky-blue info box
 * and footer boxes), matching the provided Exam Attendance Sheet design.
 */
export function buildExamAttendanceSheetPagesHtml(
  options: ExamAttendanceSheetOptions,
): string[] {
  const {
    examination,
    className,
    subject,
    date,
    time,
    roomNo,
    students,
    branding,
    rowsPerPage = 22,
  } = options;

  const [schoolLine1, schoolLine2] = splitSchoolNameLines(SCHOOL_INFO.name);
  const shortAddr = formatShortAddress(SCHOOL_INFO.address);
  const logoMarkup = branding.logoDataUrl
    ? documentLogoHtml(branding, 82, 82, 'School Logo')
    : fallbackCrestSvg(82);

  const hasStudents = students.length > 0;
  const totalPages = hasStudents ? Math.max(1, Math.ceil(students.length / rowsPerPage)) : 1;
  const pages: string[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const startIdx = pageIdx * rowsPerPage;
    const pageRowCount = hasStudents
      ? Math.min(rowsPerPage, students.length - startIdx)
      : rowsPerPage;
    const rowsHtml = Array.from({ length: pageRowCount }, (_, rowOffset) => {
      const globalIdx = startIdx + rowOffset;
      const slNo = globalIdx + 1;
      const st = students[globalIdx];
      return `<tr>
        <td class="c-sl">${slNo}</td>
        <td class="c-roll">${st ? escapeHtml(st.rollNumber) : ''}</td>
        <td class="c-name">${st ? escapeHtml(st.name) : ''}</td>
        <td class="c-mark"></td>
        <td class="c-mark"></td>
        <td class="c-sig"></td>
      </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Exam Attendance Sheet – ${escapeHtml(examination || 'Exam')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,500;0,600;0,700;0,800;1,600&family=Archivo+Black&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @page { size: A4 portrait; margin: 0; }
  html, body {
    background: #ffffff;
    font-family: 'Poppins', Arial, sans-serif;
    color: #0F2347;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    margin: 0;
    padding: 0;
  }
  .page {
    width: 210mm;
    height: 297mm;
    margin: 0 auto;
    background: #ffffff;
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    padding: 8mm 7mm 10mm;
  }
  .wave-top-left {
    position: absolute;
    top: 0;
    left: 0;
    width: 44mm;
    height: 16mm;
    pointer-events: none;
    z-index: 0;
  }
  .wave-top-right {
    position: absolute;
    top: 0;
    right: 0;
    width: 48mm;
    height: 18mm;
    pointer-events: none;
    z-index: 0;
  }
  .wave-bottom {
    position: absolute;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 11mm;
    pointer-events: none;
    z-index: 0;
  }
  .content {
    position: relative;
    z-index: 2;
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  /* Header */
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 2px 2px 8px;
  }
  .logo-box {
    width: 84px;
    height: 84px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .school-center {
    flex: 1;
    text-align: center;
    min-width: 0;
  }
  .school-h1 {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 20px;
    line-height: 1.08;
    color: #0A2558;
    letter-spacing: 0.2px;
  }
  .school-h2 {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 20px;
    line-height: 1.1;
    color: #0A2558;
    letter-spacing: 0.3px;
  }
  .school-addr {
    font-size: 12px;
    font-weight: 700;
    color: #0F2D63;
    margin-top: 3px;
  }
  .gold-rule {
    width: 78%;
    height: 2.2px;
    background: #F5B800;
    margin: 4px auto 3px;
    border-radius: 2px;
  }
  .motto {
    font-size: 10.5px;
    font-style: italic;
    font-weight: 600;
    color: #163770;
    letter-spacing: 0.2px;
  }
  .badge {
    width: 132px;
    flex-shrink: 0;
    background: linear-gradient(155deg, #0D3A7D 0%, #07204A 100%);
    border: 2px solid #F5B800;
    border-radius: 9px;
    padding: 9px 8px 8px;
    text-align: center;
    color: #ffffff;
  }
  .badge-text {
    font-family: 'Archivo Black', Arial, sans-serif;
    font-size: 12.5px;
    line-height: 1.24;
    letter-spacing: 0.4px;
    color: #ffffff;
  }
  .badge-line {
    width: 72%;
    height: 1.8px;
    background: #F5B800;
    margin: 5px auto 0;
    border-radius: 2px;
  }
  /* Info Card */
  .info-box {
    background: #EDF6FD;
    border: 1.5px solid #7EB8E6;
    border-radius: 9px;
    padding: 8px 14px;
    display: flex;
    gap: 24px;
    margin-bottom: 8px;
  }
  .info-col {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .info-row {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    font-size: 11px;
  }
  .info-lbl {
    width: 78px;
    font-weight: 700;
    color: #0A2558;
    flex-shrink: 0;
  }
  .info-lbl.short {
    width: 64px;
  }
  .info-colon {
    font-weight: 700;
    color: #0A2558;
    flex-shrink: 0;
  }
  .info-val {
    flex: 1;
    border-bottom: 1.1px solid #4A749E;
    padding: 0 4px 1px;
    min-height: 16px;
    font-weight: 600;
    color: #0F2347;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Attendance Table */
  .table-wrap {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  table.att-table {
    width: 100%;
    border-collapse: collapse;
    border: 1.4px solid #3B5F8A;
    table-layout: fixed;
  }
  table.att-table th {
    background: #CBE9FD;
    color: #0A2558;
    font-size: 11.5px;
    font-weight: 800;
    text-align: center;
    padding: 6px 4px;
    border: 1px solid #4F78A8;
    line-height: 1.2;
  }
  table.att-table td {
    font-size: 11.5px;
    font-weight: 600;
    color: #0F2347;
    border: 1px solid #6F91B8;
    padding: 2px 7px;
    height: 8.5mm;
    vertical-align: middle;
  }
  .c-sl { width: 8%; text-align: center; font-weight: 700; }
  .c-roll { width: 10%; text-align: center; font-weight: 700; }
  .c-name { width: 32%; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .c-mark { width: 10%; text-align: center; }
  .c-sig { width: 30%; text-align: center; }
  /* Footer Boxes */
  .footer-boxes {
    display: flex;
    gap: 10px;
    margin-top: 8px;
  }
  .foot-card {
    background: #DEF1FD;
    border: 1.5px solid #7EB8E6;
    border-radius: 9px;
    padding: 8px 13px;
  }
  .foot-left {
    width: 44%;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .foot-right {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .stat-line {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    font-size: 10.5px;
  }
  .stat-lbl {
    width: 92px;
    font-weight: 700;
    color: #0A2558;
    flex-shrink: 0;
  }
  .stat-fill {
    flex: 1;
    border-bottom: 1.1px solid #4A749E;
    min-height: 14px;
  }
  .invig-title {
    font-size: 11px;
    font-weight: 700;
    color: #0A2558;
    text-align: left;
    padding-left: 26px;
  }
  .invig-bottom {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 14px;
    margin-top: 18px;
  }
  .sig-line {
    flex: 1.2;
    border-bottom: 1.2px solid #4A749E;
    min-height: 14px;
  }
  .date-wrap {
    flex: 0.85;
    display: flex;
    align-items: flex-end;
    gap: 5px;
    font-size: 10.5px;
    font-weight: 700;
    color: #0A2558;
  }
  .date-line {
    flex: 1;
    border-bottom: 1.2px solid #4A749E;
    min-height: 14px;
  }
</style>
</head>
<body>
  <div class="page">
    <!-- Top decorative navy & gold corner ribbons -->
    <svg class="wave-top-left" viewBox="0 0 180 65" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0,0 L165,0 C110,12 52,32 0,55 Z" fill="#F5B800"/>
      <path d="M0,0 L145,0 C95,10 42,26 0,44 Z" fill="#0B3370"/>
    </svg>
    <svg class="wave-top-right" viewBox="0 0 190 70" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M190,0 L15,0 C75,14 135,34 190,62 Z" fill="#F5B800"/>
      <path d="M190,0 L40,0 C95,12 145,28 190,50 Z" fill="#0B3370"/>
    </svg>

    <div class="content">
      <div class="header">
        <div class="logo-box">${logoMarkup}</div>
        <div class="school-center">
          <div class="school-h1">${escapeHtml(schoolLine1)}</div>
          ${schoolLine2 ? `<div class="school-h2">${escapeHtml(schoolLine2)}</div>` : ''}
          <div class="school-addr">${escapeHtml(shortAddr)}</div>
          <div class="gold-rule"></div>
          <div class="motto">Knowledge &nbsp;|&nbsp; Discipline &nbsp;|&nbsp; A Brighter Future</div>
        </div>
        <div class="badge">
          <div class="badge-text">EXAM<br/>ATTENDANCE<br/>SHEET</div>
          <div class="badge-line"></div>
        </div>
      </div>

      <div class="info-box">
        <div class="info-col">
          <div class="info-row">
            <span class="info-lbl">Examination</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(examination)}</span>
          </div>
          <div class="info-row">
            <span class="info-lbl">Class</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(className)}</span>
          </div>
          <div class="info-row">
            <span class="info-lbl">Subject</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(subject)}</span>
          </div>
        </div>
        <div class="info-col">
          <div class="info-row">
            <span class="info-lbl short">Date</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(date)}</span>
          </div>
          <div class="info-row">
            <span class="info-lbl short">Time</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(time)}</span>
          </div>
          <div class="info-row">
            <span class="info-lbl short">Room No.</span>
            <span class="info-colon">:</span>
            <span class="info-val">${escapeHtml(roomNo)}</span>
          </div>
        </div>
      </div>

      <div class="table-wrap">
        <table class="att-table">
          <thead>
            <tr>
              <th class="c-sl">Sl. No.</th>
              <th class="c-roll">Roll No.</th>
              <th class="c-name" style="text-align:center">Student Name</th>
              <th class="c-mark">Present<br/>(P)</th>
              <th class="c-mark">Absent<br/>(A)</th>
              <th class="c-sig">Signature</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>

      <div class="footer-boxes">
        <div class="foot-card foot-left">
          <div class="stat-line">
            <span class="stat-lbl">Total Students</span>
            <span class="info-colon">:</span>
            <span class="stat-fill"></span>
          </div>
          <div class="stat-line">
            <span class="stat-lbl">Present</span>
            <span class="info-colon">:</span>
            <span class="stat-fill"></span>
          </div>
          <div class="stat-line">
            <span class="stat-lbl">Absent</span>
            <span class="info-colon">:</span>
            <span class="stat-fill"></span>
          </div>
        </div>
        <div class="foot-card foot-right">
          <div class="invig-title">Invigilator's Signature</div>
          <div class="invig-bottom">
            <span class="sig-line"></span>
            <div class="date-wrap">
              <span>Date :</span>
              <span class="date-line"></span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Bottom decorative navy & gold wave -->
    <svg class="wave-bottom" viewBox="0 0 800 44" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0,8 C220,38 560,38 800,4 L800,44 L0,44 Z" fill="#F5B800"/>
      <path d="M0,16 C230,44 570,44 800,12 L800,44 L0,44 Z" fill="#0B3370"/>
    </svg>
  </div>
</body>
</html>`;
    pages.push(html);
  }

  return pages;
}
