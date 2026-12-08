/**
 * Minimal PixiJS game loop: one player ship, keyboard control, weapons with
 * effects and a starfield. Mount with `startPixiExample(document.body)`.
 */
import { Application } from 'pixi.js';
import {
  Camera,
  ComponentLibrary,
  createDefaultModuleRegistry,
  EffectsSystem,
  EventBus,
  generateShip,
  ShipController,
  type ShipEventMap,
  ShipRenderer,
  Starfield,
} from '../src/index';

export async function startPixiExample(parent: HTMLElement): Promise<() => void> {
  const app = new Application();
  await app.init({ resizeTo: parent, background: 0x05070d, antialias: true });
  parent.append(app.canvas);

  const registry = createDefaultModuleRegistry();
  const library = new ComponentLibrary();
  const bus = new EventBus<ShipEventMap>();

  const player = ShipController.fromTemplate(generateShip({ seed: 'spieler', role: 'corvette', size: 'M' }), { registry, library, events: bus });

  const camera = new Camera();
  const starfield = new Starfield('beispiel', app.screen.width, app.screen.height);
  const renderer = new ShipRenderer({ library, renderer: app.renderer });
  const effects = new EffectsSystem({
    viewOf: (id) => renderer.get(id),
    shipOf: (id) => (id === player.id ? player : undefined),
  });
  renderer.effectLayer.addChild(effects.container);
  const detach = effects.attach(bus);
  renderer.add(player);
  app.stage.addChild(starfield, renderer.world);

  const keys = new Set<string>();
  const down = (e: KeyboardEvent): void => void keys.add(e.code);
  const up = (e: KeyboardEvent): void => void keys.delete(e.code);
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);

  app.ticker.add((t) => {
    const dt = Math.min(0.1, t.deltaMS / 1000);
    player.setThrottle((keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0));
    player.setTurn((keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0));
    if (keys.has('Space')) {
      const p = player.state.position;
      player.fireGroup(1, { x: p.x + Math.cos(player.state.angle) * 500, y: p.y + Math.sin(player.state.angle) * 500 });
    }
    player.update(dt);

    camera.resize(app.screen.width, app.screen.height);
    camera.x = player.state.position.x;
    camera.y = player.state.position.y;
    camera.zoom = 3;
    starfield.resize(app.screen.width, app.screen.height);
    starfield.update(camera);
    effects.update(dt);
    renderer.update(camera, dt);
  });

  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    detach();
    effects.destroy();
    renderer.destroy();
    app.destroy(true);
  };
}
