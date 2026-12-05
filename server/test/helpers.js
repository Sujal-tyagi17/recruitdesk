import request from 'supertest';
import { createJsonStore } from '../src/store/index.js';
import { createApp } from '../src/app.js';
import { seed } from '../src/seed.js';

// A fresh in-memory app with demo data for every test.
export async function makeApp({ llm = null, actionTtlMs } = {}) {
  const store = createJsonStore(null);
  await seed(store);
  const app = createApp({ store, llm, actionTtlMs });
  const as = (token) => ({
    get: (url) => request(app).get(url).set('Authorization', `Bearer ${token}`),
    post: (url) => request(app).post(url).set('Authorization', `Bearer ${token}`),
    patch: (url) => request(app).patch(url).set('Authorization', `Bearer ${token}`),
    delete: (url) => request(app).delete(url).set('Authorization', `Bearer ${token}`),
  });
  return {
    app,
    store,
    admin: as('demo-asha'),
    riya: as('demo-riya'), // owns Frontend + Backend Engineer
    karan: as('demo-karan'), // owns Data Analyst + SDR
    dev: as('demo-dev'), // viewer
  };
}

/**
 * A fake LLM that plays back a script. Each step is either a message object
 * or a function (messages) => message, so a step can read earlier tool
 * results (e.g. to cite a real candidate id). Lets us test the agent loop
 * without calling Groq.
 */
export function scriptedLlm(steps) {
  const calls = [];
  return {
    name: 'fake',
    calls,
    async complete({ messages }) {
      calls.push(messages.map((m) => ({ ...m })));
      const step = steps.shift();
      if (!step) throw new Error('Fake LLM ran out of scripted steps');
      return typeof step === 'function' ? step(messages) : step;
    },
  };
}

export const toolCall = (name, args, id = `call_${name}`) => ({
  content: null,
  tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});

export const lastToolResult = (messages) => JSON.parse(messages.filter((m) => m.role === 'tool').at(-1).content);
