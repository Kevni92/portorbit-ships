/**
 * Fixed time step accumulator. Simulation results are independent of the frame rate;
 * renderers may interpolate with `alpha`.
 */
export class FixedStepClock {
  private acc = 0;
  /** Interpolation factor between the last two simulation steps (0..1). */
  alpha = 0;

  constructor(
    readonly step = 1 / 60,
    /** Limits catch-up work after long frames (e.g. a background tab). */
    readonly maxSteps = 8,
  ) {}

  /** Advances the clock and calls `tick` for every elapsed fixed step. Returns the number of steps. */
  advance(dt: number, tick: (step: number) => void): number {
    if (!(dt > 0)) return 0;
    this.acc = Math.min(this.acc + dt, this.step * this.maxSteps);
    let n = 0;
    while (this.acc >= this.step - 1e-9) {
      tick(this.step);
      this.acc -= this.step;
      n++;
    }
    this.alpha = this.acc / this.step;
    return n;
  }

  reset(): void {
    this.acc = 0;
    this.alpha = 0;
  }
}
