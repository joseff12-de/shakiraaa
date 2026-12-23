/** Keyboard + gamepad + touch → InputState. steer: +1 = right. */
import type { InputState } from '../types.ts';

const KEYS: Record<string, 'left' | 'right' | 'up' | 'down' | 'drift' | 'reset' | 'back'> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift', KeyR: 'reset', KeyC: 'back', KeyQ: 'back',
};
const RISE = 7.5, FLIP = 15, FALL = 13; // steering ramp, per second

const neutral = (): InputState => ({ steer: 0, throttle: 0, brake: 0, drift: false, reset: false, lookBack: false });
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class Input {
  /** Written by the on-screen controls; merged on top of keyboard and gamepad. */
  touch: Partial<InputState> = {};
  /** Hold the throttle automatically (touch). Braking overrides it. */
  autoThrottle = false;
  /** When false nothing is read and page keys are left alone (menus). */
  enabled = true;
  /** Last device that produced input, for button hints. */
  device: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';

  private readonly down = new Set<string>();
  private digital = 0;
  private cur = neutral();
  private last = 0;
  private ticked = false;
  private el: HTMLElement | null = null;

  attach(el: HTMLElement): void {
    this.detach();
    this.el = el;
    window.addEventListener('keydown', this.onDown, { passive: false });
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.release);
    document.addEventListener('visibilitychange', this.release);
    el.addEventListener('contextmenu', this.onContext);
  }
  detach(): void {
    if (!this.el) return;
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.release);
    document.removeEventListener('visibilitychange', this.release);
    this.el.removeEventListener('contextmenu', this.onContext);
    this.el = null; this.release();
  }
  dispose(): void { this.detach(); }

  /** Back to neutral (focus lost, race restarted). */
  readonly release = (): void => {
    this.down.clear(); this.digital = 0; this.cur = neutral();
    for (const k of Object.keys(this.touch) as (keyof InputState)[]) delete this.touch[k];
  };

  private readonly onDown = (e: KeyboardEvent): void => {
    if (!KEYS[e.code] || !this.enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // a focused menu button must still react to Space and arrows
    if (!(t && t.closest?.('button, a, select, [role="button"], [tabindex]:not(canvas)'))) e.preventDefault();
    this.device = 'keyboard';
    this.down.add(e.code);
  };
  private readonly onUp = (e: KeyboardEvent): void => { this.down.delete(e.code); };
  private readonly onContext = (e: Event): void => e.preventDefault();
  private held(k: string): boolean { for (const c of this.down) if (KEYS[c] === k) return true; return false; }

  /** Call once per frame before reading `state`. */
  update(dt: number): void { this.ticked = true; this.poll(dt); }

  get state(): InputState {
    if (!this.ticked) {
      const now = performance.now();
      if (now - this.last > 1) { this.poll(this.last ? (now - this.last) / 1000 : 0.016); this.last = now; }
    }
    return this.cur;
  }

  private poll(dt: number): void {
    if (!this.enabled) { this.digital = 0; this.cur = neutral(); return; }
    dt = clamp(dt, 0, 0.1);
    const out = neutral();
    // digital steering eases in so that taps are small corrections and holds are full lock
    const want = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    const rate = want === 0 ? FALL : want * this.digital < 0 ? FLIP : RISE;
    this.digital += clamp(want - this.digital, -rate * dt, rate * dt);
    out.steer = this.digital;
    out.throttle = this.held('up') ? 1 : 0;
    out.brake = this.held('down') ? 1 : 0;
    out.drift = this.held('drift'); out.reset = this.held('reset'); out.lookBack = this.held('back');

    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected || p.axes.length < 2) continue;
      const b = (i: number) => p.buttons[i]?.value ?? 0, on = (i: number) => p.buttons[i]?.pressed ?? false;
      const dead = 0.14, raw = p.axes[0], m = Math.abs(raw);
      let st = m > dead ? Math.sign(raw) * Math.pow((Math.min(1, m / 0.96) - dead) / (1 - dead), 1.35) : 0;
      if (on(14)) st = -1; if (on(15)) st = 1;
      st = clamp(st, -1, 1);
      const thr = Math.max(b(7) > 0.05 ? b(7) : 0, on(0) ? 1 : 0, on(12) ? 1 : 0);
      const brk = Math.max(b(6) > 0.05 ? b(6) : 0, on(1) ? 1 : 0, on(13) ? 1 : 0);
      const dr = on(5) || on(4) || on(2);
      if (Math.abs(st) > Math.abs(out.steer)) out.steer = st;
      out.throttle = Math.max(out.throttle, thr); out.brake = Math.max(out.brake, brk);
      out.drift ||= dr; out.reset ||= on(8); out.lookBack ||= on(3) || on(11);
      if (st || thr || brk || dr) this.device = 'gamepad';
    }

    const t = this.touch;
    if (t.steer !== undefined && Math.abs(t.steer) > Math.abs(out.steer)) { out.steer = clamp(t.steer, -1, 1); this.device = 'touch'; }
    if (t.throttle) out.throttle = Math.max(out.throttle, t.throttle);
    if (t.brake) out.brake = Math.max(out.brake, t.brake);
    if (t.drift) { out.drift = true; this.device = 'touch'; }
    if (t.reset) out.reset = true;
    if (t.lookBack) out.lookBack = true;
    if (this.autoThrottle && out.brake < 0.1) out.throttle = 1;
    this.cur = out;
  }
}
