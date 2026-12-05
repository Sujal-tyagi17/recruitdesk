import { config } from './config.js';
import { openStore } from './store/index.js';
import { createApp } from './app.js';
import { createGroqLlm } from './agent/llm.js';
import { seed } from './seed.js';

const store = await openStore(config);

// First run: load demo data so there is something to look at.
if ((await store.count('jobs')) === 0) {
  const report = await seed(store);
  console.log(`Empty database: seeded demo data (${report.imported} candidates).`);
}

const llm = createGroqLlm({ apiKey: config.groqApiKey, model: config.groqModel });
const app = createApp({ store, llm, actionTtlMs: config.actionTtlMs });

app.listen(config.port, () => {
  console.log(`RecruitDesk API on http://localhost:${config.port}`);
  console.log(`  store: ${store.kind}${store.kind === 'json' ? ` (${config.dataFile})` : ''}`);
  console.log(`  AI:    ${llm ? llm.name : 'off (set GROQ_API_KEY to turn it on)'}`);
});
