# Starforge Ships – Modulares Raumschiff-Framework für PixiJS

Eigenständige TypeScript-Bibliothek für **prozedural generierte 2D-Raumschiffe in Draufsicht** mit
datengetriebenem Modulsystem, renderer-unabhängiger Schiffslogik und einer PixiJS-8-Darstellung
inklusive Effekten. Eine interaktive Demo zeigt alle Funktionen.

- **Deterministischer Generator** – gleicher Seed + gleiche Optionen ⇒ identisches Schiff.
  12 Rollen, 4 Größenklassen (S/M/L/H), 4 Designfamilien (Hersteller), 10 Farbpaletten, 5 Rumpfformen.
- **Komponentenbibliothek** – parametrische Bauteile (Cockpit, Rumpfsegment, Flügel, Triebwerk,
  Turm, Frachtbucht, Hangar …) mit Ankerpunkten; neue Familien lassen sich registrieren.
- **Modulsystem** – 76 Standardmodule (19 Serien × 4 Größen) in einer Registry; Slots mit Typ,
  Größe und Feuerwinkel; Kompatibilitätsprüfung mit Begründung; eigene Module per Datensatz.
- **ShipController** – Bewegung (Schub, Strafe, Flugassistent), Energie mit Prioritäten und
  Lastabwurf, Schild/Hülle/Panzerung, Waffen-Feuergruppen, Bergbau, Fracht, Treibstoff, Hyperraumsprung.
  Läuft mit festem Zeitschritt (60 Hz) und ist damit framerate-unabhängig. Ohne PixiJS nutzbar.
- **Ereignisse** – typisierter `EventBus` für alle Zustandsänderungen (Treffer, Einbau, Energiemangel …).
- **PixiJS-Rendering** – Vektor-Darstellung, gebackene Texturen und Icons (LOD), View-Culling,
  Geometrie-Cache; tausende Schiffe gleichzeitig.
- **Effekte** – Triebwerksflammen, Laserstrahlen, Projektile, Einschläge, Schildaufleuchten,
  Explosionen, Bergbaustrahl, Sprungblitz; Partikelbudget.
- **Serialisierung** – versioniertes JSON-Format für Rezepte (Seed + Optionen), Vorlagen und
  komplette Schiffe inkl. Validierung mit genauen Fehlermeldungen.

> **Hinweis zu Referenzbildern:** Die Aufgabenbeschreibung verweist auf Referenzbilder, die nicht
> mitgeliefert wurden. Der visuelle Stil wurde daher ausschließlich nach den textuellen Regeln
> umgesetzt (siehe [docs/DESIGN.md](docs/DESIGN.md)). Sobald Bilder vorliegen, lassen sich
> Proportionen, Paletten und Detailgrad zentral in den Designfamilien und Bauteil-Buildern anpassen.

## Installation

```bash
npm install @starforge/ships pixi.js
```

`pixi.js` (≥ 8.6) ist eine optionale Peer-Abhängigkeit. Für reine Server- oder Simulationslogik
genügt der Einstieg `@starforge/ships/core`, der PixiJS nicht importiert.

| Einstieg                 | Inhalt                                                        |
| ------------------------ | ------------------------------------------------------------- |
| `@starforge/ships`       | alles (Core + PixiJS-Schicht)                                 |
| `@starforge/ships/core`  | Datenmodell, Generator, Registry, Controller, Serialisierung  |
| `@starforge/ships/pixi`  | Renderer, Kamera, Effekte, Sternenfeld                        |

## Schnellstart

### Ohne Grafik (Simulation)

```ts
import { createDefaultModuleRegistry, ShipController, ShipGenerator, serializeShip } from '@starforge/ships/core';

const registry = createDefaultModuleRegistry();
const template = new ShipGenerator(undefined, registry).generate({ seed: 'alpha', role: 'frigate', size: 'L' });
const ship = ShipController.fromTemplate(template, { registry });

ship.events.on('hullHit', (e) => console.log('Treffer', e.damage));
ship.setThrottle(1);
ship.update(1 / 60);            // beliebiges dt, intern feste 60-Hz-Schritte
ship.applyDamage(200, 'kinetic');
const json = serializeShip(ship.toData());
```

### Mit PixiJS

```ts
import { Application } from 'pixi.js';
import { Camera, ComponentLibrary, createDefaultModuleRegistry, EffectsSystem, EventBus,
  generateShip, ShipController, ShipRenderer, type ShipEventMap } from '@starforge/ships';

const app = new Application();
await app.init({ resizeTo: window });
document.body.append(app.canvas);

const registry = createDefaultModuleRegistry();
const library = new ComponentLibrary();
const bus = new EventBus<ShipEventMap>();
const ship = ShipController.fromTemplate(generateShip({ seed: 42, role: 'corvette' }), { registry, library, events: bus });

const camera = new Camera();
const renderer = new ShipRenderer({ library, renderer: app.renderer });
const effects = new EffectsSystem({ viewOf: (id) => renderer.get(id), shipOf: () => ship });
renderer.effectLayer.addChild(effects.container);
effects.attach(bus);
renderer.add(ship);
app.stage.addChild(renderer.world);

app.ticker.add((t) => {
  const dt = t.deltaMS / 1000;
  ship.update(dt);
  camera.resize(app.screen.width, app.screen.height);
  effects.update(dt);
  renderer.update(camera, dt);
});
```

Vollständige, typgeprüfte Beispiele liegen in [examples/](examples/):
[core-headless.ts](examples/core-headless.ts), [pixi-basic.ts](examples/pixi-basic.ts),
[custom-module.ts](examples/custom-module.ts).

## Demo

```bash
npm install
npm run dev          # http://localhost:5173
```

