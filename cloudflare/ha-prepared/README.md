# Backend für fertige Home-Assistant-Anzeigepakete

Dieses Verzeichnis enthält den zusammenhängenden Backend-Stand für HACS 1.2.2, einschließlich der bereits bestehenden Hosting-Funktionen. Die beiden zentralen Worker werden mit `account/worker.mjs` beziehungsweise `values/worker.mjs` als Einstiegspunkt gebaut. Gemeinsame Module und relative Pfade müssen erhalten bleiben. `public-beta/worker.mjs` ist die separate Vorlage für den eigenen Relay; kein Auftrag, stillgelegte zentrale Worker wieder zu aktivieren.

Home Assistant berechnet die Anzeigetexte einschließlich Zahlen, Einheiten, Zusätzen, Datum und Uhrzeit. Der Kontodienst validiert und speichert die fertigen Pakete in den vorhandenen D1-JSON-Feldern. Der Werte-Worker übernimmt die vorbereiteten Texte und behält die bestehenden Konto-, Geräte-, Generations- und Widerrufsprüfungen. Auch die Anzeigen und Ablaufgrenzen für Tages-, Monats- und Jahreswechsel werden in HA erzeugt.

Die V2-Anzeigetexte bleiben während der Einführung kompatibel. `STORE_HA_PACKETS_REQUIRED=true` würde ausschließlich neue Pakete verlangen und älteren Uploads den HACS-Hinweis zeigen; vor einer Aktivierung muss die Abdeckung geprüft werden. Dieses Flag wird mit HACS 1.2.2 nicht automatisch aktiviert. Die vollständige Einführung erfolgt über die HACS-Updates der Haushalte.

Bestehende Bindungen, Geheimnisse, Zeitpläne und Laufzeiteinstellungen bei einer Bereitstellung erhalten. Keine Umstellung des Minutentakts, kein neuer Amazon-Paketname, kein Teststufenwechsel und keine Datenbankmigration für diese Anzeigepakete. GitHub-Veröffentlichung und lokale Tests lösen keine automatische Cloudflare-Bereitstellung aus.

Ein normaler Rücksprung erfolgt über die vorher gesicherten Worker-Versionen. D1 nicht mit einem alten Abbild überschreiben: neue Verknüpfungen und Widerrufe müssen erhalten bleiben. Die Integration liefert weiterhin V2, damit ein Rücksprung des Backends keinen HACS-Downgrade erfordert.

Details zur Einführung: [HACS 1.2.2](../../docs/HACS-ANZEIGEPAKETE-1.2.2.md).
