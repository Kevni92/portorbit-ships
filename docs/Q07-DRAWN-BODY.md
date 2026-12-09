# Q07 – Öffentlicher Vertrag für den gezeichneten Schiffskörper

## Ausgangspunkt und Umfang

PortOrbit F-002 muss bei Kameranachlauf erkennen, ob der tatsächlich gewählte LOD noch gefüllte Schiffsfläche im Viewport zeichnet. Ein noch sichtbarer Anschnitt darf die Kameraführung beibehalten. Die Kameraentscheidung bleibt in PortOrbit. Dieses Design ergänzt ausschließlich den Pixi-Einstieg von Ships um lesende Darstellungsdaten. Core, Simulationszustand, LOD-Wahl, Culling und bestehende Zeichenaufrufe folgen den vorhandenen Regeln.

- Basis: Ships 0.1.0, Commit `4a9bc88193ffb544d2ac320190abd7b434436dee`, PixiJS 8.23.0.
- Verbraucher: [PortOrbit F-002, Issue #2](https://github.com/Kevni92/portorbit/issues/2), Fachrevision `cf0d7c0a35f72fb32eda539f04afdf6e524e413f`, insbesondere AC-02/05/09/10/11 und Q07.
- [PO-Entscheidung A](https://github.com/Kevni92/portorbit/issues/2#issuecomment-7554738620), [Rückgaberevision](https://github.com/Kevni92/portorbit/pull/11/commits/d29f76a62fe6da0333c26037195bc83f00eda369) und [Darstellungsbefund F002-01](https://github.com/Kevni92/portorbit/blob/d29f76a62fe6da0333c26037195bc83f00eda369/project/features/F-002-weltansicht-und-kamera/technical-design.md#f002-01--q07-sichtbarkeit-und-offener-darstellungsvertrag).

## Technisches Design

### Öffentliche Schnittstelle

Eine optionale Darstellungserfassung in `ShipViewOptions` und `ShipRendererOptions` gilt für so erstellte dynamische und statische Views. `ShipView.getDrawnBody()` liefert einen unveränderlichen Snapshot, den ein Verbraucher nach `ShipRenderer.update` und vor der tatsächlichen Bildausgabe abruft. Bei direkter `ShipView`-Verwendung gilt der Snapshot nach abgeschlossenem `setLod` und gegebenenfalls `sync`. Der Abruf verändert weder Szene noch Simulationszustand. Typen werden über `@starforge/ships/pixi` exportiert.

| Ergebnis | Semantik |
|---|---|
| Vektor | Gefüllte Polygone mit effektiver Opazität. Der Snapshot enthält die tatsächlichen Transformationen aus Elternknoten, Spiegelung, Placement und bewegter Kopfpose. |
| Icon | Die gefüllte Icon-Kontur mit ihrem tatsächlichen Skalierungsfaktor und ihrer Orientierung. Der Akzentstroke ist ein separater Zeichenanteil und gehört nicht zur Füllfläche. |
| Bake | Abdeckung der **aktuell am Sprite gebundenen** Textur. Enthält eine Bake-Revision, den sichtbaren Texturframe in Texeln, dessen Abbildung in den Schiffslokalraum, die aktive Abtastung und die lesende Alpha-Abfrage für Texel. Eine neue Pose allein ändert eine wiederverwendete Bake-Revision nicht. |
| Ausgelassen | Der letzte Rendererupdate hat das Schiff vor LOD/Sync gecullt, oder der dokumentierte Darstellungszustand blendet den Körper vollständig aus. Bei Culling ist eine zuvor zwischengespeicherte LOD-Angabe kein aktuelles Ergebnis. |
| Nicht verfügbar | Erfassung deaktiviert, Ansicht zerstört oder Bake-Abdeckung für das verwendete Backend beziehungsweise die konkrete Textur nicht verfügbar. Dieses Ergebnis darf der Verbraucher nicht mit einer leeren Darstellungsfläche gleichsetzen. |

Der Snapshot verbindet die jeweilige Geometrie im Schiffslokalraum mit einer Affintransformation in den Pixi-Renderraum der aktuellen Szene. Transformationswerte werden zum Abrufzeitpunkt über öffentliche Pixi-Transformationen ermittelt. Der Konsument berücksichtigt Pixi-Viewport und DPR beim Bezug auf das Raster. Alpha-0-Füllungen und vollständig transparente Texel belegen keine Körperfläche. Flammen, Schild, Treffer, Slots und andere Overlays werden bei der Erfassung ausgeschlossen. Beliebige von Verbrauchern nachträglich eingehängte Grafiken, Filter oder Masken sind außerhalb des Vertrags. Eine beobachtete, aber nicht vertraglich unterstützte Abbildung liefert „nicht verfügbar“, soweit die Schnittstelle sie am unterstützten Pfad erkennen kann.

Geometrie und Texturabdeckung werden pro tatsächlich erzeugter Fassung referenziert. Snapshots enthalten keine mutierbaren Pixi-Objekte oder schreibbaren Alpha-Puffer. View und Cache verwalten ihre bestehenden GPU-Ressourcen weiter. Die API beschreibt Abdeckung und Abtastung. Pixelgenaue Aussagen über das endgültige Bild hängen zusätzlich von Transformation, MSAA, Rasterphase und Renderer ab. Sie sind durch den unabhängigen Browsernachweis zu belegen.

### Autoritative Daten je Renderpfad

- **Vektor:** `GeometryCache` erfasst im selben Durchlauf genau die Füllungen, die nach High-/Low-Detail-Auswahl an `GraphicsContext.fill` übergeben werden. Base und Head bleiben der jeweiligen Kontextinstanz zugeordnet. `ShipView` verbindet sie mit den beim Build tatsächlich angelegten Knoten. Drehkopf, Sensorrotation, Startpose und Spiegelung ergeben sich aus diesen Knoten. Quellenpolygone werden für den Vertrag defensiv kopiert. Ein benutzerdefinierter Cache ohne passenden Erfassungsnachweis ergibt für fehlende Daten „nicht verfügbar“.
- **Icon:** Eine gemeinsame Kontur speist die vorhandenen Icon-Füll-/Stroke-Zeichenaufrufe sowie die Erfassung. Aktuellen Transform nach `setLod` lesen. Die bestehende Mindestgröße bei kleinem Zoom ist maßgeblich.
- **Bake:** `ShipView.bake` bindet Erfassung und Revision an dieselbe erzeugte Textur, die dem Sprite zugewiesen wird. Der Quellstand verwendet Antialiasing und Pixi rundet die Renderfläche. Live-Vektordaten allein können damit transparente, abgeschnittene oder nur durch Filterung belegte Randfälle nicht belegen. Bevorzugter Machbarkeitspfad ist ein optionaler Abruf bereits vorhandener Bake-Texel über `renderer.extract.pixels` mit der **konkreten** bestehenden Textur als Ziel. Kein zweiter Draw und keine Erfassung je Frame. Ausgabeformat, Zeilenorientierung, Alpha, Zielzustand nach der Abfrage, Framegrenzen, Abtastung und Kosten müssen am gepinnten Backend vor Übernahme empirisch bestätigt sein. Bei einem Fehler darf die Darstellung weiterlaufen, während die Abdeckung dieser Bake-Revision als nicht verfügbar markiert wird. Re-Bake ersetzt Textur und Erfassungsdaten gemeinsam. Während einer Wiederverwendung ist der alte Bake-Stand gerade der richtige Stand.
- **Culling und Lebenszyklus:** `ShipRenderer.update` prüft den Radius vor `setLod` und `sync`. Das Ergebnis „ausgelassen“ muss deshalb aktuell publiziert werden, bevor der Renderer zur nächsten Ansicht springt. Entfernung, `destroy`, Quelltausch und Cache-Cleanup behandeln alte Daten und GPU-Ressourcen getrennt. Ein durch `invalidateBake` nur als dirty markierter Bake bleibt bis zum tatsächlichen Ersatz referenzierbar. Ohne Renderer bleibt der vorhandene Fallback von Bake zu Vektor wirksam.

### Alternativen und Risiken

| Ansatz | Entscheidung |
|---|---|
| Bounds, Radius, Punktproben oder live animierte `parts` für alle LODs | Ungeeignet. Leere Bereiche, Filterung, alte Bake-Posen und das unabhängig skalierte Icon bleiben unbestimmt. |
| Pixi-Zeicheninstruktionen auslesen oder Ships-Zeichenpfad duplizieren | Ungeeignet. `GraphicsContext.instructions` ist intern, und getrennte Zeichendaten könnten auseinanderlaufen. |
| Geometrie an bestehenden Draw-Aufrufen erfassen und aktive Bake-Textur einmal pro Revision auswerten | Gewählt zur Validierung. Die Abfrage der aktiven Bake-Textur verwendet die öffentliche [Pixi Extract-API](https://pixijs.download/v8.23.0/docs/rendering.ExtractSystem.html). Treiberlatenz und Nebenwirkungen sind im ersten Arbeitspaket zu prüfen. Das Verfahren führt bei aktivierter Erfassung eine GPU-Abfrage pro benötigter Bake-Revision ein. Das erfordert eine explizite Überprüfung des bisherigen PortOrbit-Performanceentwurfs vor der Integration. |
| Vollständige Pixi-Pixelabfrage bei jedem Kandidatenframe | Hohe zusätzliche Laufzeitkosten und unnötiger zweiter Ausgabepfad. Das vorgeschlagene Ships-Design verwendet sie ausschließlich als unabhängigen Nachweis im Test. |

Die Erfassung ist optional. Im Standardpfad entstehen keine neuen GPU-Leseoperationen und keine snapshotspezifischen Shape-Kopien je Frame. Bei aktivierter Erfassung teilen Views unveränderliche Vektorformen über den Cache. Bake-Daten bleiben an die aktive Textur gebunden und werden freigegeben, sobald sie nicht mehr benötigt werden. Die Messung erfasst neben dem warmen Pfad die Kosten eines echten Bake-Wechsels. Wenn der dokumentierte Backend-Pfad keine belastbare Abdeckung liefert oder sein Aufwand das PortOrbit-Framebudget verletzt, geht das an Architect zurück. Der Entwurf setzt weder eine frühere Kamerakorrektur noch eine Abweichung vom aktuellen Rendering voraus.

## Implementierungsplan

| Schritt | Aufgabe und Pfade | Abschluss |
|---|---|---|
| U-01 | Machbarkeitsprobe mit der vorhandenen Playwright-Umgebung unter `tests/e2e`. Aktive WebGL-RenderTexture bei PixiJS 8.23.0 mit öffentlicher Extract-API lesen und ohne zweiten Draw oder Renderzustandsänderung gegen das Kontrollbild prüfen. Testsequenz für texelgenaue Orientierung, AA, Rundung, Filterung und Wiederverwendung. | Konkreter API-Aufruf, korrekte Abbildung, Fehlermodus, Laufzeitdaten bei Neubake und Befund dokumentiert. Bei Scheitern stoppt U-02; Architect entscheidet anhand des Befunds. |
| U-02 | Vorgeschlagene Ergebnistypen und lesenden Abruf in `src/pixi/ShipView.ts` und `src/pixi.ts` ergänzen. Gemeinsame Füllerfassung in `src/pixi/GeometryCache.ts`, Snapshot für Icon, LOD-/Culling-Verknüpfung in `src/pixi/ShipRenderer.ts`. Umsetzung nach positiver U-01. | Vektor/Icon und ausgelassene Views verwenden den realen Renderpfad, bestehende Aufrufer bleiben kompatibel. |
| U-03 | Bestätigte Bake-Erfassung an `ShipView.bake` anschließen. Version, Texturframe, Abbildung, Alpha, Fehlerfall und Lebenszyklus gemeinsam behandeln. Öffentliche API und unterstützte Konfiguration in `docs/API.md` dokumentieren. | Snapshot gehört zur tatsächlich ausgegebenen Bake-Revision. Erfassung liefert stabile Daten und greift bei wiederverwendeter Textur nicht erneut auf die GPU zu. |
| U-04 | Tests, bestehende Builds und Paketprobe durchführen. CI, Commit, getestete Pixi-Version und reproduzierbaren Paketbezug dokumentieren. | Unabhängig geprüfter Upstream-Head samt Ergebnissen und Paketkandidat für PortOrbit. Phase und Repository-Freigaben werden separat dokumentiert. |

## Testmatrix und Übergabe

| Nachweis | Prüfung |
|---|---|
| Unit und API | Tests unter `tests/unit` für readonly Snapshots, Cache-Detailwahl, Alpha 0, Spiegelung, Turm/Sensor, Icon-Mindestskalierung, Referenzstabilität, Fallback ohne Renderer, Culling, Quelltausch und Dispose. Paketprobe auf die gebauten öffentlichen Typen und Exporte. |
| Chromium und WebGL | Testfixture unter `tests/e2e`; identische Szenen jeweils mit Erfassung deaktiviert und aktiviert aufnehmen. Körper separat auf transparentem Ziel prüfen. Unabhängige Pixi-Testaufnahmen für Löcher bzw. leere Ränder, Randkontakt, sichtbaren schmalen Anschnitt, DPR 1/2, LOD-Wechsel bei 10/160 CSS-Pixeln, Bake-Hysterese, erneutes Baken und Culling vor Sync. Erwartungswerte stammen aus der Testszene beziehungsweise der Bildausgabe, nicht aus dem Snapshot allein. |
| Laufzeit | Anzahl der Bake-Abfragen für Neubake und Wiederverwendung zählen. p50/p95 getrennt für Bake-Wechsel und normale Frames bei dokumentierter Gerätekonfiguration messen. Für PortOrbit das bestehende F002-01-Budget als Integrationsmaßstab heranziehen. Messwerte und Ausreißer als Evidenz übergeben. |
| Bestehende CI | `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` entsprechend dem Ships-Workflow. Aktuelle Planung ist eine Quellenprüfung. Produktlaufzeit- und Paketnachweise stehen in U-01 bis U-04 aus. |
| Verbraucherprüfung | Erst nach Upstream-Nachweisen und PO-Pinfreigabe. PortOrbit-Architect revalidiert G0/T-01 für den konkreten Paketcommit. PortOrbit-Tests belegen Kandidatenkamera und resultierenden Frame für alle drei LODs, Zoom-/Resize-Kantenfälle und den Korrekturpfad nach Culling. Die Zielbrowserqualifikation in F-002 bleibt Teil der Integrationsabnahme. |

Ein Entwickler beginnt mit U-01 auf der fixierten Designrevision. Eine spätere Paketversion wird erst nach nachgewiesener Kompatibilität ausgewählt. Die Freigabe für den konkreten Pin bleibt bei Kevin. Bei einem Integrationsrollback kann PortOrbit auf dem bisherigen Paket bleiben und F-002 bleibt bis zum Nachweis in der technischen Planung.
