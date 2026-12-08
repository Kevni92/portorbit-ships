/**
 * Headless usage of the core entry (no PixiJS): generate a ship, change its
 * equipment, simulate a few seconds, apply damage and save/restore the ship.
 * Runs in Node, workers or servers. Executed by tests/unit/examples.test.ts.
 */
import {
  createDefaultModuleRegistry,
  parseSave,
  serializeShip,
  ShipController,
  ShipGenerator,
} from '../src/core';

export function runCoreExample(log: (line: string) => void = console.log): ShipController {
  const registry = createDefaultModuleRegistry();
  const generator = new ShipGenerator(undefined, registry);

  // Same seed and options always produce the same ship.
  const template = generator.generate({ seed: 'beispiel-1', role: 'frigate', size: 'L', palette: 'gunmetal' });
  const ship = ShipController.fromTemplate(template, { registry });
  log(`${ship.name}: ${template.definition.dimensions.length.toFixed(0)} m, ${ship.definition.slots.length} Slots`);

  ship.events.on('shieldCollapsed', () => log('Schild zusammengebrochen'));
  ship.events.on('hullHit', (e) => log(`Hüllentreffer: ${e.damage.toFixed(1)} (${(e.hullFraction * 100).toFixed(0)} %)`));
  ship.events.on('energyShortage', (e) => log(`Energiemangel, abgeschaltet: ${e.shedSlots.join(', ')}`));

  const weaponSlot = ship.definition.slots.find((s) => s.kind === 'weapon');
  if (weaponSlot) {
    const check = ship.canInstall(weaponSlot.id, 'railgun-H');
    if (!check.ok) log(`Nicht möglich: ${check.reason}`);
    const result = ship.install(weaponSlot.id, `railgun-${weaponSlot.size}`);
    log(result.ok ? `Railgun in ${weaponSlot.id} eingebaut` : result.reason);
  }

  ship.setThrottle(1);
  ship.setTargetHeading(Math.PI / 2);
  for (let frame = 0; frame < 180; frame++) ship.update(1 / 60);
  log(`Position nach 3 s: ${ship.state.position.x.toFixed(1)} / ${ship.state.position.y.toFixed(1)} m`);

  ship.applyDamage(ship.stats.maxShield * 2, 'kinetic');

  const json = serializeShip(ship.toData());
  const restored = parseSave(json, { registry });
  if (restored.kind !== 'ship') throw new Error('unexpected save kind');
  const copy = ShipController.fromData(restored.ship, { registry });
  log(`Gespeichert (${json.length} Bytes) und geladen: Hülle ${copy.state.hull.toFixed(0)} / ${copy.stats.maxHull.toFixed(0)}`);
  return copy;
}
