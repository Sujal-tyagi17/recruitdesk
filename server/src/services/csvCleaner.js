import { parse } from 'csv-parse/sync';

// Turns a messy recruiter spreadsheet into clean candidate records.
// Every change is written to a report so the user can see exactly what was
// fixed, what was guessed and what was rejected — nothing is silently dropped.

// ---------- column headers ----------

const HEADER_ALIASES = {
  name: ['name', 'full name', 'candidate', 'candidate name'],
  email: ['email', 'e-mail', 'email id', 'mail', 'email address'],
  phone: ['phone', 'phone no', 'phone number', 'mobile', 'contact', 'mobile no'],
  job: ['position', 'position applied', 'role', 'job', 'applied for', 'job title'],
  stage: ['stage', 'status', 'current stage', 'pipeline stage'],
  notice: ['notice', 'notice period', 'np', 'availability'],
  experience: ['exp', 'experience', 'years of experience', 'yoe', 'total exp'],
  location: ['location', 'city', 'current location'],
  skills: ['skills', 'key skills', 'tech stack'],
  appliedOn: ['applied date', 'applied on', 'date applied', 'application date', 'date'],
  notes: ['notes', 'comments', 'remarks'],
};

const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Like squash, but keeps decimal points so "1.5 yrs" stays 1.5.
const squashNumber = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();

export function mapHeader(raw) {
  const h = squash(raw);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.some((a) => squash(a) === h)) return field;
  }
  return null;
}

// ---------- individual fields ----------

export function cleanName(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // Only re-case names typed in ALL CAPS or all lowercase; leave "McDonald" alone.
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    return s.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
  }
  return s;
}

export function cleanEmail(raw) {
  const s = String(raw ?? '').trim().toLowerCase().replace(/^mailto:/, '');
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s) ? s : null;
}

export function cleanPhone(raw) {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length === 10 ? digits : null;
}

const STAGE_SYNONYMS = {
  applied: ['applied', 'new', 'application received', 'sourced', 'received'],
  screening: ['screening', 'screen', 'phone screen', 'hr screen', 'shortlisted', 'hr round'],
  interview: ['interview', 'interviewing', 'tech interview', 'technical round', 'onsite', 'round 1', 'round 2', 'final round'],
  offer: ['offer', 'offered', 'offer sent', 'offer extended'],
  hired: ['hired', 'joined', 'accepted'],
  rejected: ['rejected', 'reject', 'declined', 'not selected', 'dropped', 'no show'],
};

export function cleanStage(raw) {
  const s = squash(raw);
  if (!s) return { value: 'applied', guessed: true };
  for (const [stage, words] of Object.entries(STAGE_SYNONYMS)) {
    if (words.includes(s)) return { value: stage, guessed: false };
  }
  return { value: 'applied', guessed: true };
}

// Notice period → number of days. "Immediate" = 0. Blank/unknown = null.
// A bare number of 1–3 is read as months ("2" → 60 days), anything bigger as
// days ("45" → 45). That rule is a guess, so it is flagged in the report.
export function cleanNotice(raw) {
  const s = squashNumber(raw);
  if (!s || ['na', 'n a', 'unknown', 'tbd', '-'].includes(s)) return { value: null };
  if (/\b(immediate|immediately|immediate joiner|available now)\b/.test(s) || /^0( days?)?$/.test(s)) return { value: 0 };

  let m = s.match(/(\d+(?:\.\d+)?)\s*(d|day|days)\b/);
  if (m) return { value: Math.round(Number(m[1])) };
  m = s.match(/(\d+(?:\.\d+)?)\s*(w|wk|wks|week|weeks)\b/);
  if (m) return { value: Math.round(Number(m[1]) * 7) };
  m = s.match(/(\d+(?:\.\d+)?)\s*(m|mo|mon|month|months)\b/);
  if (m) return { value: Math.round(Number(m[1]) * 30) };
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) {
    const n = Number(m[1]);
    return n <= 3 ? { value: Math.round(n * 30), guessed: true } : { value: Math.round(n), guessed: true };
  }
  return { value: null, unreadable: true };
}

export function cleanExperience(raw) {
  const s = squashNumber(raw);
  if (!s) return null;
  if (/fresher|fresh|graduate|none/.test(s)) return 0;
  let years = 0;
  let found = false;
  const y = s.match(/(\d+(?:\.\d+)?)\s*(y|yr|yrs|year|years)\b/);
  if (y) { years += Number(y[1]); found = true; }
  const mo = s.match(/(\d+)\s*(m|mo|mos|month|months)\b/);
  if (mo) { years += Number(mo[1]) / 12; found = true; }
  if (!found && /^\d+(\.\d+)?$/.test(s)) { years = Number(s); found = true; }
  return found ? Math.round(years * 10) / 10 : null;
}

