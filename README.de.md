# OneTurn

**Eine Drehung, alle Maße.** Körpermaße zum Nähen, mit der Kamera von Handy oder Laptop.

**[App öffnen](https://pschroee.github.io/oneturn/?lang=de)** · [English](README.md)

- **Einfach:** Körpergröße eingeben, Handy hinstellen, einmal drehen. Die App sagt alles an.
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

Das ± in der App heißt: Bei zwei von drei Menschen liegt der echte Wert darin. Alle Zahlen sind mittlere Fehler in cm an Menschen, die das Netz nicht kannte.

**So, wie die App sie sieht:** 317 Körperscans, mit wechselnder Kamera, Beleuchtung und Umgebung dargestellt und durch die Erkennung der App geschickt. In Klammern: 97 % liegen darunter.

| | Nur Größe | Größe und Gewicht | Gewicht 5 kg zu hoch |
|---|---|---|---|
| Brust | 2,2 (6,8) | 2,0 (6,7) | 2,1 (6,5) |
| Taille | 1,1 (4,1) | 0,9 (3,0) | 1,2 (3,8) |
| Bauch am Nabel | 1,1 (3,7) | 0,9 (3,0) | 1,2 (3,4) |
| Hüfte | 1,2 (3,5) | 1,0 (3,3) | 1,2 (3,3) |
| Oberschenkel | 1,4 (3,8) | 1,3 (3,4) | 1,4 (3,7) |

**Echte Fotos:** die Testdaten von BodyM, nur von vorn und von der Seite. Eine feste Abweichung ist abgezogen, weil dieser Datensatz die Maße anders festlegt. Im Alltag trugen einige vermutlich normale Kleidung.

| | Labor, nur Größe | mit Gewicht | Alltag, nur Größe | mit Gewicht |
|---|---|---|---|---|
| Brust | 2,4 | 2,4 | 3,3 | 2,9 |
| Bauch am Nabel | 2,0 | 1,8 | 3,4 | 3,0 |
| Hüfte | 1,6 | 1,6 | 2,6 | 2,2 |

**Andere Quelle:** An 10 echten Scans aus einem anderen Scanner war der Fehler größer, 3,8 cm an der Taille und 2,2 cm an der Hüfte. Die Ursachen sind bekannt, die nächste Version geht sie an.

Zum Vergleich: Wer Taille und Hüfte selbst mit dem Maßband misst, streut je nach Studie um etwa 1 bis 3,5 cm, geschultes Personal um 0,5 bis 1,5 cm. Rohfehler, alle Versuche und der Plan stehen im [Arbeitsdokument](docs/accuracy.md) (englisch).

**Noch nicht belegt:** Ein größerer Vergleich der fertigen App auf echten Handys mit dem Maßband fehlt. Vor dem Zuschneiden eng sitzender Teile also ein Probeteil nähen oder Brust, Taille und Hüfte nachmessen. Wer selbst vergleicht, darf die Abweichungen gern als Issue melden (ohne Bilder und persönliche Daten).

## So funktioniert es

1. **Umriss:** [MediaPipe](https://github.com/google-ai-edge/mediapipe) findet in jedem Bild Gelenke und Silhouette. Die Körpergröße gibt den Maßstab, der Lagesensor gleicht ein gekipptes Handy aus.
2. **Netz:** Die Kanten des Umrisses von vorn, von der Seite und aus zwei schrägen Richtungen gehen zusammen mit Größe, Geschlecht und wahlweise Gewicht in vier kleine neuronale Netze (2,4 MB). Gelernt haben sie an Umrissen aus derselben Erkennung, die auch die App benutzt.
3. **Maßband:** Körperscans und Maßband weichen regelmäßig voneinander ab, zum Beispiel an der Hüfte. Das gleicht eine feste Korrektur aus, abgeleitet von über 20.000 von Hand vermessenen Menschen.
4. **Gegenprobe:** Aus der ganzen Drehung berechnet die App die Umfänge zusätzlich rein geometrisch (Umfang = π × mittlere Breite, Cauchy). Widersprechen sich beide stark, wächst das ±.
5. **Längen und Kopf:** teils aus den Gelenken, teils aus den üblichen Proportionen bei dieser Statur. Was die Kamera nicht sieht, ist als Schätzung markiert.

In normaler oder weiter Kleidung zählen nur Größe, Gewicht und Geschlecht. Dort ist das Gewicht deshalb Pflicht.

## Für KI-Agenten und Schnittprogramme

„Nachricht für KI kopieren“ enthält alle Maße mit Schlüssel, Genauigkeit, Herkunft und Definition, dazu Anweisungen für jedes Programm. Zwei freiwillige Abschnitte folgen: eine fertige Figur für [FashionCraft](https://github.com/opopina/fashioncraft) und die Maßdatei für OpenSloper.

## Selbst betreiben

Siehe [Run it yourself](README.md#run-it-yourself). Kurzfassung: `npm install`, dann `npm run phone` und den QR-Code scannen.

## Lizenz

**Nur nicht kommerzielle Nutzung.** Der Code steht unter der PolyForm Noncommercial License 1.0.0, die gelernten Modelle unter CC BY-NC 4.0, siehe [LICENSE.md](LICENSE.md). Datenquellen und fremde Software stehen in [NOTICE.md](NOTICE.md).
