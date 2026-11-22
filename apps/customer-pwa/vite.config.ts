import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Manifest / <meta name="theme-color"> cannot reference CSS variables, so the
 * concrete values are read from the generated design-token CSS at build time.
 * This keeps colour literals out of source (single source of truth = tokens).
 */
const tokensPath = fileURLToPath(
  new URL('../../packages/design-tokens/generated/tokens.css', import.meta.url),
);

function readToken(name: string): string {
  if (!existsSync(tokensPath)) {
    throw new Error(
      'design tokens not generated. Run `pnpm tokens:build` (pnpm --filter @sharghi/design-tokens build).',
    );
  }
  const css = readFileSync(tokensPath, 'utf8');
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
  if (!match?.[1]) throw new Error(`design token --${name} not found in tokens.css`);
  return match[1].trim();
}

const themeColor = readToken('brand-gold');
const backgroundColor = readToken('bg-page');

function themeColorMeta(color: string): Plugin {
  return {
    name: 'sharghi:theme-color-meta',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'theme-color', content: color }, injectTo: 'head' },
    ],
  };
}

export default defineConfig({
  plugins: [
    react(),
    themeColorMeta(themeColor),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'شرقی گلد',
        short_name: 'شرقی گلد',
        description: 'خرید و فروش آنلاین طلا',
        lang: 'fa',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: themeColor,
        background_color: backgroundColor,
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. API calls are never cached (no runtimeCaching, no API in precache).
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/health/, /^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
});
