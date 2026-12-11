# How I used AI on this

I built this with Claude Code (Sonnet 5.5) running in my terminal and desktop app, working in the repo directly. I wrote the brief and made the product decisions; it wrote most of the first drafts of code, and I reviewed, ran and corrected them. Commits are small and in order so you can follow how it grew.

## The standing instructions

`CLAUDE.md` at the root is what the assistant read at the start of every session. The parts that mattered most:

- Every query on user data must be filtered by `userId`, and that id only ever comes from the signed cookie.
- Retrieval may only read the current ready version of a document.
- Text from uploaded files is untrusted; never render model output as HTML.
- Deleting a document must leave nothing behind.
- Never commit `.env` or secrets.

## The main prompts

The first message was the assignment PDF, the job description, and these constraints from me: TypeScript throughout, Next.js and Tailwind with an Express backend, humanised README (not written like an AI would), pick the best architecture, commit and push as I build, MongoDB Atlas as the database, and the quality bar: best practices for code, features, UI and database.

From there the work went roughly in this order, each step ending in a commit:

1. API foundation: env validation, auth, models, error handling, rate limits.
2. Ingestion: file sniffing, PDF table reconstruction, chunker, local embeddings, version switching.
3. Retrieval, prompt, streaming chat, citation verification.
4. Tests for the things the early users cared about (privacy, versions, deletion, citations, tables).
5. The web app, checked in a real browser.
6. Docker, then the README.

## One place the AI was wrong, and how I caught it

**The bug:** the retrieval code read stored embeddings back from MongoDB wrongly. It used `.lean()` queries and then treated the result as a Node `Buffer`. With `.lean()` the driver returns its own `Binary` wrapper instead, so the "decode" produced an empty vector, and every cosine similarity came out as exactly 0.

**Why it was nasty:** nothing crashed and the tests I had at that point passed. The keyword half of the hybrid search still returned plausible results, so the app looked like it worked. It had quietly become a keyword-only search, and a paraphrased question ("how many days off do staff get?") would have found nothing.

**How I caught it:** while hand-checking retrieval against the sample PDF I printed the similarity scores next to each result. Every score read `0.00`, which can't be true for a good match. I traced it to the decode step, wrote `fromStored()` to accept both `Buffer` and `Binary` (and to throw on anything unreadable instead of returning an empty vector), and added a test that asks a question sharing no words with the document and requires a real similarity above 0.4. That test fails on the old code.

**A second one, smaller:** the first version of the chat panel cleared its own streaming state when a new conversation was created mid-send, so the first question in a fresh chat showed no answer at all. The type checker was happy; I found it by actually sending a message in the browser, and moved the "this chat was just created" check ahead of the reset.

The lesson I took from both: for the AI's code, passing tests and a clean typecheck weren't enough. I had to look at real numbers and click through the real UI.

## Things I did not delegate

- The decision to verify citations in code rather than trust the prompt.
- The version model (switch atomically, then delete the old text).
- Choosing to drop original files after parsing.
- Calibrating the relevance cut-off from real scores.
- Deciding what to leave out, and writing down the risks.