export function cleanSkills(raw) {
  const seen = new Map();
  for (const part of String(raw ?? '').split(/[,;|/]+/)) {
    const skill = part.trim();
    if (skill && !seen.has(skill.toLowerCase())) seen.set(skill.toLowerCase(), skill);
  }
  return [...seen.values()];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function isoDate(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

// Dates come in many shapes. 03/04/2026 could be 3 April or March 4, and a
// single row cannot tell us which, so we pick one rule for the whole file:
// slash/dash dates are DD/MM/YYYY (the Indian format). Impossible dates such
// as 31/02/2026 are reported instead of being rolled over.
export function cleanDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return isoDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return isoDate(year, +m[2], +m[1]);
  }
  m = s.match(/^(\d{1,2})\s+([a-z]{3})[a-z]*,?\s+(\d{4})$/i); // 12 Mar 2026
  if (m && MONTHS.includes(m[2].toLowerCase())) return isoDate(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})$/i); // Mar 12, 2026
  if (m && MONTHS.includes(m[1].toLowerCase())) return isoDate(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  return null;
}

export function matchJob(raw, jobs) {
  const s = squash(raw);
  if (!s) return null;
  const exact = jobs.find((j) => squash(j.title) === s);
  if (exact) return exact;
  // "Sr. Backend Engineer" or "backend" → Backend Engineer, but only if it
  // points at exactly one job; otherwise we would be guessing.
  const partial = jobs.filter((j) => s.includes(squash(j.title)) || squash(j.title).includes(s));
  return partial.length === 1 ? partial[0] : null;
}

// ---------- the whole file ----------

/**
 * @param {string} csvText   raw file contents
 * @param {object[]} jobs    existing jobs, used to match the "position" column
 * @param {Set<string>} existingKeys  "email|jobId" pairs already in the database
 * @returns {{ candidates: object[], report: object }}
 */
export function cleanCandidateCsv(csvText, jobs, existingKeys = new Set()) {
  const rows = parse(csvText, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
    info: true, // gives each record its line number in the file, for the report
  });
  if (rows.length === 0) throw new Error('The file is empty');

  const headerRow = rows[0].record;
  // Drop rows that are only commas; keep the real line number of the rest.
  const dataRows = rows
    .slice(1)
    .map(({ record, info }) => ({ cells: record, rowNo: info.lines }))
    .filter(({ cells }) => cells.some((c) => c));
  const columns = headerRow.map(mapHeader);
  const unknownColumns = headerRow.filter((_, i) => !columns[i]);
  if (!columns.includes('email') || !columns.includes('name')) {
    throw new Error('Could not find a name and an email column in the header row');
  }

  const report = { totalRows: dataRows.length, unknownColumns, fixes: [], warnings: [], skipped: [] };
  const candidates = [];
  const seenInFile = new Map(); // key → first row number

  dataRows.forEach(({ cells, rowNo }) => {

    const raw = {};
    columns.forEach((field, i) => {
      if (field && raw[field] === undefined) raw[field] = cells[i] ?? '';
    });

    const fix = (field, from, to) => {
      if (String(from ?? '') !== String(to ?? '')) report.fixes.push({ row: rowNo, field, from, to });
    };
    const warn = (field, message) => report.warnings.push({ row: rowNo, field, message });
    const skip = (reason) => report.skipped.push({ row: rowNo, name: raw.name || '(no name)', reason });

    const name = cleanName(raw.name);
    if (!name) return skip('Missing name');
    fix('name', raw.name, name);

    const email = cleanEmail(raw.email);
    if (!email) return skip(`Missing or invalid email "${raw.email}"`);
    fix('email', raw.email, email);

    const job = matchJob(raw.job, jobs);
    if (!job) return skip(`Position "${raw.job}" does not match exactly one open job`);
    fix('position', raw.job, job.title);

    const key = `${email}|${job.id}`;
    if (seenInFile.has(key)) return skip(`Duplicate of row ${seenInFile.get(key)} (same email and job)`);
    seenInFile.set(key, rowNo);
    if (existingKeys.has(key)) return skip('Already in the system for this job');

    const phone = raw.phone ? cleanPhone(raw.phone) : null;
    if (raw.phone && !phone) warn('phone', `Could not read phone "${raw.phone}", left blank`);
    else fix('phone', raw.phone, phone ?? '');

    const stage = cleanStage(raw.stage);
    if (stage.guessed) warn('stage', `Unknown stage "${raw.stage ?? ''}", set to applied`);
    else fix('stage', raw.stage, stage.value);

    const notice = cleanNotice(raw.notice);
    if (notice.unreadable) warn('notice', `Could not read notice period "${raw.notice}", left blank`);
    else if (notice.guessed) warn('notice', `Bare number "${raw.notice}" read as ${notice.value} days`);
    else fix('notice', raw.notice, notice.value === null ? '' : `${notice.value} days`);

    const experienceYears = cleanExperience(raw.experience);
    if (raw.experience && experienceYears === null) warn('experience', `Could not read "${raw.experience}"`);
    else fix('experience', raw.experience, experienceYears === null ? '' : `${experienceYears} yrs`);

    const appliedOn = cleanDate(raw.appliedOn);
    if (raw.appliedOn && !appliedOn) warn('appliedOn', `Could not read date "${raw.appliedOn}"`);
    else fix('appliedOn', raw.appliedOn, appliedOn ?? '');

    const location = cleanName(raw.location) || null;
    const skills = cleanSkills(raw.skills);

    candidates.push({
      name,
      email,
      phone,
      jobId: job.id,
      stage: stage.value,
      noticePeriodDays: notice.value,
      experienceYears,
      location,
      skills,
      appliedOn,
      notes: String(raw.notes ?? '').trim(),
      sourceRow: rowNo,
    });
  });

  report.imported = candidates.length;
  return { candidates, report };
}
