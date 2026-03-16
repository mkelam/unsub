import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing';

export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    globals: true,
    environment: 'happy-dom', // Browser-like environment for DOM APIs
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/types/**'],
      thresholds: {
        'src/agent': { statements: 80, branches: 80, functions: 80, lines: 80 },
        'src/storage': { statements: 80, branches: 80, functions: 80, lines: 80 },
        'src/utils': { statements: 80, branches: 80, functions: 80, lines: 80 },
      },
    },
  },
  resolve: {
    alias: {
      '@': '/src',
    },
  },
});
