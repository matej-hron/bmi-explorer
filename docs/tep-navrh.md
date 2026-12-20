# Rozhodnutí: 3. modul – Měření tepu (2. část Heart Rate Exploreru)

Navazuje na modul Srdce a krevní oběh (`docs/srdce-navrh.md`) a na plán
(`docs/project-plan.md`, leden 2027: tep v reálném čase, tepové zóny).

## Co měříme a čím

| Způsob | Jak to funguje | Kde funguje |
|---|---|---|
| Hodinky / hrudní pás | Web Bluetooth, standardní služba *Heart Rate* (0x180D), zpráva *Heart Rate Measurement* | Chrome a Edge na Androidu a počítači; ne na iPhonu |
| Kamera telefonu | Prst na kameře a blesku, průměrný jas červené (a zelené) barvy → filtr → hledání vrcholů | Telefon s kamerou; blesk jen tam, kde ho prohlížeč povolí |
| Ťukání | Uživatel ťuká při každém nahmataném úderu, tep z mediánu intervalů | Všude |
| Ukázka | Vymyšlený trénink, zrychleně | Všude (prezentace, iPhone, testování) |

- Vojta má hodinky **Garmin Forerunner 55**. Na nich je potřeba zapnout „Vysílat srdeční tep“.
  Hodinky Garmin podle manuálu počítají maximální tep jako 220 − věk, proto je to výchozí
  vzorec; 208 − 0,7 × věk (Tanaka 2001) je na výběr jako přesnější pro dospělé.
- Zóny: 5 zón po 10 % maximálního tepu (50–100 %), stejně jako v hodinkách Garmin.
- Všechny způsoby volají jednu funkci `addReading(bpm)`, takže graf, zóny a statistika
  fungují pro všechny stejně.
- Data se nikam neposílají. V prohlížeči se ukládá jen věk a zvolený vzorec.

## Testování

- Výpočty (`tep.js`) testují automatické testy s vyrobenými daty: bajty zpráv z hodinek,
  zašuměný „puls“ pro kameru, časy ťuknutí.
- Celou stránku jsme vyzkoušeli v prohlížeči s **falešnými hodinkami** (posílají skutečné
  bajty zpráv) a **falešnou kamerou** (červený obraz blikající v rytmu 72 tepů) – výsledek 72.
- Skutečné hodinky a skutečný prst je potřeba vyzkoušet na telefonu, na stránce otevřené
  přes https (GitHub Pages).

## Mimo rozsah

Variabilita tepu (HRV) z RR intervalů, ukládání více měření, propojení s dalšími moduly
(to až v dubnu v Dashboardu).
