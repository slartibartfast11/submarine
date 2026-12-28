import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installTouchControls } from '../src/touch-controls.ts';
import { setControlScreen, setPauseOpen, subscribeControls } from '../src/controls.ts';

function setup(t) {
  class Button extends EventTarget {
    constructor(control) { super(); this.dataset = { control }; }
    focus() { doc.activeElement = this; }
    classList = { add() {}, remove() {} };
    closest() { return this; }
    contains(node) { return node === this; }
    setPointerCapture() {}
  }
  const button = new Button('menu');
  const overlay = new EventTarget();
  const elements = {
    '[data-control="menu"]': button,
    '.pause-overlay': overlay,
    '.pause-continue': new Button('resume'),
    '.pause-retry': new Button('retry'),
  };
  const root = Object.assign(new EventTarget(), {
    dataset: {},
    contains: node => node === button,
    querySelector: selector => elements[selector] ?? null,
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
  t.after(() => {
    uninstall();
    unsubscribe();
    setPauseOpen(false);
    setControlScreen('menu');
    restore.forEach(reset => reset());
  });
  return { actions, button, root, overlay, doc, uninstall };
}

test('Pause checks the release hit, clears interrupted presses and accepts native activation', t => {
  const { actions, button, root } = setup(t);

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

test('battle shortcuts reach the control subscriber while Phaser input is paused', t => {
  const { actions, doc, uninstall } = setup(t);
  function press(code, repeat = false) {
    const event = Object.assign(new Event('keydown', { bubbles: true }), { code, repeat });
    doc.dispatchEvent(event);
    return event.cancelBubble; // Phaser listens on window, after document.
  }

  assert.equal(press('KeyM'), false); // Title and demo keep their own shortcuts.
  setControlScreen('battle');
  for (const gameOver of [false, true]) {
    setPauseOpen(true, gameOver);
    assert.equal(doc.activeElement.dataset.control, gameOver ? 'retry' : 'resume');
    assert.equal(press('Tab'), false);
    press('Escape', true);
    const handled = press('KeyM');
    press('KeyM', true);
    press('Escape');
    assert.deepEqual(actions.splice(0), ['sound', 'menu']);
    assert.equal(handled, true);
    setPauseOpen(false);
  }
  assert.equal(press('Escape'), true);
  uninstall();
  press('KeyM');
  assert.deepEqual(actions, ['menu']);
});

test('Game Over rejects queued Space and held keys but allows fresh activation', t => {
  const { actions, overlay, doc } = setup(t);
  const opened = performance.now();
  setPauseOpen(true, true);
  function press(key, after, repeat = false) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat });
    Object.defineProperty(event, 'timeStamp', { value: opened + after });
    return overlay.dispatchEvent(event);
  }

  assert.equal(press(' ', 50), false);
  assert.equal(press(' ', 600, true), false);
  assert.equal(press('Enter', 600, true), false);
  assert.equal(press('Enter', 50), true);
  assert.equal(press(' ', 600), true);
  setPauseOpen(true, false);
  assert.equal(doc.activeElement.dataset.control, 'resume');
  assert.equal(press(' ', 50), true);
  assert.deepEqual(actions, []);
});

test('dialog buttons accept native clicks once without duplicating pointer actions', t => {
  const { actions, overlay, doc } = setup(t);
  function click(detail) {
    const event = Object.assign(new Event('click'), { detail });
    Object.defineProperty(event, 'target', { value: doc.activeElement });
    overlay.dispatchEvent(event);
  }

  setPauseOpen(true);
  click(1);
  click(0);
  setPauseOpen(true, true);
  click(1);
  click(0);
  setPauseOpen(false);
  click(0);
  assert.deepEqual(actions, ['resume', 'retry']);
});
