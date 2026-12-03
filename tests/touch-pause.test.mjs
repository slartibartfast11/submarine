import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installTouchControls } from '../src/touch-controls.ts';
import { subscribeControls } from '../src/controls.ts';

test('Pause checks the release hit, clears interrupted presses and accepts native activation', t => {
  class Button extends EventTarget {
    dataset = { control: 'menu' };
    classList = { add() {}, remove() {} };
    closest() { return this; }
    contains(node) { return node === this; }
    setPointerCapture() {}
  }
  const button = new Button();
  const root = Object.assign(new EventTarget(), {
    dataset: {},
    contains: node => node === button,
    querySelector: selector => selector === '[data-control="menu"]' ? button : null,
  });
  const doc = Object.assign(new EventTarget(), {
    elementFromPoint: (x, y) => x === 10 && y === 10 ? button : null,
  });
  const restore = [];
  for (const [key, value] of Object.entries({ document: doc, window: new EventTarget(), Element: Button })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    restore.push(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const actions = [];
  const unsubscribe = subscribeControls(action => actions.push(action));
  const uninstall = installTouchControls(root, () => {});
  t.after(() => { uninstall(); unsubscribe(); restore.forEach(reset => reset()); });

  function pointer(type, x = 10) {
    const event = Object.assign(new Event(type), { button: 0, pointerId: 1, clientX: x, clientY: 10 });
    // Captured events keep targeting the button, even outside its bounds.
    Object.defineProperty(event, 'target', { value: button });
    root.dispatchEvent(event);
  }

  pointer('pointerdown');
  pointer('pointerup', 80);
  for (const interruption of ['pointercancel', 'lostpointercapture']) {
    pointer('pointerdown');
    pointer(interruption);
    pointer('pointerup');
  }
  pointer('pointerdown');
  assert.deepEqual(actions, []);
  pointer('pointerup');
  button.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
  assert.deepEqual(actions, ['menu']);
  button.dispatchEvent(Object.assign(new Event('click'), { detail: 0 }));
  assert.deepEqual(actions, ['menu', 'menu']);
});
