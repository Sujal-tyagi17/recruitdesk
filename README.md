# RecruitDesk

A small recruitment tracker with an AI assistant. Recruiters manage jobs and candidates, import a messy spreadsheet, and ask questions in plain English. The assistant answers from live data and an uploaded policy document, shows its sources, says "I don't know" when it has no answer, and never changes anything without the user's approval.

**Stack:** React (Vite) · Node.js + Express · MongoDB (or a local JSON file) · Groq LLM

![Assistant answering from live data](docs/assistant-pipeline-count.png)

## Features

- **Jobs and candidates:** create, view, update and delete them, and move candidates through stages on a pipeline board.
- **CSV import:** cleans a messy spreadsheet and shows a preview of every fix and skipped row before saving.
- **AI assistant:** calls tools to read live data and search uploaded documents, and cites every source.
- **Safe actions:** the assistant only proposes a change. The user approves it, and the server checks permissions.
- **Roles:** admin, recruiter and read-only viewer, all enforced on the server.
- **Activity log:** a record of every change and who made it.

## Run it locally

Requires **Node.js 20+**.

```bash
git clone https://github.com/Sujal-tyagi17/recruitdesk.git
cd recruitdesk
npm install
npm run setup
```

Create `server/.env` (copy `server/.env.example`) and add a free key from [console.groq.com/keys](https://console.groq.com/keys):

```
GROQ_API_KEY=your_key_here
GROQ_MODEL=openai/gpt-oss-120b
MONGODB_URI=            # optional; leave empty to use a local JSON file
```

```bash
npm run dev
```

Open **http://localhost:5173**. Demo data loads on first start.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API (port 4000) and React app (port 5173) |
| `npm test` | Run the 37 server tests (no API key or database needed) |
| `npm run seed` | Reset the demo data |
| `npm run build` then `npm start` | Serve the built app and API together on port 4000 |

## Demo users

Switch users from the menu at the top right.

| User | Role | Can do |
| --- | --- | --- |
| Asha | Admin | Everything |
| Riya | Recruiter | Edit Frontend and Backend Engineer candidates |
| Karan | Recruiter | Edit Data Analyst and Sales candidates |
| Dev | Viewer | Read only |

**Stage rule:** one step forward at a time, any step back, reject at any time.

## Screenshots

**Approve before change:** the assistant proposes, the user approves, and only then is the record updated. It answers "I don't know" when there is no source.

![Approve flow](docs/assistant-approve-flow.png)

**The server enforces permissions,** even through the assistant.

Karan doesn't own the Frontend Engineer job:

![Not the job owner](docs/refused-not-owner.png)

Riya tries to skip a stage (Applied → Offer):

![Skipping a stage](docs/refused-stage-skip.png)

Dev has read-only access:

![Read-only user](docs/refused-read-only.png)

**CSV import preview:** every fix, warning and skipped row is shown before saving.

![CSV import](docs/import-preview.png)

**Candidates list** with search and filters:

![Candidates](docs/candidates-filter.png)

## How it works

**Assistant.** A tool-calling loop (`server/src/agent`) with six tools: list jobs, search candidates, get a candidate, pipeline summary, search documents, and propose an update. Every tool result carries a source id such as `candidate:…` or `doc:…#2`. After the model answers, the server checks each cited id against what the tools actually returned and removes any it made up. If no real source is left, the model gets one retry; after that the answer becomes "I don't know".

**Safe actions.** The assistant cannot write to the database. `propose_candidate_update` only saves a proposal with a before/after diff. On **Approve**, the server re-checks permissions and stage rules, confirms the record hasn't changed since the proposal, and applies it once. Proposals expire after 15 minutes and only the user who asked can approve them.

**Document search.** Uploaded `.txt`/`.md` files are split into paragraphs and ranked with BM25 keyword search. No extra API or vector database is needed, and each answer can cite the exact paragraph it used.

**CSV cleaning.** The cleaner:
- matches column names
- lowercases emails
- normalises phone numbers
- maps stage names like "phone screen" and "offer sent"
- converts notice periods like "Immediate", "3 weeks" and "2 months" into days
- parses several date formats

Rows with a bad email, an unknown job or a duplicate are skipped with a reason, and guesses are flagged as warnings.

## Project structure

```
server/
  src/agent/        LLM client, tools, agent loop
  src/services/     jobs & candidates, CSV cleaner, documents, approvals
  src/store/        MongoDB and JSON storage (same interface)
  src/permissions.js
  test/             node:test + supertest
  data/             sample messy CSVs and hiring policy
client/
  src/pages/        Pipeline, Candidates, Jobs, Import, Documents, Activity
  src/components/   Chat panel, candidate drawer
```

## Design decisions

- **Demo login:** a user switcher keeps the focus on permissions; real auth (JWT/sessions) would plug into one middleware in `server/src/app.js`.
- **Mock LLM in tests:** the agent loop, citations and approvals are tested without network access or an API key.
