import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { checkStageMove } from '../src/permissions.js';

const jobByTitle = async (client, title) => (await client.get('/api/jobs')).body.find((j) => j.title === title);

test('requests without a valid token are refused', async () => {
  const { app } = await makeApp();
  const res = await request(app).get('/api/candidates');
  assert.equal(res.status, 401);
});

test('jobs: recruiter creates a job and owns it; viewer cannot', async () => {
  const { riya, dev } = await makeApp();
  const created = await riya.post('/api/jobs').send({ title: 'QA Engineer', department: 'Engineering' });
  assert.equal(created.status, 201);
  assert.equal(created.body.ownerId, 'u_riya');

  assert.equal((await dev.post('/api/jobs').send({ title: 'X' })).status, 403);
  assert.equal((await riya.post('/api/jobs').send({ title: '  ' })).status, 400);
});

test('candidates: full create → read → update → delete flow', async () => {
  const { riya, admin } = await makeApp();
  const job = await jobByTitle(riya, 'Frontend Engineer');

  const created = await riya.post('/api/candidates').send({
    name: 'Test Person', email: 'TEST@Example.com', jobId: job.id, noticePeriodDays: 10, skills: 'React, CSS',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.email, 'test@example.com');
  assert.equal(created.body.stage, 'applied');
  assert.deepEqual(created.body.skills, ['React', 'CSS']);

  const dup = await riya.post('/api/candidates').send({ name: 'Again', email: 'test@example.com', jobId: job.id });
  assert.equal(dup.status, 409);

  const id = created.body.id;
  const moved = await riya.patch(`/api/candidates/${id}`).send({ stage: 'screening', notes: 'Good call' });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.stage, 'screening');

  const read = await riya.get(`/api/candidates/${id}`);
  assert.equal(read.body.notes, 'Good call');

  assert.equal((await riya.delete(`/api/candidates/${id}`)).status, 403); // only admins delete
  assert.equal((await admin.delete(`/api/candidates/${id}`)).status, 204);
  assert.equal((await riya.get(`/api/candidates/${id}`)).status, 404);
});

test('permissions: recruiters only edit candidates on their own jobs, viewers edit nothing', async () => {
  const { riya, karan, dev } = await makeApp();
  const priya = (await riya.get('/api/candidates?q=priya')).body[0]; // Frontend Engineer → Riya's job

  const byKaran = await karan.patch(`/api/candidates/${priya.id}`).send({ notes: 'hi' });
  assert.equal(byKaran.status, 403);
  assert.match(byKaran.body.error, /does not own/);

  assert.equal((await dev.patch(`/api/candidates/${priya.id}`).send({ notes: 'hi' })).status, 403);
  assert.equal((await riya.patch(`/api/candidates/${priya.id}`).send({ email: 'x@y.com' })).status, 400);
});

test('stage rules: no skipping ahead, reject any time, reopen needs admin', async () => {
  const riya = { id: 'u_riya', name: 'Riya', role: 'recruiter' };
  const asha = { id: 'u_asha', name: 'Asha', role: 'admin' };
  assert.equal(checkStageMove(riya, 'applied', 'screening').ok, true);
  assert.equal(checkStageMove(riya, 'applied', 'offer').ok, false);
  assert.equal(checkStageMove(riya, 'interview', 'applied').ok, true);
  assert.equal(checkStageMove(riya, 'screening', 'rejected').ok, true);
  assert.equal(checkStageMove(riya, 'rejected', 'screening').ok, false);
  assert.equal(checkStageMove(asha, 'rejected', 'screening').ok, true);
  assert.equal(checkStageMove(riya, 'applied', 'nope').ok, false);
});

test('editing with an old version number gives 409 instead of overwriting', async () => {
  const { riya } = await makeApp();
  const c = (await riya.get('/api/candidates?q=priya')).body[0];
  assert.equal((await riya.patch(`/api/candidates/${c.id}`).send({ notes: 'first', version: c.version })).status, 200);
  const stale = await riya.patch(`/api/candidates/${c.id}`).send({ notes: 'second', version: c.version });
  assert.equal(stale.status, 409);
});

test('filters: notice period and stage', async () => {
  const { riya } = await makeApp();
  const soon = (await riya.get('/api/candidates?maxNoticeDays=30')).body;
  assert.ok(soon.length > 0);
  assert.ok(soon.every((c) => c.noticePeriodDays !== null && c.noticePeriodDays <= 30));
  const offers = (await riya.get('/api/candidates?stage=offer')).body;
  assert.ok(offers.every((c) => c.stage === 'offer'));
});

test('CSV import: dry run changes nothing, real import skips what exists', async () => {
  const { karan, admin } = await makeApp();
  const before = (await admin.get('/api/candidates')).body.length;

  const dry = await karan.post('/api/import').field('useSample', 'true');
  assert.equal(dry.status, 200);
  assert.equal(dry.body.dryRun, true);
  assert.equal((await admin.get('/api/candidates')).body.length, before);

  const csv = 'Full Name,Email,Position,Notice Period\nNEW PERSON,new@x.com,Data Analyst,1 month\nRiya Cand,r@x.com,Frontend Engineer,10 days\n';
  const real = await karan.post('/api/import').field('dryRun', 'false').attach('file', Buffer.from(csv), 'c.csv');
  assert.equal(real.body.report.imported, 1); // Frontend Engineer belongs to Riya → skipped for Karan
  assert.match(real.body.report.skipped.at(-1).reason, /does not own/);
  const added = (await admin.get('/api/candidates?q=new@x.com')).body[0];
  assert.equal(added.name, 'New Person');
  assert.equal(added.noticePeriodDays, 30);
});

test('every write is in the audit log', async () => {
  const { riya } = await makeApp();
  const c = (await riya.get('/api/candidates?q=priya')).body[0];
  await riya.patch(`/api/candidates/${c.id}`).send({ stage: 'interview' });
  const log = (await riya.get('/api/audit')).body;
  assert.equal(log[0].action, 'candidate.update');
  assert.deepEqual(log[0].details.changes.stage, { from: 'screening', to: 'interview' });
});
