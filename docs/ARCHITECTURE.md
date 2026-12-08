# Architektur

## Schichten

```
┌──────────────────────── Spiel / Demo ────────────────────────┐
│ Eingabe, KI, Kollision, Welt, UI                              │
└───────────────┬──────────────────────────────┬────────────────┘
                │ Befehle (setThrottle, fire…)  │ Ereignisse (EventBus)
┌───────────────▼──────────────────────────────▼────────────────┐
│ core  (ohne PixiJS)                                            │
│  model  ─ Typen, Größenklassen, Rollen, Familien, Paletten      │
│  components ─ parametrische Bauteile → Polygone + Anker         │
│  registry ─ Moduldefinitionen, Slot-Regeln                      │
│  generator ─ Seed → Blueprint → ShipDefinition → ShipTemplate   │
│  systems ─ Equipment, Energy, Movement, Combat, Cargo, Clock    │
│  controller ─ ShipController (Fassade + Laufzeitzustand)        │
│  serialization ─ versioniertes JSON + Validierung               │
└───────────────┬────────────────────────────────────────────────┘
                │ ComponentPlacement[] + ShipRuntimeState (nur lesend)
┌───────────────▼────────────────────────────────────────────────┐
│ pixi                                                            │
│  GeometryCache ─ Bauteil → GraphicsContext (geteilt)            │
│  ShipView ─ ein Schiff: Vektor / gebacken / Icon                │
│  ShipRenderer ─ alle Schiffe, Kamera, LOD, Culling, Rebuild      │
│  EffectsSystem ─ Partikel, Strahlen, Projektile aus Ereignissen │
│  Camera, Starfield                                              │
└─────────────────────────────────────────────────────────────────┘
```

Die Core-Schicht importiert nichts aus `pixi.js`. Die PixiJS-Schicht liest den Zustand der
Controller und reagiert auf Ereignisse, verändert aber niemals Spielwerte. Damit kann dieselbe
Simulation auf einem Server, in einem Worker oder in Tests laufen.

## Datenmodell

| Begriff                | Typ                    | Inhalt                                                                                 |
| ---------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| Bauteil                | `ComponentGeometry`    | Polygone mit Farbrolle, optional drehbarer Kopf, Anker, Bounds (Meter, x = vorne)       |
| Platzierung            | `ComponentPlacement`   | Familie, Größe, Parameter, Position, Rotation, Spiegelung, Zeichenebene `z`, `slotId`   |
| Schiffsdefinition      | `ShipDefinition`       | Rumpf-Platzierungen, Slots, Abmessungen, Basiswerte, Rolle, Größe, Familie              |
| Slot                   | `ModuleSlot`           | Art (`weapon`, `turret`, `engine` …), Größe, Position, Ausrichtung, Feuerwinkel, extern |
| Moduldefinition        | `ModuleDefinition`     | statische Daten eines Moduls (Werte, Masse, Strombedarf, Anforderungen, Optik)          |
| Modulinstanz           | `ModuleInstanceData`   | eingebautes Modul: Slot, Zustand 0..1, aktiv, Priorität, Feuergruppe                    |
| Vorlage                | `ShipTemplate`         | Definition + Palette + Standardausrüstung + Herkunft (Seed/Optionen)                    |
| Schiffsinstanz         | `ShipInstanceData`     | serialisierbarer Komplettzustand eines Schiffs                                          |
| Laufzeitzustand        | `ShipRuntimeState`     | Position, Geschwindigkeit, Energie, Schild, Hülle, Treibstoff, Fracht, Sprungphase      |
| Abgeleitete Werte      | `ShipStats`            | aus Definition + aktiven Modulen berechnet (Masse, Schub, Schild, Reichweite …)        |

Die Optik eines Schiffs ist vollständig aus Daten ableitbar: `composeShipVisual()` kombiniert die
Rumpf-Platzierungen mit den sichtbaren Modulen der aktuellen Ausrüstung. Ein Moduleinbau ändert
daher automatisch das Aussehen.

## Generator-Pipeline

```
GeneratorOptions ──resolveOptions──► ResolvedGeneratorOptions (Seed + alle Entscheidungen)
       │
       ▼   Rng(seed)  – sfc32, eigener Strom je Teilentscheidung
Rezept der Rolle ──► Sektionen (Länge/Breite) ──► HullLayout
       │                                          │
       ▼                                          ▼
Features: Flügel, Pods, Panzerung, Brücke   MountPlanner: Slots innerhalb des Rumpfs,
       │                                    ohne Überlappung, symmetrisch
       ▼
HullBlueprint ──buildShipDefinition──► ShipDefinition ──Standardausrüstung──► ShipTemplate
```

