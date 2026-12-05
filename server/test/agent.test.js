import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp, scriptedLlm, toolCall, lastToolResult } from './helpers.js';
import { checkCitations, IDK_ANSWER } from '../src/agent/agent.js';
import { searchChunks, chunkDocument } from '../src/services/retriever.js';

const ask = (client, text) => client.post('/api/chat').send({ messages: [{ role: 'user', content: text }] });

test('chat is switched off cleanly when there is no API key', async () => {
  const { riya } = await makeApp({ llm: null });
  const res = await ask(riya, 'hi');
  assert.equal(res.status, 503);
  assert.match(res.body.error, /GROQ_API_KEY/);
});

test('"who can join soon?" uses the policy doc and live data, and cites both', async () => {
  const llm = scriptedLlm([
    toolCall('search_documents', { query: 'join soon notice period' }),
    toolCall('search_candidates', { maxNoticeDays: 30 }),
    (messages) => {
      const docHit = JSON.parse(messages.filter((m) => m.role === 'tool')[0].content).results[0];
      const people = lastToolResult(messages).candidates;
      const lines = people.map((p) => `- ${p.name} (${p.noticePeriodDays} days) [${p.source}]`).join('\n');
      return { content: `Join soon means 30 days or less [${docHit.source}].\n${lines}` };
    },
  ]);
  const { riya } = await makeApp({ llm });
  const res = await ask(riya, 'Who can join soon?');

  assert.equal(res.status, 200);
  assert.equal(res.body.grounded, true);
  const types = new Set(res.body.sources.map((s) => s.type));
  assert.ok(types.has('doc') && types.has('candidate'));
  assert.match(res.body.sources.find((s) => s.type === 'doc').label, /hiring_policy\.md › 1\. Joining/);
  // Hired / rejected people are not "joining soon".
  assert.doesNotMatch(res.body.answer, /Siddharth Rao|Vikram Singh/);
  assert.match(res.body.answer, /Priya Sharma/);
});

test('made-up citations are removed, and an answer with none left becomes "I don\'t know"', async () => {
  const llm = scriptedLlm([{ content: 'The relocation budget is INR 2 lakh [doc:doc_fake#1].' }]);
  const { riya } = await makeApp({ llm });
  const res = await ask(riya, 'What is the relocation budget?');
  assert.equal(res.body.answer, IDK_ANSWER);
  assert.equal(res.body.grounded, false);
  assert.deepEqual(res.body.sources, []);
});

