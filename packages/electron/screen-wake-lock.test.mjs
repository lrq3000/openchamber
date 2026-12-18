import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createKeepAwake } from './keep-awake.mjs';
import { createScreenWakeLock, setWebContentsScreenWakeLock } from './screen-wake-lock.mjs';

function blocker() {
  const held = new Set();
  const types = [];
  let nextId = 0;
  return {
    held,
    types,
    start(type) {
      types.push(type);
      held.add(++nextId);
      return nextId;
    },
    stop(id) {
      held.delete(id);
    },
    isStarted(id) {
      return held.has(id);
    },
  };
}

const contents = (id = 7) => Object.assign(new EventEmitter(), { id, isDestroyed: () => false });

test('one display-sleep blocker is shared by active holders and released after the last', () => {
  const power = blocker();
  const lock = createScreenWakeLock({ blocker: power });
  assert.deepEqual(lock.status(), { active: false });

  lock.acquire('first');
  assert.deepEqual(power.types, ['prevent-display-sleep']);
  assert.deepEqual(lock.status(), { active: true });

  lock.acquire('second');
  lock.acquire('first');
  assert.equal(power.held.size, 1);

  lock.release('first');
  assert.equal(lock.status().active, true);
  lock.release('second');
  assert.equal(lock.status().active, false);
  assert.equal(power.held.size, 0);
});

test('a window hold ends on navigation, renderer exit, destruction and explicit release', () => {
  const power = blocker();
  const lock = createScreenWakeLock({ blocker: power });
  const page = contents();

  setWebContentsScreenWakeLock(lock, page, true);
  assert.equal(lock.status().active, true);

  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  assert.equal(lock.status().active, true);

  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(lock.status().active, false);

  setWebContentsScreenWakeLock(lock, page, true);
  assert.equal(lock.status().active, true);
  page.emit('render-process-gone');
  assert.equal(lock.status().active, false);

  setWebContentsScreenWakeLock(lock, page, true);
  page.emit('destroyed');
  assert.equal(lock.status().active, false);

  setWebContentsScreenWakeLock(lock, page, true);
  setWebContentsScreenWakeLock(lock, page, false);
  assert.equal(lock.status().active, false);
});

test('dispose releases holders and ignores later holds', () => {
  const power = blocker();
  const lock = createScreenWakeLock({ blocker: power });
  let cleaned = 0;

  lock.acquire('page', () => { cleaned += 1; });
  lock.dispose();
  assert.equal(cleaned, 1);
  assert.equal(lock.status().active, false);
  assert.equal(power.held.size, 0);

  lock.acquire('later', () => { cleaned += 1; });
  assert.equal(cleaned, 2);
  assert.equal(lock.status().active, false);
});

test('keep-awake owns the recording display blocker through its own screen blocker', () => {
  const system = blocker();
  const display = blocker();
  const power = Object.assign(new EventEmitter(), { isOnBatteryPower: () => true });
  const controller = createKeepAwake({
    blocker: system,
    screenBlocker: display,
    power,
    watch: () => () => {},
    save: async (mutate) => mutate({}),
    platform: 'linux',
  });
  const page = contents(11);
  controller.start({});
  assert.equal(controller.setScreenWakeLock(page, true).active, true);
  assert.deepEqual(display.types, ['prevent-display-sleep']);
  assert.equal(system.held.size, 0);
  controller.setScreenWakeLock(page, false);
  assert.equal(display.held.size, 0);
  controller.setScreenWakeLock(page, true);
  controller.dispose();
  assert.equal(display.held.size, 0);
});
