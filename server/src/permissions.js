import { STAGES, EDITABLE_CANDIDATE_FIELDS } from './domain.js';

// All permission rules live in this one file. Every write goes through
// these checks on the server — the UI hiding a button is not security.
//
//   admin     → can do everything
//   recruiter → can manage jobs they own and the candidates on those jobs
//   viewer    → read only (e.g. interviewers)

const ok = { ok: true };
const deny = (reason) => ({ ok: false, reason });

export function canCreateJob(user) {
  if (user.role === 'admin' || user.role === 'recruiter') return ok;
  return deny(`${user.name} (${user.role}) cannot create jobs`);
}

export function canEditJob(user, job) {
  if (user.role === 'admin') return ok;
  if (user.role === 'recruiter' && job.ownerId === user.id) return ok;
  return deny(`${user.name} does not own the job "${job.title}"`);
}

// Adding or editing candidates follows the job they applied to.
export function canWriteCandidatesFor(user, job) {
  if (user.role === 'viewer') return deny(`${user.name} has read-only access`);
  return canEditJob(user, job);
}

export function canDeleteCandidate(user) {
  if (user.role === 'admin') return ok;
  return deny('Only admins can delete candidates');
}

// Stage rules: you can move one step forward, any number of steps back, or
// reject at any time. Skipping ahead (applied → offer) is blocked, and a
// rejected/hired candidate can only be reopened by an admin.
export function checkStageMove(user, from, to) {
  if (!STAGES.includes(to)) return deny(`Unknown stage "${to}"`);
  if (from === to) return ok;
  if (from === 'rejected' || from === 'hired') {
    return user.role === 'admin' ? ok : deny(`Only an admin can reopen a ${from} candidate`);
  }
  if (to === 'rejected') return ok;
  const fromIdx = STAGES.indexOf(from);
  const toIdx = STAGES.indexOf(to);
  if (toIdx > fromIdx + 1) {
    return deny(`Cannot skip from ${from} to ${to}; next step is ${STAGES[fromIdx + 1]}`);
  }
  return ok;
}

export function checkCandidateUpdate(user, job, candidate, patch, allowedFields = EDITABLE_CANDIDATE_FIELDS) {
  const access = canWriteCandidatesFor(user, job);
  if (!access.ok) return access;

  const badFields = Object.keys(patch).filter((f) => !allowedFields.includes(f));
  if (badFields.length) return deny(`These fields cannot be changed: ${badFields.join(', ')}`);

  if (patch.stage !== undefined) {
    const move = checkStageMove(user, candidate.stage, patch.stage);
    if (!move.ok) return move;
  }
  return ok;
}
