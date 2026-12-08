# API-Referenz

Alle Einheiten: Meter, Sekunden, Tonnen, kN, MW, MJ. Winkel im Bogenmaß, 0 = +x (Bug zeigt nach +x),
positive Winkel im Uhrzeigersinn auf dem Bildschirm (y nach unten).

## Einstiege

```ts
import { … } from '@starforge/ships/core'; // ohne PixiJS
import { … } from '@starforge/ships/pixi'; // nur PixiJS-Schicht
import { … } from '@starforge/ships';      // alles
```

## Generator

```ts
generateShip(options?: GeneratorOptions): ShipTemplate
new ShipGenerator(library?: ComponentLibrary, registry?: ModuleRegistry)
  .generate(options?): ShipTemplate
  .resolveOptions(options?): ResolvedGeneratorOptions
manualTemplates(library?, registry?): ShipTemplate[]   // handgebaute Vorlagen
```

| Option      | Typ                                         | Standard                                   |
| ----------- | ------------------------------------------- | ------------------------------------------ |
| `seed`      | `string \| number`                          | `'starforge'`                              |
| `role`      | `ShipRole` (12 Rollen, s. DESIGN.md)        | aus Seed                                   |
| `size`      | `'S' \| 'M' \| 'L' \| 'H'`                  | typische Größe der Rolle                   |
| `family`    | `'aquila' \| 'vanguard' \| 'helion' \| 'meridian'` | gewichtet nach Rollenkategorie      |
| `hullShape` | `'slim' \| 'standard' \| 'broad' \| 'wedge' \| 'block' \| 'auto'` | gewichtet nach Rolle |
| `palette`   | Paletten-ID (`PALETTES`)                     | eine Standardpalette der Familie           |
| `loadout`   | `'standard' \| 'empty' \| 'random'`         | `'standard'`                               |
| `name`      | `string`                                    | aus Seed (Namensliste der Rolle + Kennung) |

Gleiche aufgelöste Optionen erzeugen bit-identische Vorlagen. `template.definition.generator`
enthält Generatorversion, Seed und Optionen.

## ShipController

```ts
const ship = ShipController.fromTemplate(template, {
  registry, library, events,       // optional, sonst Standard-Instanzen
  id, name, palette, position, angle, faction, step,
});
const copy = ShipController.fromData(ship.toData(), { registry });
```

### Ausrüstung

| Methode                                     | Ergebnis / Wirkung                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `canInstall(slotId, moduleId)`              | `{ ok, code, reason }` – Code: `slot-kind`, `too-large`, `role` …          |
| `install(slotId, moduleId, { condition, weaponGroup, priority })` | ersetzt vorhandenes Modul, `replaced` im Ergebnis   |
| `uninstall(slotId)`                         | `empty-slot`, `cargo-in-use` (Frachtraum mit Ladung)                      |
| `replace(slotId, moduleId)`                 | wie `install`                                                             |
| `setModuleEnabled(slotId, on)`              | schaltet Modul; Ereignis `moduleToggled`                                   |
| `setModulePriority(slotId, p)`              | kleinere Zahl = wird zuerst versorgt                                      |
| `assignWeaponGroup(slotId, group)`          | Feuergruppe (Standard: Waffen 1, Bergbau 3)                               |
| `setModuleCondition(slotId, 0..1)`          | Zustand skaliert die Leistung                                             |
| `getModule(slotId)`, `modulesOfType(type)`, `moduleList()`, `loadout()` | Abfragen                                  |
| `stats`                                     | abgeleitete `ShipStats` (Masse, Schub, Schild, Energie, Reichweite …)     |

Freie Funktionen: `checkCompatibility(def, slot, module, registry, installed?)`,
`compatibleModules(def, slot, registry)`, `computeStats(def, installed, cargoMass?)`.

### Steuerung und Waffen

