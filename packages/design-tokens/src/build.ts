import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Token = { name: string; value: string; usage?: string };

type TokensFile = {
  color: { tokens: Token[] };
  type: {
    families: Record<string, string>;
    groups: Array<{
      name: string;
      styles: Array<{
        name: string;
        fontSize: string;
        lineHeight: string;
        fontWeight: number;
      }>;
    }>;
  };
  spacing: { tokens: Token[] };
  radius: { tokens: Token[] };
  shadow: { tokens: Token[] };
  size: { tokens: Token[] };
  duration: { tokens: Token[] };
  easing: { tokens: Token[] };
  zIndex: { tokens: Token[] };
};

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const tokensPath = join(root, 'design/project/ds/sharghi-gold/tokens.json');
const outDir = join(root, 'packages/design-tokens/generated');

function resolveValue(raw: string, primitives: Map<string, string>, depth = 0): string {
  if (depth > 10) {
    throw new Error(`Token resolution depth exceeded for ${raw}`);
  }
  const match = /^\{([a-z0-9-]+)\}$/i.exec(raw.trim());
  if (!match) {
    return raw;
  }
  const key = match[1]!;
  const next = primitives.get(key);
  if (!next) {
    throw new Error(`Unknown primitive token reference: ${key}`);
  }
  return resolveValue(next, primitives, depth + 1);
}

function cssVarName(name: string): string {
  return `--${name}`;
}

function build(): void {
  const raw = readFileSync(tokensPath, 'utf8');
  const tokens = JSON.parse(raw) as TokensFile;

  const primitives = new Map<string, string>();
  for (const token of tokens.color.tokens) {
    if (!token.value.startsWith('{')) {
      primitives.set(token.name, token.value);
    }
  }

  const lines: string[] = [
    '/* Generated from design/project/ds/sharghi-gold/tokens.json — do not edit */',
    ':root {',
    '  --font-sans: "Yekan Bakh", "Vazirmatn", "Vazirmatn Variable", Tahoma, system-ui, sans-serif;',
  ];

  for (const token of tokens.color.tokens) {
    const value = resolveValue(token.value, primitives);
    lines.push(`  ${cssVarName(token.name)}: ${value};`);
  }
  for (const group of [
    tokens.spacing,
    tokens.radius,
    tokens.shadow,
    tokens.size,
    tokens.duration,
    tokens.easing,
    tokens.zIndex,
  ]) {
    for (const token of group.tokens) {
      lines.push(`  ${cssVarName(token.name)}: ${token.value};`);
    }
  }

  for (const group of tokens.type.groups) {
    for (const style of group.styles) {
      lines.push(`  --type-${style.name}-size: ${style.fontSize};`);
      lines.push(`  --type-${style.name}-line: ${style.lineHeight};`);
      lines.push(`  --type-${style.name}-weight: ${style.fontWeight};`);
    }
  }

  lines.push('}', '');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'tokens.css'), `${lines.join('\n')}\n`, 'utf8');

  const theme = [
    '/* Generated Tailwind v4 theme from design tokens — do not edit */',
    '@theme {',
    '  --font-sans: var(--font-sans);',
    '  --color-bg-page: var(--bg-page);',
    '  --color-bg-surface: var(--bg-surface);',
    '  --color-bg-raised: var(--bg-raised);',
    '  --color-bg-sunken: var(--bg-sunken);',
    '  --color-text-primary: var(--text-primary);',
    '  --color-text-secondary: var(--text-secondary);',
    '  --color-text-tertiary: var(--text-tertiary);',
    '  --color-text-disabled: var(--text-disabled);',
    '  --color-text-link: var(--text-link);',
    '  --color-border-subtle: var(--border-subtle);',
    '  --color-border-default: var(--border-default);',
    '  --color-border-control: var(--border-control);',
    '  --color-border-active: var(--border-active);',
    '  --color-action-primary: var(--action-primary);',
    '  --color-action-buy: var(--action-buy);',
    '  --color-on-action-primary: var(--on-action-primary);',
    '  --color-on-action-buy: var(--on-action-buy);',
    '  --color-action-secondary: var(--action-secondary);',
    '  --color-action-tonal: var(--action-tonal);',
    '  --color-action-danger: var(--action-danger);',
    '  --color-action-danger-soft: var(--action-danger-soft);',
    '  --color-on-action-danger: var(--on-action-danger);',
    '  --color-on-action-danger-soft: var(--on-action-danger-soft);',
    '  --color-success-fg: var(--success-fg);',
    '  --color-success-bg: var(--success-bg);',
    '  --color-warning-fg: var(--warning-fg);',
    '  --color-warning-bg: var(--warning-bg);',
    '  --color-danger-fg: var(--danger-fg);',
    '  --color-danger-bg: var(--danger-bg);',
    '  --color-info-fg: var(--info-fg);',
    '  --color-info-bg: var(--info-bg);',
    '  --color-brand-gold: var(--brand-gold);',
    '  --color-brand-gold-text: var(--brand-gold-text);',
    '  --color-brand-gold-bg: var(--brand-gold-bg);',
    '  --color-hero-bg: var(--hero-bg);',
    '  --color-hero-text: var(--hero-text);',
    '  --color-hero-text-muted: var(--hero-text-muted);',
    '  --color-price-up: var(--price-up);',
    '  --color-price-down: var(--price-down);',
    '  --color-selected-bg: var(--selected-bg);',
    '  --color-selected-border: var(--selected-border);',
    '  --radius-xs: var(--radius-xs);',
    '  --radius-sm: var(--radius-sm);',
    '  --radius-md: var(--radius-md);',
    '  --radius-lg: var(--radius-lg);',
    '  --radius-xl: var(--radius-xl);',
    '  --radius-full: var(--radius-full);',
    '  --shadow-xs: var(--shadow-xs);',
    '  --shadow-sm: var(--shadow-sm);',
    '  --shadow-md: var(--shadow-md);',
    '  --shadow-lg: var(--shadow-lg);',
    '  --shadow-sheet: var(--shadow-sheet);',
    '  --spacing-1: var(--space-1);',
    '  --spacing-2: var(--space-2);',
    '  --spacing-3: var(--space-3);',
    '  --spacing-4: var(--space-4);',
    '  --spacing-5: var(--space-5);',
    '  --spacing-6: var(--space-6);',
    '  --spacing-8: var(--space-8);',
    '  --spacing-10: var(--space-10);',
    '}',
    '',
  ];
  writeFileSync(join(outDir, 'theme.css'), theme.join('\n'), 'utf8');

  // silence unused dirname in some bundlers
  void dirname;
  console.log(`Wrote tokens to ${outDir}`);
}

build();
