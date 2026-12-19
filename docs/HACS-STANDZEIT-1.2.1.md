# HACS 1.2.1: fertige Standzeit aus Home Assistant

Home Assistant liefert Werttexte sowie Datum und Uhrzeit der letzten Aktualisierung fertig an die Anzeige. Die kleine Kachel zeigt weiterhin `Stand: TT.MM.JJ, HH:MM`. Im Vollbild steht die Standzeit mit Datum und Uhrzeit; die Historienseite behaelt ihren UTC-Zeittext. Das Datum beschreibt den Upload, nicht den letzten Zustandswechsel eines einzelnen Sensors.

Die zusaetzliche automatische `Veraltet`-Warnung entfaellt wie beauftragt. Bei ausbleibenden Uploads bleiben die letzten Werte und ihre unveraenderte Standzeit sichtbar. Es entsteht kein neuer Zeitstempel durch einen blossen Anzeigeabruf. Tages-/Monats-/Jahresgrenzen und die vorhandenen Zugangspruefungen bleiben wirksam.

Nach dem Update auf HACS 1.2.1 Home Assistant neu starten. Eine neue Kontoverknuepfung und eine erneute Widget-Installation sind nicht erforderlich. Der Uploadtakt bleibt unveraendert. Das Backend verlangt im Store das vollstaendige neue Format einschliesslich Standzeit. Aeltere oder unvollstaendige Formate erhalten den Hinweis, die Integration ueber HACS zu aktualisieren; keine Rueckkehr zur alten Zahlenformatierung.

Das Update veroeffentlicht keinen neuen Alexa-Skill und installiert keine Development-Kachel. Rohwerte fuer bestehende Sprachabfragen, Zuordnungen, Widerrufe und Berechtigungspruefungen bleiben erhalten. Interne Zeitfelder fuer die Zuordnung und Reihenfolge von Messungen werden nicht entfernt.

Lokale Tests und Backend-Annahme ersetzen keine Sichtpruefung am Echo. CPU-Ersparnis und Free-Eignung muessen nach der tatsaechlichen Umstellung der Haushalte erneut gemessen werden.
