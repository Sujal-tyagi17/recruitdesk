import { useEffect, useState } from 'react';
import { api, STAGE_LABELS, formatNotice } from '../api.js';

const EMPTY = { name: '', email: '', jobId: '', phone: '', noticePeriodDays: '', experienceYears: '', location: '', skills: '' };

export default function Candidates({ jobs, refreshKey, onChanged, openCandidate }) {
  const [filters, setFilters] = useState({ q: '', jobId: '', stage: '', soon: false });
  const [candidates, setCandidates] = useState([]);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.jobId) params.set('jobId', filters.jobId);
    if (filters.stage) params.set('stage', filters.stage);
    if (filters.soon) params.set('maxNoticeDays', '30');
    // Small delay so we don't hit the API on every keystroke.
    const t = setTimeout(() => {
      api(`/candidates?${params}`).then(setCandidates).catch((e) => setError(e.message));
    }, 200);
    return () => clearTimeout(t);
  }, [filters, refreshKey]);

  const set = (key) => (e) => setFilters({ ...filters, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const jobTitle = (id) => jobs.find((j) => j.id === id)?.title ?? '';

  async function create(e) {
    e.preventDefault();
    setFormError('');
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''));
    try {
      const c = await api('/candidates', { method: 'POST', body });
      setForm(EMPTY);
      setShowForm(false);
      onChanged();
      openCandidate(c.id);
    } catch (err) {
      setFormError(err.message);
    }
  }

  const field = (key, label, props = {}) => (
    <label>
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <section>
      <div className="page-head">
        <h1>Candidates</h1>
        <button className="primary" onClick={() => setShowForm((s) => !s)}>
          {showForm ? 'Cancel' : 'Add candidate'}
        </button>
      </div>

      {showForm && (
        <form className="panel form-grid" onSubmit={create}>
          {field('name', 'Name', { required: true })}
          {field('email', 'Email', { required: true, type: 'email' })}
          <label>
            Job
            <select required value={form.jobId} onChange={(e) => setForm({ ...form, jobId: e.target.value })}>
              <option value="">Choose…</option>
              {jobs.filter((j) => j.status === 'open').map((j) => (
                <option key={j.id} value={j.id}>{j.title}</option>
              ))}
            </select>
          </label>
          {field('phone', 'Phone')}
          {field('noticePeriodDays', 'Notice (days)', { type: 'number', min: 0 })}
          {field('experienceYears', 'Experience (yrs)', { type: 'number', min: 0, step: 0.5 })}
          {field('location', 'Location')}
          {field('skills', 'Skills (comma separated)')}
          <div className="form-actions">
            {formError && <span className="error-text">{formError}</span>}
            <button className="primary" type="submit">Save</button>
          </div>
        </form>
      )}

      <div className="filters">
        <input placeholder="Search name, email or city" value={filters.q} onChange={set('q')} />
        <select value={filters.jobId} onChange={set('jobId')}>
          <option value="">All jobs</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <select value={filters.stage} onChange={set('stage')}>
          <option value="">All stages</option>
          {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="check">
          <input type="checkbox" checked={filters.soon} onChange={set('soon')} /> Notice ≤ 30 days
        </label>
      </div>
      {error && <div className="banner error">{error}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th><th>Job</th><th>Stage</th><th>Notice</th><th>Exp</th><th>Location</th><th>Applied</th>
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => (
              <tr key={c.id} onClick={() => openCandidate(c.id)} className="clickable">
                <td><strong>{c.name}</strong><div className="muted small">{c.email}</div></td>
                <td>{jobTitle(c.jobId)}</td>
                <td><span className={`badge stage-${c.stage}`}>{STAGE_LABELS[c.stage]}</span></td>
                <td>{formatNotice(c.noticePeriodDays)}</td>
                <td>{c.experienceYears ?? '—'}</td>
                <td>{c.location ?? '—'}</td>
                <td>{c.appliedOn ?? '—'}</td>
              </tr>
            ))}
            {candidates.length === 0 && (
              <tr><td colSpan={7} className="muted center">No candidates match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
