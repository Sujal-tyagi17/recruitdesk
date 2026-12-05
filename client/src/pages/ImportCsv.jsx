import { useState } from 'react';
import { api, STAGE_LABELS, formatNotice } from '../api.js';

// Two steps on purpose: first a dry run that shows exactly what the cleaner
// will do, then the real import only when the user agrees.
export default function ImportCsv({ onChanged }) {
  const [file, setFile] = useState(null);
  const [useSample, setUseSample] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(dryRun) {
    setError('');
    setBusy(true);
    const form = new FormData();
    if (useSample) form.append('useSample', 'true');
    else if (file) form.append('file', file);
    form.append('dryRun', String(dryRun));
    try {
      const res = await api('/import', { method: 'POST', form });
      setResult(res);
      if (!dryRun) onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const r = result?.report;
  const ready = useSample || file;

  return (
    <section>
      <div className="page-head"><h1>Import candidates from CSV</h1></div>

      <div className="panel">
        <p>
          Upload the spreadsheet as CSV. Nothing is saved until you press <strong>Import</strong> — first you
          see every fix, guess and skipped row.
        </p>
        <div className="inline-form">
          <input type="file" accept=".csv,text/csv" disabled={useSample} onChange={(e) => { setFile(e.target.files[0]); setResult(null); }} />
          <label className="check">
            <input type="checkbox" checked={useSample} onChange={(e) => { setUseSample(e.target.checked); setResult(null); }} />
            Use the built-in messy sample (<a href="/api/import/sample">download it</a>)
          </label>
          <button disabled={!ready || busy} onClick={() => run(true)}>Preview cleaning</button>
        </div>
        {error && <div className="banner error">{error}</div>}
      </div>

      {r && (
        <>
          <div className={`banner ${result.dryRun ? 'info' : 'success'}`}>
            {result.dryRun
              ? `Preview: ${r.imported} of ${r.totalRows} rows can be imported, ${r.skipped.length} will be skipped.`
              : `Imported ${r.imported} candidates. ${r.skipped.length} rows skipped.`}
            {result.dryRun && r.imported > 0 && (
              <button className="primary" disabled={busy} onClick={() => run(false)}>
                Import {r.imported} candidates
              </button>
            )}
          </div>

          {r.unknownColumns.length > 0 && (
            <p className="muted">Ignored columns: {r.unknownColumns.join(', ')}</p>
          )}

          {r.skipped.length > 0 && (
            <ReportTable title={`Skipped rows (${r.skipped.length})`} head={['Row', 'Name', 'Why']}
              rows={r.skipped.map((s) => [s.row, s.name, s.reason])} />
          )}
          {r.warnings.length > 0 && (
            <ReportTable title={`Imported with a warning (${r.warnings.length})`} head={['Row', 'Field', 'What happened']}
              rows={r.warnings.map((w) => [w.row, w.field, w.message])} />
          )}
          {r.fixes.length > 0 && (
            <details className="panel">
              <summary>Automatic fixes ({r.fixes.length})</summary>
              <ReportTable head={['Row', 'Field', 'Before', 'After']}
                rows={r.fixes.map((f) => [f.row, f.field, String(f.from ?? ''), String(f.to ?? '')])} />
            </details>
          )}
          {result.dryRun && r.preview.length > 0 && (
            <ReportTable title="What will be saved" head={['Row', 'Name', 'Email', 'Job', 'Stage', 'Notice', 'Exp', 'Applied']}
              rows={r.preview.map((c) => [c.row, c.name, c.email, c.jobTitle, STAGE_LABELS[c.stage],
                formatNotice(c.noticePeriodDays), c.experienceYears ?? '—', c.appliedOn ?? '—'])} />
          )}
        </>
      )}
    </section>
  );
}

function ReportTable({ title, head, rows }) {
  return (
    <div className="report">
      {title && <h3>{title}</h3>}
      <div className="table-wrap">
        <table>
          <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
