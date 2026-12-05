import { useEffect, useState } from 'react';
import { api, STAGE_LABELS, formatNotice } from '../api.js';

const FLOW = ['applied', 'screening', 'interview', 'offer', 'hired'];

export default function Pipeline({ jobs, refreshKey, onChanged, openCandidate }) {
  const [jobId, setJobId] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    api(`/candidates${jobId ? `?jobId=${jobId}` : ''}`).then(setCandidates).catch((e) => setError(e.message));
  }, [jobId, refreshKey]);

  const jobTitle = (id) => jobs.find((j) => j.id === id)?.title ?? '';

  async function move(c, stage) {
    setError('');
    setBusyId(c.id);
    try {
      // Sending the version means the server refuses if someone else changed it first.
      await api(`/candidates/${c.id}`, { method: 'PATCH', body: { stage, version: c.version } });
      onChanged();
    } catch (e) {
      setError(`${c.name}: ${e.message}`);
    } finally {
      setBusyId(null);
    }
  }

  const columns = [...FLOW, 'rejected'];

  return (
    <section>
      <div className="page-head">
        <h1>Pipeline</h1>
        <select value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">All jobs</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
      </div>
      {error && <div className="banner error">{error}</div>}

      <div className="board">
        {columns.map((stage) => {
          const inStage = candidates.filter((c) => c.stage === stage);
          return (
            <div key={stage} className={`column stage-${stage}`}>
              <h2>
                {STAGE_LABELS[stage]} <span className="count">{inStage.length}</span>
              </h2>
              {inStage.map((c) => {
                const i = FLOW.indexOf(c.stage);
                const prev = i > 0 ? FLOW[i - 1] : null;
                const next = i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1] : null;
                const closed = c.stage === 'hired' || c.stage === 'rejected';
                return (
                  <article key={c.id} className="card">
                    <button className="link name" onClick={() => openCandidate(c.id)}>
                      {c.name}
                    </button>
                    <div className="muted small">{jobTitle(c.jobId)}</div>
                    <div className="small">Notice: {formatNotice(c.noticePeriodDays)}</div>
                    {!closed && (
                      <div className="card-actions">
                        <button disabled={!prev || busyId === c.id} onClick={() => move(c, prev)} title="Move back">
                          ←
                        </button>
                        <button disabled={!next || busyId === c.id} onClick={() => move(c, next)} title={`Move to ${next}`}>
                          →
                        </button>
                        <button className="danger" disabled={busyId === c.id} onClick={() => move(c, 'rejected')}>
                          Reject
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