Alle Koordinaten werden auf das Raster der Größenklasse gerundet. Es gibt keine Zufallsquelle
außer dem Seed; `Math.random` wird nicht verwendet. Die Herkunft (`provenance`) speichert
Generatorversion und aufgelöste Optionen, sodass ein Rezept mit wenigen Bytes das komplette
Schiff reproduziert.

## Simulation

`ShipController.update(dt)` übergibt die reale Bildzeit an eine `FixedStepClock`. Diese führt
0…8 Schritte zu je 1/60 s aus und verwirft überschüssige Zeit (Spirale-des-Todes-Schutz). Jeder
Schritt ruft in fester Reihenfolge:

1. **EquipmentSystem** – bei Änderungen `computeStats()` neu berechnen (Werte skaliert mit Modulzustand).
2. **EnergySystem** – Reaktorleistung + Batterie gegen Bedarf; bei Mangel werden Verbraucher nach
   Priorität abgeschaltet (`energyShortage`, `modulePowerChanged` mit Grund `shortage`/`restored`).
3. **MovementSystem** – Schub, Strafe, Drehung (Winkelbeschleunigung aus Manövrierschub, Masse und Länge), Flugassistent,
   Treibstoffverbrauch des Hauptantriebs.
4. **CombatSystem** – Abklingzeiten, Schildregeneration nach Verzögerung, Reparatur, Turmausrichtung,
   Bergbaulaser.
5. **Hyperantrieb** – Ladephase → `ready`; `executeJump()` meldet nur, das Spiel versetzt das Schiff.

Weil alle Werte nur in festen Schritten verändert werden, liefern 30, 60 oder 144 FPS dasselbe
Ergebnis (durch Unit-Test abgesichert).

## Ereignisse

Jeder Controller besitzt einen typisierten `EventBus<ShipEventMap>`. Mehrere Controller können
einen Bus teilen (Option `events`), so abonniert ein Effekt- oder UI-System alle Schiffe zentral.
Jedes Ereignis trägt `type`, `shipId` und `time`. Handler laufen synchron innerhalb des Simulationsschritts;
aufwendige Reaktionen sollten daher gepuffert werden.

## Rendering

- **GeometryCache** baut für jede Kombination aus Bauteil, Größe, Parametern und Palette genau einen
  `GraphicsContext`. Gleiche Bauteile verschiedener Schiffe teilen sich die GPU-Geometrie.
- **ShipView** hat drei Detailstufen:
  - `vector` – einzelne `Graphics` je Platzierung, Turmköpfe drehen, Triebwerksglühen animiert.
  - `baked` – das Schiff wird einmal in eine Textur gerendert (Auflösung passend zum Zoom).
  - `icon` – Pfeilsymbol in Rumpf- und Akzentfarbe für sehr kleine Darstellung.
- **ShipRenderer.update()** wendet die Kamera an, prüft jedes Schiff gegen das sichtbare Rechteck
  (Culling), wählt die LOD-Stufe nach Bildschirmlänge (`iconPx` 10, `bakePx` 160) und baut Ansichten
  neu auf, wenn ein `equipmentChanged`-Ereignis eintraf.
- **EffectsSystem** abonniert den Bus und erzeugt Effekte; Projektile fliegen im Effektsystem, und
  ein vom Spiel gelieferter `hitResolver` entscheidet über Treffer. Partikel werden aus einem Pool mit
  festem Budget (`maxParticles`) entnommen.

## Erweiterungspunkte

| Was                    | Wie                                                                     |
| ---------------------- | ----------------------------------------------------------------------- |
| neue Module            | `registry.register(def)` oder eigene `ModuleRegistry`                    |
| andere Slot-Regeln     | `new ModuleRegistry(defs, { utility: ['sensor', 'hangar'] })`             |
| neue Bauteilfamilien   | `library.register('radome', builder)`                                    |
| eigene Paletten        | `Palette`-Objekt an den Controller (Option `palette`) übergeben         |
| handgebaute Schiffe    | `HullBlueprint` schreiben und `buildShipDefinition()` aufrufen           |
| eigene Spielwerte      | `ModuleStats` erlaubt zusätzliche numerische Schlüssel                    |
| eigene Darstellung     | `getVisualPlacements()` liefert renderer-neutrale Polygone               |
