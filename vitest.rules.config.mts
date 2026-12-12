import { defineConfig } from 'vitest/config';

// Firestore Security Rules tests. They need the Firestore emulator: run `npm run test:rules`.
export default defineConfig({
  test: {
    include: ['firestore-tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
});
