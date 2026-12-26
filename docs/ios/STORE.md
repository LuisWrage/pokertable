# Vor dem App Store

Stand 26.12.2026. Nichts hier ist eingereicht. TestFlight mit internen Testern braucht davon nur den ersten Abschnitt, der
öffentliche App Store braucht alles, eine eigene Freigabe von luis und einen anderen Build: Die TestFlight-Builds sind
absichtlich als "nur intern" gekennzeichnet.

## Text für Tester (TestFlight, "What to Test")

> Poker Club ist Texas Hold'em mit Spielchips ohne Geldwert. Bitte einen privaten Tisch erstellen, den Link an jemanden am
> Computer schicken und zusammen ein paar Hände spielen. Achte besonders auf: Rückkehr aus einer anderen App mitten in der
> Hand, Wechsel zwischen WLAN und Mobilfunk, Drehen des iPhones, Tastatur bei Name und Code, Ton und Vibration. Wenn etwas
> nicht stimmt: Bild machen und dazuschreiben, was du gerade getippt hast.

## Was vor einer Einreichung noch fehlt

| Punkt | Warum | Stand |
| :--- | :--- | :--- |
| Namen und Inhalte melden, Spieler blockieren | Wer frei gewählte Namen und geteilte Hände zeigt, fällt unter [Regel 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content): Filter, Meldeweg, Blockieren, Kontakt | Kontakt steht in der Datenschutzerklärung. **Filter, Melden und Blockieren gibt es noch nicht** |
| Mit Apple anmelden | Neben Google und Discord verlangt [Regel 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services) eine Anmeldung mit verborgener Mailadresse | Gebaut, braucht die Schlüssel aus [TESTFLIGHT.md](TESTFLIGHT.md), Teil 3. Mit echtem Apple-Konto nie gelaufen |
| Konto in der App löschen | [Regel 5.1.1(v)](https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage) | Fertig: Lobby, Konto, Löschen. Widerruft auch die Verbindung bei Apple |
| Mehr als eine eingepackte Webseite | [Regel 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality) | Seiten liegen in der App, dazu Vibration, Teilen, Mitteilungen, Links, Schlüsselbund. Ob das Apple reicht, entscheidet Apple |
| Test ohne Konto für den Prüfer | [Regel 2.1](https://developer.apple.com/app-store/review/guidelines/#app-completeness) | Gast reicht für Casual. Competitive braucht ein Konto: dafür ein eigenes Testkonto anlegen |
| Anbieterkennzeichnung (Impressum) | Deutsches Recht, vor einer Veröffentlichung klären | Gibt es noch nicht. Entscheidung von luis |
| Bilder für den Store | Sechs Bilder vom iPhone in Originalgröße | Erst vom fertigen Stand |

## Altersfreigabe

Poker mit Spielchips ist bei Apple "Simulated Gambling". Häufiges Vorkommen ergibt nach
[Apples Tabelle](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)
**18+**. Einzelne Länder verlangen mehr. Die Fragen ehrlich so beantworten:

- Simulated Gambling: **häufig**. Gambling (echtes Geld): **nein**. Käufe und Lootboxen: **nein**, die App verkauft nichts.
- Contests: **häufig** (Rangliste, Turniere).
- User-Generated Content: **ja** (Namen, geteilte Hände). Messaging and Chat: **nein**, es gibt nur feste Sticker.

## Datenschutzangaben im Store

Sie müssen zu `ios/App/App/PrivacyInfo.xcprivacy` und zur Datenschutzseite passen. Alles dient nur der Funktion der App, ist
mit der Person verknüpft und wird nie zum Verfolgen genutzt:

| Angabe bei Apple | Was es ist |
| :--- | :--- |
| Name | Spielername, Anzeigename beim ersten Anmelden |
| User ID | Kennung des Kontos und des Anbieters |
| Device ID | Zufällige Kennung des Geräts, Adresse für Mitteilungen |
| Contacts | Freundesliste im Spiel. Das Adressbuch des iPhones wird nie gelesen |
| Gameplay Content | Hände, Rangpunkte, Challenges, Zahlen |
| Other User Content | Geteilte Hände, geplante Abende |

## Hinweise für die Prüfer bei Apple (Entwurf, auf Englisch)

> Poker Club is Texas Hold'em with play chips. Chips cannot be bought, sold or cashed out, and the app has no purchases.
> No account is needed: tap "Öffentlicher Runde beitreten" to watch and play at a public table, or "Tisch erstellen" for a
> private one. Some players at public tables are simulated; they never play for money or against a paid stake. Signing in
> (Apple, Google, Discord) adds friends, ranking and challenges. The account can be deleted in the lobby under "Konto".

## Einreichen und Zurückziehen

1. Ein eigener Build ohne die Kennzeichnung "nur intern". Dafür muss der Ablauf geändert werden, das ist Absicht.
2. Freigabe durch luis, dann in App Store Connect **Manually release this version** wählen.
3. Zurück: vor der Freigabe **Cancel submission**, danach unter **Pricing and Availability** aus dem Verkauf nehmen. Schon
   installierte Apps laufen weiter, deshalb darf der Server alte Fassungen nie aussperren.
