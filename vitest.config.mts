import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { environment: 'edge-runtime', include: ['cloud-test/**/*.test.ts'] } });
