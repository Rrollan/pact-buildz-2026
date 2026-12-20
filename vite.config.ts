import { defineConfig } from 'vite';
export default defineConfig({
  envDir: false,
  build: {
    target: 'es2023',
    sourcemap: false,
    assetsInlineLimit: 0,
    rolldownOptions: {
      onLog(level, log, handler) {
        // This is a client-only build. Lucide also marks its components for RSC consumers.
        if (
          log.code === 'MODULE_LEVEL_DIRECTIVE' &&
          log.id?.includes('/lucide-react/') &&
          log.message.includes('use client')
        )
          return;
        handler(level, log);
      },
    },
  },
});
