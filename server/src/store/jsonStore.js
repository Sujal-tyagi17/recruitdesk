import fs from 'node:fs';
import path from 'node:path';
import { matches, sortDocs } from './matcher.js';

// Keeps every collection in memory and writes the whole thing to one JSON
// file after each change. Good enough for a single-process demo app; with
// filePath = null nothing is written (used by the tests).
export function createJsonStore(filePath) {
  let data = {};

  if (filePath && fs.existsSync(filePath)) {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }

  function persist() {
    if (!filePath) return;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, filePath); // atomic swap, so a crash never leaves half a file
  }

  const coll = (name) => (data[name] ??= []);
  const copy = (doc) => (doc ? structuredClone(doc) : null);

  return {
    kind: 'json',

    async find(name, query = {}, { sort, limit } = {}) {
      let docs = coll(name).filter((d) => matches(d, query));
      docs = sortDocs(docs, sort);
      if (limit) docs = docs.slice(0, limit);
      return docs.map(copy);
    },

    async findOne(name, query) {
      return copy(coll(name).find((d) => matches(d, query)));
    },

    async insert(name, doc) {
      const stored = { ...doc, version: 1 };
      coll(name).push(stored);
      persist();
      return copy(stored);
    },

    async insertMany(name, docs) {
      const stored = docs.map((d) => ({ ...d, version: 1 }));
      coll(name).push(...stored);
      persist();
      return stored.map(copy);
    },

    // Returns the updated doc, or null when the id is unknown or the
    // version does not match (someone else changed it first).
    async update(name, id, patch, expectedVersion) {
      const doc = coll(name).find((d) => d.id === id);
      if (!doc) return null;
      if (expectedVersion !== undefined && doc.version !== expectedVersion) return null;
      Object.assign(doc, patch, { version: doc.version + 1 });
      persist();
      return copy(doc);
    },

    async remove(name, id) {
      const list = coll(name);
      const i = list.findIndex((d) => d.id === id);
      if (i === -1) return false;
      list.splice(i, 1);
      persist();
      return true;
    },

    async count(name, query = {}) {
      return coll(name).filter((d) => matches(d, query)).length;
    },

    async clearAll() {
      data = {};
      persist();
    },

    async close() {},
  };
}
