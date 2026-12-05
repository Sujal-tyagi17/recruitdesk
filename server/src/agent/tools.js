import { STAGES, AGENT_EDITABLE_FIELDS } from '../domain.js';

// The tools the assistant can call. Each tool returns plain JSON, and every
// piece of data carries a `source` id (candidate:…, job:…, doc:…#n,
// pipeline:…). The assistant must cite these ids; the server then checks
// that every cited id really came out of a tool call.

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'list_jobs',
      description: 'List jobs with their id, title, department, status and owner.',
      parameters: {
        type: 'object',
        properties: { status: { type: 'string', enum: ['open', 'closed'] } },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_candidates',
      description:
        'Search candidates in the live database. All filters are optional and combined with AND. ' +
        'noticePeriodDays is a number of days (0 = immediate joiner, null = unknown).',
      parameters: {
        type: 'object',
        properties: {
          jobId: { type: 'string', description: 'Job id from list_jobs' },
          stage: { type: 'string', enum: STAGES },
          includeClosed: {
            type: 'boolean',
            description: 'Include hired and rejected candidates. Default false (only active candidates) unless stage is given.',
          },
          maxNoticeDays: { type: 'integer', description: 'Only candidates whose notice period is at most this many days' },
          minExperienceYears: { type: 'number' },
          skill: { type: 'string', description: 'A skill such as "React" or "SQL"' },
          nameOrEmail: { type: 'string', description: 'Part of a name, email or city' },
          limit: { type: 'integer', description: 'Max results, default 20' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_candidate',
      description: 'Get every field of one candidate, including notes.',
      parameters: {
        type: 'object',
        properties: { candidateId: { type: 'string' } },
        required: ['candidateId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pipeline_summary',
      description: 'Count candidates per hiring stage, for one job or for all jobs.',
      parameters: { type: 'object', properties: { jobId: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_documents',
      description:
        'Search uploaded policy documents (hiring policy etc.) and return the most relevant paragraphs. ' +
        'Use this for any question about rules, definitions or process.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Keywords, e.g. "notice period join soon"' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_candidate_update',
      description:
        'Propose a change to ONE candidate. This does NOT change anything: it creates a proposal that the ' +
        `user must approve in the UI. Only these fields can be changed: ${AGENT_EDITABLE_FIELDS.join(', ')}. ` +
        'The server rejects changes the user is not allowed to make.',
      parameters: {
        type: 'object',
        properties: {
          candidateId: { type: 'string' },
          changes: {
            type: 'object',
            properties: {
              stage: { type: 'string', enum: STAGES },
              notes: { type: 'string', description: 'The full new notes text (replaces the old notes)' },
              noticePeriodDays: { type: 'integer' },
            },
          },
          reason: { type: 'string', description: 'One sentence explaining the change to the user' },
        },
        required: ['candidateId', 'changes'],
      },
    },
  },
];

const ACTIVE_STAGES = STAGES.filter((s) => s !== 'hired' && s !== 'rejected');

const summary = (c, jobTitles) => ({
  source: `candidate:${c.id}`,
  id: c.id,
  name: c.name,
  job: jobTitles[c.jobId] || c.jobId,
  stage: c.stage,
  noticePeriodDays: c.noticePeriodDays,
  experienceYears: c.experienceYears,
  location: c.location,
  skills: c.skills,
});

/**
 * Builds the tool implementations for one chat request. `user` is the person
 * chatting: every tool runs with *their* permissions, never more.
 * `onSource` records each source id handed to the model, with a label for the UI.
 * `onProposal` records proposals so the UI can show Approve/Reject buttons.
 */
export function createToolRunner({ user, recruiting, documents, actions, onSource, onProposal }) {
  async function jobTitleMap() {
    const jobs = await recruiting.listJobs();
    return Object.fromEntries(jobs.map((j) => [j.id, j.title]));
  }

  const handlers = {
    async list_jobs({ status }) {
      const jobs = await recruiting.listJobs({ status });
      return jobs.map((j) => {
        onSource(`job:${j.id}`, { type: 'job', label: j.title, refId: j.id });
        return { source: `job:${j.id}`, id: j.id, title: j.title, department: j.department, status: j.status, ownerId: j.ownerId };
      });
    },

    async search_candidates(args) {
      const titles = await jobTitleMap();
      const limit = Math.min(Number(args.limit) || 20, 50);
      const found = await recruiting.listCandidates({
        jobId: args.jobId,
        stage: args.stage,
        stages: args.stage || args.includeClosed ? undefined : ACTIVE_STAGES,
        maxNoticeDays: args.maxNoticeDays,
        minExperienceYears: args.minExperienceYears,
        skill: args.skill,
        q: args.nameOrEmail,
      });
      const shown = found.slice(0, limit);
      for (const c of shown) onSource(`candidate:${c.id}`, { type: 'candidate', label: c.name, refId: c.id });
      return { totalMatches: found.length, showing: shown.length, candidates: shown.map((c) => summary(c, titles)) };
    },

    async get_candidate({ candidateId }) {
      const c = await recruiting.getCandidate(candidateId);
      const titles = await jobTitleMap();
      onSource(`candidate:${c.id}`, { type: 'candidate', label: c.name, refId: c.id });
      return { ...summary(c, titles), email: c.email, phone: c.phone, appliedOn: c.appliedOn, notes: c.notes };
    },

    async pipeline_summary({ jobId }) {
      const result = await recruiting.pipelineSummary(jobId);
      const key = jobId || 'all';
      let label = 'All jobs pipeline';
      if (jobId) label = `${(await recruiting.getJob(jobId)).title} pipeline`;
      onSource(`pipeline:${key}`, { type: 'pipeline', label, refId: jobId || null });
      return { source: `pipeline:${key}`, ...result };
    },

    async search_documents({ query }) {
      const hits = await documents.search(query);
      for (const h of hits) {
        onSource(h.id, {
          type: 'doc',
          label: `${h.docName}${h.heading ? ` › ${h.heading}` : ''}`,
          refId: h.docId,
          excerpt: h.text,
        });
      }
      if (!hits.length) return { results: [], note: 'No matching paragraphs in the uploaded documents.' };
      return { results: hits.map((h) => ({ source: h.id, document: h.docName, section: h.heading, text: h.text })) };
    },

    async propose_candidate_update({ candidateId, changes, reason }) {
      const action = await actions.propose(user, { candidateId, changes, reason });
      onSource(`candidate:${candidateId}`, { type: 'candidate', label: action.candidateName, refId: candidateId });
      onProposal(action);
      return {
        status: 'waiting_for_user_approval',
        proposalId: action.id,
        candidate: `candidate:${candidateId}`,
        diff: action.diff,
        note: 'Nothing has changed yet. Tell the user to press Approve or Reject on the card below your message.',
      };
    },
  };

  return async function runTool(name, rawArgs) {
    const handler = handlers[name];
    if (!handler) return { error: `Unknown tool ${name}` };
    let args;
    try {
      args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {};
    } catch {
      return { error: 'Arguments were not valid JSON' };
    }
    try {
      return await handler(args);
    } catch (err) {
      // Errors (not found, not allowed…) go back to the model so it can
      // explain them to the user instead of pretending it worked.
      return { error: err.message };
    }
  };
}
