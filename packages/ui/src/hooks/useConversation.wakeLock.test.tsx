import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { ChatColumnSessionContext } from '@/components/chat/chatColumnSession';
import { useConversation } from './useConversation';

type FakeSentinel = { released: boolean; release: () => Promise<void> };

const node = () => ({ connect: () => {}, disconnect: () => {} });

class FakeAudioContext {
  state = 'running';
  sampleRate = 48_000;
  destination = node();
  resume() {
    return Promise.resolve();
  }
  close() {
    return Promise.resolve();
  }
  createMediaStreamSource() {
    return node();
  }
  createScriptProcessor() {
    return { ...node(), onaudioprocess: null };
  }
  createGain() {
    return { ...node(), gain: { value: 1 } };
  }
}

class FakeWorker {
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  postMessage() {}
  terminate() {}
}

type ConversationHook = ReturnType<typeof useConversation>;

let dom: Window;
let root: Root | null = null;
let sentinels: FakeSentinel[] = [];
let voice: ConversationHook | null = null;

const Probe: React.FC = () => {
  voice = useConversation(true);
  return null;
};

const render = () => act(async () => root?.render(
  <ChatColumnSessionContext.Provider value={{ sessionId: 'ses_1', directory: '/project' }}>
    <Probe />
  </ChatColumnSessionContext.Provider>,
));
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const held = () => sentinels.filter((sentinel) => !sentinel.released).length;

beforeEach(async () => {
  sentinels = [];
  voice = null;
  dom = new Window({ url: 'https://localhost' });
  Object.defineProperty(dom.document, 'visibilityState', { configurable: true, get: () => 'visible' });
  Object.assign(dom, { AudioContext: FakeAudioContext });
  Object.defineProperty(dom.navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: async () => ({
        getTracks: () => [{ stop: () => {}, onended: null, onmute: null }],
        getAudioTracks: () => [],
      }),
    },
  });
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
  for (const [name, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  for (const [name, value] of Object.entries({ AudioContext: FakeAudioContext, Worker: FakeWorker })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  root = createRoot(document.createElement('div'));
  await render();
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  voice = null;
  for (const name of ['window', 'document', 'navigator', 'IS_REACT_ACT_ENVIRONMENT', 'AudioContext', 'Worker']) {
    Reflect.deleteProperty(globalThis, name);
  }
});

test('a running conversation holds the screen until it ends', async () => {
  expect(held()).toBe(0);

  await act(async () => { voice?.start(); });
  await settle();
  expect(voice?.running).toBe(true);
  expect(held()).toBe(1);

  await act(async () => { voice?.instance?.end(); });
  await settle();
  expect(voice?.running).toBe(false);
  expect(held()).toBe(0);
});
