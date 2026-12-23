import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import postcssCascadeLayers from '@csstools/postcss-cascade-layers';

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

const backgroundColor = readToken('bg-page');
/** Browser chrome (iOS Safari's status-bar area, Android's address bar) matches the app bars, not the gold accent. */
const chromeColor = backgroundColor;

function themeColorMeta(color: string): Plugin {
  return {
    name: 'sharghi:theme-color-meta',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'theme-color', content: color }, injectTo: 'head' },
    ],
  };
}

/**
 * Phones in the field run older Safari than the Vite 8 default (iOS 16.4+): build for iOS 14 and
 * the matching desktop browsers. The CSS target stays at 14.1 so logical properties are not
 * rewritten into direction hacks.
 */
const BROWSERS = ['chrome87', 'edge88', 'firefox78'];
const build = {
  target: ['es2020', ...BROWSERS, 'safari14', 'ios14'],
  cssTarget: [...BROWSERS, 'safari14.1', 'ios14.5'],
  rolldownOptions: {
    // The contracts package builds every schema of the platform, the staff panel's too. Building one
    // has no side effect, so the ones this app never reads can go.
    treeshake: { manualPureFunctions: ['z'] },
    output: {
      // Libraries change rarely: in a file of their own, a release does not make customers download them again.
      codeSplitting: { groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/, tags: ['$initial' as const] }] },
    },
  },
};

/**
 * @sharghi/ui ships its component styles in `@layer sharghi-ui`. Safari before 15.4 drops a whole
 * @layer block, so the polyfill rewrites it into plain rules with the same cascade (all CSS reaches
 * PostCSS as one file: styles.css @imports the rest).
 */
const css = { postcss: { plugins: [postcssCascadeLayers()] } };

/** Settings.dc.html "نسخه برنامه": the app's own package version, fixed at build time. */
const appVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  build,
  css,
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    react(),
    themeColorMeta(chromeColor),
    VitePWA({
      registerType: 'autoUpdate',
      // main.tsx registers it, after the first screen has its data.
      injectRegister: null,
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'],
      manifest: {
        // Fixed identity: changing start_url later must not install a second app.
        id: '/',
        name: 'شرقی گلد',
        short_name: 'شرقی گلد',
        description: 'خرید و فروش آنلاین طلا',
        lang: 'fa',
        dir: 'rtl',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // Not locked to portrait (WCAG 1.3.4): a phone in a stand or a wheelchair mount may be sideways.
        orientation: 'any',
        theme_color: chromeColor,
        background_color: backgroundColor,
        icons: [
          // PNGs drawn from icon.svg, and no SVG here: Chromium then picks the SVG, finds it has no
          // pixel size, and refuses to offer the install ("no-acceptable-icon").
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // The mark scaled into the safe zone, so round and squircle launchers do not cut its corners.
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Long-press on the icon (Android). Names as in the app: `nav.assets`, `nav.transactions`.
        shortcuts: [
          { name: 'دارایی‌ها', url: '/assets', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'تراکنش‌ها', url: '/transactions', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
      },
      workbox: {
        // App shell only. API calls are never cached (no runtimeCaching, no API in precache).
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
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
