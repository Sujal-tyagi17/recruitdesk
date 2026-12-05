import { HttpError, newId, nowIso } from '../domain.js';
import { chunkDocument, searchChunks } from './retriever.js';

// Uploaded policy documents. We store the text split into chunks so the AI
// can cite the exact paragraph it used.
export function createDocumentService(store) {
  async function list() {
    const docs = await store.find('documents', {}, { sort: { uploadedAt: -1 } });
    return docs.map(({ chunks, text, ...meta }) => ({ ...meta, chunkCount: chunks.length }));
  }

  async function get(id) {
    const doc = await store.findOne('documents', { id });
    if (!doc) throw new HttpError(404, `Document ${id} not found`);
    return doc;
  }

  async function add(user, name, text) {
    if (user.role === 'viewer') throw new HttpError(403, `${user.name} has read-only access`);
    if (!/\.(txt|md|markdown)$/i.test(name)) throw new HttpError(400, 'Only .txt and .md files are supported');
    const chunks = chunkDocument(text);
    if (!chunks.length) throw new HttpError(400, 'The document has no text');
    const doc = await store.insert('documents', {
      id: newId('doc'),
      name,
      text,
      chunks,
      uploadedBy: user.name,
      uploadedAt: nowIso(),
    });
    await store.insert('audit', {
      id: newId('log'), at: nowIso(), userId: user.id, userName: user.name,
      action: 'document.upload', entity: doc.id, details: { name },
    });
    return { id: doc.id, name, chunkCount: chunks.length };
  }

  async function remove(user, id) {
    if (user.role !== 'admin') throw new HttpError(403, 'Only admins can delete documents');
    const doc = await get(id);
    await store.remove('documents', id);
    await store.insert('audit', {
      id: newId('log'), at: nowIso(), userId: user.id, userName: user.name,
      action: 'document.delete', entity: id, details: { name: doc.name },
    });
  }

  async function search(query, { limit = 4 } = {}) {
    const docs = await store.find('documents', {});
    const chunks = docs.flatMap((d) =>
      d.chunks.map((c) => ({ ...c, id: `doc:${d.id}#${c.index}`, docId: d.id, docName: d.name })),
    );
    return searchChunks(query, chunks, { limit });
  }

  return { list, get, add, remove, search };
}
