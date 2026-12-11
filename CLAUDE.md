# Project notes for Claude Code

Chat-with-your-documents app (take-home for ViralLens). Monorepo: `apps/api` (Express 5 + TypeScript + Mongoose) and `apps/web` (Next.js + Tailwind).

## Ground rules
- Never commit `.env` or any secret. Config comes from env vars, validated in `apps/api/src/config/env.ts`.
- Every database read or write of user data must be scoped by `userId`, and `userId` only ever comes from the signed session cookie (`req.userId`), never from the request body or URL.
- Retrieval may only read the *current ready version* of a document (see `services/retrieval.ts`).
- Text from uploaded files is untrusted. It goes into the prompt only inside `<excerpt>` tags and the system prompt says it is data. Never render model output as HTML.
- Deleting a document must remove its chunks, scrub citations that quote it, and leave nothing behind.
- Keep commit messages short and plain.

## Commands
- `npm run dev` runs api (4000) and web (3000)
- `npm test` runs the API tests (unit tests always; DB tests when `TEST_MONGODB_URI` is set)
- `npm run typecheck`
