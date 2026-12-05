# RecruitDesk

A small recruitment tracker for teams that are stuck with messy spreadsheets.

- **CRUD app**: jobs and candidates, a pipeline board to move people through hiring stages, and a CSV import that cleans a messy spreadsheet *on purpose* and shows you every fix before saving.
- **AI assistant**: answers questions like *"who can join soon?"* from the live database **and** an uploaded policy document, cites where each fact came from, and says *"I don't know"* when it has no source.
- **Safe actions**: the assistant can propose simple updates (stage, notes, notice period). Nothing changes until you press **Approve**, and the server checks your permissions again at that moment.

Stack: **MongoDB (or a JSON file) · Express · React (Vite) · Node 20+**, with **Groq** for the LLM.

![Import preview](docs/import-preview.png)

---

## Run it

You need Node.js 20 or newer.

```bash
git clone https://github.com/Sujal-tyagi17/recruitdesk.git
cd recruitdesk
npm install          # root helper (concurrently)
npm run setup        # installs server and client packages

cp server/.env.example server/.env
# open server/.env and paste a free Groq key: https://console.groq.com/keys

npm run dev
```

Open **http://localhost:5173**. The API runs on http://localhost:4000.

On first start the server fills an empty database with demo data: 4 jobs, the hiring policy document and the candidates from `server/data/messy_candidates.csv` (cleaned by the same code the Import page uses). Run `npm run seed` any time to wipe and reload it.

| Setting | What it does |
| --- | --- |
| `GROQ_API_KEY` | Turns the assistant on. Without it, everything else still works and the chat says the AI is off. |
| `GROQ_MODEL` | Defaults to `openai/gpt-oss-120b`. |
| `MONGODB_URI` | Use MongoDB (local or Atlas). If empty, data is kept in `server/data/db.json` so you can try the app with no database installed. |

Other commands:

```bash
npm test             # server tests (node:test + supertest), no API key or database needed
npm run build        # build the React app; `npm start` then serves app + API on :4000
```

## Try these

1. Switch user in the top-right menu. **Riya** owns the engineering jobs, **Karan** owns Data Analyst and Sales, **Asha** is admin, **Dev** is read-only.
2. Ask the assistant **"Who can join soon?"**. It looks up what the policy means by "join soon" (30 days or less), queries active candidates with that notice period, and cites both the policy paragraph and each candidate.
3. Ask **"Move Priya Sharma to interview"** as Riya. You get a card with the before/after. Nothing changes until you press Approve. Then check the **Activity** tab.
4. Ask the same as **Karan**: the server refuses, because Karan doesn't own that job.
5. Ask **"What is the relocation budget?"**: the policy doesn't say, so it answers "I don't know".
6. **Import CSV** → tick "use the built-in messy sample" → **Preview cleaning**. You see every skipped row with a reason, every guess, and every automatic fix before anything is saved.

![Permissions on the pipeline](docs/pipeline-permissions.png)

---

## How it works

### Data

```
server/src/
  store/        jsonStore.js and mongoStore.js — same small interface (find, insert, update, …)
  services/     recruiting.js (jobs, candidates, import), csvCleaner.js, documents.js,
                retriever.js (search), actions.js (propose → approve)
  agent/        llm.js (Groq), tools.js, agent.js (the loop + citation check)
  permissions.js   every permission rule in one place
  app.js        Express routes
client/src/     React pages and the chat panel
```

