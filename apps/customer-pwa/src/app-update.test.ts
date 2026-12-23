import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchForUpdates } from './app-update.js';

const HOUR = 60 * 60_000;

function setup(controlled: boolean) {
  const sw = new EventTarget() as EventTarget & { controller: object | null; getRegistration: () => Promise<{ update: () => Promise<void> }> };
  const update = vi.fn(async () => undefined);
  sw.controller = controlled ? {} : null;
  sw.getRegistration = async () => ({ update });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
  const reload = vi.fn();
  watchForUpdates(reload);
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));
  const takeOver = () => sw.dispatchEvent(new Event('controllerchange'));
  return { update, reload, comeBack, takeOver };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  window.history.replaceState(null, '', '/');
});

describe('app updates', () => {
  it('loads a new version on the next return to a plain tab, never inside a form', () => {
    const app = setup(true);
    app.comeBack();
    expect(app.reload).not.toHaveBeenCalled();
    app.takeOver();
    window.history.replaceState(null, '', '/withdraw');
    app.comeBack();
    expect(app.reload).not.toHaveBeenCalled();
    window.history.replaceState(null, '', '/assets');
    app.comeBack();
    expect(app.reload).toHaveBeenCalledOnce();
  });

  it('does not reload after the very first install', () => {
    const app = setup(false);
    app.takeOver();
    app.comeBack();
    expect(app.reload).not.toHaveBeenCalled();
  });

  it('asks for a new version at most once an hour', async () => {
    const app = setup(true);
    app.comeBack();
    await vi.advanceTimersByTimeAsync(HOUR);
    app.comeBack();
    app.comeBack();
    await vi.advanceTimersByTimeAsync(0);
    expect(app.update).toHaveBeenCalledOnce();
  });
});