| Methode                              | Beschreibung                                                     |
| ------------------------------------ | ---------------------------------------------------------------- |
| `setThrottle(-1..1)`                 | Hauptschub (negativ = Rückwärts über Manövriertriebwerke)        |
| `setStrafe(-1..1)`, `setTurn(-1..1)` | seitlich, drehen                                                 |
| `setTargetHeading(angle \| null)`    | automatisch auf Kurs drehen                                      |
| `setFlightAssist(on)`, `brake(on)`   | Drift dämpfen, aktiv abbremsen                                   |
| `setAim(point \| null)`              | Zielpunkt für Türme (Weltkoordinaten)                            |
| `fireGroup(group, aim?)`             | feuert alle bereiten Waffen der Gruppe → `FireResult[]`          |
| `fireSlot(slotId)`                   | einzelne Waffe                                                   |
| `setMiningLaser(on, slotId?)`        | Bergbaustrahl ein/aus, liefert Anzahl aktiver Laser              |
| `muzzleOf(slotId)`                   | Mündung und Richtung in Weltkoordinaten                          |

Treffer erkennt das Spiel selbst (z. B. im `hitResolver` des Effektsystems) und meldet sie mit
`applyDamage`.

### Schaden und Ressourcen

```ts
applyDamage(amount, type: 'energy' | 'kinetic' | 'explosive' | 'collision', { worldPoint, shotId, sourceId })
  → { shieldDamage, hullDamage, destroyed }
```

Schaden trifft erst den Schild (Faktor Energie 1,2 / Kinetisch 0,8), danach die Hülle
(Energie 0,85 / Kinetisch 1,15 / Explosiv 1,3), gemindert durch Panzerung. Hüllentreffer können
Module beschädigen. Weitere Methoden: `repairHull(n?)`, `repairModules()`, `rechargeShield(n?)`,
`refuel(n?)`, `resetResources()`, `loadCargo(id, qty, unitVolume?, unitMass?)`,
`unloadCargo(id, qty)`, `cargoVolume`.

### Hyperraumsprung

```ts
ship.prepareHyperjump(lightYears)  // prüft Antrieb, Reichweite, Treibstoff → Phase 'charging'
// … update() bis Ereignis hyperjump { phase: 'ready' }
ship.executeJump()                 // verbraucht Treibstoff, Ereignis 'executed'
ship.cancelHyperjump()
```

Fehlercodes: `no-drive`, `drive-offline`, `out-of-range`, `fuel`, `busy`, `not-ready`, `destroyed`, `invalid`.
Die Reichweite sinkt mit der Masse über `hyperRatedMass`. Den Ortswechsel führt das Spiel aus.

### Simulation

| Member                      | Beschreibung                                                     |
| --------------------------- | ---------------------------------------------------------------- |
| `update(dt)`                | feste Teilschritte (Standard 1/60 s, max. 8 je Aufruf)           |
| `step(dt)`                  | genau ein Schritt (für eigene Taktgeber)                         |
| `state`                     | `ShipRuntimeState` (Position, Geschwindigkeit, Energie, Schild …) |
| `energyFlow`                | Produktion, Verbrauch, abgeschaltete Slots des letzten Schritts  |
| `interpolation`             | Anteil bis zum nächsten Schritt (0..1)                           |
| `getVisualPlacements()`     | renderer-neutrale Optik inkl. Module                             |
| `toData()`, `dispose()`     | Serialisierung, Abmelden aller Handler                           |

## Ereignisse

```ts
const off = ship.events.on('hullHit', (e) => …);   // liefert Abmeldefunktion
ship.events.once('shipDestroyed', …);
ship.events.onAny((e) => log(e.type));
```

| Ereignis               | wichtige Felder                                                    |
| ---------------------- | ------------------------------------------------------------------ |
| `moduleInstalled` / `moduleRemoved` | `slotId`, `instanceId`, `definitionId`                |
| `moduleToggled`        | `slotId`, `enabled`                                                |
| `modulePowerChanged`   | `slotId`, `powered`, `reason`: `online`/`restored`/`shortage`/`disabled`/`damaged` |
| `statsChanged`, `equipmentChanged` | –                                                      |
| `energyShortage`       | `deficit`, `shedSlots`                                             |
| `weaponFired`          | `shotId`, `slotId`, `origin`, `direction`, `damage`, `damageType`, `range`, `projectileSpeed`, `inheritVelocity` |
| `weaponFireFailed`     | `reason`: `cooldown`/`energy`/`disabled`/`arc`/`destroyed`          |
| `miningLaser`, `miningTick` | `origin`, `target`, `amount` (Ertrag bestimmt das Spiel)       |
| `shieldHit`            | `localPoint`, `worldPoint`, `absorbed`, `shieldFraction`           |
| `shieldCollapsed`, `shieldRestored` | –                                                     |
| `hullHit`              | `damage`, `hullFraction`, `damageType`                             |
| `moduleDamaged`        | `slotId`, `condition`                                              |
| `hullRepaired`         | `amount`, `hullFraction`                                           |
| `shipDestroyed`        | `worldPoint`, `radius`, `sourceId`                                 |
| `fuelChanged`          | `fuel`, `delta`, `reason`: `refuel`/`jump`/`depleted`              |
| `cargoChanged`, `cargoRejected` | `itemId`, `delta`/`requested`, `reason`                   |
| `hyperjump`            | `phase`: `charging`/`ready`/`executed`/`cancelled`, `distance`, `progress` |

