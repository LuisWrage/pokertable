# Konten: Google- und Discord-Login einrichten

Stand 21.12.2026. Code: `worker/accounts.ts`, `src/account/accountStore.ts`, `src/components/lobby/AccountSheet.tsx`,
Migrationen `migrations/global/0008_accounts.sql` und `0010_account_intro.sql`.

## Was es tut

- Spieler melden sich mit Google oder Discord an. Ein Konto kann beide Wege haben ("Discord als zweiten Weg verbinden").
- Beim ersten Anmelden auf einem Gerät gehen Name, Look (Loadout) und die Gäste-IDs dieses Geräts ins Konto. Ein neues
  Konto übernimmt Name und Look des Gastes. Ein bestehendes Konto behält seinen Namen und Look; das Gerät übernimmt sie.
  Was das Gerät als Gast hatte (inklusive Competitive-Profil), bleibt als Schnappschuss in `account_devices` erhalten.
- Name und Look werden danach auf allen Geräten synchron gehalten (Atelier und Namensfeld schreiben ins Konto).
- Wie weit jemand mit dem Lernen ist (gespielte Hände bis 10, „Hab ich verstanden“), hängt ebenfalls am Konto. Gerät und
  Konto nehmen immer den höheren Stand, es geht also nie zurück.
- Wir fragen nur `openid profile` (Google) und `identify` (Discord) an: Kennung und Anzeigename, keine E-Mail.
- Sitzung: HttpOnly-Cookie, 180 Tage, in D1 nur als SHA-256-Hash. Abmelden widerruft sie, "Konto löschen" löscht alles.
- Rangpunkte und Challenges hängen am Konto (`migrations/global/0009_account_seasons.sql`, siehe `docs/ARCHITEKTUR.md`).
- Noch nicht: Konto im Ledger der Hände (hängt weiter an der Raum-Spieler-ID), Käufe, Wochenpass.

## 1. Google (ca. 10 Minuten)

1. https://console.cloud.google.com öffnen, oben ein neues Projekt "Pokertable" anlegen.
2. Menü "Google Auth Platform" (früher "OAuth-Zustimmungsbildschirm") → "Jetzt starten":
   App-Name "Poker Club", Support-E-Mail, Zielgruppe **Extern**, Kontakt-E-Mail, speichern.
3. "Zielgruppe": Solange der Status **Test** ist, können sich nur die dort eingetragenen Testnutzer anmelden (höchstens 100).
   Für **In Produktion** verlangt Google unter "Branding" eine Startseite und eine Datenschutz-URL.
   (Ein Logo im Branding löst eine Markenprüfung aus, also vorerst ohne Logo.)
4. "Clients" → "Client erstellen" → Typ **Webanwendung**, Name "Pokertable Web".
   Autorisierte Weiterleitungs-URI:
   `https://pokertable.pokertable.workers.dev/api/account/oauth/google/callback`
   (Später für die eigene Domain eine zweite Zeile mit derselben Endung.)
5. Client-ID und Clientschlüssel kopieren.

## 2. Discord (ca. 5 Minuten)

1. https://discord.com/developers/applications → "New Application" → Name "Poker Club".
2. Links "OAuth2": Client ID kopieren, "Reset Secret" → Client Secret kopieren.
3. Bei "Redirects" eintragen und speichern:
   `https://pokertable.pokertable.workers.dev/api/account/oauth/discord/callback`

## 3. Schlüssel an Cloudflare geben

Die Schlüssel gehören nur in Worker-Secrets, nie ins Repo oder in eine Konfigurationsdatei:

```
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
```

Fehlt ein Paar, wird dieser Anbieter einfach nicht angeboten.

Die iPhone-App benutzt dieselben Zugänge von Google und Discord, dort ist nichts zu ändern. "Mit Apple anmelden" gibt es nur in
der App; seine Schlüssel stehen in [ios/TESTFLIGHT.md](ios/TESTFLIGHT.md), Teil 3.

## 4. Live-Reihenfolge (nur mit luis' Go)

1. Migration 0008 auf die Produktions-D1: `npx wrangler d1 migrations apply LEDGER_DB --remote`
   (additiv; baut nur die nie beschriebene Tabelle `identities` mit 'discord' neu).
   Kommt eine neue Datei dazu (zuletzt 0016, für die App), wird sie eingespielt, bevor der Code online geht, der sie braucht.
2. Secrets setzen (Schritt 3; geht auch im Cloudflare-Dashboard unter Worker, Einstellungen, Variablen und Geheimnisse).
3. Code deployen. `wrangler.jsonc` enthält `"vars": { "ACCOUNTS": "on" }`. Ohne diese Variable ist der Login aus
   (`/api/account/*` = 404, Lobby ohne "Anmelden").
4. Prüfen: Lobby → "Anmelden" → Google → zurück mit "Konto angelegt". Logs: `account_signin`, keine `account_error`.

Domainwechsel später: neue Redirect-URI bei Google und Discord ergänzen. Konten hängen an der Google-/Discord-Kennung,
nicht an der Domain, sie bleiben also erhalten. Nur die Sitzungscookies gelten pro Domain (einmal neu anmelden).

## Lokal testen (ohne echte Anbieter)

```
npm run dev                              # startet Seite, Server und einen Ersatz für Google und Discord
node scripts/qa/account-flow.mjs         # in einem zweiten Fenster; braucht einen leeren Speicher (.wrangler/ löschen)
```

Der Mock steht für beide Anbieter, prüft Client-Secret, Redirect-URI und (Google) PKCE. Unit-Tests: `tests/accounts.test.ts`.
