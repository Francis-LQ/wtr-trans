import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'
import { createLocalRerankPlugin } from './server/rerankPlugin.mjs'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // loadEnv stays in the Node config process; no secret is exposed through VITE_* variables.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    plugins: [inspectAttr(), react(), createLocalRerankPlugin(env)],
    server: {
      host: '0.0.0.0',
      port: 7100,
      cors: false,
      watch: {
        ignored: ['**/qa-output/**', '**/tests/fixtures/**', '**/dist/**'],
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  };
});
