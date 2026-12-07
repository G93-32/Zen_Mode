// 25-minute focus / 5-minute break timer. One instance for the whole app, so it keeps
// running if the reader goes back to the library. Time is measured against Date.now(),
// so a throttled background tab still ends on time.

export type Phase = 'focus' | 'break';

const LENGTH: Record<Phase, number> = { focus: 25 * 60_000, break: 5 * 60_000 };

type Listener = (t: FocusTimer, switched?: { from: Phase; to: Phase | null }) => void;

export class FocusTimer {
  phase: Phase = 'focus';
  running = false;
  private remainingMs = LENGTH.focus;
  private endsAt = 0;
  private tickId = 0;
  private listeners = new Set<Listener>();
  /** Dev/test hook: speeds the clock up. */
  speed = 1;

  get remaining(): number {
    return this.running ? Math.max(0, (this.endsAt - Date.now()) * this.speed) : this.remainingMs;
  }

  get pristine(): boolean {
    return !this.running && this.phase === 'focus' && this.remainingMs === LENGTH.focus;
  }

  label(): string {
    const s = Math.ceil(this.remaining / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(switched?: { from: Phase; to: Phase | null }) {
    for (const fn of this.listeners) fn(this, switched);
  }

  toggle(): void {
    if (this.running) this.pause();
    else this.start();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.endsAt = Date.now() + this.remainingMs / this.speed;
    this.tickId = window.setInterval(() => this.tick(), 250);
    this.emit();
  }

  pause(): void {
    if (!this.running) return;
    this.remainingMs = this.remaining;
    this.running = false;
    clearInterval(this.tickId);
    this.emit();
  }

  reset(): void {
    clearInterval(this.tickId);
    this.running = false;
    this.phase = 'focus';
    this.remainingMs = LENGTH.focus;
    this.emit();
  }

  private tick(): void {
    if (this.remaining > 0) return this.emit();
    const from = this.phase;
    clearInterval(this.tickId);
    this.running = false;
    if (from === 'focus') {
      // Roll straight into the break.
      this.phase = 'break';
      this.remainingMs = LENGTH.break;
      this.start();
      this.emit({ from, to: 'break' });
    } else {
      // After the break, wait for the student to start the next focus period.
      this.phase = 'focus';
      this.remainingMs = LENGTH.focus;
      this.emit({ from, to: null });
    }
  }
}

export const timer = new FocusTimer();
