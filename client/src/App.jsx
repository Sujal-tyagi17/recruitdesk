import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import Pipeline from './pages/Pipeline.jsx';
import Candidates from './pages/Candidates.jsx';
import Jobs from './pages/Jobs.jsx';
import ImportCsv from './pages/ImportCsv.jsx';
import Documents from './pages/Documents.jsx';
import Activity from './pages/Activity.jsx';
import CandidateDrawer from './components/CandidateDrawer.jsx';
import Chat from './components/Chat.jsx';

const TABS = [
  ['pipeline', 'Pipeline'],
  ['candidates', 'Candidates'],
  ['jobs', 'Jobs'],
  ['import', 'Import CSV'],
  ['documents', 'Documents'],
  ['activity', 'Activity'],
];

export default function App() {
  const [users, setUsers] = useState([]);
  const [token, setTok] = useState(getToken());
  const [jobs, setJobs] = useState([]);
  const [tab, setTab] = useState('pipeline');
  const [openId, setOpenId] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  // Bumped after any change so every page reloads its data.
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState('');

  const me = users.find((u) => u.token === token);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  useEffect(() => {
    fetch('/api/users')
      .then((r) => r.json())
      .then(setUsers)
      .catch(() => setLoadError('Cannot reach the API. Is the server running on port 4000?'));
  }, []);

  useEffect(() => {
    api('/jobs').then(setJobs).catch((e) => setLoadError(e.message));
  }, [token, refreshKey]);

  function switchUser(next) {
    setToken(next);
    setTok(next);
    refresh();
  }

  const pageProps = { jobs, me, users, refreshKey, onChanged: refresh, openCandidate: setOpenId };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">R</span> RecruitDesk
        </div>
        <nav className="tabs">
          {TABS.map(([key, label]) => (
            <button key={key} className={tab === key ? 'tab active' : 'tab'} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </nav>
        <label className="user-switch" title="Demo: switch user to see permissions change">
          <span>Signed in as</span>
          <select value={token} onChange={(e) => switchUser(e.target.value)}>
            {users.map((u) => (
              <option key={u.id} value={u.token}>
                {u.name} · {u.title}
              </option>
            ))}
          </select>
        </label>
        <button className="chat-toggle" onClick={() => setChatOpen((o) => !o)}>
          {chatOpen ? 'Close assistant' : 'Assistant'}
        </button>
      </header>

      {loadError && <div className="banner error">{loadError}</div>}

      <div className="layout">
        <main className="content">
          {tab === 'pipeline' && <Pipeline {...pageProps} />}
          {tab === 'candidates' && <Candidates {...pageProps} />}
          {tab === 'jobs' && <Jobs {...pageProps} />}
          {tab === 'import' && <ImportCsv {...pageProps} />}
          {tab === 'documents' && <Documents {...pageProps} />}
          {tab === 'activity' && <Activity {...pageProps} />}
        </main>
        <aside className={chatOpen ? 'chat-panel open' : 'chat-panel'}>
          {/* key: a new user starts a fresh conversation */}
          <Chat key={token} me={me} onChanged={refresh} openCandidate={setOpenId} />
        </aside>
      </div>

      {openId && (
        <CandidateDrawer
          id={openId}
          me={me}
          jobs={jobs}
          refreshKey={refreshKey}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}
