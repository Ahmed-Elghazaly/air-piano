import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Browser-only glue (camera, MediaPipe, Web Audio graph, canvas drawing,
      // DOM wiring) is exercised by the Playwright tests; the logic it calls
      // is covered here.
      exclude: [
        'src/main.ts',
        'src/app/App.ts',
        'src/app/ui.ts',
        'src/render/Stage.ts',
        'src/audio/AudioEngine.ts',
        'src/audio/offlineRender.ts',
        'src/audio/graph.ts',
        'src/audio/renderWorker.ts',
        'src/tracking/HandTracker.ts',
        'src/tracking/capabilities.ts',
      ],
      thresholds: { lines: 90, functions: 90, branches: 80, statements: 90 },
    },
  },
});
