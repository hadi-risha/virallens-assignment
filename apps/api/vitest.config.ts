import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017/unused',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
      WEB_ORIGIN: 'http://localhost:3000',
    },
  },
});
