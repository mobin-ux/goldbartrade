import type { Decorator, Preview } from '@storybook/react-vite';
import { createElement } from 'react';
// Tokens CSS is generated: run `pnpm tokens:build` once before starting Storybook.
import '@sharghi/design-tokens';
import '../src/fonts.css';
import '../src/styles.css';

/** Every story renders RTL Persian inside a phone-width column. */
const withRtl: Decorator = (Story) => {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('dir', 'rtl');
    document.documentElement.setAttribute('lang', 'fa');
  }
  return createElement(
    'div',
    {
      dir: 'rtl',
      lang: 'fa',
      className: 'sg-root',
      style: { maxInlineSize: 480, marginInline: 'auto', padding: 16, minBlockSize: '100vh' },
    },
    createElement(Story),
  );
};

const preview: Preview = {
  decorators: [withRtl],
  parameters: {
    layout: 'fullscreen',
    controls: { expanded: true },
  },
};

export default preview;
