import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      '@': fileURLToPath(
        new URL('./src', import.meta.url),
      ),
    },
  },

  test: {
    globals: true,
    environment: 'jsdom',

    include: [
      'tests/unit/**/*.{test,spec}.{ts,tsx}',
    ],

    setupFiles: [
      './tests/unit/setup.ts',
    ],

    css: true,
    clearMocks: true,
    restoreMocks: true,
    mockReset: true,

    coverage: {
      provider: 'v8',

      reporter: [
        'text',
        'html',
        'lcov',
      ],

      reportsDirectory: './coverage',

      include: [
        'src/**/*.{ts,tsx}',
      ],

      exclude: [
        'src/main.tsx',
        'src/vite-env.d.ts',
        'src/**/*.d.ts',
        'tests/**',
      ],
    },
  },
})