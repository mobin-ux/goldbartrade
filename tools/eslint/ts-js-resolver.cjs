'use strict';
/**
 * Minimal eslint-module-utils resolver (interface v2) for this repo's ESM TypeScript.
 *
 * Source files import siblings as `./x.js` while the file on disk is `x.ts`; the default
 * `eslint-import-resolver-node` cannot map that, so every relative import was "unresolved" and
 * `eslint-plugin-boundaries` silently allowed it. This resolver maps `.js`/`.jsx`/`.mjs`/`.cjs`
 * specifiers to their TypeScript sources and falls back to Node resolution for packages.
 * Local on purpose: no new dependency for a lint-only concern (brief §14 supply chain).
 */
const fs = require('node:fs');
const path = require('node:path');
const { builtinModules, createRequire } = require('node:module');

const TS_FOR_JS = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
const BARE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'];

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function candidates(target) {
  const out = [];
  const ext = path.extname(target);
  for (const tsExt of TS_FOR_JS[ext] ?? []) out.push(target.slice(0, -ext.length) + tsExt);
  out.push(target);
  for (const e of BARE_EXTENSIONS) out.push(target + e);
  for (const e of BARE_EXTENSIONS) out.push(path.join(target, `index${e}`));
  return out;
}

exports.interfaceVersion = 2;

exports.resolve = function resolve(source, file) {
  const bare = source.startsWith('node:') ? source.slice(5) : source;
  if (builtinModules.includes(bare)) return { found: true, path: null };

  if (source.startsWith('.') || path.isAbsolute(source)) {
    const target = path.resolve(path.dirname(file), source);
    const hit = candidates(target).find(isFile);
    return hit ? { found: true, path: hit } : { found: false };
  }

  try {
    return { found: true, path: createRequire(file).resolve(source) };
  } catch {
    return { found: false };
  }
};