| Bereich        | Inhalt                                                                              |
| -------------- | ----------------------------------------------------------------------------------- |
| Katalog        | Handgebaute Vorlagen und generierte Schiffe aller Rollen/Größen, Detailansicht       |
| Module         | Alle Module der Registry mit Filter, Werten und Vorschau                             |
| Ausrüstung     | Slots anklicken, Module ein-/ausbauen, Kompatibilitätsgründe, Energiebilanz          |
| Generator      | Seed, Rolle, Größe, Familie, Rumpfform, Palette; Export/Import als JSON              |
| Testflug       | Steuerbares Schiff, Ziele, Waffen, Bergbau, Hyperraumsprung, Ereignisprotokoll       |
| Performance    | Bis zu mehreren tausend Schiffen, LOD/Culling umschaltbar, FPS und Renderstatistik   |

**Steuerung im Testflug:** `W`/`S` bzw. `↑`/`↓` Schub · `A`/`D` bzw. `←`/`→` drehen · `Q`/`E` seitlich ·
`X` bremsen · `Leertaste`/linke Maustaste feuern (Maus zielt mit Türmen) · `M` Bergbaulaser ·
`F` Flugassistent · `J` Sprung laden / ausführen · Mausrad zoomen.

## Skripte

| Befehl               | Zweck                                                         |
| -------------------- | ------------------------------------------------------------- |
| `npm run dev`        | Demo mit Hot Reload                                           |
| `npm run typecheck`  | TypeScript strikt prüfen (Quellen, Demo, Tests, Beispiele)    |
| `npm test`           | Unit-Tests (Vitest)                                           |
| `npm run test:e2e`   | Browser-Tests der Demo (Playwright, baut die Demo vorher)     |
| `npm run build:lib`  | Bibliothek nach `dist/` (ESM + Typdeklarationen)              |
| `npm run build:demo` | Statische Demo nach `dist-demo/`                              |
| `npm run build`      | beides                                                        |
| `npm run ci`         | Typprüfung, Unit-Tests, Build und E2E-Tests                   |

Vor dem ersten E2E-Lauf: `npx playwright install chromium`.

## Projektstruktur

```
src/
  core.ts, pixi.ts, index.ts   Einstiegspunkte
  core/model/                  Typen: Größen, Rollen, Familien, Paletten, Module, Schiffe
  core/math/                   Seed-RNG, Vektoren, Polygone
  core/components/             parametrische Bauteile + ComponentLibrary
  core/registry/               ModuleRegistry + Standardmodule
  core/generator/              ShipGenerator, Blueprint-Komposition, handgebaute Vorlagen
  core/systems/                Equipment, Energie, Bewegung, Kampf, Fracht, FixedStepClock
  core/controller/             ShipController (Fassade über alle Systeme)
  core/events/                 EventBus + Ereignistypen
  core/serialization/          JSON-Format, Validierung
  pixi/                        Camera, ShipRenderer, ShipView, GeometryCache, EffectsSystem, Starfield
demo/                          Vite-Demo (6 Bereiche)
examples/                      Anwendungsbeispiele
tests/unit/                    Vitest
tests/e2e/                     Playwright
docs/                          Architektur, API, Design
```

## Tests

- **Unit (Vitest, 32 Tests):** Determinismus und Gültigkeit des Generators über alle Rollen/Größen
  (Länge, Slots auf dem Rumpf, kompatible Ausrüstung), Einbauregeln, Energie-Lastabwurf,
  Schaden/Reparatur, Fracht, Hyperraumsprung, Framerate-Unabhängigkeit, Serialisierung und
  Validierung, ausführbare Beispiele.
- **E2E (Playwright, 7 Tests):** jeder Demo-Bereich inkl. Ein-/Ausbau, Export/Import,
  Flug/Waffen/Bergbau/Sprung und Performance mit 1000 Schiffen; keine Konsolenfehler.

## Deployment

- [.github/workflows/ci.yml](.github/workflows/ci.yml) – Typprüfung, Unit-Tests, Builds und E2E-Tests
  bei Push/PR; Playwright-Bericht als Artefakt bei Fehlern.
- [.github/workflows/pages.yml](.github/workflows/pages.yml) – baut die Demo und veröffentlicht sie
  auf GitHub Pages (Repository-Einstellung *Pages → Source: GitHub Actions*).

Die Demo verwendet relative Pfade (`base: './'`) und läuft daher in jedem Unterverzeichnis.

## Bekannte Einschränkungen

- Keine Render-Interpolation zwischen festen Simulationsschritten; bei sehr hohen Bildraten kann
  Bewegung minimal stufig wirken (`interpolation` wird bereitgestellt, aber nicht genutzt).
- Manövriertriebwerke verbrauchen keinen Treibstoff, nur das Haupttriebwerk.
- In der gebackenen LOD-Stufe sind Turmköpfe eingefroren; Moduleinfärbungen (Schaden) werden erst
  nach erneutem Backen sichtbar.
- Der Lastabwurf ist gierig nach Priorität; ein kleiner Verbraucher niedriger Priorität kann
  versorgt bleiben, wenn die Restleistung dafür reicht.
- Interne Module haben in der Modulübersicht ein einheitliches Symbol.
- Kollisionen zwischen Schiffen sowie KI sind bewusst nicht Teil der Bibliothek; Treffer werden über
  einen `hitResolver` vom Spiel bestimmt.

## Dokumentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) – Schichten, Simulation, Ereignisse, Rendering
- [docs/API.md](docs/API.md) – öffentliche API und Erweiterung
- [docs/DESIGN.md](docs/DESIGN.md) – visuelle Regeln, Generatorregeln, Designfamilien

## Lizenz

MIT