test('an honest "I don\'t know" from the model is passed through', async () => {
  const llm = scriptedLlm([
    toolCall('search_documents', { query: 'relocation budget' }),
    { content: "I don't know — the uploaded documents say nothing about relocation." },
  ]);
  const { riya } = await makeApp({ llm });
  const res = await ask(riya, 'What is the relocation budget?');
  assert.match(res.body.answer, /^I don't know — the uploaded documents/);
});

test('safe action: proposal changes nothing until the user approves', async () => {
  const llm = scriptedLlm([
    toolCall('search_candidates', { nameOrEmail: 'priya' }),
    (m) => toolCall('propose_candidate_update', {
      candidateId: lastToolResult(m).candidates[0].id, changes: { stage: 'interview' }, reason: 'Screen went well',
    }),
    (m) => ({ content: `I've proposed moving Priya to interview [${lastToolResult(m).candidate}]. Approve it below.` }),
  ]);
  const { riya, karan, store } = await makeApp({ llm });
  const res = await ask(riya, 'Move Priya to interview');

  assert.equal(res.body.proposals.length, 1);
  const proposal = res.body.proposals[0];
  assert.deepEqual(proposal.diff.stage, { from: 'screening', to: 'interview' });
  const candidateNow = () => store.findOne('candidates', { id: proposal.candidateId });
  assert.equal((await candidateNow()).stage, 'screening'); // not changed yet

  // Someone else cannot approve Riya's proposal.
  assert.equal((await karan.post(`/api/actions/${proposal.id}/confirm`)).status, 404);

  assert.equal((await riya.post(`/api/actions/${proposal.id}/confirm`)).status, 200);
  assert.equal((await candidateNow()).stage, 'interview');

  // Cannot be applied twice.
  assert.equal((await riya.post(`/api/actions/${proposal.id}/confirm`)).status, 409);

  const log = await store.find('audit', { action: 'candidate.update' });
  assert.equal(log.at(-1).details.via, 'assistant');
});

test('safe action: rejecting a proposal changes nothing', async () => {
  const llm = scriptedLlm([
    toolCall('search_candidates', { nameOrEmail: 'priya' }),
    (m) => toolCall('propose_candidate_update', { candidateId: lastToolResult(m).candidates[0].id, changes: { stage: 'rejected' } }),
    (m) => ({ content: `Proposed [${lastToolResult(m).candidate}].` }),
  ]);
  const { riya, store } = await makeApp({ llm });
  const proposal = (await ask(riya, 'Reject Priya')).body.proposals[0];
  assert.equal((await riya.post(`/api/actions/${proposal.id}/reject`)).body.status, 'rejected');
  assert.equal((await store.findOne('candidates', { id: proposal.candidateId })).stage, 'screening');
});

test('safe action: the server refuses proposals the user is not allowed to make', async () => {
  let toolResult;
  const llm = scriptedLlm([
    toolCall('search_candidates', { nameOrEmail: 'priya' }),
    (m) => toolCall('propose_candidate_update', { candidateId: lastToolResult(m).candidates[0].id, changes: { stage: 'offer' } }),
    (m) => {
      toolResult = lastToolResult(m);
      return { content: `Sorry, I can't: ${toolResult.error}` };
    },
  ]);
  const { karan, store } = await makeApp({ llm });
  const res = await ask(karan, 'Move Priya to offer');
  assert.match(toolResult.error, /does not own/);
  // The refusal is shown to the user, not swallowed into "I don't know".
  assert.match(res.body.answer, /Sorry, I can't: .*does not own/);
  assert.equal(res.body.proposals.length, 0);
  assert.equal(await store.count('actions'), 0);
});

test('safe action: stale proposal is refused if the candidate changed in the meantime', async () => {
  const { riya, store } = await makeApp();
  const priya = (await riya.get('/api/candidates?q=priya')).body[0];
  const { createActionService } = await import('../src/services/actions.js');
  const { createRecruitingService } = await import('../src/services/recruiting.js');
  const recruiting = createRecruitingService(store);
  const actions = createActionService(store, recruiting);
  const user = { id: 'u_riya', name: 'Riya', role: 'recruiter' };

  const action = await actions.propose(user, { candidateId: priya.id, changes: { notes: 'from AI' } });
  await riya.patch(`/api/candidates/${priya.id}`).send({ notes: 'edited by hand' });
  await assert.rejects(actions.confirm(user, action.id), /changed by someone else/);
  assert.equal((await store.findOne('candidates', { id: priya.id })).notes, 'edited by hand');
});

test('safe action: proposals expire', async () => {
  const { store } = await makeApp();
  const { createActionService } = await import('../src/services/actions.js');
  const { createRecruitingService } = await import('../src/services/recruiting.js');
  const actions = createActionService(store, createRecruitingService(store), { ttlMs: -1 });
  const user = { id: 'u_riya', name: 'Riya', role: 'recruiter' };
  const priya = (await store.find('candidates', { email: 'priya.sharma@gmail.com' }))[0];
  const a = await actions.propose(user, { candidateId: priya.id, changes: { notes: 'x' } });
  await assert.rejects(actions.confirm(user, a.id), /expired/);
});

test('the agent cannot change fields outside its small allow-list', async () => {
  const { store } = await makeApp();
  const { createActionService } = await import('../src/services/actions.js');
  const { createRecruitingService } = await import('../src/services/recruiting.js');
  const actions = createActionService(store, createRecruitingService(store));
  const priya = (await store.find('candidates', { email: 'priya.sharma@gmail.com' }))[0];
  await assert.rejects(
    actions.propose({ id: 'u_asha', name: 'Asha', role: 'admin' }, { candidateId: priya.id, changes: { phone: '9999999999' } }),
    /cannot be changed: phone/,
  );
});

test('if the model forgets to cite, it gets one chance to fix it', async () => {
  const llm = scriptedLlm([
    toolCall('search_candidates', { nameOrEmail: 'priya' }),
    { content: 'Priya Sharma is in screening.' }, // no citation
    (m) => {
      const id = JSON.parse(m.filter((x) => x.role === 'tool').at(-1).content).candidates[0].source;
      return { content: `Priya Sharma is in screening [${id}].` };
    },
  ]);
  const { riya } = await makeApp({ llm });
  const res = await ask(riya, 'Where is Priya?');
  assert.equal(res.body.grounded, true);
  assert.match(res.body.answer, /^Priya Sharma is in screening \[candidate:/);
});

test('proposals that change nothing are refused', async () => {
  let toolResult;
  const llm = scriptedLlm([
    toolCall('search_candidates', { nameOrEmail: 'priya' }),
    (m) => toolCall('propose_candidate_update', { candidateId: lastToolResult(m).candidates[0].id, changes: { stage: 'screening' } }),
    (m) => {
      toolResult = lastToolResult(m);
      return { content: 'She is already in screening.' };
    },
  ]);
  const { riya, store } = await makeApp({ llm });
  const res = await ask(riya, 'Move Priya to screening');
  assert.match(toolResult.error, /already has these values/);
  assert.equal(res.body.proposals.length, 0);
  assert.equal(await store.count('actions'), 0);
});

test('checkCitations keeps real ids and drops fake ones', () => {
  const known = new Map([['candidate:cand_1', {}], ['doc:doc_1#2', {}]]);
  const { text, cited } = checkCitations('A [candidate:cand_1] B [candidate:cand_x] C [doc:doc_1#2, job:job_9] [note]', known);
  assert.equal(text, 'A [candidate:cand_1] B C [doc:doc_1#2] [note]');
  assert.deepEqual(cited, ['candidate:cand_1', 'doc:doc_1#2']);
});

test('document search finds the right paragraph and ignores unrelated queries', () => {
  const chunks = chunkDocument('# Offers\n\nOffers are valid for 7 days.\n\n# Referrals\n\nReferral bonus is paid after 90 days.')
    .map((c) => ({ ...c, id: `doc:d#${c.index}` }));
  assert.equal(searchChunks('how long is an offer valid', chunks)[0].heading, 'Offers');
  assert.equal(searchChunks('referral bonus', chunks)[0].heading, 'Referrals');
  assert.deepEqual(searchChunks('relocation budget', chunks), []);
});