Both stores take the same queries (a small subset of MongoDB's query language), so the services don't know which one is running. The JSON store exists so a reviewer can run the app with zero setup, and so tests run in memory. Every record has a `version` number; an edit sent with an old version gets a **409** instead of silently overwriting someone else's change.

### Cleaning the messy CSV

`server/data/messy_candidates.csv` has the usual spreadsheet problems: odd column names, ALL CAPS and lowercase names, mixed-case emails, phone numbers with `+91`, spaces and dashes, stages written ten different ways ("Phone Screen", "offer sent", "not selected"), notice periods like "Immediate", "3 weeks", "2 months" or just "2", dates in four formats, skills with duplicates, duplicate rows, a row with no name, a broken email, and positions that don't match a job.

Rules (all in `csvCleaner.js`, each one tested):

- **Columns** are matched by name variations ("E-mail", "Email ID" → email). Unknown columns are listed and ignored.
- **Email** is the identity: lowercased, and a row without a valid one is **skipped**, not guessed.
- **Duplicates** (same email + same job) keep the first row; later ones are skipped with "Duplicate of row N". Rows already in the database are skipped too.
- **Position** must match exactly one job. "backend" → Backend Engineer is fine; "Engineer" matches two jobs, so the row is skipped rather than guessed.
- **Stages** are mapped from synonyms. An unknown stage ("on hold") becomes *applied* and is flagged as a warning.
- **Notice period** becomes a number of days (Immediate = 0). A bare number is ambiguous, so 1–3 means months and anything larger means days, and the row is flagged.
- **Dates**: `03/04/2026` could be 3 April or 4 March. One rule for the whole file: DD/MM/YYYY (Indian format). Impossible dates like 31/02 are left blank and flagged.
- Phones become 10 digits or blank (flagged).

Import is two steps: a **dry run** that returns the report, then the real import. Rows for jobs you don't own are skipped with the reason.

### The assistant

It's a plain tool-calling loop (`agent/agent.js`), no framework:

1. The model gets the conversation and six tools: `list_jobs`, `search_candidates`, `get_candidate`, `pipeline_summary`, `search_documents`, `propose_candidate_update`.
2. Tools run with **the signed-in user's permissions** and return JSON where every item has a source id, e.g. `candidate:cand_1a2b3c4d`, `doc:doc_9f8e7d6c#0`, `pipeline:all`.
3. The model must cite those ids in square brackets. After it answers, the **server checks every citation against the ids the tools actually returned** and removes any it made up.
4. If no real citation is left, the model gets **one** retry: "rewrite this citing the tool results, or say I don't know". If it still has none, the server replaces the answer with *"I don't know…"*. Exceptions: a proposal was made, a tool returned an error that the model is explaining (e.g. "you don't own this job"), the model said "I don't know" itself, or it asked a short clarifying question.
5. The UI shows citations as numbered chips. Candidate chips open the record; document chips show the exact paragraph.

**Document search** uses BM25 keyword ranking over paragraphs, written in about 80 lines (`retriever.js`). Why not embeddings? Policy documents are short, keyword search is enough for "notice period" or "offer", it needs no second API or vector database, and every score can be explained. Each paragraph keeps its heading so a citation reads "hiring_policy.md › 4. Offers". With many long documents I would switch to embeddings.

### Safe actions

- The AI **cannot write**. `propose_candidate_update` only stores a *proposal*: who asked, the change, a before/after diff and the record's version at that moment.
- It can only touch `stage`, `notes` and `noticePeriodDays`, and the permission and stage rules are checked when it proposes, so it can't even suggest something you're not allowed to do.
- **Approve** runs the same `updateCandidate` function as the normal UI, so permissions and stage rules are checked again, plus:
  - only the person who asked can approve it (anyone else gets 404);
  - if the candidate changed since the proposal, it's refused (version check);
  - proposals expire after 15 minutes;
  - a proposal is claimed before it's applied, so a double-click can't apply it twice.
- Every change, by hand or approved from the assistant, is in the **Activity** log with who made it.

### Permissions

| | Admin (Asha) | Recruiter (Riya, Karan) | Viewer (Dev) |
| --- | --- | --- | --- |
| View everything | ✓ | ✓ | ✓ |
| Create jobs | ✓ | ✓ (becomes owner) | ✗ |
| Edit jobs / their candidates | all | only jobs they own | ✗ |
| Delete candidates, delete documents | ✓ | ✗ | ✗ |
| Reopen a hired/rejected candidate | ✓ | ✗ | ✗ |
| Upload documents | ✓ | ✓ | ✗ |

Stage rules for everyone: one step forward at a time, any step back, reject at any time. Skipping (Applied → Offer) is blocked.

Login is deliberately fake: the user menu sends a demo token per person. Real auth (sessions or JWT plus password or SSO) was out of scope; all checks are on the server, so it would plug in at one middleware in `app.js`.

## Tests

```bash
npm test
```

37 tests, no network needed:

- **CSV cleaning**: every rule above, plus the whole sample file (every row is either imported or skipped with a reason).
- **API**: auth, the full create → read → update → delete flow, duplicate emails, permissions per role, stage rules, version conflicts, dry-run vs real import, audit log.
- **Agent**: uses a scripted fake LLM so the loop is tested without Groq. It checks that "who can join soon?" cites both the policy and the candidates and leaves out hired/rejected people, that made-up citations are removed and turn the answer into "I don't know", that proposals change nothing until approved, that someone else can't approve, that double-approve, stale proposals and expired proposals are refused, that the AI can't propose fields outside its list or changes that change nothing, that a permission refusal reaches the user, and that a missing citation gets one retry.

## Trade-offs and what I'd do next

- **Fake login** → real auth.
- **Mongo and JSON store share one interface**; the tests run against the JSON store. I'd add a CI job that runs them against a real MongoDB too.
- **Keyword search** → embeddings when there are many or long documents. Only `.txt` and `.md` are accepted; PDF upload would be next.
- **Proposals** cover single-candidate edits. Bulk actions ("reject everyone with 90+ days notice") would need a reviewable list of changes.
- The grounding check proves the cited records exist and were looked up. It can't prove the sentence around a citation is correct, so the UI makes every source one click away.
