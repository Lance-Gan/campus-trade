import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  build: mode === 'next' ? { license: { fileName: 'assets/third-party-licenses.txt' } } : {},
}))
