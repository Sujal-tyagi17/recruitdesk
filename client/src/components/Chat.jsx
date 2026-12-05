import { useEffect, useRef, useState } from 'react';
import { api, STAGE_LABELS } from '../api.js';

const SUGGESTIONS = [
  'Who can join soon?',
  'How many candidates are in each stage for Backend Engineer?',
  'What does the policy say about offers?',
  'Move Priya Sharma to interview',
  'What is the relocation budget?',
];

const CITATION = /\[((?:candidate|job|doc|pipeline):[\w#-]+)\]/g;

// Renders the assistant's text: "- " lines become bullets, **bold** works,
// and [candidate:…] style citations become numbered, clickable chips.
function AnswerText({ text, sources, openCandidate }) {
  const order = sources.map((s) => s.id);

  function inline(line, key) {
    const out = [];
    let last = 0;
    for (const m of line.matchAll(CITATION)) {
      out.push(bold(line.slice(last, m.index), `${key}-t${m.index}`));
      const src = sources.find((s) => s.id === m[1]);
      const n = order.indexOf(m[1]) + 1;
      out.push(
        <button
          key={`${key}-c${m.index}`}
          className={`cite cite-${src?.type}`}
          title={src?.excerpt || src?.label}
          onClick={() => src?.type === 'candidate' && openCandidate(src.refId)}
        >
          {n}
        </button>,
      );
      last = m.index + m[0].length;
    }
    out.push(bold(line.slice(last), `${key}-end`));
    return out;
  }

  const lines = text.split('\n');
  const blocks = [];
  let list = [];
  const flush = (i) => {
    if (list.length) blocks.push(<ul key={`ul${i}`}>{list}</ul>);
    list = [];
  };
  lines.forEach((line, i) => {
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    if (bullet) list.push(<li key={i}>{inline(bullet[1], i)}</li>);
    else {
      flush(i);
      if (line.trim()) blocks.push(<p key={i}>{inline(line, i)}</p>);
    }
  });
  flush('end');
  return <>{blocks}</>;
}

function bold(text, key) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return <span key={key}>{parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : p))}</span>;
}

function Proposal({ action, onDecided }) {
  const [state, setState] = useState(action.status);
  const [error, setError] = useState('');

  async function decide(kind) {
    setError('');
    try {
      const res = await api(`/actions/${action.id}/${kind}`, { method: 'POST' });
      setState(res.status);
      onDecided();
    } catch (e) {
      setError(e.message);
      setState('failed');
    }
  }

  const show = (field, v) => (field === 'stage' ? STAGE_LABELS[v] ?? v : v === null || v === '' ? '—' : String(v));

  return (
    <div className={`proposal ${state}`}>
      <div className="proposal-title">
        Proposed change · {action.candidateName} <span className="muted">({action.jobTitle})</span>
      </div>
      <table>
        <tbody>
          {Object.entries(action.diff).map(([field, { from, to }]) => (
            <tr key={field}>
              <td className="muted">{field}</td>
              <td className="from">{show(field, from)}</td>
              <td>→</td>
              <td className="to">{show(field, to)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {action.reason && <div className="small muted">Why: {action.reason}</div>}
      {state === 'pending' ? (
        <div className="proposal-actions">
          <button className="primary" onClick={() => decide('confirm')}>Approve</button>
          <button onClick={() => decide('reject')}>Reject</button>
        </div>
      ) : (
        <div className={`proposal-status ${state}`}>
          {state === 'applied' ? '✓ Applied' : state === 'rejected' ? 'Rejected — nothing changed' : `Not applied${error ? `: ${error}` : ''}`}
        </div>
      )}
    </div>
  );
}

export default function Chat({ me, onChanged, openCandidate }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and
    // React would treat a returned value as a cleanup function.
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  async function send(text) {
    const question = text.trim();
    if (!question || busy) return;
    const next = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setInput('');
    setBusy(true);
    try {
      const res = await api('/chat', {
        method: 'POST',
        body: { messages: next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })) },
      });
      setMessages([...next, { role: 'assistant', content: res.answer, ...res }]);
    } catch (e) {
      setMessages([...next, { role: 'assistant', content: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-head">
        <strong>Assistant</strong>
        <span className="muted small">Answers from live data and documents. Changes need your approval.</span>
      </div>

      <div className="chat-body">
        {messages.length === 0 && (
          <div className="suggestions">
            <p className="muted small">Hi {me?.name ?? ''}, try:</p>
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)}>{s}</button>
            ))}
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''} ${m.grounded === false ? 'idk' : ''}`}>
            {m.role === 'user' ? (
              m.content
            ) : (
              <>
                <AnswerText text={m.content} sources={m.sources || []} openCandidate={openCandidate} />
                {m.proposals?.map((a) => <Proposal key={a.id} action={a} onDecided={onChanged} />)}
                {m.sources?.length > 0 && (
                  <details className="sources">
                    <summary>Sources ({m.sources.length})</summary>
                    <ol>
                      {m.sources.map((s) => (
                        <li key={s.id}>
                          <span className={`tag tag-${s.type}`}>{s.type}</span>{' '}
                          {s.type === 'candidate' ? (
                            <button className="link" onClick={() => openCandidate(s.refId)}>{s.label}</button>
                          ) : (
                            s.label
                          )}
                          {s.excerpt && <blockquote>{s.excerpt}</blockquote>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
                {m.toolCalls?.length > 0 && (
                  <div className="tools-used">Looked up: {[...new Set(m.toolCalls.map((t) => t.tool))].join(', ')}</div>
                )}
              </>
            )}
          </div>
        ))}
        {busy && <div className="msg assistant thinking">Looking it up…</div>}
        <div ref={endRef} />
      </div>

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about candidates or policy…" />
        <button className="primary" disabled={busy || !input.trim()}>Send</button>
      </form>
    </div>
  );
}
