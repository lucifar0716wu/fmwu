import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    // 允许通过 cloudflared / pinggy / localhost.run / serveo / localtunnel 临时隧道域名访问（仅本机开发用）
    allowedHosts: ['.trycloudflare.com', '.pinggy-free.link', '.pinggy.net', '.lhr.life', '.serveousercontent.com', '.loca.lt'],
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    allowedHosts: ['.trycloudflare.com', '.pinggy-free.link', '.pinggy.net', '.lhr.life', '.serveousercontent.com', '.loca.lt'],
  },
});
