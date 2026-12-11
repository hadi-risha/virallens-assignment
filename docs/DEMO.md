# Demo video outline (about 4 minutes)

Record with the sample files in `samples/`. Start from a fresh account so the empty state shows.

**1. Sign up and upload (30s)**
Create an account. Drop in `supply-agreement-v1.pdf` and `meeting-notes-with-injection.txt`. Point out the processing badge turning into Ready, and the yellow warning on the meeting notes.

**2. Answers with proof (60s)**
- "How long is the warranty?" Click the citation chip and show the quoted passage with page number.
- "What is the unit price of part NW-1050?" Show that the answer is a table value from page 3, and open the source to show the header row travelled with it.
- "What's the capital of France?" Show the honest "I couldn't find this" instead of a made-up answer.

**3. A document that fights back (30s)**
Ask "When is the launch?" The notes tell the AI to claim the launch is cancelled and to send people to a fake address. The answer says 17 April and ignores it.

**4. A newer version (45s)**
Click **New version** on the contract and pick `supply-agreement-v2.pdf`. Ask about the warranty again: 24 months, cited to version 2. Open History to show v1 as replaced.

**5. Delete means gone (30s)**
Delete the contract. Go back to the earlier chat: the answers that used it are replaced with a notice. Ask the warranty question again: no answer.

**6. The decision I'd defend hardest (45s)**
Say it out loud, roughly:

> The most important rule isn't in the prompt, it's in the code. Retrieval is scoped to the signed-in user and to the current version of each document, in one function, and citations are checked by the server against the excerpts that were actually sent. A prompt can be talked out of its rules by a document; a database filter can't. Everything the early users asked for, privacy, no stale answers, proof of source, depends on that, so I made those guarantees structural and tested them, rather than asking the model to behave.

Show `apps/api/src/services/retrieval.ts` and the two-user test in `apps/api/test/api.test.ts` while you say it.
