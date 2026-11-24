import path from 'node:path';
import { devvit } from '@devvit/start/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// `vite build` goes through Devvit's plugin, which builds the client (dist/client) and the server
// (dist/server/index.cjs) from devvit.json. `vite` on its own serves the client against a
// simulated server.
//
// The raw art packs in /public are a source for `npm run assets`, not runtime assets, so publicDir
// is off and they never ship.
export default defineConfig(({ command }) =>
  command === 'build'
    ? { publicDir: false, plugins: [react(), devvit({ client: { build: { sourcemap: false } } })] }
    : {
        root: path.resolve(import.meta.dirname, 'src/client'),
        publicDir: false,
        plugins: [react()],
        test: { root: import.meta.dirname, include: ['tests/**/*.test.ts'] },
      },
);
