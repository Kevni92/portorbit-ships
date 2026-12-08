# Design- und Generatorregeln

> **Referenzbilder:** Die Aufgabenbeschreibung nennt Referenzbilder, die nicht vorlagen. Alle
> folgenden Regeln wurden aus der textuellen Beschreibung abgeleitet (2D-Draufsicht, modulare
> Bauweise, klar lesbare Silhouetten, sichtbare Technik, konsistente Herstellerstile). Proportionen,
> Farben und Detaildichte sind zentral parametrisiert und können nach Sichtung der Bilder angepasst
> werden: Designfamilien in `src/core/model/families.ts`, Paletten in `src/core/model/palette.ts`,
> Bauteilformen in `src/core/components/builders.ts`, Rumpfrezepte in `src/core/generator/ShipGenerator.ts`.

## Grundregeln der Darstellung

1. **Draufsicht, Bug nach +x.** Alle Geometrie in Metern; das Schiff ist spiegelsymmetrisch zur
   Längsachse, asymmetrische Teile entstehen nur über gespiegelte Paare.
2. **Klare Silhouette zuerst.** Rumpfsektionen bestimmen den Umriss; Flügel, Pods und Triebwerke
   ragen definiert heraus. Module liegen innerhalb des Rumpfs (Ausnahme: Triebwerke am Heck,
   Waffen dürfen mit dem Lauf überstehen).
3. **Ebenen statt Durcheinander.** Feste Zeichenreihenfolge `Z`: Pylone → Pods → Flügel →
   Manövriertriebwerke → Triebwerke → Rumpf → Panzerung → Fracht → Aufbauten → Montageringe →
   Module → Türme.
4. **Plattenoptik.** Jede Fläche hat einen helleren Rand (`bevel`) und eine dunklere Kante; Fasen
   (`chamfer`) brechen Ecken. Akzentfarbe sparsam als Streifen, Spitzen, Band oder Chevron.
5. **Farbe über Rollen.** Bauteile kennen nur Farbrollen (`hull`, `secondary`, `accent`, `dark`,
   `metal`, `glass`, `engine`, `light`, `cargoA–C`) plus Schattierung −1…1. Die Palette löst sie auf;
   Leuchtteile (`glow`) werden additiv gezeichnet.
6. **Detail skaliert mit Größe.** Die Detailstufe `lvl` (S=0 … H=3) steuert Nieten, Rippen,
   Lüftungsgitter, Anzahl Läufe und Etagen der Brücke. Kleine Schiffe bleiben lesbar, große wirken
   komplex.
7. **Raster.** Alle Maße werden auf das Raster der Größenklasse gerundet; Bauteile sind Vielfache
   der Basiseinheit `unit`, wodurch Module verschiedener Schiffe gleicher Klasse zusammenpassen.

## Größenklassen

| Klasse | Länge      | Basiseinheit | Raster | typische Rollen                                 |
| ------ | ---------- | ------------ | ------ | ----------------------------------------------- |
| S      | 15–30 m    | 1 m          | 0,25 m | Abfangjäger, Bomber, Kurier, Erkundung          |
| M      | 30–80 m    | 2,5 m        | 0,5 m  | Korvette, Fregatte, Bergbau, Frachter           |
| L      | 80–250 m   | 6,5 m        | 1 m    | Zerstörer, Schlachtschiff, Träger, Großfrachter |
| H      | 250–800 m  | 17 m         | 2 m    | Schlachtschiff, Träger, Großfrachter            |

Die Länge wird logarithmisch innerhalb der Klasse interpoliert; jede Rolle hat einen
`lengthBias` (z. B. Abfangjäger kurz, Großfrachter lang). Modulgrößen entsprechen den
Schiffsklassen: Ein Slot der Größe M nimmt Module S und M auf.

## Designfamilien (Hersteller)

| Familie   | Hersteller           | Bug    | Flügel       | Düsen  | Merkmale                                  | Standardpaletten                 |
| --------- | -------------------- | ------ | ------------ | ------ | ----------------------------------------- | -------------------------------- |
| aquila    | Aquila Dynamics      | Nadel  | gepfeilt     | rund   | schlank, tiefe Fasen, Chevrons            | Navy Weiß, Polar, Gunmetal       |
| vanguard  | Vanguard Heavy Yards | stumpf | gerade       | eckig  | breit, Panzerbänder, viele Details        | Olive Drab, Gunmetal, Schwarzmarkt |
| helion    | Helion Konsortium    | Keil   | Delta        | Schlitz | sehr starke Fasen, glatte Flächen, Streifen | Helion Teal, Konsortium Violett, Kupfer |
| meridian  | Meridian Logistik    | gespalten | vorwärts gepfeilt | eckig | zivil, sichtbare Technik, Spitzenmarkierung | Industrie Gelb, Sand & Rost, Kupfer |

Jedes parametrische Bauteil liest den Familienstil (`chamfer`, `nose`, `wing`, `widthFactor`,
`bevel`, `nozzle`, `armorBands`, `detail`, `accent`), daher sehen alle Teile eines Herstellers
verwandt aus. Kampfrollen bevorzugen Aquila/Vanguard, zivile Rollen Meridian.

## Rollen und Rumpfrezepte

