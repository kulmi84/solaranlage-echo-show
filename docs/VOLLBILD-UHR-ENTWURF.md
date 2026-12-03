# Optionale Uhrzeit und Datum im Vollbild

## Vorschlag für die Kopfzeile

![Entwurf der Vollbildansicht. Uhrzeit, Wochentag und Datum stehen rechts neben „Solaranlage“.](screenshots/vollbild-uhr-entwurf.png)

Die aktuelle Uhrzeit, der Wochentag und das Datum stehen direkt rechts neben
„Solaranlage“ in derselben Zeile. Die Schrift ist gut lesbar, bleibt aber
kleiner als der Titel. Der Link „Monat/Jahr“ steht weiterhin rechts.
Standardmäßig ist die Uhr ausgeschaltet und die bisherige Ansicht erscheint.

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
