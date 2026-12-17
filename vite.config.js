import { defineConfig } from 'vite';
// GitHub Pages(https://<user>.github.io/game-thought/)에서도 돌도록 상대 경로로 빌드
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });
