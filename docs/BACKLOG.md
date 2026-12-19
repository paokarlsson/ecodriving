# Backlogg

Önskemål som ska göras. Stryk eller flytta en punkt när den är klar.

Listan har ägarens önskemål (B-01–B-05) och punkterna från granskningen av gränssnittet (UI-01–UI-46). Önskemål 6 ingår i UI-01. Bevis för UI-punkterna (skärmbilder och fil:rad) och rättelserna från kontrollen finns i [backlogg/README.md](backlogg/README.md).

## Sortering

Listan är sorterad först efter **nytta** (hög, medel, låg) och sedan efter **insats** (S under en dag, M några dagar, L en vecka eller mer). Inom samma grupp går säkerhet i bilen och buggar först. Nytta och insats för B-punkterna är satta av Claude och kan ändras.

## Tokenförbrukning

**Tokens** är en grov uppskattning av vad det kostar att göra punkten klar med **Opus 5.5 och Ultracode**. Det betyder att varje punkt körs som en workflow med flera agenter:

1. **Förstå** (bara M och L): 1–3 agenter läser de delar av koden som berörs.
2. **Ändra**: en agent gör ändringen, kör `npm test` och tar skärmbilder.
3. **Granska**: 2–3 agenter med olika fokus (fel i koden, hur det ser ut i ljust, mörkt och liggande läge, tester) försöker hitta fel.
4. **Rätta**: det som granskarna hittar rättas, och en sista kontroll görs.

Siffran är tokens som Claude Code räknar dem i workflow-rapporten (`subagent_tokens`), alltså utan kontext som läses om från cache, plus huvudsessionen. Den är kalibrerad mot granskningen som gav den här backloggen: 10 agenter, 443 verktygsanrop och ca 1,5 M tokens, alltså ca 150 000 tokens per agent.

- **S**: ca 0,15–0,4 M (3–4 agenter).
- **M**: ca 0,75–1,75 M (5–8 agenter).
- **L**: ca 2–3 M (8–10 agenter, ofta i flera omgångar).
- Med högre ansträngning (effort) än normalt blir det ungefär 1,5–2 gånger mer.
- Punkter som rör `js/app.js` blir billigare efter UI-33 (uppdelning per skärm), eftersom agenterna behöver läsa mindre kod.
- Punkter som görs tillsammans i samma workflow (till exempel UI-05 och B-01, eller UI-19 och UI-08) delar på förstå-steget och blir billigare än summan.

## Översikt

| # | Punkt | Område | Nytta | Insats | Tokens | Typ |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [UI-01](#ui-01) Håll ✕ (Avsluta) alltid synlig i körvyns topprad (önskemål 6) | Körvyn | hög | S | 0,4 M | bugg |
| 2 | [UI-02](#ui-02) Visa när GPS:en tystnar i stället för att frysa instruktionen | Körvyn | hög | S | 0,3 M | bugg |
| 3 | [UI-04](#ui-04) Lås pennläget och svepet under färd och rensa toppraden | Körvyn | hög | S | 0,35 M | förbättring |
| 4 | [UI-07](#ui-07) Ta bort taket på ringens storlek och gör helskärm meningsfull | Körvyn | hög | S | 0,3 M | förbättring |
| 5 | [UI-08](#ui-08) Höj kontrasten för lägesfärger, linjer och ringspår | Genomgående | hög | S | 0,4 M | förbättring |
| 6 | [UI-09](#ui-09) Läsbar text i körvyn: Jost, golv på 16 px och bort med 'SEDAN' | Körvyn | hög | S | 0,4 M | förbättring |
| 7 | [UI-10](#ui-10) Radera allt: behåll raderingsnycklarna och radera även rådatan | Inställningar | hög | S | 0,2 M | bugg |
| 8 | [UI-11](#ui-11) Visa delningskortet även när körningen når målet | Sammanfattning | hög | S | 0,15 M | bugg |
| 9 | [UI-13](#ui-13) Kasta inte ändringarna på Körvyn utan varning | Körvyn-anpassning | hög | S | 0,25 M | bugg |
| 10 | [UI-14](#ui-14) Låt inte sökningen misslyckas tyst och visa när nätet saknas | Hem och sök | hög | S | 0,3 M | bugg |
| 11 | [UI-27](#ui-27) Ge den tomma hemskärmen en väg vidare: prova en simulerad körning | Hem och sök | hög | S | 0,25 M | förbättring |
| 12 | [UI-03](#ui-03) Koppla skärmarna till webbläsarens historik så att bakåtgesten fungerar | Genomgående | hög | M | 1 M | bugg |
| 13 | [UI-05](#ui-05) Gör kommandot störst vid släppet och låt siffran bara betyda en sak | Körvyn | hög | M | 1,25 M | omtag |
| 14 | [B-01](#b-01) Tid i stället för sträcka till släppet | Körvyn | hög | M | 0,75 M | förbättring |
| 15 | [UI-06](#ui-06) Ge 'broms kan behövas' ett eget element och ett skäl | Körvyn | hög | M | 0,75 M | förbättring |
| 16 | [UI-16](#ui-16) Lägg ett skärmbildsskript och fasta UI-tillstånd i repot | Kod | hög | M | 1 M | teknisk skuld |
| 17 | [UI-17](#ui-17) Kör UI-röktester och visuell jämförelse i CI | Kod | hög | M | 1 M | teknisk skuld |
| 18 | [UI-18](#ui-18) Låt körvyn reagera på vad föraren gör: 'Släpp nu' tills släppt och kvitto på varje signal | Körvyn | hög | M | 1,25 M | förbättring |
| 19 | [UI-19](#ui-19) Inför ett eget färgsystem för körlägena, skilt från accenten och lika i alla visningar | Körvyn | hög | M | 1,5 M | omtag |
| 20 | [UI-20](#ui-20) Skilj på 'inget framför' och 'vet inte': okänd gräns, saknad vägdata och trafikljus | Körvyn | hög | M | 1,25 M | förbättring |
| 21 | [UI-21](#ui-21) Samla körvyns delar i ett register | Kod | hög | M | 1,25 M | teknisk skuld |
| 22 | [UI-22](#ui-22) Bryt ut instruction() till en ren, testad modul | Kod | hög | M | 1 M | teknisk skuld |
| 23 | [UI-23](#ui-23) Färre instruktionsvisningar med ett gemensamt språk | Körvyn | hög | M | 1,5 M | omtag |
| 24 | [UI-25](#ui-25) Ruttöversikten: rita rutten direkt, visa laddningen i steg och stanna kvar vid fel | Ruttöversikt | hög | M | 1 M | förbättring |
| 25 | [UI-28](#ui-28) Gör sammanfattningen till återkoppling på körningen | Sammanfattning | hög | M | 1,25 M | omtag |
| 26 | [UI-29](#ui-29) Dela upp Inställningar i en kort huvudsida, undersidor och Avancerat | Inställningar | hög | M | 1,5 M | omtag |
| 27 | [UI-30](#ui-30) En redigerare för körvyn, i den riktiga förhandsvisningen och med bilder på visningarna | Körvyn-anpassning | hög | M | 1,75 M | omtag |
| 28 | [UI-24](#ui-24) Ge körvyn en egen layout för liggande telefon | Körvyn | hög | L | 2,5 M | omtag |
| 29 | [UI-33](#ui-33) Dela upp js/app.js per skärm och ta bort sidoeffekter vid import | Kod | hög | L | 3 M | teknisk skuld |
| 30 | [UI-12](#ui-12) Rätta den tomma miniatyren för Fartmätare, Rullkurva och Släppljus | Körvyn-anpassning | medel | S | 0,2 M | bugg |
| 31 | [UI-26](#ui-26) Gör siffrorna och grafen i ruttöversikten begripliga | Ruttöversikt | medel | S | 0,3 M | förbättring |
| 32 | [UI-31](#ui-31) Låt förhandsvisningen visa Värden som de blir utan OBD-dosa | Körvyn-anpassning | medel | S | 0,2 M | bugg |
| 33 | [UI-32](#ui-32) Visa inte OBD-kortet som ett fel när Bluetooth saknas | Inställningar | medel | S | 0,25 M | förbättring |
| 34 | [UI-38](#ui-38) Tryckytor på minst 44 px i körvyn och i reglagen | Genomgående | medel | S | 0,3 M | förbättring |
| 35 | [B-05](#b-05) Vad sparas om man kör 10 km/h långsammare (eller snabbare)? | Statistik | medel | S | 0,4 M | ny funktion |
| 36 | [UI-15](#ui-15) Flytta toasten från knapparna och ge fel en åtgärd | Genomgående | medel | M | 0,75 M | omtag |
| 37 | [UI-34](#ui-34) Gemensamma UI-komponenter för listrader, tomlägen och val | Kod | medel | M | 1,25 M | teknisk skuld |
| 38 | [UI-35](#ui-35) Samla färger, textstorlekar och mått i tokens, även i canvas | Kod | medel | M | 1 M | teknisk skuld |
| 39 | [UI-36](#ui-36) Lägg till 'Mina körningar' och gör loggexporten till en enkel lista | Hem och sök | medel | M | 1,25 M | ny funktion |
| 40 | [B-02](#b-02) OBD-dosan ansluter av sig själv | OBD | medel | M | 1 M | förbättring |
| 41 | [UI-39](#ui-39) Gör ljudet pålitligt och låt släpp-signalen gå före andra meddelanden | Genomgående | medel | M | 0,75 M | förbättring |
| 42 | [B-03](#b-03) Visa alla repliker som läses upp | Körvyn | medel | M | 0,75 M | ny funktion |
| 43 | [UI-41](#ui-41) Ruttöversikten i två kolumner i liggande läge | Ruttöversikt | medel | M | 0,75 M | förbättring |
| 44 | [UI-44](#ui-44) Favoriter och senaste: korta namn, avstånd och ångra | Hem och sök | medel | M | 0,75 M | förbättring |
| 45 | [B-04](#b-04) Graf: hastighet mot momentan bränsleförbrukning | Statistik | medel | M | 1,25 M | ny funktion |
| 46 | [UI-37](#ui-37) Ge ruttöversikten en riktig karta med begripliga markörer | Ruttöversikt | medel | L | 2,5 M | omtag |
| 47 | [UI-43](#ui-43) Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext | Genomgående | medel | L | 2 M | teknisk skuld |
| 48 | [UI-40](#ui-40) Rätta inaktuella texter om rullprov och visa inlärningen | Inställningar | låg | S | 0,2 M | bugg |
| 49 | [UI-42](#ui-42) Skärmläsare och rörelse: aria-live vid lägesbyte och reduced-motion i släppljuset | Körvyn | låg | S | 0,25 M | förbättring |
| 50 | [UI-45](#ui-45) Återuppta bara en pågående körning, inte en gammal ruttöversikt | Genomgående | låg | S | 0,2 M | bugg |
| 51 | [UI-46](#ui-46) Visa alternativa rutter jämförda på hur mycket man kan rulla | Ruttöversikt | låg | L | 3 M | ny funktion |

**Summa:** ca 47,1 M tokens för hela listan med Ultracode: 27,8 M för hög nytta, 15,7 M för medel och 3,6 M för låg.

## Nytta hög, insats S

<a id="ui-01"></a>
### 1. UI-01 Håll ✕ (Avsluta) alltid synlig i körvyns topprad (önskemål 6)

*Körvyn · nytta hög · insats S · ca 0,4 M tokens · bugg*

**Problem.** Toppraden har sju fasta element (fart, gränsskylt, kurvskylt, OBD-chip och fyra runda knappar på 44 px) och varken bryts eller krymper. När kurvskylten, lastbilsbrickan eller en tresiffrig fart visas hamnar ✕ helt eller delvis utanför skärmen. Samtidigt säger raden under 'håll in ✕ för att avsluta'. Knapparna hoppar också 52–60 px i sidled varje gång skylten kommer och går. Vid 360 px bredd eller 150 % text försvinner ✕ även utan skylt.

**Förslag.** Gör toppraden till ett rutnät: [fart + skyltar] i en kolumn med min-width:0 som får krympa eller bryta till en andra rad, och knapparna i en fast högerkolumn med ✕ längst till höger som aldrig flyttas. Byt scale(1.3) vid håll-in mot en framstegsring som syns utanför tummen. Lägg till ett Playwright-test vid 360 och 390 px med kurvskylt, lastbilsbricka, OBD-chip och fart 105 som kontrollerar att #d-stop ligger inom skärmen. Håll-in-valet ligger kvar.

**Önskemål 6, Knapparna längst upp ska få plats.** Knapparna i överkanten (körvyns rad med fart, skyltar, OBD-knappen och helskärm, och verktygsraden på andra skärmar) trängs eller hamnar utanför på smala skärmar. De ska alltid få plats, till exempel genom mindre knappar, radbrytning eller en meny för de som inte ryms.

Bevis: [backlogg/README.md](backlogg/README.md#ui-01)

<a id="ui-02"></a>
### 2. UI-02 Visa när GPS:en tystnar i stället för att frysa instruktionen

*Körvyn · nytta hög · insats S · ca 0,3 M tokens · bugg*

**Problem.** Körvyn ritas bara om när en ny position kommer. I en tunnel, när behörigheten dras in eller när telefonen stryps står den senaste instruktionen kvar, till exempel 'Släpp om 200 m', utan tecken på att den är gammal. Timeouten sväljs avsiktligt, och pausen för svag GPS gäller bara positioner som kommer men är osäkra.

**Förslag.** Lägg till en vakt som körs varje sekund och utgår från drive.obsWall. Efter 3 s utan position tonas instruktionen ner med texten 'Ingen GPS – senaste värde'. Efter 8 s byter vyn till Pausad ('Ingen GPS') med pausljudet. När positionen kommer tillbaka spelas återupptagningsljudet. Logga gpsLost.

Bevis: [backlogg/README.md](backlogg/README.md#ui-02)

<a id="ui-04"></a>
### 3. UI-04 Lås pennläget och svepet under färd och rensa toppraden

*Körvyn · nytta hög · insats S · ca 0,35 M tokens · förbättring*

**Problem.** Pennan fungerar i full fart och ger 30 px knappar (⇄, ×), en Lägg till-lista och en vy som skrollar. Det strider mot välkomstskärmens 'rör inte telefonen under körning'. Hela instruktionsytan är också en svepyta, där 50 px räcker för att byta visning, och bytet sparas direkt i fordonets profil. Den som rättar telefonen i hållaren byter alltså visning för gott. Under färd visas fyra lika stora knappar, varav två (helskärm, penna) är inställningar. Simuleringsraden i accentrött ser ut som en varning.

**Förslag.** Över cirka 5 km/h: dölj penna och helskärm och visa bara ljud och ✕, med pennan åtkomlig vid stillastående och i förhandsvisningen. Visa annars toasten 'Stanna för att ändra körvyn'. Lås svepet över cirka 10 km/h, eller spara ett byte först när visningen använts i 30 s. Ersätt simuleringsraden med en neutral bricka 'SIM 10×'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-04)

<a id="ui-07"></a>
### 4. UI-07 Ta bort taket på ringens storlek och gör helskärm meningsfull

*Körvyn · nytta hög · insats S · ca 0,3 M tokens · förbättring*

**Problem.** Ringen får aldrig bli större än 300 px, även när instruktionen har cirka 560 px höjd. I stående läge blir cirka 150 px tomma, och i helskärm cirka 250 px. Helskärmsknappen döljer modulerna men gör inte instruktionen större.

**Förslag.** Sätt diametern till min(bredd, höjd − 8) utan tak och skala texten med den. I helskärm: dölj prickarna, låt ringen ta hela bredden och flytta farten in under ringen.

Bevis: [backlogg/README.md](backlogg/README.md#ui-07)

<a id="ui-08"></a>
### 5. UI-08 Höj kontrasten för lägesfärger, linjer och ringspår

*Genomgående · nytta hög · insats S · ca 0,4 M tokens · förbättring*

**Problem.** Senap (Släpp om) har 2,02:1 mot sandbakgrunden och 1,69:1 mot ringspåret i ljust tema. Lera har 2,95:1 och teak 2,27:1 mot kortet i mörkt tema. --line, som används för kanterna på knappar, piller och sökfält, inaktiva prickar och släckta lampor, ligger på 1,6:1 i ljust och 2,0:1 i mörkt tema. WCAG 1.4.11 kräver 3:1, och i solljus försvinner skillnaden helt. Ringens linje är 11 px.

**Förslag.** Behåll Stil A-paletten som ytfärger och lägg till 'djupa' tokens för text och linjer: --approach-ink #8A6410 i ljust tema, --release-ink #E0703F och --paused-ink #BC875B i mörkt. Lägg till --control-line (#8C7A5E ljust, #8A765C mörkt) för knappar, piller, fält, prickar och släckta lampor, och behåll --line för avdelare. Gör ringen 18–22 px tjock. Sätt ::placeholder till --muted. Lägg till ett litet skript som kontrollerar alla färgpar.

Bevis: [backlogg/README.md](backlogg/README.md#ui-08)

<a id="ui-09"></a>
### 6. UI-09 Läsbar text i körvyn: Jost, golv på 16 px och bort med 'SEDAN'

*Körvyn · nytta hög · insats S · ca 0,4 M tokens · förbättring*

**Problem.** Hjälptexterna i körvyn (ring-note, nästa mål, ruttraden, OBD-raden) ärver Newsreader i serif på 14–17 px, fast README säger att etiketter och siffror ska vara i Jost. Kurvskyltens 'om 110 m' är 9 px och canvasetiketterna 11–13 px. Etiketten 'SEDAN' i spärrade versaler läses som karosstypen, särskilt direkt efter fordonsvalet.

**Förslag.** Sätt font-family: var(--display) på .screen.drive, och inför ett golv på 16 px för allt som syns under körning (20 px för det som ska läsas i farten). Ta bort avståndsraden i kurvskylten, eftersom instruktionen redan visar avståndet. Byt 'SEDAN' mot en pil: '→ Kurva 24 km/h · 1,8 km'. Visa kortet bara när två mål ligger inom cirka 1 km. Canvastext minst 14 px, skalad efter rotens teckenstorlek. Newsreader ligger kvar utanför körvyn.

Bevis: [backlogg/README.md](backlogg/README.md#ui-09)

<a id="ui-10"></a>
### 7. UI-10 Radera allt: behåll raderingsnycklarna och radera även rådatan

*Inställningar · nytta hög · insats S · ca 0,2 M tokens · bugg*

**Problem.** Radera allt tar bort alla localStorage-nycklar som börjar med 'bromsfri.', även bromsfri.shared med de hemliga nycklar som krävs för 'Ta bort allt jag har delat'. Efteråt kan användaren alltså inte längre ta bort sina loggar på servern. GPS-spår och sensordata i IndexedDB (bromsfri-raw) raderas inte alls. Frågan nämner 'nyckel och kalibrering', som inte längre finns.

**Förslag.** Om något har delats: erbjud först 'Ta bort det jag delat från servern', annars en tydlig varning om att det inte går i efterhand. Kör indexedDB.deleteDatabase('bromsfri-raw') och töm kartcachen. Skriv om frågan så att den räknar upp det som faktiskt raderas: körningar och rådata, inlärd rullning, favoriter och inställningar.

Bevis: [backlogg/README.md](backlogg/README.md#ui-10)

<a id="ui-11"></a>
### 8. UI-11 Visa delningskortet även när körningen når målet

*Sammanfattning · nytta hög · insats S · ca 0,15 M tokens · bugg*

**Problem.** När rutten körs hela vägen anropas showSummary(ev.stats, true) utan logId, så kortet 'Vill du skicka körningen?' döljs. Det visas bara när föraren avslutar själv med ✕. De körningar som är mest värda att dela kommer alltså aldrig fram.

**Förslag.** Spara drive.log?.id före stopDrive() och skicka det som tredje argument. Hellre: låt arrived och endDrive gå genom samma avslutningsfunktion, så att de inte kan glida isär igen.

Bevis: [backlogg/README.md](backlogg/README.md#ui-11)

<a id="ui-13"></a>
### 9. UI-13 Kasta inte ändringarna på Körvyn utan varning

*Körvyn-anpassning · nytta hög · insats S · ca 0,25 M tokens · bugg*

**Problem.** Ändringar under Inställningar → Körvyn sparas bara med 'Spara körvyn'. Tillbaka kastar dem utan varning (kontrollerat med Playwright: byte till Block, Tillbaka, vyn var fortfarande Ring). Pennläget sparar däremot varje ändring direkt. Samma sak sparas alltså på två sätt.

**Förslag.** Spara varje val direkt, precis som pennläget. Ta bort 'Spara körvyn', och gör Återställ till 'Återställ till standard' med en toast som erbjuder Ångra.

Bevis: [backlogg/README.md](backlogg/README.md#ui-13)

<a id="ui-14"></a>
### 10. UI-14 Låt inte sökningen misslyckas tyst och visa när nätet saknas

*Hem och sök · nytta hög · insats S · ca 0,3 M tokens · bugg*

**Problem.** Om sökningen misslyckas medan man skriver töms listan utan någon text. Toasten visas bara för en vanlig sökning, och då i 4 s. Appen visar ingenstans att telefonen saknar täckning. Sökfältet har dessutom webbläsarens blå ✕ utanför paletten, och en träff vid den egna positionen visar '0 m'.

**Förslag.** Visa felet som en rad i träfflistan: 'Ingen kontakt med söktjänsten' med knappen 'Försök igen'. Lyssna på online/offline och visa då en rad under sökfältet. Ersätt webbläsarens ✕ med en egen rensa-knapp på 44 px i --muted. Visa inget avstånd under 50 m.

Bevis: [backlogg/README.md](backlogg/README.md#ui-14)

<a id="ui-27"></a>
### 11. UI-27 Ge den tomma hemskärmen en väg vidare: prova en simulerad körning

*Hem och sök · nytta hög · insats S · ca 0,25 M tokens · förbättring*

**Problem.** Efter välkomst och fordonsval möts den nya användaren av en rubrik, ett sökfält och en tom yta, med en toast över 'Kör utan rutt'. Det bästa sättet att förstå appen utan att köra, Simulera körning, ligger längst ner under Inställningar → Övrigt bredvid Radera allt. 'Kör utan rutt' förklaras inte.

**Förslag.** När både favoriter och senaste är tomma visas ett kort: 'Prova en simulerad körning (2 min)', som startar den kortaste testvägen i 4× och slutar med sammanfattningen, och 'Mål du sparar som favorit hamnar här'. Ge 'Kör utan rutt' undertexten 'Appen följer vägen du kör och varnar för kurvor och gränser.' Dölj kortet efter första riktiga körningen.

Bevis: [backlogg/README.md](backlogg/README.md#ui-27)

## Nytta hög, insats M

<a id="ui-03"></a>
### 12. UI-03 Koppla skärmarna till webbläsarens historik så att bakåtgesten fungerar

*Genomgående · nytta hög · insats M · ca 1 M tokens · bugg*

**Problem.** show()/back() har en egen stack i minnet utan pushState och popstate. Androids bakåtgest och bakåtknappen i en installerad PWA lämnar därför hela appen från vilken skärm som helst, också mitt i en körning. Det kringgår det medvetna valet att ✕ ska hållas in för att avsluta. Problemet växer när Inställningar får undersidor (UI-29).

**Förslag.** Lägg till en liten js/router.js med pushState i show() och popstate som anropar back(). I körvyn och förhandsvisningen fångas popstate: pusha tillbaka och visa 'Håll in ✕ för att avsluta'. Använd replaceState efter sammanfattningen och finishOnboarding, så att man inte kan backa in i en avslutad körning eller i fordonsvalet. Ge alla skärmar enter/leave, också overview, drive, summary och sim.

Bevis: [backlogg/README.md](backlogg/README.md#ui-03)

<a id="ui-05"></a>
### 13. UI-05 Gör kommandot störst vid släppet och låt siffran bara betyda en sak

*Körvyn · nytta hög · insats M · ca 1,25 M tokens · omtag*

**Problem.** I ringen är kommandot cirka 27 px och avståndet cirka 60 px. Vid 'Släpp nu' är alltså en sträcka det största på skärmen, och den byter betydelse: i 'Släpp om' gäller den avståndet till släpp-punkten, i 'Släpp nu' och 'Rullar' avståndet till målet. 'Släpp nu 110 m' läses lätt som 'släpp om 110 m'. Målfarten, det föraren ska rulla ner till, står bara i grå text på cirka 16 px, och tre ställen visar tre olika kurvfarter (24, 25, 63). Ringen fylls dessutom två gånger per mål: först i senap fram till släppet, sedan börjar en lerröd båge om från noll.

**Förslag.** Låt läget styra hierarkin. Släpp om: stor siffra med 'till släpp' direkt under, och en båge som krymper mot noll. Släpp nu: bara 'SLÄPP' i siffrans storlek på en helt fylld yta, utan avstånd. Rullar: målfarten stort ('→ 22 km/h') och 'kurvan om 110 m' som undertext. Ringen blir en avvikelsemätare (för fort/rätt), ingen ny förloppsbåge. Skriv alltid vad ett avstånd gäller. Dölj kurvskylten i toppraden när instruktionen gäller samma kurva. Rösten säger farten: 'Släpp gasen, kurva 25'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-05)

<a id="b-01"></a>
### 14. B-01 Tid i stället för sträcka till släppet

*Körvyn · nytta hög · insats M · ca 0,75 M tokens · förbättring*

Körvyn visar i dag hur långt det är kvar till släppet, till exempel
"släpp om 250 m" (`js/app.js`, `distToRelease` i rubrik, tidslinje och
släppvyernas undertext). Visa i stället hur lång tid det är kvar, till exempel
"släpp om 8 s", räknat på nuvarande fart. Släppljuset räknar redan i sekunder
(`tRel` i `js/slappvy.js`), så alla vyer bör säga samma sak.

**Anmärkning.** Gör tillsammans med UI-05, som också ändrar vad siffran i instruktionen betyder. Tänk på vad som visas när bilen står still eller kör mycket sakta (tiden går mot oändligheten).

<a id="ui-06"></a>
### 15. UI-06 Ge 'broms kan behövas' ett eget element och ett skäl

*Körvyn · nytta hög · insats M · ca 0,75 M tokens · förbättring*

**Problem.** Det mest säkerhetskritiska beskedet står sist i ringens anteckningsrad, i serif, cirka 14 px och dämpad färg, och bryts över två rader. Samma flagga (brakeNeeded) kan betyda sen signal, nedförsbacke eller för hög fart. Den visas som '· nedförsbacke' i Släpp om och som '· broms kan behövas' i Rullar, och rösten säger en tredje variant. Föraren kan inte förstå varför.

**Förslag.** Låt motorn ge ett skäl ('sen' | 'backe' | 'forFort') i stället för en boolean. Visa det som en fylld bricka under siffran i alla visningar: bromssymbol plus 'Sent – broms kan behövas', 'Nedförsbacke – broms kan behövas' eller '6 km/h för fort för rullning', i Jost 600 och minst 20 px i --danger. Använd samma text i rösten. Ta bort texten ur ring-note.

Bevis: [backlogg/README.md](backlogg/README.md#ui-06)

<a id="ui-16"></a>
### 16. UI-16 Lägg ett skärmbildsskript och fasta UI-tillstånd i repot

*Kod · nytta hög · insats M · ca 1 M tokens · teknisk skuld*

**Problem.** Skärmbilderna i docs/screenshots är inaktuella. De visar till exempel ett expertläge som inte längre finns och saknar sex av sju visningar. Det finns inget skript för att ta nya. Ett visst läge (Rullar, Släpp nu, Pausad i en viss visning) går inte att nå utan att vänta i realtid, och sökning och översikt beror på nätet. Utan det här kan ingen omdesign jämföras före och efter.

**Förslag.** Lägg till tools/shots.mjs (npm run shots) som tar alla skärmar i 390×844 och 844×390, ljust och mörkt tema. Lägg till en testkrok, ?demo=drive&mode=coasting&instr=block&theme=dark, som återanvänder previewDrive, och window.__bromsfri.simStep(n). Mocka nätet med page.route och fixturer. Ta också bilder vid 150 % text.

Bevis: [backlogg/README.md](backlogg/README.md#ui-16)

<a id="ui-17"></a>
### 17. UI-17 Kör UI-röktester och visuell jämförelse i CI

*Kod · nytta hög · insats M · ca 1 M tokens · teknisk skuld*

**Problem.** Alla 26 testfiler testar logik. Inget test laddar index.html eller app.js, och pages.yml kör bara npm test. Fel som att ✕ hamnar utanför skärmen, den tomma miniatyren och att bakåt lämnar appen upptäcks därför först av föraren.

**Förslag.** Lägg till test/ui/*.spec.mjs med Playwright i ett eget CI-jobb. Röktester: första start → Hem; svep genom alla visningar utan pageerror; ✕ inom skärmen med kurvskylt vid 360 px; håll in ✕ → sammanfattning; bakåt under körning lämnar inte körvyn. Lägg till toHaveScreenshot för fem nyckellägen i stående och liggande, ljust och mörkt tema, med tillstånden från UI-16.

Bevis: [backlogg/README.md](backlogg/README.md#ui-17)

<a id="ui-18"></a>
### 18. UI-18 Låt körvyn reagera på vad föraren gör: 'Släpp nu' tills släppt och kvitto på varje signal

*Körvyn · nytta hög · insats M · ca 1,25 M tokens · förbättring*

**Problem.** 'Släpp nu' visas exakt 2,5 s och blir sedan 'Rullar', oavsett om gasen släppts. En förare som tittar var tredje sekund missar alltså det viktigaste läget, och har hen inte släppt påstår skärmen ändå att bilen rullar. Motorn avgör om signalen följdes (via GPS-retardation), men kvittot '✓ Gas släppt' visas bara när OBD-dosans pedal avgjorde. De flesta, och alla på iPhone, får aldrig veta.

**Förslag.** Håll kvar 'Släpp nu' tills släppet upptäckts (pedal eller GPS-fartens minskning), högst cirka 8 s. Har ingen reaktion kommit efter 3 s: upprepa ljudet en gång och visa 'Sent – släpp nu'. Visa '✓ Rullar' också vid GPS-följning, och 'Gasen släpptes inte' i dämpad ton när fönstret gått ut, utan ljud. Spara reaktionerna för sammanfattningen (UI-28).

Bevis: [backlogg/README.md](backlogg/README.md#ui-18)

<a id="ui-19"></a>
### 19. UI-19 Inför ett eget färgsystem för körlägena, skilt från accenten och lika i alla visningar

*Körvyn · nytta hög · insats M · ca 1,5 M tokens · omtag*

**Problem.** Lera betyder nästan allt: för hög fart (fartsiffran), Släpp nu, Rullar, gränsskyltens kant och aktiv prick. Släpp mot rulla har bara 1,30:1. I ljust tema är --danger samma färg som --accent (primärknapparna). I mörkt tema är --accent samma senap som 'snart', så 'Släpp nu' blir senapsgul. Släpp om har senapsgul ring men lerröd rubrik. Varje visning har dessutom eget färgspråk: blocket fylls med accent, tidslinje- och kartkorten är neutrala, och släppvyerna har en egen tabell där 'rulla' är teak. För hög fart signaleras bara med färg.

**Förslag.** Definiera --state-fri, --state-snart, --state-slapp, --state-rulla och --state-over per tema. Krav: ingen av dem är --accent, och varje par skiljer sig i både kulör och ljushet (minst 1,8:1). Låt rulla bli en lugn ton (oliv eller grafit), eftersom rullning är det goda läget, och lera bara gälla 'släpp' eller 'för fort'. En gemensam modeToColor() och data-mode används av alla visningar. Komplettera för hög fart med form ('+9' eller en ram runt farten). Paletten i Stil A kan stå kvar, men rollerna görs om.

Bevis: [backlogg/README.md](backlogg/README.md#ui-19)

<a id="ui-20"></a>
### 20. UI-20 Skilj på 'inget framför' och 'vet inte': okänd gräns, saknad vägdata och trafikljus

*Körvyn · nytta hög · insats M · ca 1,25 M tokens · förbättring*

**Problem.** När gränsen är okänd döljs skylten helt. Medan vägdata hämtas, eller om hämtningen misslyckats, säger ringen 'Fri väg' fast stopplikt och gränser inte är kända. Trafikljus hämtas men visas aldrig, så vid ett rödljus säger appen 'Fri väg', och att de räknas som gröna står bara på välkomstskärmen. Föraren kan inte skilja 'appen vet att vägen är fri' från 'appen vet inte'.

**Förslag.** Visa en grå gränsskylt med '?' när gränsen är okänd. Saknas vägdata framför: 'Fri väg · bara kurvor kända här' och en liten laddningsprick medan hämtningen pågår, sedan en kort bricka 'Vägdata klar'. Visa trafikljus som neutrala markörer utan signal: 'Trafikljus om 300 m – räknas som grönt'. I översikten visas 'N trafikljus (räknas som gröna)'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-20)

<a id="ui-21"></a>
### 21. UI-21 Samla körvyns delar i ett register

*Kod · nytta hög · insats M · ca 1,25 M tokens · teknisk skuld*

**Problem.** En visning eller modul finns på minst sju ställen: VIEW_OPTIONS och VIEW_LABELS, markup, applyDriveView, if-kedjan i renderDrive, EDIT_TARGETS och PART_NAMES, sizeInstr, renderThumb och CSS. Släppvyerna glömdes redan i miniatyren (UI-12). README beskriver körvyn som byggd av delar, men i koden finns ingen sådan enhet, så varje omtag av körvyn (UI-19, UI-23, UI-24) blir långsamt och lätt att göra fel i.

**Förslag.** Skapa js/drive/parts.js med en post per del, till exempel {key:'instr', value:'block', el, label, editName, render(view, ins), size(box), thumb}. applyDriveView, renderDrive, sizeInstr, renderEditUi och renderThumb loopar över registret. Lägg till ett test som kräver render, thumb och label för varje värde i VIEW_OPTIONS.

Bevis: [backlogg/README.md](backlogg/README.md#ui-21)

<a id="ui-22"></a>
### 22. UI-22 Bryt ut instruction() till en ren, testad modul

*Kod · nytta hög · insats M · ca 1 M tokens · teknisk skuld*

**Problem.** Det föraren läser ('Släpp om', 'Släpp nu', 'Rullar', avstånd) räknas fram i instruction() och renderDrive(), som läser direkt från de globala objekten drive (cirka 58 fält som blandar sensorer, logg och UI-flaggor) och plan. Förhandsvisningen skriver över den globala planen. Texterna i UI-05, UI-06 och UI-18 går därför inte att ändra säkert eller testa.

**Förslag.** Flytta logiken till js/drive/instruction.js med signaturen instruction(view, {approachDist, now, flashUntil, coastStart, free}), och skriv enhetstester för alla lägen. Dela drive i driveSession och driveUi. Förhandsvisningen får en egen plan som argument. Gör detta före eller tillsammans med UI-05.

Bevis: [backlogg/README.md](backlogg/README.md#ui-22)

<a id="ui-23"></a>
### 23. UI-23 Färre instruktionsvisningar med ett gemensamt språk

*Körvyn · nytta hög · insats M · ca 1,5 M tokens · omtag*

**Problem.** Samma ögonblick beskrivs olika beroende på visning. Ring, Block, Tidslinje och Karta säger 'Släpp om 410 m', medan Fartmätare, Rullkurva och Släppljus säger 'Gasa' (appen ska inte uppmana till gas) med avståndet i grå text på 15–16 px. Vid släppet står 'Släpp nu' i ringen men 'Släpp gasen' i block, tidslinje och karta. Fartmätaren upprepar farten från toppraden. Rullkurvan är ett analysdiagram med 11 px-axlar och y-axel från 0. Kartan är tom på testvägen. Sju visningar med 6 px prickar är svårt att hålla isär. Att körvyn byggs av valbara delar är ett medvetet val, men antalet visningar i svepet bör omprövas.

**Förslag.** Låt alla visningar ta rubrik och avstånd från instruction() (UI-22) och ta bort 'Gasa'. Begränsa svepet till cirka tre visningar (Stor: ring och block sammanslagna, Släppljus, Karta), med samma stora avståndsrad överst i canvasvyerna. Flytta Fartmätare, Rullkurva och Tidslinje till Mätdata eller sammanfattningen, och behåll dem i Anpassa men utanför svepet.

Bevis: [backlogg/README.md](backlogg/README.md#ui-23)

<a id="ui-25"></a>
### 24. UI-25 Ruttöversikten: rita rutten direkt, visa laddningen i steg och stanna kvar vid fel

*Ruttöversikt · nytta hög · insats M · ca 1 M tokens · förbättring*

**Problem.** Medan vägdata hämtas är kartan en tom ruta och Starta är spärrad i upp till 15 s, fast geometrin redan har kommit från getRoute. Statusraden kapas. Misslyckas hämtningen kastas användaren tillbaka till Hem med en röd toast över 'Kör utan rutt', utan knapp för att försöka igen ('Tjänsten svarade med fel 502').

**Förslag.** Anropa drawOverview(route, []) direkt efter getRoute och visa sträcka och tid. Visa en checklista i kartytan (Position ✓, Rutt ✓, Vägdata 1/2). Vid fel: ett felkort i kartytan med orsaken på vanlig svenska, 'Försök igen' och 'Kör utan rutt', och statuskoden till loggen. Förhämta rutten för favoriter när positionen är känd.

Bevis: [backlogg/README.md](backlogg/README.md#ui-25)

<a id="ui-28"></a>
### 25. UI-28 Gör sammanfattningen till återkoppling på körningen

*Sammanfattning · nytta hög · insats M · ca 1,25 M tokens · omtag*

**Problem.** Efter körningen visas sträcka, tid och 'X av Y släpp-signaler följda', sedan en tom yta. Sena släpp (stats.late), bromsvarningar (stats.brakeWarnings), reaktionstider (drive.reactions) och vad rullmodellen lärde sig (drive.coastUsed) räknas ut men visas aldrig. Föraren får inte veta vilken signal som missades, varför, eller om appen blivit bättre på bilen.

**Förslag.** Lägg till en minikarta med släpp-punkterna färgade efter följd, sen eller missad, och en lista med en rad per signal (mål, målfart, utfall, reaktionstid). Lägg till en rad om inlärningen ('Appen lärde sig av 2 rullningar …') och en jämförelse med förra körningen till samma mål. Knappar: 'Kör tillbaka' och 'Klar'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-28)

<a id="ui-29"></a>
### 26. UI-29 Dela upp Inställningar i en kort huvudsida, undersidor och Avancerat

*Inställningar · nytta hög · insats M · ca 1,5 M tokens · omtag*

**Problem.** Inställningar är en sida på cirka 2 700 px med tio sektioner. Vardagsval (fordon, tema, ljud) blandas med OBD-diagnostik, rullmodell, fysikparametrar, JSON-export och simulering. Dela appen ligger som tredje sektion. Signaler blandar Röst med sidokraft i g och målfarter för väjning och rondell, och Testa ljud ligger långt från Röst. Under Övrigt hamnar knapparna i sicksack (.card .btn + .btn), med tre knappstilar och Radera allt bredvid Simulera.

**Förslag.** Gör huvudsidan till en lista med rader och sammanfattningar som får plats på en skärm: Fordon ›, Körvyn ›, Ljud och röst › (med Testa direkt bredvid), Tema. Under Körning: Körstil › (reaktionsmarginal, kurvor mjukt/lagom/sportigt, väjning, rondell och Återställ standard) och OBD-dosa › med status. Under Dina data: Integritet och körningar ›. Under Om: säkerhetsinformation, Dela appen. Avancerat › innehåller bilens rullning, simulering, JSON och Radera allt sist i rött. Kräver UI-03.

Bevis: [backlogg/README.md](backlogg/README.md#ui-29)

<a id="ui-30"></a>
### 27. UI-30 En redigerare för körvyn, i den riktiga förhandsvisningen och med bilder på visningarna

*Körvyn-anpassning · nytta hög · insats M · ca 1,75 M tokens · omtag*

**Problem.** Formuläret under Inställningar → Körvyn har alla delar men kan inte välja vilka fält rutorna visar. Pennläget kan välja fält men bara byta delar stegvis med ⇄ (instruktionen går runt genom sju lägen). Visningarna väljs bland piller med bara namn ('Rullkurva', 'Släppljus'), som inte går att förstå utan att förhandsvisa. 'Av' står ibland först och ibland sist, och på/av visas som två piller i stället för en brytare. Pennlägets ⇄ och × är 30 px och sitter tätt intill grannens ram, så × kan ta bort fel del utan ångra.

**Förslag.** Låt Inställningar → Körvyn öppna förhandsvisningen direkt i pennläget, med en panel nedtill där delarna är listrader (namn, nuvarande val, ›). Byt ⇄ på instruktionen mot en karusell med riktiga miniatyrer och en rad förklaring per visning. Ge verktygen 44 px träffyta i en rubrikrad inuti delens ram, och visa en Ångra-toast efter ×. Lägg 'Av' sist och använd brytare för på/av. Ta bort det separata pillerformuläret.

Bevis: [backlogg/README.md](backlogg/README.md#ui-30)

## Nytta hög, insats L

<a id="ui-24"></a>
### 28. UI-24 Ge körvyn en egen layout för liggande telefon

*Körvyn · nytta hög · insats L · ca 2,5 M tokens · omtag*

**Problem.** Det finns inga orienteringsregler, och .screen har max-width 560 px. På 844×390 hamnar körvyn i en mittspalt: ringen blir cirka 115 px och mindre än farten, och nästan halva bredden är tom. Släppljusets lampor klipps, fartmätarens text går omlott och rullkurvan trycks ihop till ett streck. Många bilhållare sitter liggande.

**Förslag.** @media (orientation: landscape) and (max-height: 500px) för #drive: ingen max-width och två kolumner. Instruktionen tar ena halvan i full höjd (ring cirka 330 px), och fart, skyltar, knappar och moduler ligger i den andra. instrSize får både bredd och höjd, och släppljuset görs om efter höjden. Snabbfix tills dess: gå automatiskt till helskärm i liggande läge.

Bevis: [backlogg/README.md](backlogg/README.md#ui-24)

<a id="ui-33"></a>
### 29. UI-33 Dela upp js/app.js per skärm och ta bort sidoeffekter vid import

*Kod · nytta hög · insats L · ca 3 M tokens · teknisk skuld*

**Problem.** js/app.js har 3 182 rader, cirka 210 toppnivåfunktioner och 72 addEventListener som körs vid import. Alla skärmar delar globala variabler. Filen kan inte importeras utan DOM, så ingen UI-logik är testbar, och varje UI-ändring kräver att man har hela filen i huvudet.

**Förslag.** Dela upp i steg utan att ändra beteendet: js/ui/nav.js, js/screens/{home,settings,logs,privacy,customize,overview,summary}.js och js/drive/{render,edit,preview}.js. Varje modul exporterar init(), som main.js anropar. Börja med logs, privacy och settings och ta körvyn sist. Bör vara klart innan den visuella omdesignen (UI-19, UI-29) börjar på allvar.

Bevis: [backlogg/README.md](backlogg/README.md#ui-33)

## Nytta medel, insats S

<a id="ui-12"></a>
### 30. UI-12 Rätta den tomma miniatyren för Fartmätare, Rullkurva och Släppljus

*Körvyn-anpassning · nytta medel · insats S · ca 0,2 M tokens · bugg*

**Problem.** renderThumb översätter bara ring, block, tidslinje och karta till CSS-klasser. För de tre nyare visningarna blir klassen 'undefined' och miniatyren tom, just där man väljer visning.

**Förslag.** Lägg till t-meter, t-zon och t-light i .prof-thumb och i uppslaget. Lägg till ett test som kräver en miniatyr för varje värde i VIEW_OPTIONS.instr. Den långsiktiga lösningen är UI-21.

Bevis: [backlogg/README.md](backlogg/README.md#ui-12)

<a id="ui-26"></a>
### 31. UI-26 Gör siffrorna och grafen i ruttöversikten begripliga

*Ruttöversikt · nytta medel · insats S · ca 0,3 M tokens · förbättring*

**Problem.** '9,5' och 'km' hamnar på olika rader, och 'fartmål' och '82 % med gräns' är internt språk. Förklaringen för sänkt gräns visar lägsta–högsta gräns på hela rutten ('30–80'), inte själva sänkningen. Grafen 'Fart utan broms' saknar enhet, och 'rött: broms kan behövas' syns inte, eftersom hela ytan under kurvan är lerfärgad. Rubriken bryts över två rader.

**Förslag.** Använd fyra statistikrutor med white-space:nowrap: siffran i Jost 22–24 px och enheten under. Visa sträcka, tid och 'N ställen att rulla'. Visa täckningen bara som varning under 60 %. Förklaringen visar faktiska sänkningar ('80→50'). Grafen får rubriken 'Så fort du kan köra och ändå bara rulla', 'km/h' på axeln, 'gräns' på den streckade linjen och delar där bromsen behövs i för fort-färgen med snedstreck. Rubriken visas på en rad med ellips.

Bevis: [backlogg/README.md](backlogg/README.md#ui-26)

<a id="ui-31"></a>
### 32. UI-31 Låt förhandsvisningen visa Värden som de blir utan OBD-dosa

*Körvyn-anpassning · nytta medel · insats S · ca 0,2 M tokens · bugg*

**Problem.** Förhandsvisningen visar alltid påhittade OBD-värden (gas 0 %, 1 150 rpm). Under riktig körning utan dosa, alltså alltid på iPhone, döljs Värden helt, eftersom alla standardfält kräver OBD. Användaren väljer något som aldrig syns i bilen.

**Förslag.** Skriv 'kräver OBD-dosa' vid Värden och vid OBD-fälten. Har ingen dosa anslutits: visa delen nedtonad med '–' och använd standardfält som fungerar utan dosa (snittfart, körtid, lutning).

Bevis: [backlogg/README.md](backlogg/README.md#ui-31)

<a id="ui-32"></a>
### 33. UI-32 Visa inte OBD-kortet som ett fel när Bluetooth saknas

*Inställningar · nytta medel · insats S · ca 0,25 M tokens · förbättring*

**Problem.** OBD-kortet är den största delen av Inställningar. Det har en röd ram och en aktiv knapp 'Anslut OBD-dosa' även i webbläsare utan Web Bluetooth, till exempel alla iPhone, där det först längst ner står att det inte fungerar. När dosan tappar anslutningen under körning syns det bara i en toast i 4 s.

**Förslag.** Utan Bluetooth: neutral ram och bara texten 'Kräver Chrome på Android', utan steg och knapp. Med Bluetooth: en rad med status på huvudsidan och en undersida för anslutningen, med levande värden och PID:er hopfällda under Diagnostik. När dosan tappas i körvyn visar OBD-chipet ett överstruket läge så länge det gäller.

Bevis: [backlogg/README.md](backlogg/README.md#ui-32)

<a id="ui-38"></a>
### 34. UI-38 Tryckytor på minst 44 px i körvyn och i reglagen

*Genomgående · nytta medel · insats S · ca 0,3 M tokens · förbättring*

**Problem.** Prickarna under instruktionen är en enda knapp på 134×22 px som bara stegar framåt. OBD-chipet är 32 px, Lägg till-pillren 40 px och reglagen i Inställningar 16 px höga.

**Förslag.** Prickarna: 44 px höjd, där vänster halva går till förra visningen och höger till nästa. Chip och piller: min-height 44 px. Reglagen: ett tumgrepp på 28 px med 44 px träffyta.

Bevis: [backlogg/README.md](backlogg/README.md#ui-38)

<a id="b-05"></a>
### 35. B-05 Vad sparas om man kör 10 km/h långsammare (eller snabbare)?

*Statistik · nytta medel · insats S · ca 0,4 M tokens · ny funktion*

Räkna ut hur mycket bränsle (och pengar) föraren sparar på att sänka farten
med 10 km/h vid högre hastigheter, till exempel från 110 till 100 km/h, och
hur mycket det kostar att höja den lika mycket. Bygger på samma kurva som
punkt 4 och kan visas bredvid grafen.

**Anmärkning.** Görs efter B-04, som ger kurvan.

## Nytta medel, insats M

<a id="ui-15"></a>
### 36. UI-15 Flytta toasten från knapparna och ge fel en åtgärd

*Genomgående · nytta medel · insats M · ca 0,75 M tokens · omtag*

**Problem.** Det finns en enda toast. Den sitter fast 18 px från nederkanten och täcker huvudknappen: 'Kör utan rutt' på Hem (direkt efter fordonsvalet, med texten 'Personbil är valt…' som bara upprepar pillret), Starta i översikten och delarna i körvyn. I liggande läge täcker den instruktionen. Ett nytt meddelande skriver över det förra, och felmeddelanden försvinner utan knapp för att försöka igen.

**Förslag.** Utanför körvyn: lägg toasten ovanför .actions eller under headern. I körvyn: visa meddelanden i statusraden under farten och visningens namn i prickarnas rad. Inför en kö och toast(msg, {action:{label, fn}}). Fel ligger kvar tills de trycks bort. Ta bort fordonstoasten efter onboardingen.

Bevis: [backlogg/README.md](backlogg/README.md#ui-15)

<a id="ui-34"></a>
### 37. UI-34 Gemensamma UI-komponenter för listrader, tomlägen och val

*Kod · nytta medel · insats M · ca 1,25 M tokens · teknisk skuld*

**Problem.** Listrader byggs för hand med createElement, innerHTML och esc på minst fem ställen. Tomlägen är fria HTML-strängar, och CSS har sex varianter av rader och val. Varje tryck på ett piller i Anpassa bygger om hela formuläret, och då tappas fokus. Radera-knappen i loggarna står kvar på 'Tryck igen för att radera'. Varje visuell ändring måste därför göras på många ställen.

**Förslag.** Skapa js/ui/components.js med listRow, emptyState, choiceGroup (som bara byter aria-checked) och confirmButton (som återställs efter 3 s). Samla CSS i .list-row och .choice, med samma valda tillstånd överallt (i dag har fordon bock, tema accentfyllt segment och körvyn bläckfyllda piller).

Bevis: [backlogg/README.md](backlogg/README.md#ui-34)

<a id="ui-35"></a>
### 38. UI-35 Samla färger, textstorlekar och mått i tokens, även i canvas

*Kod · nytta medel · insats M · ca 1 M tokens · teknisk skuld*

**Problem.** CSS:en har 61 hex-värden, varav flera utanför :root, 23 textstorlekar, sju radier och 516 px-värden mot 11 rem. mapview.js har 28 hårdkodade färger från ljust tema (KIND_COLOR syns fel i mörk ruttöversikt), och speedgraph.js har en gammal blå reservpalett. --radius, --warn-bg och --zone-yellow används aldrig. Följden blir att mörkt tema och omdesignen i UI-08 och UI-19 missar ställen.

**Förslag.** Inför en typskala (--fs-*), en avståndsskala och tre radier, med rem för text. Lägg alla canvasfärger i en gemensam theme() som läser tokens, och ge kartans måltyper tokens per tema. Ta bort de oanvända variablerna, och lägg till en stylelint-regel mot hex utanför :root.

Bevis: [backlogg/README.md](backlogg/README.md#ui-35)

<a id="ui-36"></a>
### 39. UI-36 Lägg till 'Mina körningar' och gör loggexporten till en enkel lista

*Hem och sök · nytta medel · insats M · ca 1,25 M tokens · ny funktion*

**Problem.** Körningarna sparas, men de syns bara under Inställningar → Data → Exportera data, i en utvecklarlista med 'mätpunkter', 'rådata: 52000 sensorvärden' och sex knappar per rad. Primärknappen är 'Kopiera för analys', och Radera ligger bredvid. En vanlig förare har ingen historik. Integritetssidan visar ett ensamt '–' som ID och delningsknappar innan något har delats.

**Förslag.** Lägg till 'Mina körningar' på hemskärmen med datum, mål, sträcka och andel följda signaler. Ett tryck öppnar sammanfattningen (UI-28), med 'Skicka till utvecklaren', Radera längst ner och en hopfälld del 'För utvecklare' med JSON. Formatera talen med sv-SE. Utan delning visar Integritet 'Du har inte skickat något' och döljer ID-knapparna.

Bevis: [backlogg/README.md](backlogg/README.md#ui-36)

<a id="b-02"></a>
### 40. B-02 OBD-dosan ansluter av sig själv

*OBD · nytta medel · insats M · ca 1 M tokens · förbättring*

Appen ska själv koppla in OBD-dosan när den behövs, till exempel när en
körning startar eller dosan får ström vid tändningen, utan att föraren trycker
på OBD-knappen. Dosan som användes senast ska kommas ihåg och anslutas
automatiskt. I dag ansluter `js/obd.js` först när föraren valt dosan, och
försöker sedan igen (`retryTimer`) bara så länge `wanted` är satt. Web
Bluetooth kräver normalt en knapptryckning första gången, men en redan
godkänd dosa kan nås via `navigator.bluetooth.getDevices()`.

**Anmärkning.** Inställningen *Anslut automatiskt när körningen startar* (README, OBD-dosa) använder redan `getDevices()` vid Starta. Det som saknas är att ansluta utan att körningen startar, och att märka när dosan får ström. Svårt att testa utan dosa, så det tar extra omgångar.

<a id="ui-39"></a>
### 41. UI-39 Gör ljudet pålitligt och låt släpp-signalen gå före andra meddelanden

*Genomgående · nytta medel · insats M · ca 0,75 M tokens · förbättring*

**Problem.** AudioContext kan vara pausad, till exempel på iOS efter ett samtal, och det kontrolleras inte. Saknas svensk röst används standardrösten utan att användaren får veta det. speak() kör cancel(), så 'Pausad' eller 'Ny rutt' kan klippa av 'Släpp gasen'. 'Testa ljud' säger en fras som appen aldrig använder under körning.

**Förslag.** Kontrollera ctx.state vid körstart och visibilitychange, och visa 'Ljudet är avstängt – tryck för att slå på' på ljudknappen. Lägg meddelandena i en kö med prioritet, där en släpp-signal aldrig avbryts. Visa 'Svensk röst: hittad/saknas' i ljudinställningen. Testfrasen blir 'Släpp gasen, kurva 25'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-39)

<a id="b-03"></a>
### 42. B-03 Visa alla repliker som läses upp

*Körvyn · nytta medel · insats M · ca 0,75 M tokens · ny funktion*

Allt som appen säger med rösten (`speak` i `js/audio.js`) ska också stå
utskrivet på skärmen, så att det går att läsa i efterhand. Till exempel en
textrad i körvyn och en lista över replikerna i sammanfattningen och
körloggen.

**Anmärkning.** Hör ihop med UI-39 (pålitligt ljud) och UI-42 (aria-live vid lägesbyte): samma textrad kan läsas av skärmläsare.

<a id="ui-41"></a>
### 43. UI-41 Ruttöversikten i två kolumner i liggande läge

*Ruttöversikt · nytta medel · insats M · ca 0,75 M tokens · förbättring*

**Problem.** I liggande läge tar Starta-raden en fjärdedel av höjden. Kartan krymper till cirka 150 px, grafen kapas, och siffrorna syns först efter skroll.

**Förslag.** Med samma media query som UI-24: kartan till vänster i full höjd, och statistik, graf och Starta i en egen kolumn till höger.

Bevis: [backlogg/README.md](backlogg/README.md#ui-41)

<a id="ui-44"></a>
### 44. UI-44 Favoriter och senaste: korta namn, avstånd och ångra

*Hem och sök · nytta medel · insats M · ca 0,75 M tokens · förbättring*

**Problem.** Favoriterna visar hela adressen och kan inte döpas om. × tar bort direkt utan ångra och ligger nära raden man trycker på för att köra. Senaste kan inte tas bort, och en favorit kan bara sparas från ruttöversikten.

**Förslag.** Ge favoriter ett kort namn och en ikon (Hem, Jobb) med adressen som undertext. Ersätt × med långtryck eller svep och toasten 'Borttagen · Ångra'. Visa avståndet till höger. Lägg en stjärna på sökträffar och senaste.

Bevis: [backlogg/README.md](backlogg/README.md#ui-44)

<a id="b-04"></a>
### 45. B-04 Graf: hastighet mot momentan bränsleförbrukning

*Statistik · nytta medel · insats M · ca 1,25 M tokens · ny funktion*

Rita en graf med hastighet (km/h) på ena axeln och momentan
bränsleförbrukning (l/100 km eller l/h) på den andra. Kurvan beräknas ur alla
sparade körningar tillsammans, inte bara den senaste, och blir bättre ju mer
föraren kör. Data finns i körloggarna (OBD-bränsleflöde) och
bränslemodellen (`js/fuelmodel.js`).

**Anmärkning.** Passar i *Mina körningar* (UI-36). Analysverktyget har redan `steady` (förbrukning per fart på plan väg) att jämföra mot.

## Nytta medel, insats L

<a id="ui-37"></a>
### 46. UI-37 Ge ruttöversikten en riktig karta med begripliga markörer

*Ruttöversikt · nytta medel · insats L · ca 2,5 M tokens · omtag*

**Problem.** Kartan är en linje på sandbakgrund utan gator, namn eller skala, så föraren kan inte se om rutten går den väg hen tänkt sig. Start och mål saknar förklaring. Etiketterna 'R 15 m' är kurvradier, alltså ingenjörsspråk, och krockar i liggande läge. Måltyperna skiljs bara med färg, och oliv mot gränsbrunt är i praktiken samma färg vid färgblindhet. Gränsprickens färg är identisk med ruttlinjen.

**Förslag.** Lägg en dämpad rasterbakgrund i temats färger under linjen, cachad som vägdatan, med zoom och panorering. Markera start och mål tydligt (A, flagga). Rita målen med de skyltformer som redan finns i mapview.js (triangel, åttahörning, gränsskylt). Visa 'kurva 20 km/h' i stället för R-etiketter, och bara för de 3–5 viktigaste.

Bevis: [backlogg/README.md](backlogg/README.md#ui-37)

<a id="ui-43"></a>
### 47. UI-43 Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext

*Genomgående · nytta medel · insats L · ca 2 M tokens · teknisk skuld*

**Problem.** All text är satt i px, så appen följer inte Dynamisk text på iPhone. På Android vid 150 % bryts körvyn: '70' går utanför gränsskylten och nästa mål och foten kapas. Canvastexten skalas aldrig.

**Förslag.** Använd rem för text på alla skärmar utom körvyn, och -apple-system-body bakom @supports. I körvyn: tillåt radbrytning i kortet för nästa mål, ge .sign-limit min-width i em och skala canvasfonterna med rotens teckenstorlek. Ta skärmbilder vid 130, 150 och 200 % i UI-16.

Bevis: [backlogg/README.md](backlogg/README.md#ui-43)

## Nytta låg, insats S

<a id="ui-40"></a>
### 48. UI-40 Rätta inaktuella texter om rullprov och visa inlärningen

*Inställningar · nytta låg · insats S · ca 0,2 M tokens · bugg*

**Problem.** 'Glöm inlärda rullningar' ger toasten 'Rullprovet gäller', men något rullprov finns inte längre (README). Knappen säger inte vilket fordon den gäller. Värdena A och C syns bara som tooltip, som inte går att se på en telefon. Under körning står bara 'rullkurva · justerad'.

**Förslag.** Ändra toasten till 'Inlärningen för Personbil är borttagen. Typvärden används tills appen lärt sig igen.' och knappen till 'Glöm personbilens rullningar'. Visa framsteget som text: 'Inlärt av 4 rullningar – säkrare efter cirka 10'. Ta bort ordet 'justerad'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-40)

<a id="ui-42"></a>
### 49. UI-42 Skärmläsare och rörelse: aria-live vid lägesbyte och reduced-motion i släppljuset

*Körvyn · nytta låg · insats S · ca 0,25 M tokens · förbättring*

**Problem.** Släppljuset blinkar cirka 2,9 gånger per sekund, strax under WCAG-gränsen på 3, och bryr sig inte om prefers-reduced-motion. Animationen vid vybyte saknas också i reduced-motion-blocket. Ljud- och helskärmsknapparna byter både etikett och aria-pressed ('Ljud av, nedtryckt'). Instruktionen har inget aria-live, så lägesbyten meddelas aldrig.

**Förslag.** Med reduce: tänd lamporna fast och visa 'Släpp nu' inverterat. Utan reduce: högst 2 Hz. Fasta etiketter ('Ljud', 'Helskärm') där bara aria-pressed växlar. En dold aria-live='polite' som bara uppdateras vid lägesbyte. Gränsskylten får role='img' och aria-label.

Bevis: [backlogg/README.md](backlogg/README.md#ui-42)

<a id="ui-45"></a>
### 50. UI-45 Återuppta bara en pågående körning, inte en gammal ruttöversikt

*Genomgående · nytta låg · insats S · ca 0,2 M tokens · bugg*

**Problem.** lastTrip med stage 'overview' gäller i 12 timmar. Den som bara tittade på en rutt hamnar nästa gång i den gamla översikten, och rutten hämtas om över nätet.

**Förslag.** Återuppta automatiskt bara stage 'driving', inom cirka 30 minuter. För 'overview': visa hemskärmen med raden 'Fortsätt till Stortorget?'.

Bevis: [backlogg/README.md](backlogg/README.md#ui-45)

## Nytta låg, insats L

<a id="ui-46"></a>
### 51. UI-46 Visa alternativa rutter jämförda på hur mycket man kan rulla

*Ruttöversikt · nytta låg · insats L · ca 3 M tokens · ny funktion*

**Problem.** Appen visar alltid exakt en rutt, fast hela idén är att välja en väg där man kan rulla.

**Förslag.** Begär 2–3 alternativ från ORS och visa dem som flikar, med tid, sträcka och antal ställen där bromsen kan behövas. Gör det efter UI-25 och UI-37.

Bevis: [backlogg/README.md](backlogg/README.md#ui-46)
