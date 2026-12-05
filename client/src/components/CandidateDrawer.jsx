import { useEffect, useState } from 'react';
import { api, STAGE_LABELS } from '../api.js';

const toForm = (c) => ({
  stage: c.stage,
  noticePeriodDays: c.noticePeriodDays ?? '',
  experienceYears: c.experienceYears ?? '',
  phone: c.phone ?? '',
  location: c.location ?? '',
  skills: (c.skills || []).join(', '),
  notes: c.notes ?? '',
});

export default function CandidateDrawer({ id, me, jobs, refreshKey, onClose, onChanged }) {
  const [candidate, setCandidate] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api(`/candidates/${id}`)
      .then((c) => {
        setCandidate(c);
        setForm(toForm(c));
      })
      .catch((e) => setError(e.message));
  }, [id, refreshKey]);

  if (!candidate || !form) {
    return (
      <div className="drawer-backdrop" onClick={onClose}>
        <div className="drawer" onClick={(e) => e.stopPropagation()}>{error || 'Loading…'}</div>
      </div>
    );
  }

  const job = jobs.find((j) => j.id === candidate.jobId);

  async function save(e) {
    e.preventDefault();
    setError('');
    setSaved(false);
    // Only send fields that actually changed.
    const original = toForm(candidate);
    const changes = Object.fromEntries(Object.entries(form).filter(([k, v]) => String(v) !== String(original[k])));
    if (!Object.keys(changes).length) return;
    try {
      const updated = await api(`/candidates/${id}`, { method: 'PATCH', body: { ...changes, version: candidate.version } });
      setCandidate(updated);
      setForm(toForm(updated));
      setSaved(true);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${candidate.name}? This cannot be undone.`)) return;
    try {
      await api(`/candidates/${id}`, { method: 'DELETE' });
      onChanged();
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  const input = (key, label, props = {}) => (
    <label>
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <h2>{candidate.name}</h2>
            <div className="muted">{candidate.email} · {job?.title}</div>
          </div>
          <button className="icon" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <form className="form-grid" onSubmit={save}>
          <label>
            Stage
            <select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
              {Object.entries(STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {input('noticePeriodDays', 'Notice (days)', { type: 'number', min: 0 })}
          {input('experienceYears', 'Experience (yrs)', { type: 'number', min: 0, step: 0.1 })}
          {input('phone', 'Phone')}
          {input('location', 'Location')}
          {input('skills', 'Skills')}
          <label className="full">
            Notes
            <textarea rows={5} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="form-actions full">
            {error && <span className="error-text">{error}</span>}
            {saved && <span className="ok-text">Saved</span>}
            {me?.role === 'admin' && <button type="button" className="danger" onClick={remove}>Delete</button>}
            <button className="primary" type="submit">Save changes</button>
          </div>
        </form>
        <p className="muted small">
          Applied {candidate.appliedOn ?? 'date unknown'} · version {candidate.version} · last updated{' '}
          {new Date(candidate.updatedAt).toLocaleString()}
        </p>
      </div>
    </div>
  );
}
