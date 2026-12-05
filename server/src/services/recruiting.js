import { HttpError, STAGES, newId, nowIso } from '../domain.js';
import * as perms from '../permissions.js';
import { cleanCandidateCsv, cleanEmail, cleanPhone, cleanSkills } from './csvCleaner.js';

// Business logic for jobs and candidates. Routes and the AI agent both call
// these functions, so the same validation and permission checks apply no
// matter who is asking.

const must = (check) => {
  if (!check.ok) throw new HttpError(403, check.reason);
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function createRecruitingService(store) {
  async function audit(user, action, entity, details) {
    await store.insert('audit', {
      id: newId('log'),
      at: nowIso(),
      userId: user.id,
      userName: user.name,
      action,
      entity,
      details,
    });
  }

  // ---------- jobs ----------

  async function listJobs({ status } = {}) {
    return store.find('jobs', status ? { status } : {}, { sort: { title: 1 } });
  }

  async function getJob(id) {
    const job = await store.findOne('jobs', { id });
    if (!job) throw new HttpError(404, `Job ${id} not found`);
    return job;
  }

  async function createJob(user, input) {
    must(perms.canCreateJob(user));
    const title = String(input.title ?? '').trim();
    if (!title) throw new HttpError(400, 'Job title is required');
    const job = await store.insert('jobs', {
      id: newId('job'),
      title,
      department: String(input.department ?? '').trim() || 'General',
      location: String(input.location ?? '').trim() || 'Remote',
      status: 'open',
      ownerId: user.role === 'admin' && input.ownerId ? input.ownerId : user.id,
      createdAt: nowIso(),
    });
    await audit(user, 'job.create', job.id, { title });
    return job;
  }

  async function updateJob(user, id, input) {
    const job = await getJob(id);
    must(perms.canEditJob(user, job));
    const patch = {};
    if (input.title !== undefined) patch.title = String(input.title).trim();
    if (input.department !== undefined) patch.department = String(input.department).trim();
    if (input.location !== undefined) patch.location = String(input.location).trim();
    if (input.status !== undefined) {
      if (!['open', 'closed'].includes(input.status)) throw new HttpError(400, 'status must be open or closed');
      patch.status = input.status;
    }
    if (patch.title === '') throw new HttpError(400, 'Job title cannot be empty');
    const updated = await store.update('jobs', id, patch);
    await audit(user, 'job.update', id, patch);
    return updated;
  }

  // ---------- candidates ----------

  function buildCandidateQuery({ jobId, stage, stages, q, maxNoticeDays, minExperienceYears, skill } = {}) {
    const query = {};
    if (jobId) query.jobId = jobId;
    if (stage) query.stage = stage;
    else if (stages) query.stage = { $in: stages };
    if (maxNoticeDays !== undefined && maxNoticeDays !== null && maxNoticeDays !== '') {
      query.noticePeriodDays = { $lte: Number(maxNoticeDays) };
    }
    if (minExperienceYears !== undefined && minExperienceYears !== null && minExperienceYears !== '') {
      query.experienceYears = { $gte: Number(minExperienceYears) };
    }
    if (skill) query.skills = { $regex: escapeRegex(String(skill)), $options: 'i' };
    if (q) {
      const re = { $regex: escapeRegex(String(q).trim()), $options: 'i' };
      query.$or = [{ name: re }, { email: re }, { location: re }];
    }
    return query;
  }

  async function listCandidates(filter = {}, { limit } = {}) {
    return store.find('candidates', buildCandidateQuery(filter), { sort: { appliedOn: -1 }, limit });
  }

  async function getCandidate(id) {
    const c = await store.findOne('candidates', { id });
    if (!c) throw new HttpError(404, `Candidate ${id} not found`);
    return c;
  }

  // Validates and normalises the editable fields (used by create and update).
  function cleanCandidateFields(input) {
    const out = {};
    if (input.stage !== undefined) {
      if (!STAGES.includes(input.stage)) throw new HttpError(400, `stage must be one of ${STAGES.join(', ')}`);
      out.stage = input.stage;
    }
    if (input.notes !== undefined) out.notes = String(input.notes).slice(0, 5000);
    if (input.noticePeriodDays !== undefined) {
      if (input.noticePeriodDays === null || input.noticePeriodDays === '') out.noticePeriodDays = null;
      else {
        const n = Number(input.noticePeriodDays);
        if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, 'noticePeriodDays must be a whole number from 0 to 365');
        out.noticePeriodDays = n;
      }
    }
    if (input.experienceYears !== undefined) {
      if (input.experienceYears === null || input.experienceYears === '') out.experienceYears = null;
      else {
        const n = Number(input.experienceYears);
        if (Number.isNaN(n) || n < 0 || n > 60) throw new HttpError(400, 'experienceYears must be between 0 and 60');
        out.experienceYears = n;
      }
    }
    if (input.phone !== undefined) {
      if (!input.phone) out.phone = null;
      else {
        const phone = cleanPhone(input.phone);
        if (!phone) throw new HttpError(400, 'phone must be a 10-digit Indian mobile number');
        out.phone = phone;
      }
    }
    if (input.location !== undefined) out.location = String(input.location).trim() || null;
    if (input.skills !== undefined) {
      out.skills = Array.isArray(input.skills) ? cleanSkills(input.skills.join(',')) : cleanSkills(input.skills);
    }
    return out;
  }

  async function createCandidate(user, input) {
    const job = await getJob(input.jobId);
    must(perms.canWriteCandidatesFor(user, job));
    const name = String(input.name ?? '').trim();
    const email = cleanEmail(input.email);
    if (!name) throw new HttpError(400, 'Name is required');
    if (!email) throw new HttpError(400, 'A valid email is required');
    if (await store.findOne('candidates', { email, jobId: job.id })) {
      throw new HttpError(409, `${email} has already applied for ${job.title}`);
    }
    const fields = cleanCandidateFields(input);
    const candidate = await store.insert('candidates', {
      id: newId('cand'),
      name,
      email,
      jobId: job.id,
      stage: 'applied',
      noticePeriodDays: null,
      experienceYears: null,
      phone: null,
      location: null,
      skills: [],
      notes: '',
      appliedOn: nowIso().slice(0, 10),
      ...fields,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
    await audit(user, 'candidate.create', candidate.id, { name, job: job.title });
    return candidate;
  }

  /**
   * Update a candidate. `expectedVersion` (optional) protects against two
   * people editing at once: if the record changed since you loaded it, you
   * get a 409 instead of overwriting their change.
   */
  async function updateCandidate(user, id, input, { expectedVersion, allowedFields, via = 'ui' } = {}) {
    const candidate = await getCandidate(id);
    const job = await getJob(candidate.jobId);
    const patch = cleanCandidateFields(input);
    if (Object.keys(patch).length === 0) throw new HttpError(400, 'Nothing to update');
    must(perms.checkCandidateUpdate(user, job, candidate, patch, allowedFields));

    const updated = await store.update('candidates', id, { ...patch, updatedAt: nowIso() }, expectedVersion);
    if (!updated) throw new HttpError(409, 'This candidate was changed by someone else. Reload and try again.');

    const changes = Object.fromEntries(Object.keys(patch).map((k) => [k, { from: candidate[k], to: patch[k] }]));
    await audit(user, 'candidate.update', id, { name: candidate.name, via, changes });
    return updated;
  }

  async function deleteCandidate(user, id) {
    must(perms.canDeleteCandidate(user));
    const candidate = await getCandidate(id);
    await store.remove('candidates', id);
    await audit(user, 'candidate.delete', id, { name: candidate.name });
  }

  // ---------- CSV import ----------

  async function importCandidatesCsv(user, csvText, { dryRun = true } = {}) {
    const jobs = await listJobs({ status: 'open' });
    const existing = await store.find('candidates', {});
    const existingKeys = new Set(existing.map((c) => `${c.email}|${c.jobId}`));

    let cleaned;
    try {
      cleaned = cleanCandidateCsv(csvText, jobs, existingKeys);
    } catch (err) {
      throw new HttpError(400, `Could not read the CSV: ${err.message}`);
    }
    const { candidates, report } = cleaned;

    // Rows for jobs this user cannot write to are skipped, not imported.
    const allowed = [];
    for (const c of candidates) {
      const job = jobs.find((j) => j.id === c.jobId);
      const check = perms.canWriteCandidatesFor(user, job);
      if (check.ok) allowed.push(c);
      else report.skipped.push({ row: c.sourceRow, name: c.name, reason: check.reason });
    }
    report.imported = allowed.length;
    report.skipped.sort((a, b) => a.row - b.row);
    report.preview = allowed.map(({ sourceRow, ...c }) => ({
      row: sourceRow,
      ...c,
      jobTitle: jobs.find((j) => j.id === c.jobId)?.title,
    }));

    if (dryRun) return { dryRun: true, report };

    const stamp = nowIso();
    const docs = allowed.map(({ sourceRow, ...c }) => ({
      id: newId('cand'),
      ...c,
      appliedOn: c.appliedOn ?? null, // unreadable dates stay blank rather than pretending
      createdAt: stamp,
      updatedAt: stamp,
    }));
    await store.insertMany('candidates', docs);
    await audit(user, 'candidate.import', 'csv', { imported: docs.length, skipped: report.skipped.length });
    return { dryRun: false, report };
  }

  async function pipelineSummary(jobId) {
    const candidates = await listCandidates(jobId ? { jobId } : {});
    const counts = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const c of candidates) counts[c.stage] = (counts[c.stage] || 0) + 1;
    return { total: candidates.length, byStage: counts };
  }

  async function listAudit({ limit = 100 } = {}) {
    return store.find('audit', {}, { sort: { at: -1 }, limit });
  }

  return {
    audit,
    listJobs,
    getJob,
    createJob,
    updateJob,
    listCandidates,
    getCandidate,
    createCandidate,
    updateCandidate,
    deleteCandidate,
    importCandidatesCsv,
    pipelineSummary,
    listAudit,
  };
}
