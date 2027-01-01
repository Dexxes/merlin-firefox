# Datenschutzrichtlinie: Merlin für Firefox

Stand: 1. Januar 2027

Diese Richtlinie beschreibt, welche Daten die Firefox-Erweiterung „Merlin“ verarbeitet, wohin sie gehen und wie du sie löschst.

Verantwortlich für die Erweiterung: Julian von Bülow. Kontakt: https://github.com/Dexxes/merlin-firefox/

## Kurzfassung

- Die Erweiterung sendet Daten an den Merlin-Server, dessen Adresse du selbst einträgst (deine Nextcloud oder ein Standalone-Server).
- Sie enthält keine Werbung und kein Tracking durch den Entwickler. Eine Lesestatistik gibt es nur auf deinem eigenen Server.
- Der Entwickler erhält über die Erweiterung keine Daten.

## Was an deinen Server gesendet wird

**Wenn du etwas speicherst**
- die Adresse (URL) der Seite oder des Links
- beim Speichern der geöffneten Seite zusätzlich ihren Inhalt (HTML), so wie er in deinem Browser angezeigt wird. Darin können persönliche Angaben stehen, etwa dein Name auf einer Seite, auf der du angemeldet bist
- die Tags und der Erinnerungszeitpunkt, die du wählst
- für deine Lesestatistik: dass aus Firefox gespeichert wurde, und wann
- deinen Standort, so genau wie Firefox ihn kennt, **nur wenn du „Ort beim Speichern erfassen“ einschaltest** (ab Werk aus). Firefox kann dafür den Standortdienst von Mozilla oder deines Betriebssystems befragen

**Bei Anmeldung und Verbindung**
- Anfragen, um zu erkennen, ob unter der Adresse eine Nextcloud oder ein Standalone-Server antwortet
- die Anmeldung über die Anmeldeseite deines Servers. Dein Passwort gibst du dort ein, die Erweiterung erhält nur Benutzernamen und ein App-Passwort
- Benutzername und App-Passwort bei den folgenden Anfragen

**Automatisch im Hintergrund**
- Solange du angemeldet bist, gleicht die Erweiterung Erinnerungen und die Uhrzeiten der Schnellauswahl regelmäßig mit deinem Server ab
- Beim Speichern mit Tags oder Erinnerung lädt sie deine vorhandenen Tags und die Liste nicht unterstützter Seiten

Wie bei jeder Internetverbindung sieht der Server dabei deine IP-Adresse und technische Angaben deines Browsers.

## Was in deinem Browser gespeichert wird

- Server-Adresse, Servertyp, Benutzername und App-Passwort. Nutzt du Firefox Sync, werden sie darüber zwischen deinen Geräten abgeglichen. Dann gilt zusätzlich die Datenschutzerklärung von Mozilla: https://www.mozilla.org/privacy/
- Erinnerungen (mit Titel und Adresse des Artikels) und die Uhrzeiten der Schnellauswahl
- kurzzeitig Angaben zu einem laufenden Speichervorgang oder einer laufenden Anmeldung

## Weitergabe

Die Erweiterung gibt keine Daten an Dritte weiter und verkauft keine Daten. Was dein Server mit gespeicherten Inhalten tut, etwa beim Speichern eines Links die Seite selbst abrufen, bestimmt sein Betreiber. Betreibt ihn jemand anderes, gelten dessen Datenschutzhinweise.

## Verschlüsselung

Die Erweiterung verbindet sich nur über HTTPS mit deinem Server. Unverschlüsseltes HTTP ist ausschließlich für einen Server auf deinem eigenen Rechner (localhost) möglich.

## Berechtigungen

- **Kontextmenü:** die Einträge zum Speichern
- **Aktiver Tab und Skripte:** Adresse und Inhalt der Seite lesen, wenn du speicherst, und eine Rückmeldung einblenden
- **Speicher:** die oben genannten Daten
- **Benachrichtigungen und Wecker:** Rückmeldungen und Erinnerungen
- **Standort (auf Wunsch):** wird erst angefragt, wenn du das Erfassen des Ortes einschaltest
- **Zugriff auf deinen Server:** wird erst bei der Anmeldung angefragt und gilt nur für dessen Adresse

## Löschen

- „Abmelden“ in den Einstellungen entfernt deine Zugangsdaten aus dem Browser.
- Deinstallierst du die Erweiterung, entfernt Firefox ihre gespeicherten Daten.
- Das App-Passwort kannst du zusätzlich auf deinem Server widerrufen.
- Gespeicherte Artikel löschst du in Merlin selbst.

## Deine Rechte

Du kannst nach der DSGVO unter anderem Auskunft, Berichtigung und Löschung verlangen. Für Daten auf einem Server wendest du dich an dessen Betreiber.

## Änderungen

Änderungen an dieser Richtlinie werden in dieser Datei veröffentlicht.
