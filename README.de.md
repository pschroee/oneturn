# OneTurn

**Eine Drehung, alle Maße.** Körpermaße zum Nähen, mit der Kamera von Handy oder Laptop.

**[App öffnen](https://pschroee.github.io/oneturn/?lang=de)** · [English](README.md)

- **Einfach:** Größe und Gewicht eingeben, Handy hinstellen, einmal drehen. Die App sagt alles an.
- **Privat:** Alles rechnet auf deinem Gerät. Weder Bilder noch Maße werden gespeichert oder verschickt, Verbindungen zu anderen Servern sind gesperrt.
- **Brauchbar:** 23 Maße, jedes mit Genauigkeit und Definition. Als Text kopieren, als PDF laden oder als Nachricht für KI-Agenten und Schnittprogramme übernehmen.
- **Zweisprachig:** Deutsch und Englisch, auch bei Ansagen und Exporten.

Nur für nicht kommerzielle Nutzung, siehe [Lizenz](#lizenz). OneTurn ist kein Medizinprodukt.

## Messen

1. Anliegende Unterwäsche oder enge Sportkleidung, barfuß, Haare flach zusammengebunden. Unter weiter Kleidung sieht die Kamera den Körper nicht.
2. Kamera aufstellen:
   - **Handy, allein:** hochkant auf Hüfthöhe, fast senkrecht, 2 bis 3 m entfernt.
   - **Handy, zu zweit:** Die andere Person hält es auf Hüfthöhe und bleibt stehen.
   - **Laptop:** auf dem Tisch, Deckel fast senkrecht, 3 bis 4 m entfernt.
3. Mit abgespreizten Armen hinstellen, dann einmal langsam drehen. Ein Ring zeigt, welche Seiten noch fehlen.

Fehlt etwas Wesentliches, verlangt die App von selbst nur diesen Teil noch einmal.

## Genauigkeit

Das ± in der App heißt: Bei zwei von drei Menschen liegt der echte Wert darin. Alle Zahlen stammen von Menschen, die das Netz nicht kannte, in cm.

**Saubere Umrisse:** mittlerer Fehler an 400 beim Training zurückgehaltenen Körpern. In Klammern: 97 % liegen darunter.

| | Frauen | Männer |
|---|---|---|
| Brust | 1,8 (5,3) | 1,5 (4,0) |
| Taille | 0,7 (2,3) | 0,8 (2,2) |
| Bauch am Nabel | 0,7 (2,2) | 0,8 (2,3) |
| Hüfte | 0,6 (1,7) | 0,8 (2,3) |
| Oberschenkel | 1,2 | 0,9 |
| Schrittlänge | 1,0 | 1,2 |

**Echte Fotos:** mittlerer Fehler an den Testdaten von BodyM. Eine feste Abweichung ist abgezogen, weil dieser Datensatz die Maße anders festlegt.

| | Labor | Alltagsumgebung |
|---|---|---|
| Brust | 2,0 | 2,7 |
| Bauch am Nabel | 1,7 | 2,9 |
| Hüfte | 1,2 | 1,8 |

Zum Vergleich: Zwei geübte Personen mit Maßband weichen an Taille und Hüfte um etwa 1,5 cm voneinander ab ([WHO](https://iris.who.int/server/api/core/bitstreams/ca408ade-05c9-4b7c-8967-6ee5b5e0ccd8/content)).

**Noch nicht belegt:** Ein größerer Vergleich der fertigen App auf echten Handys mit dem Maßband fehlt. Vor dem Zuschneiden eng sitzender Teile also ein Probeteil nähen oder Brust, Taille und Hüfte nachmessen. Wer selbst vergleicht, darf die Abweichungen gern als Issue melden (ohne Bilder und persönliche Daten).

Das Gewicht zählt: 1 kg zu viel eingegeben macht die Umfänge etwa einen halben Zentimeter größer.

## So funktioniert es

1. **Umriss:** [MediaPipe](https://github.com/google-ai-edge/mediapipe) findet in jedem Bild Gelenke und Silhouette. Die Körpergröße gibt den Maßstab, der Lagesensor gleicht ein gekipptes Handy aus.
2. **Netz:** Linke und rechte Kante des Umrisses von vorn und von der Seite gehen zusammen mit Größe, Gewicht und Geschlecht in fünf kleine neuronale Netze (1,5 MB).
3. **Maßband:** Körperscans und Maßband weichen regelmäßig voneinander ab, zum Beispiel an der Hüfte. Das gleicht eine feste Korrektur aus, abgeleitet von über 20.000 von Hand vermessenen Menschen.
4. **Gegenprobe:** Aus der ganzen Drehung berechnet die App die Umfänge zusätzlich rein geometrisch (Umfang = π × mittlere Breite, Cauchy). Widersprechen sich beide stark, wächst das ±.
5. **Längen und Kopf:** teils aus den Gelenken, teils aus den üblichen Proportionen bei dieser Statur. Was die Kamera nicht sieht, ist als Schätzung markiert.

In normaler oder weiter Kleidung zählen nur Größe, Gewicht und Geschlecht, und das sagt die App auch.

## Für KI-Agenten und Schnittprogramme

„Nachricht für KI kopieren“ enthält alle Maße mit Schlüssel, Genauigkeit, Herkunft und Definition, dazu Anweisungen für jedes Programm. Zwei freiwillige Abschnitte folgen: eine fertige Figur für [FashionCraft](https://github.com/opopina/fashioncraft) und die Maßdatei für OpenSloper.

## Selbst betreiben

Siehe [Run it yourself](README.md#run-it-yourself). Kurzfassung: `npm install`, dann `npm run phone` und den QR-Code scannen.

## Lizenz

**Nur nicht kommerzielle Nutzung.** Der Code steht unter der PolyForm Noncommercial License 1.0.0, die gelernten Modelle unter CC BY-NC 4.0, siehe [LICENSE.md](LICENSE.md). Datenquellen und fremde Software stehen in [NOTICE.md](NOTICE.md).