## Module

```ts
const registry = createDefaultModuleRegistry();   // 76 Module, IDs `<serie>-<größe>`, z. B. 'railgun-M'
registry.list({ type: 'laser', size: 'M' });
registry.register(myModule);                      // eigene ModuleDefinition
new ModuleRegistry(defs, { utility: ['sensor', 'miningLaser', 'hangar'] }); // eigene Slot-Regeln
```

Eine `ModuleDefinition` besteht aus `id`, `name`, `type`, `size`, `external`, `mass`, `price`,
`powerDraw`, `priority`, `stats` und optional `requires` (`slotKinds`, `minShipSize`, `maxShipSize`,
`roles`, `maxPerShip`) sowie `visual` (`component` + `params`). Zusätzliche Zahlenwerte in `stats`
sind erlaubt und werden von eigenen Systemen ausgewertet. Beispiel: [examples/custom-module.ts](../examples/custom-module.ts).

## Bauteile

```ts
const library = new ComponentLibrary();
library.get('turret', 'M', { barrels: 2 });       // ComponentGeometry (gecacht)
library.register('radome', (ctx) => ({ shapes: […], anchors: […] }));
```

Ein Builder erhält `size`, Basiseinheit `u`, Detailstufe `lvl`, `params` und den Stil der
Designfamilie und liefert Polygone (`ShapeDef` mit Farbrolle), optional einen drehbaren Kopf sowie
Anker (`attach`, `mount`, `muzzle`, `exhaust` …).

## Serialisierung

```ts
serializeRecipe(template)   // Seed + Optionen + Ausrüstung (wenige hundert Bytes)
serializeTemplate(template) // komplette Geometrie
serializeShip(ship.toData())
const parsed = parseSave(json, { registry, generator });
// parsed.kind: 'recipe' | 'template' | 'ship'
```

Alle Formate tragen `{ format: 'starforge-ships', version: 1, kind, data }`. `parseSave` prüft
Format, Version, Typen, Wertebereiche, Slot-Referenzen und – mit Registry – Modulkompatibilität
und wirft `SerializationError` mit der Liste aller Probleme (`problems`, Pfadangaben wie
`data.loadout.w1: …`).

## PixiJS-Schicht

| Klasse / Funktion                         | Zweck                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `new Camera()`                            | `x`, `y`, `zoom`, `resize`, `fit`, `apply`, `viewRect`, `screenToWorld`, `worldToScreen` |
| `new ShipRenderer({ library, renderer, lod, culling, forceLod, detail })` | `world`, `shipLayer`, `effectLayer`, `add(controller)`, `addStatic(ship)`, `get`, `remove`, `refresh`, `update(camera, dt)` → `RenderStats` |
| `ShipView`                                | `lod`, `sync`, `flashShield`, `showSlots`, `slotPosition`, `invalidateBake` |
| `new EffectsSystem({ viewOf, shipOf, hitResolver, maxParticles })` | `container`, `attach(bus)`, `update(dt)`, `explosion`, `clear`, `destroy`, `stats` |
| `new Starfield(seed, w, h)`               | Parallax-Sternenfeld, `resize`, `update(camera)`                       |
| `GeometryCache`                           | geteilte `GraphicsContext`s je Bauteil + Palette                       |

`hitResolver(shot, from, to)` wird für Strahlen einmal und für Projektile pro Bild mit dem
zurückgelegten Segment aufgerufen. Liefert er `{ point }`, endet der Schuss dort; das Spiel ruft in
diesem Moment `applyDamage` am getroffenen Schiff auf.
