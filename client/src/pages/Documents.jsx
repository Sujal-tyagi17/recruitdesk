import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Documents({ me, refreshKey, onChanged }) {
  const [docs, setDocs] = useState([]);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/documents').then(setDocs).catch((e) => setError(e.message));
  }, [refreshKey]);

  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    const form = new FormData();
    form.append('file', file);
    try {
      await api('/documents', { method: 'POST', form });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function view(id) {
    setOpen(open?.id === id ? null : await api(`/documents/${id}`));
  }

  async function remove(doc) {
    if (!window.confirm(`Delete ${doc.name}? The assistant will stop using it.`)) return;
    try {
      await api(`/documents/${doc.id}`, { method: 'DELETE' });
      setOpen(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <div className="page-head">
        <h1>Documents</h1>
        <label className="button primary">
          Upload .txt / .md
          <input type="file" accept=".txt,.md,.markdown" hidden onChange={upload} />
        </label>
      </div>
      <p className="muted">
        The assistant searches these when you ask about rules or definitions, and cites the paragraph it used.
      </p>
      {error && <div className="banner error">{error}</div>}

      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Paragraphs</th><th>Uploaded</th><th /></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td><strong>{d.name}</strong></td>
                <td>{d.chunkCount}</td>
                <td>{d.uploadedBy}, {new Date(d.uploadedAt).toLocaleDateString()}</td>
                <td className="right">
                  <button onClick={() => view(d.id)}>{open?.id === d.id ? 'Hide' : 'View'}</button>{' '}
                  {me?.role === 'admin' && <button className="danger" onClick={() => remove(d)}>Delete</button>}
                </td>
              </tr>
            ))}
            {docs.length === 0 && <tr><td colSpan={4} className="muted center">No documents yet.</td></tr>}
          </tbody>
        </table>
      </div>

      {open && <pre className="panel doc-text">{open.text}</pre>}
    </section>
  );
}
