import { useEffect, useState } from 'react';
import { api } from '../api.js';

function describe(entry) {
  const d = entry.details || {};
  switch (entry.action) {
    case 'candidate.update': {
      const parts = Object.entries(d.changes || {}).map(([field, { from, to }]) =>
        field === 'notes' ? 'notes' : `${field}: ${from ?? '—'} → ${to ?? '—'}`,
      );
      return `Updated ${d.name} (${parts.join(', ')})${d.via === 'assistant' ? ' — approved from the assistant' : ''}`;
    }
    case 'candidate.create': return `Added ${d.name} to ${d.job}`;
    case 'candidate.delete': return `Deleted ${d.name}`;
    case 'candidate.import': return `Imported ${d.imported} candidates from CSV (${d.skipped} rows skipped)`;
    case 'job.create': return `Created job ${d.title}`;
    case 'job.update': return `Updated job (${Object.keys(d).join(', ')})`;
    case 'document.upload': return `Uploaded ${d.name}`;
    case 'document.delete': return `Deleted document ${d.name}`;
    default: return entry.action;
  }
}

export default function Activity({ refreshKey }) {
  const [log, setLog] = useState([]);

  useEffect(() => {
    api('/audit').then(setLog);
  }, [refreshKey]);

  return (
    <section>
      <div className="page-head"><h1>Activity</h1></div>
      <p className="muted">Every change, who made it and when — including changes approved from the assistant.</p>
      <ul className="activity">
        {log.map((e) => (
          <li key={e.id}>
            <span className="muted small">{new Date(e.at).toLocaleString()}</span>
            <span><strong>{e.userName}</strong> · {describe(e)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
