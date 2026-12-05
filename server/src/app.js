import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HttpError, STAGES, EDITABLE_CANDIDATE_FIELDS } from './domain.js';
import { USERS, findUserByToken, publicUser } from './users.js';
import { createRecruitingService } from './services/recruiting.js';
import { createDocumentService } from './services/documents.js';
import { createActionService } from './services/actions.js';
import { createAgent } from './agent/agent.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
// Seeding uses messy_candidates.csv; this second messy file has new people
// so the Import page has something fresh to clean.
const SAMPLE_CSV = fileURLToPath(new URL('../data/messy_candidates_new.csv', import.meta.url));

/**
 * Builds the Express app. Everything it depends on is passed in, so tests
 * can give it an in-memory store and a fake LLM.
 */
export function createApp({ store, llm, actionTtlMs }) {
  const recruiting = createRecruitingService(store);
  const documents = createDocumentService(store);
  const actions = createActionService(store, recruiting, { ttlMs: actionTtlMs });
  const agent = createAgent({ llm, recruiting, documents, actions });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // ---------- public ----------

  app.get('/api/health', (req, res) => res.json({ ok: true, store: store.kind, ai: Boolean(llm) }));

  // Demo only: lets the UI show a "switch user" menu.
  app.get('/api/users', (req, res) => res.json(USERS.map((u) => ({ ...publicUser(u), token: u.token }))));

  // The messy sample spreadsheet, so reviewers can open it and compare.
  app.get('/api/import/sample', (req, res) => res.download(SAMPLE_CSV, 'messy_candidates_new.csv'));

  // ---------- everything below needs a user ----------

  app.use('/api', (req, res, next) => {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = findUserByToken(token);
    if (!user) throw new HttpError(401, 'Sign in first (missing or unknown token)');
    req.user = user;
    next();
  });

  app.get('/api/me', (req, res) => res.json(publicUser(req.user)));
  app.get('/api/meta', (req, res) => res.json({ stages: STAGES, editableFields: EDITABLE_CANDIDATE_FIELDS }));

  // Jobs
  app.get('/api/jobs', async (req, res) => res.json(await recruiting.listJobs({ status: req.query.status })));
  app.post('/api/jobs', async (req, res) => res.status(201).json(await recruiting.createJob(req.user, req.body)));
  app.patch('/api/jobs/:id', async (req, res) => res.json(await recruiting.updateJob(req.user, req.params.id, req.body)));

  // Candidates
  app.get('/api/candidates', async (req, res) => {
    const { jobId, stage, q, maxNoticeDays } = req.query;
    res.json(await recruiting.listCandidates({ jobId, stage, q, maxNoticeDays }));
  });
  app.get('/api/candidates/:id', async (req, res) => res.json(await recruiting.getCandidate(req.params.id)));
  app.post('/api/candidates', async (req, res) => {
    res.status(201).json(await recruiting.createCandidate(req.user, req.body));
  });
  app.patch('/api/candidates/:id', async (req, res) => {
    const { version, ...changes } = req.body;
    res.json(await recruiting.updateCandidate(req.user, req.params.id, changes, { expectedVersion: version }));
  });
  app.delete('/api/candidates/:id', async (req, res) => {
    await recruiting.deleteCandidate(req.user, req.params.id);
    res.status(204).end();
  });

  // CSV import: dryRun=true (default) only returns the cleaning report.
  app.post('/api/import', upload.single('file'), async (req, res) => {
    let text;
    if (req.file) text = req.file.buffer.toString('utf8');
    else if (req.body.useSample === 'true' || req.body.useSample === true) text = fs.readFileSync(SAMPLE_CSV, 'utf8');
    else throw new HttpError(400, 'Attach a CSV file or set useSample=true');
    const dryRun = !(req.body.dryRun === 'false' || req.body.dryRun === false);
    res.json(await recruiting.importCandidatesCsv(req.user, text, { dryRun }));
  });

  // Documents for the AI to search
  app.get('/api/documents', async (req, res) => res.json(await documents.list()));
  app.get('/api/documents/:id', async (req, res) => res.json(await documents.get(req.params.id)));
  app.post('/api/documents', upload.single('file'), async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Attach a .txt or .md file');
    res.status(201).json(await documents.add(req.user, req.file.originalname, req.file.buffer.toString('utf8')));
  });
  app.delete('/api/documents/:id', async (req, res) => {
    await documents.remove(req.user, req.params.id);
    res.status(204).end();
  });

  // AI assistant
  app.post('/api/chat', async (req, res) => {
    const messages = Array.isArray(req.body.messages) ? req.body.messages : [];
    res.json(await agent.chat(req.user, messages));
  });

  // Changes proposed by the AI, waiting for a yes/no
  app.get('/api/actions', async (req, res) => res.json(await actions.listForUser(req.user)));
  app.post('/api/actions/:id/confirm', async (req, res) => res.json(await actions.confirm(req.user, req.params.id)));
  app.post('/api/actions/:id/reject', async (req, res) => res.json(await actions.reject(req.user, req.params.id)));

  app.get('/api/audit', async (req, res) => res.json(await recruiting.listAudit()));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve the built React app if it exists (single-server deploy).
  const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(`${clientDist}/index.html`));
  }

  // One error handler for everything. Express 5 forwards async errors here.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    // Our own HttpErrors have messages written for users; anything else
    // (a bug, a database error) is logged and hidden behind a generic message.
    const expose = err instanceof HttpError || status < 500;
    if (!expose) console.error(err);
    res.status(status).json({ error: expose ? err.message : 'Something went wrong on the server' });
  });

  return app;
}
