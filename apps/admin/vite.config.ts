import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import postcssCascadeLayers from '@csstools/postcss-cascade-layers';

/**
 * Phones in the field run older Safari than the Vite 8 default (iOS 16.4+): build for iOS 14 and
 * the matching desktop browsers. The CSS target stays at 14.1 so logical properties are not
 * rewritten into direction hacks.
 */
const BROWSERS = ['chrome87', 'edge88', 'firefox78'];
const build = {
  target: ['es2020', ...BROWSERS, 'safari14', 'ios14'],
  cssTarget: [...BROWSERS, 'safari14.1', 'ios14.5'],
};

/**
 * @sharghi/ui ships its component styles in `@layer sharghi-ui`. Safari before 15.4 drops a whole
 * @layer block, so the polyfill rewrites it into plain rules with the same cascade (all CSS reaches
 * PostCSS as one file: styles.css @imports the rest).
 */
const css = { postcss: { plugins: [postcssCascadeLayers()] } };

export default defineConfig({
  build,
  css,
  plugins: [react()],
  server: { port: 5174, strictPort: true },
  preview: { port: 5174, strictPort: true },
});
