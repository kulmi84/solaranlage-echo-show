# Optionale Uhrzeit und Datum im Vollbild

## Entwürfe für die Kopfzeile

### Entwurf 1 – Angaben neben dem Titel

![Uhrzeit, Wochentag und Datum rechts neben „Solaranlage“.](screenshots/vollbild-uhr-entwurf.png)

Uhrzeit, Wochentag und Datum stehen in kleinerer Schrift direkt rechts neben
„Solaranlage“ in derselben Zeile.

### Entwurf 2 – Mittige Uhr

![Mittige Uhr in Titelgröße. Wochentag und Datum stehen auf Höhe von „LIVE“.](screenshots/vollbild-uhr-entwurf-2.png)

Die Uhr steht mittig und hat dieselbe Schriftgröße wie „Solaranlage“.
Wochentag und Datum stehen darunter auf Höhe von „LIVE“.

In beiden Varianten steht „Monat/Jahr“ rechts. Standardmäßig ist die Uhr
ausgeschaltet und die bisherige Ansicht erscheint.

Die Uhr zeigt die lokale Gerätezeit des Echo im 24-Stunden-Format.
„Stand“ unten in der Ansicht zeigt weiterhin den Zeitpunkt der letzten
Messung. Die Uhr kann über das APL-Feld `localTime` aus der Gerätezeit berechnet
werden. Uhr und Datum brauchen dafür keine zusätzlichen Messwertabrufe.
[Amazon-Dokumentation zur lokalen APL-Gerätezeit](https://developer.amazon.com/en-US/docs/alexa/alexa-presentation-language/apl-data-binding-evaluation.html#localtime)

## Offene Bedienung

Vorgesehen ist eine Option „Uhr und Datum anzeigen“ am Echo. Wie sie geöffnet
wird und ob sich die Ansicht die Auswahl beim nächsten Start merkt, ist noch
zu entscheiden.

## Prüfung am Echo

- Die Voreinstellung zeigt die bisherige Kopfzeile.
- Die eingeblendete Uhr wechselt zur nächsten Minute und zeigt nach Mitternacht
  das richtige Datum und den richtigen Wochentag.
- Die Kopfzeile bleibt im Vollbild auf unterstützten Echo-Größen lesbar.
- Sprachstart und Kachelstart zeigen die gewählte Ansicht. Messwertzeitstempel,
  automatische Aktualisierung und Navigation zu „Monat/Jahr“ funktionieren wie
  zuvor.
