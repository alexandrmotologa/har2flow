import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@har2flow/har-core': path.resolve(__dirname, 'packages/har-core/src/index.ts'),
      '@har2flow/chain-solver': path.resolve(__dirname, 'packages/chain-solver/src/index.ts'),
      '@har2flow/schema-inferrer': path.resolve(__dirname, 'packages/schema-inferrer/src/index.ts'),
      '@har2flow/emitters': path.resolve(__dirname, 'packages/emitters/src/index.ts'),
    },
  },
  test: {
    include: ['packages/**/tests/**/*.test.ts', 'apps/**/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
});
