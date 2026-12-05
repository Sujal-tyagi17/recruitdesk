import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { openStore } from './store/index.js';
import { USERS } from './users.js';
import { createRecruitingService } from './services/recruiting.js';
import { createDocumentService } from './services/documents.js';

const readData = (file) => fs.readFileSync(fileURLToPath(new URL(`../data/${file}`, import.meta.url)), 'utf8');

const JOBS = [
  { title: 'Frontend Engineer', department: 'Engineering', location: 'Bengaluru', ownerId: 'u_riya' },
  { title: 'Backend Engineer', department: 'Engineering', location: 'Bengaluru', ownerId: 'u_riya' },
  { title: 'Data Analyst', department: 'Analytics', location: 'Hyderabad', ownerId: 'u_karan' },
  { title: 'Sales Development Representative', department: 'Sales', location: 'Mumbai', ownerId: 'u_karan' },
];

/**
 * Fills an empty store with demo data. The candidates come from the messy
 * sample CSV, run through the same cleaner the Import page uses.
 */
export async function seed(store) {
  const admin = USERS.find((u) => u.role === 'admin');
  const recruiting = createRecruitingService(store);
  const documents = createDocumentService(store);

  for (const job of JOBS) await recruiting.createJob(admin, job);
  await documents.add(admin, 'hiring_policy.md', readData('hiring_policy.md'));
  const { report } = await recruiting.importCandidatesCsv(admin, readData('messy_candidates.csv'), { dryRun: false });
  return report;
}

// `npm run seed` → wipe and re-seed.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = await openStore(config);
  if (process.argv.includes('--reset')) await store.clearAll();
  const report = await seed(store);
  console.log(`Seeded ${JOBS.length} jobs, 1 policy document and ${report.imported} candidates.`);
  console.log(`Skipped ${report.skipped.length} messy rows:`);
  for (const s of report.skipped) console.log(`  row ${s.row}: ${s.reason}`);
  await store.close();
}
