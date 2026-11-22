// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, Icons, StatusBadge, sanitizeAmount, toLatinDigits } from './index.js';

afterEach(() => cleanup());

describe('@sharghi/ui smoke', () => {
  it('renders a Button with its label and variant classes', () => {
    render(
      <Button variant="buy" size="lg">
        خرید طلا
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'خرید طلا' });
    expect(button.className).toContain('sg-button--buy');
    expect(button.className).toContain('sg-button--lg');
  });

  it('renders decorative icons as aria-hidden on a 24 grid', () => {
    const html = renderToString(createElement(Icons.Home));
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('stroke-width="1.75"');
    expect(html).toContain('aria-hidden="true"');
  });

  it('renders StatusBadge text', () => {
    const html = renderToString(<StatusBadge tone="success">موفق</StatusBadge>);
    expect(html).toContain('موفق');
    expect(html).toContain('sg-badge--success');
  });

  it('normalises Persian digits and amount input', () => {
    expect(toLatinDigits('۱۲۳٤٥٦')).toBe('123456');
    expect(sanitizeAmount('۱٬۲۳۴', 0)).toBe('1234');
    expect(sanitizeAmount('1.234', 2)).toBe('1.23');
  });
});
