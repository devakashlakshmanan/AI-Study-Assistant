# AI Study Assistant (Shared Demo Workspace)

A MERN + RAG study assistant where students upload or type study notes, ask questions grounded in those notes with clickable page/section citations, take 5-question quizzes or manual quizzes, fix weak spots via source passage review and fresh follow-up questions, and track original and follow-up scores separately.

> **Shared Demo Notice:** This build operates as a single shared demo workspace. Authentication, registration, login, JWTs, and multi-user isolation are intentionally deferred to a future iteration. Use synthetic study notes only.

## Student Workflow
1. **Add My Notes**: Upload a text-based `.pdf` or `.txt` file, or type a note organized by title and subject.
2. **Ask My Notes**: Select a ready note, ask a question, and inspect clickable supporting passages (`Page N` / `Section N`).
3. **Test Myself**: Generate 5 grounded MCQs from a note or create a manual quiz; submit for server-side grading.
4. **Fix My Weak Spots**: For a missed AI-generated question, open its source passage, request a simpler explanation, and try 1 fresh follow-up question.
5. **Track Progress**: View `Original quiz: X/Y` and `Follow-up: 1/1` separately in Score History.

## Repository Structure
- `server/` — Express 5 API, Mongoose models, PDF/TXT extraction, Pinecone & Groq adapters, Redis rate limiter, Jest + Supertest tests.
- `client/` — React + Vite frontend opening directly on **My Notes**.
- `docs/` — [architecture.md](docs/architecture.md), [database.md](docs/database.md), and [api-flow.md](docs/api-flow.md).
- `.github/workflows/ci.yml` — Gated CI verification and production deployment workflow.

## Local Setup (Windows PowerShell)

1. **Install dependencies**:
   ```powershell
   Push-Location server; npm ci; Pop-Location
   Push-Location client; npm ci; Pop-Location
   ```

2. **Configure environment files**:
   ```powershell
   Copy-Item server\.env.example server\.env
   Copy-Item client\.env.example client\.env
   ```
   Fill in `server/.env`:
   - `MONGO_URI`: MongoDB Atlas connection string
   - `REDIS_URL`: `redis://127.0.0.1:6379` (for local Memurai on Windows) or TLS `rediss://...` in production
   - `PINECONE_API_KEY`, `PINECONE_INDEX`, `PINECONE_NAMESPACE=demo-workspace`
   - `GROQ_API_KEY`, `GROQ_MODEL=llama-3.3-70b-versatile`
   - `FRONTEND_URL=http://localhost:5173`
   - `AI_RATE_LIMIT_MAX=10`, `AI_RATE_LIMIT_WINDOW_SECONDS=60`

3. **Pinecone Index Setup**:
   Create a Pinecone serverless index configured for **integrated embeddings**:
   - Model: `llama-text-embed-v2`
   - Field map: `text=chunk_text`
   - Namespace used by server: `demo-workspace` (configurable via `PINECONE_NAMESPACE`)

4. **Run locally**:
   ```powershell
   # Terminal 1 (Backend)
   Push-Location server; npm run dev; Pop-Location

   # Terminal 2 (Frontend)
   Push-Location client; npm run dev; Pop-Location
   ```

## Running Tests & Builds
All automated tests mock Pinecone and Groq and require no cloud credentials:
```powershell
Push-Location server; npm test; Pop-Location
Push-Location client; npm run build; Pop-Location
```

## Deployment (Docker-Free, Gated by CI)
- **Render (Backend)**: Native Node runtime, Root Directory `server`, Build Command `npm ci`, Start Command `npm start`, Health Check Path `/api/health`. Set `FRONTEND_URL` to your Vercel URL and configure `MONGO_URI`, `REDIS_URL`, `PINECONE_*`, and `GROQ_*` in Render environment variables.
- **Vercel (Frontend)**: Root Directory `client`, Output Directory `dist`, `VITE_API_BASE_URL` pointing to `https://<your-render-service>.onrender.com/api`.
- **GitHub Actions**: Production deployments only run on pushes to `main` after the `verify` job (`npm ci`, `npm test`, `npm run build`) succeeds. Disable platform auto-deploy-on-push so GitHub Actions is the single production trigger.

## Live URLs
- **Frontend (Vercel)**: https://ai-study-assistant-six-liard.vercel.app/
- **Backend API (Render)**: https://ai-study-assistant-h8nr.onrender.com/
- **Backend Health Check**: https://ai-study-assistant-h8nr.onrender.com/api/health
