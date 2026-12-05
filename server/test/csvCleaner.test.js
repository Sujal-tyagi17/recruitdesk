import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  cleanName, cleanEmail, cleanPhone, cleanStage, cleanNotice, cleanExperience,
  cleanSkills, cleanDate, matchJob, mapHeader, cleanCandidateCsv,
} from '../src/services/csvCleaner.js';

const jobs = [
  { id: 'j1', title: 'Frontend Engineer' },
  { id: 'j2', title: 'Backend Engineer' },
  { id: 'j3', title: 'Data Analyst' },
];

test('names: fixes ALL CAPS and lowercase, keeps mixed case', () => {
  assert.equal(cleanName('  PRIYA   SHARMA '), 'Priya Sharma');
  assert.equal(cleanName('meera pillai'), 'Meera Pillai');
  assert.equal(cleanName("Sean McDonald"), 'Sean McDonald');
});

test('emails: lowercases and rejects invalid ones', () => {
  assert.equal(cleanEmail(' Priya.Sharma@Gmail.com '), 'priya.sharma@gmail.com');
  assert.equal(cleanEmail('sneha.k@gmail'), null);
  assert.equal(cleanEmail(''), null);
});

test('phones: strips formatting and the +91 / 0 prefix', () => {
  assert.equal(cleanPhone('+91 98765 43210'), '9876543210');
  assert.equal(cleanPhone('919811223344'), '9811223344');
  assert.equal(cleanPhone('09812312312'), '9812312312');
  assert.equal(cleanPhone('12345'), null);
});

test('stages: maps synonyms and flags unknown ones', () => {
  assert.deepEqual(cleanStage('Phone Screen'), { value: 'screening', guessed: false });
  assert.deepEqual(cleanStage('offer sent'), { value: 'offer', guessed: false });
  assert.deepEqual(cleanStage('not selected'), { value: 'rejected', guessed: false });
  assert.deepEqual(cleanStage('on hold'), { value: 'applied', guessed: true });
  assert.deepEqual(cleanStage(''), { value: 'applied', guessed: true });
});

test('notice period: converts words to days', () => {
  assert.equal(cleanNotice('Immediate').value, 0);
  assert.equal(cleanNotice('15 days').value, 15);
  assert.equal(cleanNotice('3 weeks').value, 21);
  assert.equal(cleanNotice('2 months').value, 60);
  assert.equal(cleanNotice('').value, null);
  assert.equal(cleanNotice('not known').value, null);
  assert.deepEqual(cleanNotice('2'), { value: 60, guessed: true });
  assert.deepEqual(cleanNotice('45'), { value: 45, guessed: true });
  assert.equal(cleanNotice('serving notice').unreadable, true);
});

test('experience: years, months and "fresher"', () => {
  assert.equal(cleanExperience('3 yrs'), 3);
  assert.equal(cleanExperience('2 yrs 6 months'), 2.5);
  assert.equal(cleanExperience('fresher'), 0);
  assert.equal(cleanExperience('4.5'), 4.5);
  assert.equal(cleanExperience(''), null);
});

test('skills: splits on any separator and removes duplicates', () => {
  assert.deepEqual(cleanSkills('React, TypeScript, react'), ['React', 'TypeScript']);
  assert.deepEqual(cleanSkills('Go|Postgres;Kubernetes'), ['Go', 'Postgres', 'Kubernetes']);
});

test('dates: several formats, DD/MM first, impossible dates rejected', () => {
  assert.equal(cleanDate('2026-10-03'), '2026-10-03');
  assert.equal(cleanDate('12/10/2026'), '2026-10-12');
  assert.equal(cleanDate('05-11-2026'), '2026-11-05');
  assert.equal(cleanDate('14 Nov 2026'), '2026-11-14');
  assert.equal(cleanDate('Nov 2 2026'), '2026-11-02');
  assert.equal(cleanDate('31/02/2026'), null);
});

test('job matching: exact, unique partial, and ambiguous', () => {
  assert.equal(matchJob('backend', jobs).id, 'j2');
  assert.equal(matchJob('DATA ANALYST', jobs).id, 'j3');
  assert.equal(matchJob('Engineer', jobs), null); // matches two jobs → do not guess
  assert.equal(matchJob('Product Designer', jobs), null);
});

test('headers: understands common variations', () => {
  assert.equal(mapHeader(' E-mail '), 'email');
  assert.equal(mapHeader('Phone No.'), 'phone');
  assert.equal(mapHeader('Position Applied'), 'job');
  assert.equal(mapHeader('Source'), null);
});

test('whole sample file: imports clean rows and explains every skipped row', () => {
  const csv = fs.readFileSync(new URL('../data/messy_candidates.csv', import.meta.url), 'utf8');
  const { candidates, report } = cleanCandidateCsv(csv, [...jobs, { id: 'j4', title: 'Sales Development Representative' }]);

  assert.equal(report.unknownColumns.length, 1); // "Source"
  const reasons = report.skipped.map((s) => s.reason).join('\n');
  assert.match(reasons, /invalid email "sneha\.k@gmail"/);
  assert.match(reasons, /Missing name/);
  assert.match(reasons, /Duplicate of row 2/);
  assert.match(reasons, /Product Designer/);
  assert.equal(candidates.length + report.skipped.length, 22); // every non-blank row is accounted for

  const priya = candidates.find((c) => c.email === 'priya.sharma@gmail.com');
  assert.equal(priya.name, 'Priya Sharma');
  assert.equal(priya.stage, 'screening');
  assert.equal(priya.noticePeriodDays, 15);
  assert.deepEqual(priya.skills, ['React', 'TypeScript']);

  assert.ok(report.warnings.some((w) => w.field === 'phone' && w.row === 10));
  assert.ok(report.warnings.some((w) => w.field === 'stage' && /on hold/.test(w.message)));
});

test('skips rows already in the database', () => {
  const csv = 'Name,Email,Role\nA,a@x.com,Data Analyst\nB,b@x.com,Data Analyst\n';
  const { candidates, report } = cleanCandidateCsv(csv, jobs, new Set(['a@x.com|j3']));
  assert.equal(candidates.length, 1);
  assert.match(report.skipped[0].reason, /Already in the system/);
});
