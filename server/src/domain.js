// Shared constants and small helpers used across the server.

export const STAGES = ['applied', 'screening', 'interview', 'offer', 'hired', 'rejected'];

// Fields a person (or the AI, on their behalf) may edit on a candidate.
// Name/email/job are fixed after creation: changing who the candidate is
// should be a delete + re-create, not a quiet edit.
export const EDITABLE_CANDIDATE_FIELDS = [
  'stage',
  'notes',
  'noticePeriodDays',
  'phone',
  'location',
  'experienceYears',
  'skills',
];

// The AI assistant gets an even smaller list.
export const AGENT_EDITABLE_FIELDS = ['stage', 'notes', 'noticePeriodDays'];

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const newId = (prefix) => `${prefix}_${crypto.randomUUID().slice(0, 8)}`;

export const nowIso = () => new Date().toISOString();
