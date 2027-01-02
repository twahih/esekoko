import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({command, mode}) => {
  const rootDir = import.meta.dirname ?? path.resolve('.');
  const frontendDir = path.resolve(rootDir, 'frontend');
  const distDir = path.resolve(frontendDir, 'dist');
  const env = loadEnv(mode, rootDir, 'VITE_');
  const configuredApiMode = (process.env.VITE_API_MODE ?? env.VITE_API_MODE ?? '').trim().toLowerCase();
  const allowMockBuild = process.env.ALLOW_MOCK_BUILD === '1';

  if (command === 'build' && !allowMockBuild) {
    if (configuredApiMode === 'mock') {
      throw new Error(
        'RELEASE BUILD BLOCKED: VITE_API_MODE=mock is forbidden in production builds. Use VITE_API_MODE=backend (or unset it to default to backend), or pass ALLOW_MOCK_BUILD=1 strictly for local mock debugging.'
      );
    }
    process.env.VITE_API_MODE = 'backend';
  }

  const isBackendRelease =
    command === 'build' ? !allowMockBuild : configuredApiMode === 'backend';
  const mockAdapterPath = path.resolve(frontendDir, 'src/api/adapters/mockAdapter.ts');
  const mockStubPath = path.resolve(frontendDir, 'src/api/adapters/mockStub.ts');
  const localFallbackPath = path.resolve(frontendDir, 'src/api/adapters/localExchangeFallback.ts');
  const localStubPath = path.resolve(frontendDir, 'src/api/adapters/localExchangeStub.ts');

  return {
    root: frontendDir,
    envDir: rootDir,
    ...(isBackendRelease
      ? {
          define: {
            'import.meta.env.VITE_API_MODE': JSON.stringify('backend'),
          },
        }
      : {}),
    build: {
      outDir: distDir,
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main: path.resolve(frontendDir, 'index.html'),
          control: path.resolve(frontendDir, 'control.html'),
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies frontend/src/assets into frontend/dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve in production builds.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const srcAssets = path.resolve(frontendDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'framer-motion'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        {find: '@', replacement: frontendDir},
        ...(isBackendRelease
          ? [
              {find: mockAdapterPath, replacement: mockStubPath},
              {find: /^\.\.\/adapters\/mockAdapter$/, replacement: mockStubPath},
              {find: /^\.\/mockAdapter$/, replacement: mockStubPath},
              {find: localFallbackPath, replacement: localStubPath},
              {find: /^\.\/api\/adapters\/localExchangeFallback$/, replacement: localStubPath},
              {find: /^\.\.\/api\/adapters\/localExchangeFallback$/, replacement: localStubPath},
              {find: /^\.\.\/\.\.\/api\/adapters\/localExchangeFallback$/, replacement: localStubPath},
            ]
          : []),
      ],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
