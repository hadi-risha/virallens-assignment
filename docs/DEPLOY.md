# Deploying

Two ways to host this. Pick one.

## A. One server with Docker (simplest, fewest surprises)

Any VM that has Docker will do.

1. Copy the repo to the machine and create a `.env` next to `docker-compose.yml` (see `.env.example`):
   `JWT_SECRET`, your LLM key, and `WEB_ORIGIN=https://your-domain`.
2. `docker compose up --build -d`
3. Put an HTTPS proxy in front of port 3000 (Caddy does it in two lines and handles certificates).
4. Set `TRUST_PROXY=1` for the api service.

## B. Render (API) + Vercel (web)

### 1. Database: MongoDB Atlas
Free M0 cluster, a database user, and Network Access set to `0.0.0.0/0` (Render's IPs change on the free plan). Copy the `mongodb+srv://` string and add the database name before the `?`.

### 2. A language model key
The app talks to Anthropic by default. For a free setup, switch to any OpenAI-compatible provider:

| Provider | Key from | `LLM_BASE_URL` |
|---|---|---|
| Google Gemini | aistudio.google.com/apikey | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Groq | console.groq.com/keys | `https://api.groq.com/openai/v1` |
| OpenRouter | openrouter.ai/keys (use a model ending in `:free`) | `https://openrouter.ai/api/v1` |

Set `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` (check the provider's page for a current free model name). Free tiers have daily limits and change often, so test before relying on them.

### 3. API on Render
New → Web Service → connect the GitHub repo.
- Runtime: **Docker**, Dockerfile path `apps/api/Dockerfile`, root directory left empty (the build needs the whole repo).
- Health check path: `/api/health`
- Environment: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `WEB_ORIGIN` (the Vercel URL, set it after step 4), `TRUST_PROXY=1`, and the LLM variables above.

Heads-up: the free instance has 512 MB of RAM, and the local embedding model is tight there. If the service restarts while ingesting, move to the 1 GB plan. It also sleeps after about 15 minutes idle, so the first request after a pause is slow.

### 4. Web on Vercel
Import the repo. Set **Root Directory** to `apps/web` and keep "Include source files outside of the Root Directory" on. Add one environment variable:
- `API_URL` = your Render URL, e.g. `https://ask-my-docs-api.onrender.com`

Deploy, then go back to Render and set `WEB_ORIGIN` to the Vercel URL and redeploy the API. Cookies and the CSRF origin check need those two to match exactly.

Test a 10 MB PDF upload and a streamed answer after deploying. If Vercel's proxy limits uploads or buffers the stream for you, host the web app on Render as a second Docker service (`apps/web/Dockerfile`) instead.

## What TRUST_PROXY does
Hosts put a proxy in front of the app, so every request seems to come from the proxy's IP. Rate limits are keyed on IP for sign-in, so without this setting all users would share one limit and could lock each other out. `TRUST_PROXY=1` tells Express to trust one proxy hop and read the real client address. Locally and in plain Docker, leave it at 0. If sign-in limits still look shared when Vercel sits in front of Render, try `2`.
