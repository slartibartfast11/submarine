import {
  dispatchControl, keyToControl, subscribeControlScreen, subscribePauseOpen, type GameControl,
} from './controls.ts';

const GAME_OVER_SPACE_GUARD_MS = 300;
const REPEAT_DELAY_MS = 300;
const REPEAT_INTERVAL_MS = 140;
const REPEATABLE = new Set<GameControl>(['left', 'right']);

type HeldPress = {
  button: HTMLButtonElement;
  timeout: number | null;
  interval: number | null;
};

export function installTouchControls(root: HTMLElement, onUserGesture: () => void): () => void {
  const held = new Map<number, HeldPress>();

  function release(pointerId: number): void {
    const press = held.get(pointerId);
    if (!press) return;
    if (press.timeout !== null) window.clearTimeout(press.timeout);
    if (press.interval !== null) window.clearInterval(press.interval);
    press.button.classList.remove('is-held');
    held.delete(pointerId);
  }

  function releaseAll(): void {
    for (const pointerId of held.keys()) release(pointerId);
  }

  const overlay = root.querySelector<HTMLElement>('.pause-overlay');
  const resumeButton = root.querySelector<HTMLButtonElement>('.pause-continue');
  const retryButton = root.querySelector<HTMLButtonElement>('.pause-retry');
  const pauseHeading = root.querySelector<HTMLElement>('#pause-heading');
  let ignoreSpaceUntil = 0;
  const stopPauseSubscription = subscribePauseOpen((open, gameOver) => {
    releaseAll();
    root.dataset.paused = String(open);
    ignoreSpaceUntil = gameOver ? performance.now() + GAME_OVER_SPACE_GUARD_MS : 0;
    if (overlay) overlay.hidden = !open;
    if (pauseHeading) pauseHeading.textContent = gameOver ? 'GAME OVER' : 'GAME PAUSED';
    if (resumeButton) resumeButton.hidden = gameOver;
    if (retryButton) retryButton.hidden = !gameOver;
    if (open) (gameOver ? retryButton : resumeButton)?.focus();
  });

  const stopScreenSubscription = subscribeControlScreen(screen => {
    releaseAll();
    root.dataset.screen = screen;
  });

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('button[data-control]');
    if (!button || !root.contains(button)) return;
    const control = button.dataset.control as GameControl | undefined;
    if (!control) return;
    if (root.dataset.paused === 'true' && control !== 'resume' && control !== 'retry' && control !== 'quit' && control !== 'sound') return;

    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    const press: HeldPress = { button, timeout: null, interval: null };
    held.set(event.pointerId, press);
    button.classList.add('is-held');

    if (REPEATABLE.has(control)) {
      press.timeout = window.setTimeout(() => {
        if (!held.has(event.pointerId)) return;
        dispatchControl(control, true);
        press.interval = window.setInterval(() => {
          if (held.has(event.pointerId)) dispatchControl(control, true);
        }, REPEAT_INTERVAL_MS);
      }, REPEAT_DELAY_MS);
    }

    // WebAudio requires a user gesture on mobile; the controls sit outside the canvas.
    onUserGesture();
    if (control !== 'menu') dispatchControl(control);
  }

  const pauseButton = root.querySelector<HTMLButtonElement>('[data-control="menu"]');
  function onPointerUp(event: PointerEvent): void {
    const button = held.get(event.pointerId)?.button;
    release(event.pointerId);
    if (button && button === pauseButton &&
        button.contains(document.elementFromPoint(event.clientX, event.clientY))) {
      dispatchControl('menu');
    }
  }

  function onPauseClick(event: MouseEvent): void {
    // Pointer taps are handled on release. Native keyboard and AT clicks have zero detail.
    if (event.detail === 0 && root.dataset.paused !== 'true') {
      onUserGesture();
      dispatchControl('menu');
    }
  }

  function onBattleShortcut(event: KeyboardEvent): void {
    if (root.dataset.screen !== 'battle' || event.defaultPrevented) return;
    const control = keyToControl(event.code);
    if (control !== 'menu' && control !== 'sound') return;
    // Phaser suspends scene input on pause. Keep these shortcuts out of its window queue
    // so the press that opens a dialog can't also close it.
    event.stopPropagation();
    if (!event.repeat) dispatchControl(control);
  }

  function onPauseKey(event: KeyboardEvent): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.stopPropagation();
    // Don't turn queued missile presses into clicks on the newly focused PLAY AGAIN.
    if (event.repeat || (event.key === ' ' && event.timeStamp < ignoreSpaceUntil)) {
      event.preventDefault();
    }
  }

  function onDialogClick(event: MouseEvent): void {
    // Pointer actions already fired on pointerdown. Keep native keyboard and AT activation.
    if (event.detail !== 0 || overlay?.hidden || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button[data-control]');
    if (!button || button.hidden) return;
    onUserGesture();
    dispatchControl(button.dataset.control as GameControl);
  }

  const onPointerEnd = (event: PointerEvent): void => release(event.pointerId);
  const onContextMenu = (event: Event): void => event.preventDefault();
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointerup', onPointerUp);
  pauseButton?.addEventListener('click', onPauseClick);
  pauseButton?.addEventListener('keydown', onPauseKey);
  overlay?.addEventListener('keydown', onPauseKey);
  overlay?.addEventListener('click', onDialogClick);
  document.addEventListener('keydown', onBattleShortcut);
  root.addEventListener('pointercancel', onPointerEnd);
  root.addEventListener('lostpointercapture', onPointerEnd);
  root.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);

  return () => {
    releaseAll();
    stopScreenSubscription();
    stopPauseSubscription();
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('pointerup', onPointerUp);
    pauseButton?.removeEventListener('click', onPauseClick);
    pauseButton?.removeEventListener('keydown', onPauseKey);
    overlay?.removeEventListener('keydown', onPauseKey);
    overlay?.removeEventListener('click', onDialogClick);
    document.removeEventListener('keydown', onBattleShortcut);
    root.removeEventListener('pointercancel', onPointerEnd);
    root.removeEventListener('lostpointercapture', onPointerEnd);
    root.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('blur', releaseAll);
    document.removeEventListener('visibilitychange', releaseAll);
  };
}
