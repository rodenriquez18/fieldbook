import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Test against domain sources, not its build output.
    alias: {
      '@/': fileURLToPath(new URL('./apps/web/', import.meta.url)),
      '@fieldbook/domain': fileURLToPath(
        new URL('./packages/domain/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
      'apps/web/lib/**/*.test.ts',
    ],
    // Integration tests need a running local Supabase: pnpm test:integration
    exclude: ['**/*.integration.test.ts', '**/node_modules/**'],
    environment: 'node',
    restoreMocks: true,
  },
});
