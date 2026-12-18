import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useScreenWakeLock } from './useScreenWakeLock';

type FakeSentinel = { released: boolean; release: () => Promise<void> };

let dom: Window;
let root: Root | null = null;
let visibility: DocumentVisibilityState = 'visible';
let sentinels: FakeSentinel[] = [];
type WakeLockInvocation = { command: string; args: { enabled: boolean } };
let invocations: WakeLockInvocation[] = [];

const Probe: React.FC<{ active: boolean; secondary?: boolean }> = ({ active, secondary = false }) => {
  useScreenWakeLock(active);
  useScreenWakeLock(secondary);
  return null;
};

const render = (active: boolean, secondary = false) => act(async () => root?.render(<Probe active={active} secondary={secondary} />));
const held = () => sentinels.filter((sentinel) => !sentinel.released).length;
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(async () => {
  dom = new Window({ url: 'https://localhost' });
  visibility = 'visible';
  sentinels = [];
  invocations = [];
  Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(dom.navigator, 'wakeLock', {
    configurable: true,
    value: {
      request: async () => {
        const sentinel: FakeSentinel = { released: false, release: async () => { sentinel.released = true; } };
        sentinels.push(sentinel);
        return sentinel;
      },
    },
  });
  for (const [name, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  for (const name of ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT']) Reflect.deleteProperty(globalThis, name);
});

test('one screen wake lock stays held while any recording requirement is active', async () => {
  await render(true);
  await settle();
  expect(held()).toBe(1);
  expect(sentinels).toHaveLength(1);

  await render(true, true);
  await settle();
  expect(held()).toBe(1);
  expect(sentinels).toHaveLength(1);

  await render(false, true);
  await settle();
  expect(held()).toBe(1);
  expect(sentinels).toHaveLength(1);

  await render(false, false);
  await settle();
  expect(held()).toBe(0);
});

test('handing a recording from one owner to another keeps the same wake lock', async () => {
  await render(true);
  await settle();
  expect(sentinels).toHaveLength(1);

  await render(false, true);
  await settle();
  expect(held()).toBe(1);
  expect(sentinels).toHaveLength(1);

  await render(false, false);
  await settle();
  expect(held()).toBe(0);
});

test('desktop holds the display through one main-process request until recording ends', async () => {
  Object.assign(dom, {
    __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
    __OPENCHAMBER_DESKTOP__: {
      invoke: async (command: string, args: { enabled: boolean }) => {
        invocations.push({ command, args });
        return { active: args.enabled === true };
      },
    },
  });

  await render(true);
  expect(invocations).toEqual([{ command: 'desktop_set_screen_wake_lock', args: { enabled: true } }]);

  await render(true, true);
  expect(invocations).toHaveLength(1);

  await render(false, true);
  expect(invocations).toHaveLength(1);

  await render(false, false);
  expect(invocations).toEqual([
    { command: 'desktop_set_screen_wake_lock', args: { enabled: true } },
    { command: 'desktop_set_screen_wake_lock', args: { enabled: false } },
  ]);
});
