import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches } from '../src/store/matcher.js';
import { createJsonStore } from '../src/store/index.js';

test('matcher supports the small Mongo subset we use', () => {
  const doc = { name: 'Priya', stage: 'offer', notice: 15, skills: ['React', 'CSS'] };
  assert.ok(matches(doc, { stage: 'offer' }));
  assert.ok(matches(doc, { notice: { $lte: 30 } }));
  assert.ok(!matches(doc, { notice: { $gte: 30 } }));
  assert.ok(matches(doc, { stage: { $in: ['offer', 'hired'] } }));
  assert.ok(matches(doc, { skills: { $regex: 'react', $options: 'i' } }));
  assert.ok(matches(doc, { $or: [{ name: 'Nope' }, { name: { $regex: '^pri', $options: 'i' } }] }));
  assert.ok(!matches({ notice: null }, { notice: { $lte: 30 } })); // unknown notice is not "≤ 30"
});

test('json store: version check on update', async () => {
  const store = createJsonStore(null);
  await store.insert('things', { id: 't1', v: 'a' });
  const updated = await store.update('things', 't1', { v: 'b' }, 1);
  assert.equal(updated.version, 2);
  assert.equal(await store.update('things', 't1', { v: 'c' }, 1), null); // stale
  assert.equal((await store.findOne('things', { id: 't1' })).v, 'b');
});
