import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

// The model is the only thing we fake. Everything else (auth, parsing, embeddings,
// retrieval, Mongo) runs for real.
const completion = vi.hoisted(() => ({ calls: 0, reply: '' }));
vi.mock('../src/services/llm.js', () => ({
  streamCompletion: async (p: { onText: (t: string) => void }) => {
    completion.calls++;
    p.onText(completion.reply);
    return { text: completion.reply, refused: false };
  },
}));

const run = process.env.TEST_MONGODB_URI ? describe : describe.skip;

// Hosted databases often forbid dropDatabase, so clear collections instead.
async function wipe() {
  for (const m of Object.values(mongoose.models)) await m.deleteMany({});
}

run('API (needs TEST_MONGODB_URI)', () => {
  let app: import('express').Express;
  const agent = () => request.agent(app);

  beforeAll(async () => {
    const { connectDb } = await import('../src/db/connect.js');
    const { createApp } = await import('../src/app.js');
    await connectDb();
    await wipe();
    for (const m of Object.values(mongoose.models)) await m.init();
    app = createApp();
  });

  afterAll(async () => {
    await wipe();
    await mongoose.disconnect();
  });

  beforeEach(() => {
    completion.calls = 0;
    completion.reply = '';
  });

  async function signup(email: string) {
    const a = agent();
    const res = await a.post('/api/auth/signup').send({ email, password: 'correct-horse-9' });
    expect(res.status).toBe(201);
    return a;
  }

  async function upload(a: ReturnType<typeof agent>, name: string, text: string, path = '/api/documents') {
    const res = await a.post(path).attach('file', Buffer.from(text), name);
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    return res.body.document.id as string;
  }

  async function waitReady(a: ReturnType<typeof agent>, id: string, version?: number) {
    for (let i = 0; i < 120; i++) {
      const { body } = await a.get(`/api/documents/${id}`);
      const v = body.document.versions.find((x: { number: number }) => (version ? x.number === version : true));
      if (v && v.status !== 'processing') return body.document;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error('document did not finish processing');
  }

  async function ask(a: ReturnType<typeof agent>, conversationId: string, content: string) {
    const res = await a.post(`/api/conversations/${conversationId}/messages`).send({ content }).buffer(true).parse((r, cb) => {
      let data = '';
      r.on('data', (c) => (data += c));
      r.on('end', () => cb(null, data));
    });
    if (!String(res.headers['content-type']).includes('text/event-stream')) return { status: res.status, events: [], done: undefined };
    const events = String(res.body)
      .split('\n\n')
      .filter(Boolean)
      .map((block) => JSON.parse(block.split('\n').find((l) => l.startsWith('data: '))!.slice(6)));
    return { status: res.status, events, done: events.find((e) => e.type === 'done')?.message };
  }

  it('requires a session for everything except auth', async () => {
    expect((await request(app).get('/api/documents')).status).toBe(401);
    expect((await request(app).get('/api/conversations')).status).toBe(401);
  });

  it('rejects cross-origin writes', async () => {
    const res = await request(app).post('/api/auth/login').set('Origin', 'https://evil.example').send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
  });

  it('keeps each user\'s documents, answers and conversations private', async () => {
    const alice = await signup('alice@example.com');
    const bob = await signup('bob@example.com');
    const docId = await upload(alice, 'salary.txt', 'The salary band for the senior engineer role is 150,000 to 180,000 dollars per year.');
    await waitReady(alice, docId);

    expect((await bob.get('/api/documents')).body.documents).toEqual([]);
    expect((await bob.get(`/api/documents/${docId}`)).status).toBe(404);
    expect((await bob.delete(`/api/documents/${docId}`)).status).toBe(404);
    expect((await bob.post(`/api/documents/${docId}/versions`).attach('file', Buffer.from('x y z'), 'salary.txt')).status).toBe(404);

    // Bob cannot scope a conversation to Alice's document, and gets nothing when he asks.
    expect((await bob.post('/api/conversations').send({ documentIds: [docId] })).status).toBe(404);
    const bobConvo = (await bob.post('/api/conversations').send({})).body.conversation.id;
    completion.reply = 'The band is 150,000 to 180,000 [1].';
    const answer = await ask(bob, bobConvo, 'What is the salary band for the senior engineer?');
    expect(answer.done.state).toBe('no_answer');
    expect(completion.calls).toBe(0);

    const aliceConvo = (await alice.post('/api/conversations').send({})).body.conversation.id;
    expect((await bob.get(`/api/conversations/${aliceConvo}`)).status).toBe(404);
    expect((await ask(bob, aliceConvo, 'hello')).status).toBe(404);
  });

  it('answers with verified citations and drops made-up ones', async () => {
    const a = await signup('carol@example.com');
    const id = await upload(a, 'lease.txt', 'The monthly rent is 1,450 dollars. The security deposit equals two months of rent.');
    await waitReady(a, id);
    const convo = (await a.post('/api/conversations').send({})).body.conversation.id;

    completion.reply = 'Rent is 1,450 dollars per month [1]. Parking is free [9].';
    const { done, events } = await ask(a, convo, 'How much is the monthly rent?');
    expect(completion.calls).toBe(1);
    expect(done.state).toBe('answered');
    expect(done.content).toBe('Rent is 1,450 dollars per month [1]. Parking is free .');
    expect(done.citations).toHaveLength(1);
    expect(done.citations[0]).toMatchObject({ n: 1, documentName: 'lease.txt', version: 1 });
    expect(events.some((e: { type: string }) => e.type === 'delta')).toBe(true);
  });

  it('ranks by meaning, not just keywords (vector scores are real numbers)', async () => {
    const a = await signup('jules@example.com');
    const id = await upload(a, 'hr.txt', 'Staff members are entitled to twenty five vacation days every year, and unused days expire in March.');
    await waitReady(a, id);
    const { retrieve } = await import('../src/services/retrieval.js');
    const { User } = await import('../src/models/user.js');
    const user = await User.findOne({ email: 'jules@example.com' });
    // No word in common with the document: only embeddings can connect these.
    const hit = await retrieve({ userId: user!._id, query: 'How many days off do employees get annually?' });
    expect(hit.passages[0]?.score ?? 0).toBeGreaterThan(0.4);
    const miss = await retrieve({ userId: user!._id, query: 'What is the capital of France?' });
    expect(miss.passages).toHaveLength(0);
  });

  it('flags an answer that carries no citation, and shows nothing when the model says it cannot answer', async () => {
    const a = await signup('dan@example.com');
    const id = await upload(a, 'policy.txt', 'Employees receive 25 days of paid annual leave each calendar year.');
    await waitReady(a, id);
    const convo = (await a.post('/api/conversations').send({})).body.conversation.id;

    completion.reply = 'Employees get 25 days.';
    expect((await ask(a, convo, 'How many days of annual leave do employees get?')).done.state).toBe('unverified');

    completion.reply = 'INSUFFICIENT_CONTEXT';
    const refused = await ask(a, convo, 'How many days of annual leave do employees get per year?');
    expect(refused.done.state).toBe('no_answer');
    expect(refused.events.filter((e: { type: string }) => e.type === 'delta').map((e: { text: string }) => e.text).join('')).not.toContain('INSUFFICIENT');
  });

  it('only answers from the newest version of a document, and deletes the old text', async () => {
    const a = await signup('erin@example.com');
    const id = await upload(a, 'warranty.txt', 'The warranty period for the product is 12 months from the purchase date.');
    await waitReady(a, id);

    // Same name again is a conflict that points at the existing document.
    const dup = await a.post('/api/documents').attach('file', Buffer.from('The warranty period for the product is 24 months from purchase.'), 'warranty.txt');
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'DUPLICATE_NAME', documentId: id });

    await upload(a, 'warranty.txt', 'The warranty period for the product is 24 months from the purchase date.', `/api/documents/${id}/versions`);
    const doc = await waitReady(a, id, 2);
    expect(doc.currentVersion).toBe(2);

    const { Chunk } = await import('../src/models/chunk.js');
    const stored = await Chunk.find({ documentId: id }).lean();
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((c) => c.version === 2)).toBe(true);
    expect(stored.some((c) => c.text.includes('12 months'))).toBe(false);

    const convo = (await a.post('/api/conversations').send({})).body.conversation.id;
    completion.reply = 'The warranty is 24 months [1].';
    const { done } = await ask(a, convo, 'How long is the warranty period?');
    expect(done.citations[0].version).toBe(2);
    expect(done.citations[0].snippet).toContain('24 months');
  });

  it('refuses an identical re-upload and unsupported files', async () => {
    const a = await signup('fay@example.com');
    const id = await upload(a, 'a.txt', 'Some perfectly ordinary text about quarterly planning.');
    await waitReady(a, id);
    const same = await a.post(`/api/documents/${id}/versions`).attach('file', Buffer.from('Some perfectly ordinary text about quarterly planning.'), 'a.txt');
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe('UNCHANGED');

    const exe = await a.post('/api/documents').attach('file', Buffer.from('MZ\x90\x00\x03'), 'invoice.pdf');
    expect(exe.status).toBe(415);
  });

  it('marks a file with no readable text as failed with a reason', async () => {
    const a = await signup('gus@example.com');
    const id = await upload(a, 'broken.pdf', '%PDF-1.4 this is not really a pdf');
    const doc = await waitReady(a, id);
    expect(doc.status).toBe('failed');
    expect(doc.error).toMatch(/PDF/);
  });

  it('really deletes: chunks gone, answers that quoted the file are scrubbed', async () => {
    const a = await signup('hana@example.com');
    const id = await upload(a, 'secret.txt', 'Project Falcon launches on the first of March and has a budget of nine million.');
    await waitReady(a, id);
    const convo = (await a.post('/api/conversations').send({})).body.conversation.id;
    completion.reply = 'Project Falcon launches on the first of March [1].';
    const first = await ask(a, convo, 'When does Project Falcon launch?');
    expect(first.done.citations).toHaveLength(1);

    expect((await a.delete(`/api/documents/${id}`)).status).toBe(204);

    const { Chunk } = await import('../src/models/chunk.js');
    expect(await Chunk.countDocuments({ documentId: id })).toBe(0);
    const { body } = await a.get(`/api/conversations/${convo}`);
    const assistant = body.messages.find((m: { role: string }) => m.role === 'assistant');
    expect(assistant.state).toBe('removed');
    expect(assistant.citations).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('Falcon launches');

    completion.calls = 0;
    const after = await ask(a, convo, 'When does Project Falcon launch?');
    expect(after.done.state).toBe('no_answer');
    expect(completion.calls).toBe(0);
  });

  it('deleting the account removes all of the user\'s data', async () => {
    const a = await signup('ivan@example.com');
    const id = await upload(a, 'x.txt', 'Data that must disappear when the account is closed down.');
    await waitReady(a, id);
    expect((await a.delete('/api/auth/me').send({ password: 'wrong-password' })).status).toBe(403);
    expect((await a.delete('/api/auth/me').send({ password: 'correct-horse-9' })).status).toBe(204);
    const { Chunk } = await import('../src/models/chunk.js');
    const { DocumentModel } = await import('../src/models/document.js');
    expect(await Chunk.countDocuments({ documentId: id })).toBe(0);
    expect(await DocumentModel.countDocuments({ _id: id })).toBe(0);
  });
});
