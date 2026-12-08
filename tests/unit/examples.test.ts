import { describe, expect, it } from 'vitest';
import { runCoreExample } from '../../examples/core-headless';
import { runExtensionExample } from '../../examples/custom-module';

describe('examples', () => {
  it('runs the headless core example', () => {
    const lines: string[] = [];
    const ship = runCoreExample((l) => lines.push(l));
    expect(lines.some((l) => l.includes('eingebaut'))).toBe(true);
    expect(lines.some((l) => l.startsWith('Gespeichert'))).toBe(true);
    expect(ship.state.hull).toBeLessThan(ship.stats.maxHull);
  });

  it('registers a custom module and component family', () => {
    const r = runExtensionExample();
    expect(r.families).toContain('radome');
    expect(r.radomeShapes).toBe(2);
    expect(r.canInstall, r.reason).toBe(true);
  });
});
