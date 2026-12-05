import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Jobs({ jobs, users, refreshKey, onChanged }) {
  const [counts, setCounts] = useState({});
  const [form, setForm] = useState({ title: '', department: '', location: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    api('/candidates').then((all) => {
      const c = {};
      for (const cand of all) c[cand.jobId] = (c[cand.jobId] || 0) + 1;
      setCounts(c);
    });
  }, [refreshKey]);

  const owner = (id) => users.find((u) => u.id === id)?.name ?? id;

  async function create(e) {
    e.preventDefault();
    setError('');
    try {
      await api('/jobs', { method: 'POST', body: form });
      setForm({ title: '', department: '', location: '' });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggle(job) {
    setError('');
    try {
      await api(`/jobs/${job.id}`, { method: 'PATCH', body: { status: job.status === 'open' ? 'closed' : 'open' } });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <div className="page-head"><h1>Jobs</h1></div>

      <form className="panel inline-form" onSubmit={create}>
        <input required placeholder="Job title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <input placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
        <input placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        <button className="primary" type="submit">Create job</button>
      </form>
      {error && <div className="banner error">{error}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Title</th><th>Department</th><th>Location</th><th>Owner</th><th>Candidates</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td><strong>{j.title}</strong></td>
                <td>{j.department}</td>
                <td>{j.location}</td>
                <td>{owner(j.ownerId)}</td>
                <td>{counts[j.id] || 0}</td>
                <td><span className={`badge ${j.status === 'open' ? 'stage-hired' : 'stage-rejected'}`}>{j.status}</span></td>
                <td><button onClick={() => toggle(j)}>{j.status === 'open' ? 'Close' : 'Reopen'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
