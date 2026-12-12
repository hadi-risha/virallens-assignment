import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { connectDb, disconnectDb } from './db/connect.js';
import { createApp } from './app.js';
import { failInterruptedJobs } from './services/ingestion.js';
import { embed } from './services/embeddings.js';
import { Chunk } from './models/chunk.js';
import { DocumentModel } from './models/document.js';
import { Message } from './models/message.js';
import { Conversation } from './models/conversation.js';
import { User } from './models/user.js';

async function main() {
  await connectDb();
  // Make sure indexes (including the per-user text index) exist before serving traffic.
  await Promise.all([User, DocumentModel, Chunk, Conversation, Message].map((m) => m.init()));
  await failInterruptedJobs();

  const server = createApp().listen(env.PORT, () => {
    logger.info(`API listening on :${env.PORT}`);
    // Load the PDF reader and the embedding model now. Doing it on the first upload
    // froze the server for a couple of seconds, so the page looked stuck.
    void Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), embed(['warm up'], 'query')]).catch((err) =>
      logger.warn({ err }, 'Warm-up failed; the first upload will load them instead'),
    );
  });

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await disconnectDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
