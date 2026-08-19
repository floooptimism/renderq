import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  resolve:{
    tsconfigPaths: true
  },
  server: {
    proxy: {
      "/images": "http://localhost:3000",
      "/jobs": "http://localhost:3000",
    },
  }
})
