import { HttpError, AGENT_EDITABLE_FIELDS, newId, nowIso } from '../domain.js';
import { checkCandidateUpdate } from '../permissions.js';

// "Safe actions": the AI never writes to the database. It can only create a
// *proposal*. The change happens when the same user presses Approve, and the
// server checks permissions again at that moment (the user's rights or the
// candidate may have changed since the proposal was made).
export function createActionService(store, recruiting, { ttlMs = 15 * 60 * 1000 } = {}) {
  async function propose(user, { candidateId, changes, reason }) {
    const candidate = await recruiting.getCandidate(candidateId);
    const job = await recruiting.getJob(candidate.jobId);

    // Drop fields that would not change anything (e.g. moving to the stage they're already in).
    const patch = Object.fromEntries(
      Object.entries(changes || {}).filter(([k, v]) => v !== undefined && v !== candidate[k]),
    );
    if (!Object.keys(patch).length) {
      throw new HttpError(400, `Nothing to change: ${candidate.name} already has these values (stage: ${candidate.stage})`);
    }

    const check = checkCandidateUpdate(user, job, candidate, patch, AGENT_EDITABLE_FIELDS);
    if (!check.ok) throw new HttpError(403, check.reason);

    const diff = Object.fromEntries(
      Object.entries(patch).map(([k, v]) => [k, { from: candidate[k] ?? null, to: v }]),
    );
    const action = await store.insert('actions', {
      id: newId('act'),
      type: 'candidate.update',
      status: 'pending',
      userId: user.id,
      candidateId,
      candidateName: candidate.name,
      jobTitle: job.title,
      candidateVersion: candidate.version, // what the user saw when the proposal was made
      changes: patch,
      diff,
      reason: String(reason || '').slice(0, 500),
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
    });
    return action;
  }

  async function getOwn(user, id) {
    const action = await store.findOne('actions', { id });
    // Proposals are private to the user who asked for them.
    if (!action || action.userId !== user.id) throw new HttpError(404, 'Proposal not found');
    return action;
  }

  async function confirm(user, id) {
    const action = await getOwn(user, id);
    if (action.status !== 'pending') throw new HttpError(409, `This proposal is already ${action.status}`);
    if (new Date(action.expiresAt) < new Date()) {
      await store.update('actions', id, { status: 'expired' });
      throw new HttpError(409, 'This proposal expired. Ask the assistant again.');
    }

    // Mark it as being applied first, so a double-click cannot apply it twice.
    const claimed = await store.update('actions', id, { status: 'applying' }, action.version);
    if (!claimed) throw new HttpError(409, 'This proposal is already being handled');

    try {
      // Same function the UI uses: permission + stage rules + version check.
      const candidate = await recruiting.updateCandidate(user, action.candidateId, action.changes, {
        expectedVersion: action.candidateVersion,
        allowedFields: AGENT_EDITABLE_FIELDS,
        via: 'assistant',
      });
      await store.update('actions', id, { status: 'applied', decidedAt: nowIso() });
      return { status: 'applied', candidate };
    } catch (err) {
      await store.update('actions', id, { status: 'failed', error: err.message, decidedAt: nowIso() });
      throw err;
    }
  }

  async function reject(user, id) {
    const action = await getOwn(user, id);
    if (action.status !== 'pending') throw new HttpError(409, `This proposal is already ${action.status}`);
    await store.update('actions', id, { status: 'rejected', decidedAt: nowIso() });
    return { status: 'rejected' };
  }

  async function listForUser(user) {
    return store.find('actions', { userId: user.id }, { sort: { createdAt: -1 }, limit: 50 });
  }

  return { propose, confirm, reject, listForUser };
}
