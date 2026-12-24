import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Without this the built app would open and then fail on every request.
  if (!loadEnv(mode, process.cwd()).VITE_API_URL) throw new Error('Set VITE_API_URL in frontend/.env');
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // The backend accepts requests from this address only, so do not drift to another port.
    server: { port: 5173, strictPort: true },
  };
});
