import { defineConfig } from 'vitest/config';

/** Security rules suite. Needs the Firestore emulator; run it with `npm run test:rules`. */
export default defineConfig({
  test: {
    include: ['rules/**/*.test.ts'],
    environment: 'node',
  },
});
