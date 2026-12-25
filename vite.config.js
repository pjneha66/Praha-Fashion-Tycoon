import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: {
    port: 3000,
    watch: {
      ignored: ['**/.gradle-user/**', '**/.android-user/**', '**/android/**', '**/graphify-out/**', '**/artifacts/**', '**/dist/**'],
    },
  },
  preview: { port: 4173 },
});