| Rolle          | Aufbau (Heck → Bug)                                  | Bewaffnung / Besonderheiten                       |
| -------------- | ---------------------------------------------------- | ------------------------------------------------- |
| Abfangjäger    | Triebwerk, kurzer Rumpf, lange Nase mit Kanzel       | große Flügel mit Waffe, Bugwaffe ab M             |
| Bomber         | breites Triebwerk, gepanzerter Rumpf, stumpfe Nase   | Torpedorampen paarweise, Rückenturm ab M          |
| Korvette       | Triebwerk, zwei Rumpfsektionen, Nase                 | Turm, Bugwaffenpaar, Sensor, Brücke               |
| Fregatte       | Triebwerk, Panzersektion, Rumpf, lange Nase          | zwei Türme, Waffenpaar, Panzerung                 |
| Zerstörer      | Triebwerk, gerippter Rumpf, schmale Nase             | Spinalwaffe, Turmreihen, Brücke im Heck           |
| Schlachtschiff | breiter, gepanzerter Rumpf mit Aufbauten             | drei Mitteltürme, vier Turmpaare, Etagenbrücke    |
| Träger         | Triebwerk, durchgehendes Flugdeck, Nase              | drei Hangarpaare, asymmetrische Inselbrücke, Abwehrtürme, optional Triebwerkspods |
| Kurier         | großes Triebwerkssegment, Nadelnase mit Kanzel       | zwei Triebwerke, Bugwaffe                         |
| Erkundung      | schlanker Rumpf, große Flügel                        | Radar, Antenne, Bugwaffe                          |
| Bergbau        | gerippter Rumpf, Erzbuchten ab L, gepanzerter Bug    | Abbaulaser paarweise vorn, Frachtraum             |
| Frachter       | Containerbuchten zwischen Heck und Brücke            | Frachträume, Heckturm                             |
| Großfrachter   | drei Containersektionen, verbunden durch Hals/Gitter | Frachträume, Triebwerkspods, Brücke im Heck       |

Rumpfformen (`slim`, `standard`, `broad`, `wedge`, `block`) verändern die Breitenfaktoren der
Sektionen und werden je Rolle gewichtet gewählt.

## Generatorregeln

- **Determinismus:** Einziger Zufall ist ein sfc32-Generator aus dem Seed. Jede Teilentscheidung
  (Rolle, Länge, Flügel, Name …) nutzt einen eigenen abgeleiteten Strom (`rng.fork('…')`), damit eine
  Änderung an einer Stelle nicht alle anderen Entscheidungen verschiebt.
- **Rumpf zuerst:** Sektionen werden entlang der Längsachse aneinandergereiht; Breitenübergänge sind
  stetig (`w0` = vorheriges `w1`).
- **Montage nur auf dem Rumpf:** Der `MountPlanner` prüft für jeden Slot, dass er innerhalb der
  lokalen Rumpfbreite liegt und keinen belegten Bereich überlappt. Passt ein Turm nicht, wird einmal
  die nächstkleinere Größe versucht, sonst entfällt er.
- **Symmetrie:** Seitliche Slots, Flügel und Pods entstehen als gespiegelte Paare.
- **Triebwerke** sitzen am Heck, ihre Anzahl hängt von Rolle und Größe ab und darf den Rumpf nur um
  einen definierten Faktor (`overhang`) überragen.
- **Pflichtausstattung:** Jedes Schiff erhält Reaktor, Schildgenerator und Hyperantrieb, bei
  Frachtrollen (Frachter, Großfrachter, Bergbau) zusätzlich einen Frachtraum. Diese Module werden
  auch im Modus `random` zuerst platziert; externe Slots (Triebwerke, Waffen, Sensoren) erhalten
  passende Module ihrer Art.
- **Gültigkeit:** Unit-Tests erzeugen alle 48 Kombinationen aus Rolle × Größe und prüfen: Länge in
  der Klasse, eindeutige Slot-IDs und konsistente Spiegelpartner, externe Slots auf der Rumpfkontur,
  vollständig kompatible Standardausrüstung mit positiver Energiebilanz, Frachtraum bei Frachtrollen.

## Paletten

| ID          | Name               | Rumpf / Sekundär / Akzent                    |
| ----------- | ------------------ | -------------------------------------------- |
| navy-white  | Navy Weiß          | hellgrau / schiefer / rot                    |
| gunmetal    | Gunmetal           | stahlgrau / dunkelgrau / gelb                |
| olive-drab  | Olive Drab         | oliv / dunkeloliv / ocker                    |
| sand-rust   | Sand & Rost        | sand / rostbraun / orange                    |
| teal-orange | Helion Teal        | petrol / dunkelpetrol / orange               |
| hazard      | Industrie Gelb     | gelb / grau / schwarz                        |
| pirate      | Schwarzmarkt       | anthrazit / schwarz / rot                    |
| ice         | Polar              | weiß / graublau / blau                       |
| copper      | Kupfer             | kupfer / braun / türkis                      |
| violet      | Konsortium Violett | graviolett / dunkelviolett / mint            |

## Effekte

- Triebwerksflammen skalieren mit Schub und Größe, Farbe aus der Palettenrolle `engine`.
- Laser: sofortiger Strahl mit Leuchtkern; Railgun: schnelles Projektil mit Nachleuchten.
- Schildtreffer lassen die Schildellipse am lokalen Trefferpunkt aufleuchten, dazu Funken in Schildfarbe.
- Hüllentreffer: Leuchtpunkt und Funken; Zerstörung: Lichtblitz, Druckwellenring, Funken und
  zeitversetzte Feuerbälle.
- Bergbau: Strahl zum Abbaupunkt mit Erzpartikeln; Hyperraumsprung: Lichtblitz mit Ring beim Sprung.
- Alle Partikel teilen sich wenige generierte Texturen und ein festes Budget. Effekte sind rein
  visuell und dürfen daher `Math.random` nutzen; die Simulation bleibt deterministisch.
