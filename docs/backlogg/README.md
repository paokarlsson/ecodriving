# Backlogg: gränssnittet

> Den gemensamma listan, sorterad efter nytta och insats och med tokenförbrukning, är [docs/BACKLOG.md](../BACKLOG.md). Den här filen är underlaget från granskningen, med bevis och rättelser för varje UI-punkt. Prioritetsordningen nedan är granskningens egen och gäller inte längre.

Sammanställd 2026-12-18 ur en granskning av appen i mobilstorlek (390×844, ljust och mörkt tema, liggande 844×390). Sju granskare tittade från olika håll: körvyn i bil, flödena före och efter körningen, inställningarna, visuell design, tillgänglighet, återkoppling och koden bakom gränssnittet. Punkterna slogs ihop och prioriterades, och sedan kontrollerade två granskare varje punkt mot koden och skärmbilderna. Ingen punkt föll bort vid kontrollen, men 14 fick rättelser. Rättelserna står under *Vid kontroll*.

Skärmbilderna som punkterna hänvisar till ligger i [`bilder/`](bilder/). Rad- och filhänvisningar gäller koden vid commit `4565e9e`.

**Nytta**: hög, medel eller låg. **Insats**: S är under en dag, M är några dagar och L är en vecka eller mer. **Typ**: bugg, förbättring, omtag, ny funktion eller teknisk skuld.

## Bedömning

Gränssnittet är lugnt och sammanhållet i Stil A på de statiska skärmarna, men i bilen fungerar det inte för en snabb blick. Det mest akuta är säkerhetsbuggar i körvyn: ✕ knuffas utanför skärmen så fort en kurvskylt visas (verifierat i light-14-drive-start.png och css/app.css:317), instruktionen fryser utan varning när GPS:en tystnar, och bakåtgesten lämnar appen mitt i en körning eftersom pushState saknas. Vid själva släppet är avståndet störst på skärmen, inte kommandot, och siffran byter betydelse mellan lägena. Lägena skiljs åt av närliggande jordfärger med låg kontrast, och de sju visningarna talar olika språk ('Släpp nu', 'Släpp gasen', 'Gasa'). Ringens tak på 300 px och den saknade layouten för liggande läge slösar bort skärmytan där den behövs mest. Före och efter körningen känns appen som ett tekniskt verktyg: tom hemskärm, en karta utan bakgrund med R-etiketter, en sammanfattning med tre siffror och historik bara som JSON. Inställningar är en lång funktionslogg med två körvyredigerare som sparar olika, och Radera allt tar bort fel saker. Ordningen är: säkerhetsfixar och snabba buggar först (UI-01–UI-15), därefter skyddsnät och struktur (UI-16, UI-17, UI-21, UI-22), sedan omtagen av instruktion, färg, liggande layout, översikt, sammanfattning och inställningar. Strukna: att låta fordonspillret byta fordon direkt, eftersom det är ett medvetet val enligt README och skälet var svagt. Håll-in-✕, Stil A och körvyn byggd av delar ligger kvar, men pennläget, svepet och antalet visningar omprövas av säkerhetsskäl.

## Teman

- **T1 Körvyn måste gå att lita på under färd** (4 punkter): Det finns säkerhetsbrister i körvyn. ✕ knuffas utanför skärmen när en kurvskylt visas. Instruktionen fryser utan varning när GPS:en tystnar. Bakåtgesten kan lämna appen mitt i en körning, och pennläget och svepet går att använda i full fart. De här punkterna ska göras före allt annat.
- **T2 Instruktionen säger inte tydligt vad föraren ska göra** (8 punkter): Vid själva släppet är avståndet störst på skärmen, inte kommandot, och siffran byter betydelse mellan lägena. Lägena skiljs åt av närliggande jordfärger med låg kontrast. De sju visningarna använder olika ord, och appen visar inte om signalen följdes, varför bromsen kan behövas eller vad den inte vet om vägen framför.
- **T3 Skärmytan och texten är inte anpassade för en blick i bilen** (8 punkter): Ringen har ett tak på 300 px, så helskärm ger nästan inget. Liggande läge saknar egen layout, fast många bilhållare sitter liggande. Körrelevant text är 9–14 px i serif, och tryckytor och toasten hamnar fel.
- **T4 Före och efter körningen känns som ett tekniskt verktyg** (11 punkter): Hemskärmen är tom vid första start, och ruttöversikten är en karta utan bakgrund med siffror som bryts. Sammanfattningen visar tre siffror, och historik finns bara som JSON-export. Fel och laddning syns knappt eller kastar användaren tillbaka till hemskärmen.
- **T5 Inställningar och anpassning har vuxit utan struktur** (8 punkter): Inställningar är en sida på cirka 2 700 px där vardagsval blandas med OBD-diagnostik, fysik och export. Körvyn har två redigerare som sparar på olika sätt, och den ena kastar ändringar utan varning. Radera allt raderar fel saker.
- **T6 Grund för att kunna göra om gränssnittet** (7 punkter): Nästan all UI-logik ligger i js/app.js (3 182 rader) med globalt tillstånd och lyssnare som binds vid import. Det saknas router, UI-tester och skärmbildsskript, och körvyns delar finns på sju ställen i koden. Det här behövs innan en visuell omdesign, annars kommer regressioner.

## Prioritetsordning

| # | Punkt | Tema | Nytta | Insats | Typ |
| --- | --- | --- | --- | --- | --- |
| 1 | [UI-01](#ui-01) Håll ✕ (Avsluta) alltid synlig i körvyns topprad | T1 | hög | S | bugg |
| 2 | [UI-02](#ui-02) Visa när GPS:en tystnar i stället för att frysa instruktionen | T1 | hög | S | bugg |
| 3 | [UI-03](#ui-03) Koppla skärmarna till webbläsarens historik så att bakåtgesten fungerar | T1 | hög | M | bugg |
| 4 | [UI-04](#ui-04) Lås pennläget och svepet under färd och rensa toppraden | T1 | hög | S | förbättring |
| 5 | [UI-05](#ui-05) Gör kommandot störst vid släppet och låt siffran bara betyda en sak | T2 | hög | M | omtag |
| 6 | [UI-06](#ui-06) Ge 'broms kan behövas' ett eget element och ett skäl | T2 | hög | M | förbättring |
| 7 | [UI-07](#ui-07) Ta bort taket på ringens storlek och gör helskärm meningsfull | T3 | hög | S | förbättring |
| 8 | [UI-08](#ui-08) Höj kontrasten för lägesfärger, linjer och ringspår | T2 | hög | S | förbättring |
| 9 | [UI-09](#ui-09) Läsbar text i körvyn: Jost, golv på 16 px och bort med 'SEDAN' | T3 | hög | S | förbättring |
| 10 | [UI-10](#ui-10) Radera allt: behåll raderingsnycklarna och radera även rådatan | T5 | hög | S | bugg |
| 11 | [UI-11](#ui-11) Visa delningskortet även när körningen når målet | T4 | hög | S | bugg |
| 12 | [UI-12](#ui-12) Rätta den tomma miniatyren för Fartmätare, Rullkurva och Släppljus | T5 | medel | S | bugg |
| 13 | [UI-13](#ui-13) Kasta inte ändringarna på Körvyn utan varning | T5 | hög | S | bugg |
| 14 | [UI-14](#ui-14) Låt inte sökningen misslyckas tyst och visa när nätet saknas | T4 | hög | S | bugg |
| 15 | [UI-15](#ui-15) Flytta toasten från knapparna och ge fel en åtgärd | T3 | medel | M | omtag |
| 16 | [UI-16](#ui-16) Lägg ett skärmbildsskript och fasta UI-tillstånd i repot | T6 | hög | M | teknisk skuld |
| 17 | [UI-17](#ui-17) Kör UI-röktester och visuell jämförelse i CI | T6 | hög | M | teknisk skuld |
| 18 | [UI-18](#ui-18) Låt körvyn reagera på vad föraren gör: 'Släpp nu' tills släppt och kvitto på varje signal | T2 | hög | M | förbättring |
| 19 | [UI-19](#ui-19) Inför ett eget färgsystem för körlägena, skilt från accenten och lika i alla visningar | T2 | hög | M | omtag |
| 20 | [UI-20](#ui-20) Skilj på 'inget framför' och 'vet inte': okänd gräns, saknad vägdata och trafikljus | T2 | hög | M | förbättring |
| 21 | [UI-21](#ui-21) Samla körvyns delar i ett register | T6 | hög | M | teknisk skuld |
| 22 | [UI-22](#ui-22) Bryt ut instruction() till en ren, testad modul | T6 | hög | M | teknisk skuld |
| 23 | [UI-23](#ui-23) Färre instruktionsvisningar med ett gemensamt språk | T2 | hög | M | omtag |
| 24 | [UI-24](#ui-24) Ge körvyn en egen layout för liggande telefon | T3 | hög | L | omtag |
| 25 | [UI-25](#ui-25) Ruttöversikten: rita rutten direkt, visa laddningen i steg och stanna kvar vid fel | T4 | hög | M | förbättring |
| 26 | [UI-26](#ui-26) Gör siffrorna och grafen i ruttöversikten begripliga | T4 | medel | S | förbättring |
| 27 | [UI-27](#ui-27) Ge den tomma hemskärmen en väg vidare: prova en simulerad körning | T4 | hög | S | förbättring |
| 28 | [UI-28](#ui-28) Gör sammanfattningen till återkoppling på körningen | T4 | hög | M | omtag |
| 29 | [UI-29](#ui-29) Dela upp Inställningar i en kort huvudsida, undersidor och Avancerat | T5 | hög | M | omtag |
| 30 | [UI-30](#ui-30) En redigerare för körvyn, i den riktiga förhandsvisningen och med bilder på visningarna | T5 | hög | M | omtag |
| 31 | [UI-31](#ui-31) Låt förhandsvisningen visa Värden som de blir utan OBD-dosa | T5 | medel | S | bugg |
| 32 | [UI-32](#ui-32) Visa inte OBD-kortet som ett fel när Bluetooth saknas | T5 | medel | S | förbättring |
| 33 | [UI-33](#ui-33) Dela upp js/app.js per skärm och ta bort sidoeffekter vid import | T6 | hög | L | teknisk skuld |
| 34 | [UI-34](#ui-34) Gemensamma UI-komponenter för listrader, tomlägen och val | T6 | medel | M | teknisk skuld |
| 35 | [UI-35](#ui-35) Samla färger, textstorlekar och mått i tokens, även i canvas | T6 | medel | M | teknisk skuld |
| 36 | [UI-36](#ui-36) Lägg till 'Mina körningar' och gör loggexporten till en enkel lista | T4 | medel | M | ny funktion |
| 37 | [UI-37](#ui-37) Ge ruttöversikten en riktig karta med begripliga markörer | T4 | medel | L | omtag |
| 38 | [UI-38](#ui-38) Tryckytor på minst 44 px i körvyn och i reglagen | T3 | medel | S | förbättring |
| 39 | [UI-39](#ui-39) Gör ljudet pålitligt och låt släpp-signalen gå före andra meddelanden | T2 | medel | M | förbättring |
| 40 | [UI-40](#ui-40) Rätta inaktuella texter om rullprov och visa inlärningen | T5 | låg | S | bugg |
| 41 | [UI-41](#ui-41) Ruttöversikten i två kolumner i liggande läge | T3 | medel | M | förbättring |
| 42 | [UI-42](#ui-42) Skärmläsare och rörelse: aria-live vid lägesbyte och reduced-motion i släppljuset | T3 | låg | S | förbättring |
| 43 | [UI-43](#ui-43) Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext | T3 | medel | L | teknisk skuld |
| 44 | [UI-44](#ui-44) Favoriter och senaste: korta namn, avstånd och ångra | T4 | medel | M | förbättring |
| 45 | [UI-45](#ui-45) Återuppta bara en pågående körning, inte en gammal ruttöversikt | T4 | låg | S | bugg |
| 46 | [UI-46](#ui-46) Visa alternativa rutter jämförda på hur mycket man kan rulla | T4 | låg | L | ny funktion |

## T1 Körvyn måste gå att lita på under färd

Det finns säkerhetsbrister i körvyn. ✕ knuffas utanför skärmen när en kurvskylt visas. Instruktionen fryser utan varning när GPS:en tystnar. Bakåtgesten kan lämna appen mitt i en körning, och pennläget och svepet går att använda i full fart. De här punkterna ska göras före allt annat.

<a id="ui-01"></a>
### UI-01 Håll ✕ (Avsluta) alltid synlig i körvyns topprad

*Körvyn · nytta hög · insats S · bugg · prioritet 1*

**Problem.** Toppraden har sju fasta element (fart, gränsskylt, kurvskylt, OBD-chip och fyra runda knappar på 44 px) och varken bryts eller krymper. När kurvskylten, lastbilsbrickan eller en tresiffrig fart visas hamnar ✕ helt eller delvis utanför skärmen. Samtidigt säger raden under 'håll in ✕ för att avsluta'. Knapparna hoppar också 52–60 px i sidled varje gång skylten kommer och går. Vid 360 px bredd eller 150 % text försvinner ✕ även utan skylt.

**Förslag.** Gör toppraden till ett rutnät: [fart + skyltar] i en kolumn med min-width:0 som får krympa eller bryta till en andra rad, och knapparna i en fast högerkolumn med ✕ längst till höger som aldrig flyttas. Byt scale(1.3) vid håll-in mot en framstegsring som syns utanför tummen. Lägg till ett Playwright-test vid 360 och 390 px med kurvskylt, lastbilsbricka, OBD-chip och fart 105 som kontrollerar att #d-stop ligger inom skärmen. Håll-in-valet ligger kvar.

**Bevis.** Kontrollerat: light-14-drive-start.png visar bara tre knappar och ingen ✕, medan light-land-15-drive-t3.png visar alla fyra. css/app.css:317 (.drive-top display:flex utan wrap), .round-btn flex:none, index.html:199–224. Granskarnas mätning: scrollWidth 410–434 mot clientWidth 342, #d-stop x≈390–400. light-17-summary.png visar körvyn eftersom skriptets håll-in på ✕ inte fick tag i knappen. curve-overflow-360.png.

<a id="ui-02"></a>
### UI-02 Visa när GPS:en tystnar i stället för att frysa instruktionen

*Körvyn · nytta hög · insats S · bugg · prioritet 2*

**Problem.** Körvyn ritas bara om när en ny position kommer. I en tunnel, när behörigheten dras in eller när telefonen stryps står den senaste instruktionen kvar, till exempel 'Släpp om 200 m', utan tecken på att den är gammal. Timeouten sväljs avsiktligt, och pausen för svag GPS gäller bara positioner som kommer men är osäkra.

**Förslag.** Lägg till en vakt som körs varje sekund och utgår från drive.obsWall. Efter 3 s utan position tonas instruktionen ner med texten 'Ingen GPS – senaste värde'. Efter 8 s byter vyn till Pausad ('Ingen GPS') med pausljudet. När positionen kommer tillbaka spelas återupptagningsljudet. Logga gpsLost.

**Bevis.** Kontrollerat: js/sensors.js:79–81 (e.code === 3 → return). setInterval i js/app.js finns bara i simuleringen (rad 765). js/drive.js:64–66 (paus bara vid accuracy > 30 m).

<a id="ui-03"></a>
### UI-03 Koppla skärmarna till webbläsarens historik så att bakåtgesten fungerar

*Genomgående · nytta hög · insats M · bugg · prioritet 3*

**Problem.** show()/back() har en egen stack i minnet utan pushState och popstate. Androids bakåtgest och bakåtknappen i en installerad PWA lämnar därför hela appen från vilken skärm som helst, också mitt i en körning. Det kringgår det medvetna valet att ✕ ska hållas in för att avsluta. Problemet växer när Inställningar får undersidor (UI-29).

**Förslag.** Lägg till en liten js/router.js med pushState i show() och popstate som anropar back(). I körvyn och förhandsvisningen fångas popstate: pusha tillbaka och visa 'Håll in ✕ för att avsluta'. Använd replaceState efter sammanfattningen och finishOnboarding, så att man inte kan backa in i en avslutad körning eller i fordonsvalet. Ge alla skärmar enter/leave, också overview, drive, summary och sim.

**Bevis.** Kontrollerat: js/app.js:62–82 (show/back), grep pushState|popstate i js/ ger 0 träffar. page.goBack() från en appskärm gav about:blank (light-11-logs.png och dark-11-logs.png är vita).

<a id="ui-04"></a>
### UI-04 Lås pennläget och svepet under färd och rensa toppraden

*Körvyn · nytta hög · insats S · förbättring · prioritet 4*

**Problem.** Pennan fungerar i full fart och ger 30 px knappar (⇄, ×), en Lägg till-lista och en vy som skrollar. Det strider mot välkomstskärmens 'rör inte telefonen under körning'. Hela instruktionsytan är också en svepyta, där 50 px räcker för att byta visning, och bytet sparas direkt i fordonets profil. Den som rättar telefonen i hållaren byter alltså visning för gott. Under färd visas fyra lika stora knappar, varav två (helskärm, penna) är inställningar. Simuleringsraden i accentrött ser ut som en varning.

**Förslag.** Över cirka 5 km/h: dölj penna och helskärm och visa bara ljud och ✕, med pennan åtkomlig vid stillastående och i förhandsvisningen. Visa annars toasten 'Stanna för att ändra körvyn'. Lås svepet över cirka 10 km/h, eller spara ett byte först när visningen använts i 30 s. Ersätt simuleringsraden med en neutral bricka 'SIM 10×'.

**Bevis.** js/app.js:2835 (ingen fartkontroll i pennläget). Kontrollerat: js/app.js:2770–2780 (updateView → saveProfile under körning). js/app.js:2909–2922 (svep). light-08-drive-edit.png, light-14-drive-start.png (rad med 'Simulering 10×' i rött). Pennläge och svep är medvetna val enligt README, men de bör omprövas av säkerhetsskäl.

**Medvetet beslut som omprövas.** README:117 (svep byter visning under körning, valet sparas i fordonets körvy) och README:119 (redigera körvyn med pennan under körningen, sparas direkt). Punkten anger själv att detta är medvetna val som bör omprövas.

## T2 Instruktionen säger inte tydligt vad föraren ska göra

Vid själva släppet är avståndet störst på skärmen, inte kommandot, och siffran byter betydelse mellan lägena. Lägena skiljs åt av närliggande jordfärger med låg kontrast. De sju visningarna använder olika ord, och appen visar inte om signalen följdes, varför bromsen kan behövas eller vad den inte vet om vägen framför.

<a id="ui-05"></a>
### UI-05 Gör kommandot störst vid släppet och låt siffran bara betyda en sak

*Körvyn · nytta hög · insats M · omtag · prioritet 5*

**Problem.** I ringen är kommandot cirka 27 px och avståndet cirka 60 px. Vid 'Släpp nu' är alltså en sträcka det största på skärmen, och den byter betydelse: i 'Släpp om' gäller den avståndet till släpp-punkten, i 'Släpp nu' och 'Rullar' avståndet till målet. 'Släpp nu 110 m' läses lätt som 'släpp om 110 m'. Målfarten, det föraren ska rulla ner till, står bara i grå text på cirka 16 px, och tre ställen visar tre olika kurvfarter (24, 25, 63). Ringen fylls dessutom två gånger per mål: först i senap fram till släppet, sedan börjar en lerröd båge om från noll.

**Förslag.** Låt läget styra hierarkin. Släpp om: stor siffra med 'till släpp' direkt under, och en båge som krymper mot noll. Släpp nu: bara 'SLÄPP' i siffrans storlek på en helt fylld yta, utan avstånd. Rullar: målfarten stort ('→ 22 km/h') och 'kurvan om 110 m' som undertext. Ringen blir en avvikelsemätare (för fort/rätt), ingen ny förloppsbåge. Skriv alltid vad ett avstånd gäller. Dölj kurvskylten i toppraden när instruktionen gäller samma kurva. Rösten säger farten: 'Släpp gasen, kurva 25'.

**Bevis.** Kontrollerat: light-14-drive-start.png ('Släpp nu / 110 m / Mot kurva · 22 km/h · broms kan behövas'). js/app.js:1526–1545 (ins.dist = distToRelease respektive distToTarget, progress räknas om). js/profiles.js:270, css/app.css:378–380 (.ring-main 0,09·d, .ring-sub 0,2·d). light-15-drive-t3.png (24, 25 och 63 samtidigt). dark-16-drive-fullscreen.png ('Släpp nu 600 m').

**Vid kontroll.** Det mesta stämmer. Med d=300 ger instrSize head 27 och dist 60 (profiles.js:270, css:378–380). Vid Släpp nu och Rullar är ins.dist distToTarget och i Släpp om distToRelease (app.js:1524–1545). Förloppet räknas om från noll i coasting. Målfarten står i ring-note, max(14, 0,055·d) ≈ 16 px, i --muted. Bildbevisen stämmer också (light-14 'Släpp nu 110 m', dark-16 'Släpp nu 600 m'). Rättelse: '24, 25 och 63' i light-15-drive-t3 är inte tre olika farter för samma kurva. Skylten visar kurvan bilen är i ('i kurvan', renderSigns väljer kurva där s >= c.s), ringen nästa mål (motorn hoppar över mål med tg.s <= s+2), och SEDAN-kortet en kurva 3,5 km bort. Det verkliga problemet är att det inte står vilken kurva siffrorna gäller, inte att farterna motsäger varandra. Förslaget att dölja skylten när den gäller samma mål som instruktionen håller ändå.

<a id="ui-06"></a>
### UI-06 Ge 'broms kan behövas' ett eget element och ett skäl

*Körvyn · nytta hög · insats M · förbättring · prioritet 6*

**Problem.** Det mest säkerhetskritiska beskedet står sist i ringens anteckningsrad, i serif, cirka 14 px och dämpad färg, och bryts över två rader. Samma flagga (brakeNeeded) kan betyda sen signal, nedförsbacke eller för hög fart. Den visas som '· nedförsbacke' i Släpp om och som '· broms kan behövas' i Rullar, och rösten säger en tredje variant. Föraren kan inte förstå varför.

**Förslag.** Låt motorn ge ett skäl ('sen' | 'backe' | 'forFort') i stället för en boolean. Visa det som en fylld bricka under siffran i alla visningar: bromssymbol plus 'Sent – broms kan behövas', 'Nedförsbacke – broms kan behövas' eller '6 km/h för fort för rullning', i Jost 600 och minst 20 px i --danger. Använd samma text i rösten. Ta bort texten ur ring-note.

**Bevis.** Kontrollerat: light-14-drive-start.png. js/app.js:1530–1544 (note och sub). js/drive.js:125, 149–153, 307–310. css/app.css .ring-note. light-15-drive-t7.png ('Rullar … broms kan behövas' i 27 km/h).

<a id="ui-08"></a>
### UI-08 Höj kontrasten för lägesfärger, linjer och ringspår

*Genomgående · nytta hög · insats S · förbättring · prioritet 8*

**Problem.** Senap (Släpp om) har 2,02:1 mot sandbakgrunden och 1,69:1 mot ringspåret i ljust tema. Lera har 2,95:1 och teak 2,27:1 mot kortet i mörkt tema. --line, som används för kanterna på knappar, piller och sökfält, inaktiva prickar och släckta lampor, ligger på 1,6:1 i ljust och 2,0:1 i mörkt tema. WCAG 1.4.11 kräver 3:1, och i solljus försvinner skillnaden helt. Ringens linje är 11 px.

**Förslag.** Behåll Stil A-paletten som ytfärger och lägg till 'djupa' tokens för text och linjer: --approach-ink #8A6410 i ljust tema, --release-ink #E0703F och --paused-ink #BC875B i mörkt. Lägg till --control-line (#8C7A5E ljust, #8A765C mörkt) för knappar, piller, fält, prickar och släckta lampor, och behåll --line för avdelare. Gör ringen 18–22 px tjock. Sätt ::placeholder till --muted. Lägg till ett litet skript som kontrollerar alla färgpar.

**Bevis.** css/app.css:14–51 (--approach, --release, --paused, --line, --ring-bg), css/app.css:371–372 (stroke-width 11). light-15-drive-t3.png (senapsring), light-07-preview-instr-6.png (släckta lampor), light-03-home.png (sökfältet). Kontrasterna är uträknade av två granskare var för sig.

<a id="ui-18"></a>
### UI-18 Låt körvyn reagera på vad föraren gör: 'Släpp nu' tills släppt och kvitto på varje signal

*Körvyn · nytta hög · insats M · förbättring · prioritet 18*

**Problem.** 'Släpp nu' visas exakt 2,5 s och blir sedan 'Rullar', oavsett om gasen släppts. En förare som tittar var tredje sekund missar alltså det viktigaste läget, och har hen inte släppt påstår skärmen ändå att bilen rullar. Motorn avgör om signalen följdes (via GPS-retardation), men kvittot '✓ Gas släppt' visas bara när OBD-dosans pedal avgjorde. De flesta, och alla på iPhone, får aldrig veta.

**Förslag.** Håll kvar 'Släpp nu' tills släppet upptäckts (pedal eller GPS-fartens minskning), högst cirka 8 s. Har ingen reaktion kommit efter 3 s: upprepa ljudet en gång och visa 'Sent – släpp nu'. Visa '✓ Rullar' också vid GPS-följning, och 'Gasen släpptes inte' i dämpad ton när fönstret gått ut, utan ljud. Spara reaktionerna för sammanfattningen (UI-28).

**Bevis.** Kontrollerat: js/app.js:1394 (flashUntil = now + 2500), js/app.js:1535–1537 (fresh styr Släpp nu/Rullar). js/drive.js:95–101 (GPS-följning), js/app.js:1413–1418 (badge bara om ev.byPedal).

<a id="ui-19"></a>
### UI-19 Inför ett eget färgsystem för körlägena, skilt från accenten och lika i alla visningar

*Körvyn · nytta hög · insats M · omtag · prioritet 19*

**Problem.** Lera betyder nästan allt: för hög fart (fartsiffran), Släpp nu, Rullar, gränsskyltens kant och aktiv prick. Släpp mot rulla har bara 1,30:1. I ljust tema är --danger samma färg som --accent (primärknapparna). I mörkt tema är --accent samma senap som 'snart', så 'Släpp nu' blir senapsgul. Släpp om har senapsgul ring men lerröd rubrik. Varje visning har dessutom eget färgspråk: blocket fylls med accent, tidslinje- och kartkorten är neutrala, och släppvyerna har en egen tabell där 'rulla' är teak. För hög fart signaleras bara med färg.

**Förslag.** Definiera --state-fri, --state-snart, --state-slapp, --state-rulla och --state-over per tema. Krav: ingen av dem är --accent, och varje par skiljer sig i både kulör och ljushet (minst 1,8:1). Låt rulla bli en lugn ton (oliv eller grafit), eftersom rullning är det goda läget, och lera bara gälla 'släpp' eller 'för fort'. En gemensam modeToColor() och data-mode används av alla visningar. Komplettera för hög fart med form ('+9' eller en ram runt farten). Paletten i Stil A kan stå kvar, men rollerna görs om.

**Bevis.** Kontrollerat: light-14-drive-start.png ('Släpp nu' i lera), light-15-drive-t5.png (73 km/h i lera = för fort i släpp-färgen). dark-16-drive-fullscreen.png (senapsgul 'Släpp nu'). css/app.css:20–49, 325, 425–431 (.instr-block.urgent = --fill). js/slappvy.js:22–25 (egna COLORS). light-07-preview-instr-1..3.png.

**Vid kontroll.** Det stämmer att --danger och --accent är samma färg (#9C3B1B) i ljust tema och att --accent och --approach är samma senap i mörkt tema. dark-16 visar 'Släpp nu' i senap. Släpp om har senapsring men rubrik i --accent (css:378–379). Fartsiffran vid för hög fart använder --release (css:325), och slappvy.js:22–25 har en egen tabell där rulla = --paused (teak), med lera mot teak 1,30:1. Rättelse 1: tidslinje- och kartkorten är inte neutrala vid släpp. .tl-card.urgent och .map-card.urgent fylls med --fill precis som blocket (css:453 och 469), vilket README:79 också dokumenterar. Bevisraden för blocket är css:418, inte 425–431. Den verkliga skillnaden är att ringen använder --release (#C4562F) medan korten använder --fill (#9C3B1B i ljust, senap i mörkt). Rättelse 2: i ringen är Släpp nu och Rullar exakt samma färg (--release), inte 1,30:1. Det värdet gäller släppvyerna.

**Medvetet beslut som omprövas.** Stil A-paletten (README:112). Punkten behåller paletten och gör bara om rollerna, så det är en omprövning av färgrollerna, inte av stilen.

<a id="ui-20"></a>
### UI-20 Skilj på 'inget framför' och 'vet inte': okänd gräns, saknad vägdata och trafikljus

*Körvyn · nytta hög · insats M · förbättring · prioritet 20*

**Problem.** När gränsen är okänd döljs skylten helt. Medan vägdata hämtas, eller om hämtningen misslyckats, säger ringen 'Fri väg' fast stopplikt och gränser inte är kända. Trafikljus hämtas men visas aldrig, så vid ett rödljus säger appen 'Fri väg', och att de räknas som gröna står bara på välkomstskärmen. Föraren kan inte skilja 'appen vet att vägen är fri' från 'appen vet inte'.

**Förslag.** Visa en grå gränsskylt med '?' när gränsen är okänd. Saknas vägdata framför: 'Fri väg · bara kurvor kända här' och en liten laddningsprick medan hämtningen pågår, sedan en kort bricka 'Vägdata klar'. Visa trafikljus som neutrala markörer utan signal: 'Trafikljus om 300 m – räknas som grönt'. I översikten visas 'N trafikljus (räknas som gröna)'.

**Bevis.** js/app.js:1874–1877 (lim.hidden = limit == null), js/app.js:1517 ('Fri väg' oavsett täckning), js/app.js:401–413 (status för bakgrundshämtning bara i översikten). js/osm.js:104 och 555–575 (trafikljus blir inga mål). index.html:79.

<a id="ui-23"></a>
### UI-23 Färre instruktionsvisningar med ett gemensamt språk

*Körvyn · nytta hög · insats M · omtag · prioritet 23*

**Problem.** Samma ögonblick beskrivs olika beroende på visning. Ring, Block, Tidslinje och Karta säger 'Släpp om 410 m', medan Fartmätare, Rullkurva och Släppljus säger 'Gasa' (appen ska inte uppmana till gas) med avståndet i grå text på 15–16 px. Vid släppet står 'Släpp nu' i ringen men 'Släpp gasen' i block, tidslinje och karta. Fartmätaren upprepar farten från toppraden. Rullkurvan är ett analysdiagram med 11 px-axlar och y-axel från 0. Kartan är tom på testvägen. Sju visningar med 6 px prickar är svårt att hålla isär. Att körvyn byggs av valbara delar är ett medvetet val, men antalet visningar i svepet bör omprövas.

**Förslag.** Låt alla visningar ta rubrik och avstånd från instruction() (UI-22) och ta bort 'Gasa'. Begränsa svepet till cirka tre visningar (Stor: ring och block sammanslagna, Släppljus, Karta), med samma stora avståndsrad överst i canvasvyerna. Flytta Fartmätare, Rullkurva och Tidslinje till Mätdata eller sammanfattningen, och behåll dem i Anpassa men utanför svepet.

**Bevis.** light-07-preview-instr-1.png mot -4, -5 och -6.png ('Gasa'), light-07-preview-instr-3.png (tom karta). js/app.js:1517–1552 mot js/slappvy.js:18–19, 87, 142, 154–162, 219.

**Vid kontroll.** Det stämmer att slappvy.js:18 har gas: 'Gasa', och instr-4, -5 och -6 visar 'Gasa' med 'släpp om 410 m' i 15–16 px (slappvy.js:87, 142 och 219). Ringen säger 'Släpp nu' och block, tidslinje och karta 'Släpp gasen' (ringHead respektive head, app.js:1538–1539). Axeltexten är 11 px och y-axeln börjar på 0 (light-07-preview-instr-5.png). Rättelse: att kartan är 'tom' är ett medvetet val, eftersom mapview.js:2 säger 'Ingen kartbakgrund (inga tiles) – bara rutten och fartmålen', och testvägen är rak. Det är inget fel, men ett skäl att ifrågasätta kartans värde som huvudvisning. Svep genom alla sju visningar och listan över visningar är dokumenterade (README:71, 82–84 och 117), vilket punkten själv nämner.

**Medvetet beslut som omprövas.** README:71, 82–84 och 117: sju instruktionsvisningar som alla nås med svep. Punkten säger att antalet bör omprövas. Att kartan saknar bakgrund är också ett val (mapview.js:2).

<a id="ui-39"></a>
### UI-39 Gör ljudet pålitligt och låt släpp-signalen gå före andra meddelanden

*Genomgående · nytta medel · insats M · förbättring · prioritet 39*

**Problem.** AudioContext kan vara pausad, till exempel på iOS efter ett samtal, och det kontrolleras inte. Saknas svensk röst används standardrösten utan att användaren får veta det. speak() kör cancel(), så 'Pausad' eller 'Ny rutt' kan klippa av 'Släpp gasen'. 'Testa ljud' säger en fras som appen aldrig använder under körning.

**Förslag.** Kontrollera ctx.state vid körstart och visibilitychange, och visa 'Ljudet är avstängt – tryck för att slå på' på ljudknappen. Lägg meddelandena i en kö med prioritet, där en släpp-signal aldrig avbryts. Visa 'Svensk röst: hittad/saknas' i ljudinställningen. Testfrasen blir 'Släpp gasen, kurva 25'.

**Bevis.** js/audio.js:5–15, 42–50, 53–61. js/app.js:1392–1403, 2231–2233 ('Släpp gasen, rulla mot ljuset').

**Vid kontroll.** speak() kör speechSynthesis.cancel() varje gång (audio.js:61), så 'Pausad' eller 'Ny rutt' (app.js:1401, 1478) kan klippa av en släpp-signal. Svensk röst saknas utan att något sägs (audio.js:46–51). Testfrasen 'Släpp gasen, rulla mot ljuset' (app.js:2232) används aldrig vid körning. Påståendet att ctx.state inte kontrolleras är fel. unlockAudio gör resume() när läget är suspended (audio.js:8) och anropas vid körstart (app.js:552) och när ljudet slås på (1915). Det som saknas är kontroll vid visibilitychange och under körning. Den föreslagna testfrasen 'Släpp gasen, kurva 25' finns inte heller i appen: releaseMessage säger 'Släpp gasen, kurva' utan fart (drive.js:300, 307–308).

## T3 Skärmytan och texten är inte anpassade för en blick i bilen

Ringen har ett tak på 300 px, så helskärm ger nästan inget. Liggande läge saknar egen layout, fast många bilhållare sitter liggande. Körrelevant text är 9–14 px i serif, och tryckytor och toasten hamnar fel.

<a id="ui-07"></a>
### UI-07 Ta bort taket på ringens storlek och gör helskärm meningsfull

*Körvyn · nytta hög · insats S · förbättring · prioritet 7*

**Problem.** Ringen får aldrig bli större än 300 px, även när instruktionen har cirka 560 px höjd. I stående läge blir cirka 150 px tomma, och i helskärm cirka 250 px. Helskärmsknappen döljer modulerna men gör inte instruktionen större.

**Förslag.** Sätt diametern till min(bredd, höjd − 8) utan tak och skala texten med den. I helskärm: dölj prickarna, låt ringen ta hela bredden och flytta farten in under ringen.

**Bevis.** Kontrollerat: js/profiles.js:269 (clamp(min(a−8, width), 140, 300)). light-14-drive-start.png (tomrum över och under ringen), light-16-drive-fullscreen.png. js/app.js:2841 setFocus.

**Medvetet beslut som omprövas.** README:79: 'ringen blir 140–300 px … (instrSize i js/profiles.js)'. Taket är dokumenterat och bör omprövas, inte bara tas bort.

<a id="ui-09"></a>
### UI-09 Läsbar text i körvyn: Jost, golv på 16 px och bort med 'SEDAN'

*Körvyn · nytta hög · insats S · förbättring · prioritet 9*

**Problem.** Hjälptexterna i körvyn (ring-note, nästa mål, ruttraden, OBD-raden) ärver Newsreader i serif på 14–17 px, fast README säger att etiketter och siffror ska vara i Jost. Kurvskyltens 'om 110 m' är 9 px och canvasetiketterna 11–13 px. Etiketten 'SEDAN' i spärrade versaler läses som karosstypen, särskilt direkt efter fordonsvalet.

**Förslag.** Sätt font-family: var(--display) på .screen.drive, och inför ett golv på 16 px för allt som syns under körning (20 px för det som ska läsas i farten). Ta bort avståndsraden i kurvskylten, eftersom instruktionen redan visar avståndet. Byt 'SEDAN' mot en pil: '→ Kurva 24 km/h · 1,8 km'. Visa kortet bara när två mål ligger inom cirka 1 km. Canvastext minst 14 px, skalad efter rotens teckenstorlek. Newsreader ligger kvar utanför körvyn.

**Bevis.** Kontrollerat: light-14-drive-start.png ('SEDAN Sänkt gräns · 30 km/h', 'om 110 m' i skylten). css/app.css:59 och 61 (Jost bara på rubriker och knappar), css/app.css:341 (.sign-curve small 9px). index.html:282. js/slappvy.js:160, 174, 182 och js/speedgraph.js:83 (11 px).

**Vid kontroll.** Det tekniska stämmer: ring-note, mod-next och drive-foot ärver body-fonten Newsreader (body font var(--text)). Jost gäller bara h1, h2, .btn, .eyebrow, b osv. på css:66, inte rad 59/61. .sign-curve small är 9 px (css:341), canvasetiketterna 11 px (slappvy.js:160, 174, 182 och speedgraph.js:83), och 'SEDAN' står i index.html:282. Rättelse: README:112 säger 'Rubriker, siffror och knappar i Jost, brödtext i Newsreader', inte 'etiketter'. Att hjälptexterna är i Newsreader följer alltså det dokumenterade stilvalet. Att byta till Jost i körvyn är en ändring av Stil A och ska presenteras så. Golvet på 16 px, borttagen avståndsrad i skylten och bytet av SEDAN håller oavsett.

**Medvetet beslut som omprövas.** README:112 (Stil A: brödtext i Newsreader, Jost för rubriker, siffror och knappar). Jost i hela körvyn bryter mot det och bör presenteras som en omprövning.

<a id="ui-15"></a>
### UI-15 Flytta toasten från knapparna och ge fel en åtgärd

*Genomgående · nytta medel · insats M · omtag · prioritet 15*

**Problem.** Det finns en enda toast. Den sitter fast 18 px från nederkanten och täcker huvudknappen: 'Kör utan rutt' på Hem (direkt efter fordonsvalet, med texten 'Personbil är valt…' som bara upprepar pillret), Starta i översikten och delarna i körvyn. I liggande läge täcker den instruktionen. Ett nytt meddelande skriver över det förra, och felmeddelanden försvinner utan knapp för att försöka igen.

**Förslag.** Utanför körvyn: lägg toasten ovanför .actions eller under headern. I körvyn: visa meddelanden i statusraden under farten och visningens namn i prickarnas rad. Inför en kö och toast(msg, {action:{label, fn}}). Fel ligger kvar tills de trycks bort. Ta bort fordonstoasten efter onboardingen.

**Bevis.** light-03-home.png, dark-03-home.png, light-08-drive-edit.png, light-land-08-drive-edit.png, f-overview-fail.png. Kontrollerat: js/app.js:85–92 (toast). css/app.css:589–594. js/app.js:140 (fordonstoasten), js/app.js:2760 (vybyte som toast).

<a id="ui-24"></a>
### UI-24 Ge körvyn en egen layout för liggande telefon

*Körvyn · nytta hög · insats L · omtag · prioritet 24*

**Problem.** Det finns inga orienteringsregler, och .screen har max-width 560 px. På 844×390 hamnar körvyn i en mittspalt: ringen blir cirka 115 px och mindre än farten, och nästan halva bredden är tom. Släppljusets lampor klipps, fartmätarens text går omlott och rullkurvan trycks ihop till ett streck. Många bilhållare sitter liggande.

**Förslag.** @media (orientation: landscape) and (max-height: 500px) för #drive: ingen max-width och två kolumner. Instruktionen tar ena halvan i full höjd (ring cirka 330 px), och fart, skyltar, knappar och moduler ligger i den andra. instrSize får både bredd och höjd, och släppljuset görs om efter höjden. Snabbfix tills dess: gå automatiskt till helskärm i liggande läge.

**Bevis.** Kontrollerat: light-land-15-drive-t3.png (ring cirka 115 px, stora tomma sidor). light-land-07-preview-instr-1..6.png (land-instr-grid.png), light-land-16-drive-fullscreen.png. css/app.css:86, grep orientation i css/app.css ger 0 träffar. js/slappvy.js:201, js/profiles.js:260–271.

**Vid kontroll.** Problemet finns. css/app.css:86 har max-width 560px och det finns inga orientation-regler. light-land-15-drive-t3.png visar ringen på cirka 115 px och stora tomma sidor. land-instr-grid.png visar att släppljusets lampor klipps, att 'Gasa' i fartmätaren skrivs över annan text och att rullkurvan trycks ihop. Två saker är fel: ringen (cirka 115 px) är inte mindre än farten, vars siffror är cirka 50 px höga. Och instrSize tar redan bredden (js/profiles.js:260, { width }, anropas med box.clientWidth i js/app.js:1772), så förslaget 'instrSize får både bredd och höjd' finns i stort sett redan. Där räcker det att skicka med rätt bredd i en tvåkolumnslayout. Helskärm i liggande läge fungerar redan hyggligt med en ring på cirka 260 px (light-land-16-drive-fullscreen.png), så snabbfixen är rimlig. Men helskärm döljer delarna, så nästa mål försvinner.

<a id="ui-38"></a>
### UI-38 Tryckytor på minst 44 px i körvyn och i reglagen

*Genomgående · nytta medel · insats S · förbättring · prioritet 38*

**Problem.** Prickarna under instruktionen är en enda knapp på 134×22 px som bara stegar framåt. OBD-chipet är 32 px, Lägg till-pillren 40 px och reglagen i Inställningar 16 px höga.

**Förslag.** Prickarna: 44 px höjd, där vänster halva går till förra visningen och höger till nästa. Chip och piller: min-height 44 px. Reglagen: ett tumgrepp på 28 px med 44 px träffyta.

**Bevis.** css/app.css .instr-dots (prickar 6 px), .obd-chip min-height 32px, .ed-chips .pill 40px. js/app.js:2922. light-08-drive-edit.png.

<a id="ui-41"></a>
### UI-41 Ruttöversikten i två kolumner i liggande läge

*Ruttöversikt · nytta medel · insats M · förbättring · prioritet 41*

**Problem.** I liggande läge tar Starta-raden en fjärdedel av höjden. Kartan krymper till cirka 150 px, grafen kapas, och siffrorna syns först efter skroll.

**Förslag.** Med samma media query som UI-24: kartan till vänster i full höjd, och statistik, graf och Starta i en egen kolumn till höger.

**Bevis.** light-land-13-overview.png. css/app.css:299–308.

<a id="ui-42"></a>
### UI-42 Skärmläsare och rörelse: aria-live vid lägesbyte och reduced-motion i släppljuset

*Körvyn · nytta låg · insats S · förbättring · prioritet 42*

**Problem.** Släppljuset blinkar cirka 2,9 gånger per sekund, strax under WCAG-gränsen på 3, och bryr sig inte om prefers-reduced-motion. Animationen vid vybyte saknas också i reduced-motion-blocket. Ljud- och helskärmsknapparna byter både etikett och aria-pressed ('Ljud av, nedtryckt'). Instruktionen har inget aria-live, så lägesbyten meddelas aldrig.

**Förslag.** Med reduce: tänd lamporna fast och visa 'Släpp nu' inverterat. Utan reduce: högst 2 Hz. Fasta etiketter ('Ljud', 'Helskärm') där bara aria-pressed växlar. En dold aria-live='polite' som bara uppdateras vid lägesbyte. Gränsskylten får role='img' och aria-label.

**Bevis.** js/slappvy.js:254–258. css/app.css @media (prefers-reduced-motion), .instr.switching. js/app.js:1911–1914, 2844–2845. index.html:202, 259, 272.

<a id="ui-43"></a>
### UI-43 Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext

*Genomgående · nytta medel · insats L · teknisk skuld · prioritet 43*

**Problem.** All text är satt i px, så appen följer inte Dynamisk text på iPhone. På Android vid 150 % bryts körvyn: '70' går utanför gränsskylten och nästa mål och foten kapas. Canvastexten skalas aldrig.

**Förslag.** Använd rem för text på alla skärmar utom körvyn, och -apple-system-body bakom @supports. I körvyn: tillåt radbrytning i kortet för nästa mål, ge .sign-limit min-width i em och skala canvasfonterna med rotens teckenstorlek. Ta skärmbilder vid 130, 150 och 200 % i UI-16.

**Bevis.** text150-block.png, text150-tl.png. css/app.css (body 17px, .sign-limit 44px fast). js/slappvy.js:78.

**Vid kontroll.** Texten är satt i px (body 17px, css:59). Bevisen är simulerade: textscale.mjs multiplicerar varje elements font-size med 1,5 via JS, så det är ingen riktig mätning med Androids textskalning. I text150-block.png och text150-tl.png går '70' inte utanför skylten, den ryms precis. Nästa mål och foten kapas däremot med ellips. Det allvarligaste nämns inte: knappraden längst upp flyter ut och ✕ (avsluta) hamnar utanför skärmen till höger. Det är värre än det som beskrivs och bör vara huvudpunkten.

## T4 Före och efter körningen känns som ett tekniskt verktyg

Hemskärmen är tom vid första start, och ruttöversikten är en karta utan bakgrund med siffror som bryts. Sammanfattningen visar tre siffror, och historik finns bara som JSON-export. Fel och laddning syns knappt eller kastar användaren tillbaka till hemskärmen.

<a id="ui-11"></a>
### UI-11 Visa delningskortet även när körningen når målet

*Sammanfattning · nytta hög · insats S · bugg · prioritet 11*

**Problem.** När rutten körs hela vägen anropas showSummary(ev.stats, true) utan logId, så kortet 'Vill du skicka körningen?' döljs. Det visas bara när föraren avslutar själv med ✕. De körningar som är mest värda att dela kommer alltså aldrig fram.

**Förslag.** Spara drive.log?.id före stopDrive() och skicka det som tredje argument. Hellre: låt arrived och endDrive gå genom samma avslutningsfunktion, så att de inte kan glida isär igen.

**Bevis.** Kontrollerat: js/app.js:1426 (arrived-grenen, inget logId) mot js/app.js:1927 (endDrive skickar logId). js/app.js:1986 ($('sum-share').hidden = !logId || …).

<a id="ui-14"></a>
### UI-14 Låt inte sökningen misslyckas tyst och visa när nätet saknas

*Hem och sök · nytta hög · insats S · bugg · prioritet 14*

**Problem.** Om sökningen misslyckas medan man skriver töms listan utan någon text. Toasten visas bara för en vanlig sökning, och då i 4 s. Appen visar ingenstans att telefonen saknar täckning. Sökfältet har dessutom webbläsarens blå ✕ utanför paletten, och en träff vid den egna positionen visar '0 m'.

**Förslag.** Visa felet som en rad i träfflistan: 'Ingen kontakt med söktjänsten' med knappen 'Försök igen'. Lyssna på online/offline och visa då en rad under sökfältet. Ersätt webbläsarens ✕ med en egen rensa-knapp på 44 px i --muted. Visa inget avstånd under 50 m.

**Bevis.** light-04-home-search.png, c-search-typing.png. js/app.js:266–271 (ul.innerHTML = '' och toast bara när !partial). js/app.js:280–281. grep navigator.onLine i js/ ger 0 träffar.

<a id="ui-25"></a>
### UI-25 Ruttöversikten: rita rutten direkt, visa laddningen i steg och stanna kvar vid fel

*Ruttöversikt · nytta hög · insats M · förbättring · prioritet 25*

**Problem.** Medan vägdata hämtas är kartan en tom ruta och Starta är spärrad i upp till 15 s, fast geometrin redan har kommit från getRoute. Statusraden kapas. Misslyckas hämtningen kastas användaren tillbaka till Hem med en röd toast över 'Kör utan rutt', utan knapp för att försöka igen ('Tjänsten svarade med fel 502').

**Förslag.** Anropa drawOverview(route, []) direkt efter getRoute och visa sträcka och tid. Visa en checklista i kartytan (Position ✓, Rutt ✓, Vägdata 1/2). Vid fel: ett felkort i kartytan med orsaken på vanlig svenska, 'Försök igen' och 'Kör utan rutt', och statuskoden till loggen. Förhämta rutten för favoriter när positionen är känd.

**Bevis.** light-c-ov-loading.png, f-overview-loading.png, f-overview-fail.png. js/app.js:458–483 (clearRect, ov-start.disabled, catch → toast + back()). js/api.js:21.

**Vid kontroll.** Stämmer i koden. js/app.js:458–483 tömmer kartan, och ov-start.disabled ligger kvar tills prepare är klar, trots att r.coords redan finns efter getRoute. readyTimeoutMs är 15000 (js/osm.js:304). catch ger toast och back() till Hem utan knapp för att försöka igen. Bevisen stämmer inte helt. f-overview-fail.png och f-overview-fail2.png visar 'Ingen täckning eller tjänsten går inte att nå', och felet beror på testmiljön utan nät. Texten om 502 finns bara i koden (js/api.js:21). Att statusraden kapas syns inte: 'Hämtar trafikljus och hastighetsgränser… 0/2' får precis plats på 390 px (light-c-ov-loading.png). Bristen på 'Försök igen' och att användaren kastas tillbaka till Hem är ändå ett verkligt problem i koden, inte i nätverket.

<a id="ui-26"></a>
### UI-26 Gör siffrorna och grafen i ruttöversikten begripliga

*Ruttöversikt · nytta medel · insats S · förbättring · prioritet 26*

**Problem.** '9,5' och 'km' hamnar på olika rader, och 'fartmål' och '82 % med gräns' är internt språk. Förklaringen för sänkt gräns visar lägsta–högsta gräns på hela rutten ('30–80'), inte själva sänkningen. Grafen 'Fart utan broms' saknar enhet, och 'rött: broms kan behövas' syns inte, eftersom hela ytan under kurvan är lerfärgad. Rubriken bryts över två rader.

**Förslag.** Använd fyra statistikrutor med white-space:nowrap: siffran i Jost 22–24 px och enheten under. Visa sträcka, tid och 'N ställen att rulla'. Visa täckningen bara som varning under 60 %. Förklaringen visar faktiska sänkningar ('80→50'). Grafen får rubriken 'Så fort du kan köra och ändå bara rulla', 'km/h' på axeln, 'gräns' på den streckade linjen och delar där bromsen behövs i för fort-färgen med snedstreck. Rubriken visas på en rad med ellips.

**Bevis.** Kontrollerat: light-13-overview.png. css/app.css:290–312. js/app.js:485–495, 507–514, 519–522. index.html:181–184.

<a id="ui-27"></a>
### UI-27 Ge den tomma hemskärmen en väg vidare: prova en simulerad körning

*Hem och sök · nytta hög · insats S · förbättring · prioritet 27*

**Problem.** Efter välkomst och fordonsval möts den nya användaren av en rubrik, ett sökfält och en tom yta, med en toast över 'Kör utan rutt'. Det bästa sättet att förstå appen utan att köra, Simulera körning, ligger längst ner under Inställningar → Övrigt bredvid Radera allt. 'Kör utan rutt' förklaras inte.

**Förslag.** När både favoriter och senaste är tomma visas ett kort: 'Prova en simulerad körning (2 min)', som startar den kortaste testvägen i 4× och slutar med sammanfattningen, och 'Mål du sparar som favorit hamnar här'. Ge 'Kör utan rutt' undertexten 'Appen följer vägen du kör och varnar för kurvor och gränser.' Dölj kortet efter första riktiga körningen.

**Bevis.** light-03-home.png, dark-03-home.png, a-home-empty.png, light-05-settings-full.png (Övrigt). index.html:121–154.

<a id="ui-28"></a>
### UI-28 Gör sammanfattningen till återkoppling på körningen

*Sammanfattning · nytta hög · insats M · omtag · prioritet 28*

**Problem.** Efter körningen visas sträcka, tid och 'X av Y släpp-signaler följda', sedan en tom yta. Sena släpp (stats.late), bromsvarningar (stats.brakeWarnings), reaktionstider (drive.reactions) och vad rullmodellen lärde sig (drive.coastUsed) räknas ut men visas aldrig. Föraren får inte veta vilken signal som missades, varför, eller om appen blivit bättre på bilen.

**Förslag.** Lägg till en minikarta med släpp-punkterna färgade efter följd, sen eller missad, och en lista med en rad per signal (mål, målfart, utfall, reaktionstid). Lägg till en rad om inlärningen ('Appen lärde sig av 2 rullningar …') och en jämförelse med förra körningen till samma mål. Knappar: 'Kör tillbaka' och 'Klar'.

**Bevis.** light-g-summary.png, j-summary-arrived-full.png. js/app.js:1962–2001. js/drive.js:49, 150–152. js/app.js:586–587, 656, 706.

**Vid kontroll.** Sammanfattningen visar bara sträcka, tid och 'X av Y släpp-signaler följda' (js/app.js:1962–1989, j-summary-arrived-full.png). stats.late och brakeWarnings (js/drive.js:49, 150–152) och coastUsed (js/app.js:586–587, 656, 706) visas inte. Bevisen är delvis fel. light-g-summary.png är hemskärmen med favoriter, inte sammanfattningen. drive.reactions fylls på rad 1413 och nollställs på rad 2253, inte på 586–587. 'Klar' finns redan. Den minimala sammanfattningen är ett medvetet val: README:121 säger 'Allt annat finns i den exporterade loggen', och README:218 likadant. Valet bör omprövas, inte bara byggas över.

**Medvetet beslut som omprövas.** README.md:121 (och :218): sammanfattningen visar avsiktligt bara sträcka, tid, signaler och bränsle; allt annat finns i loggen.

**Genomfört (sprint).** js/summary.js (signalRows, learnText, compareText, findPrevious) med test/summary.test.mjs; showSummary i js/app.js visar minikartan (drawOverview med marks i js/mapview.js), jämförelsen, inlärningsraden och listan *Signalerna* (index.html #sum-map, #sum-compare, #sum-learn, #sum-signals), plus rutorna sena släpp och bromsvarningar. Signalerna samlas i drive.signalLog (release- och follow-händelserna). Knappen *Kör tillbaka* är genomförd i UI-49 (`backTarget` i js/summary.js, #sum-back i index.html, lyssnaren efter sum-done i js/app.js).

<a id="ui-36"></a>
### UI-36 Lägg till 'Mina körningar' och gör loggexporten till en enkel lista

*Hem och sök · nytta medel · insats M · ny funktion · prioritet 36*

**Problem.** Körningarna sparas, men de syns bara under Inställningar → Data → Exportera data, i en utvecklarlista med 'mätpunkter', 'rådata: 52000 sensorvärden' och sex knappar per rad. Primärknappen är 'Kopiera för analys', och Radera ligger bredvid. En vanlig förare har ingen historik. Integritetssidan visar ett ensamt '–' som ID och delningsknappar innan något har delats.

**Förslag.** Lägg till 'Mina körningar' på hemskärmen med datum, mål, sträcka och andel följda signaler. Ett tryck öppnar sammanfattningen (UI-28), med 'Skicka till utvecklaren', Radera längst ner och en hopfälld del 'För utvecklare' med JSON. Formatera talen med sv-SE. Utan delning visar Integritet 'Du har inte skickat något' och döljer ID-knapparna.

**Bevis.** light-05-settings-full.png (Data). logs-light-full.png. js/app.js:2059–2097, 2026, 3098–3118. index.html:489–501. light-10-privacy.png.

**Genomfört (sprint).** js/summary.js (tripsForHome, tripMeta, statRows, tripWhen) med test/summary.test.mjs; js/logbook.js summary() har signals/followed. js/screens/home.js renderTrips (Mina körningar, tre senaste + Alla körningar), js/screens/summary.js showLog(id) (historikläget: datumraden, Skicka till utvecklaren, För utvecklare med JSON/Kopiera/Spara fil, Radera körningen med två tryck), js/screens/logs.js (en rad per körning, inga knappar), js/screens/privacy.js (Du har inte skickat något). index.html #trips, #sum-dev, #sum-delete, #sum-share-q, #pv-none, #pv-id-card, #pv-shared-btns.

<a id="ui-37"></a>
### UI-37 Ge ruttöversikten en riktig karta med begripliga markörer

*Ruttöversikt · nytta medel · insats L · omtag · prioritet 37*

**Problem.** Kartan är en linje på sandbakgrund utan gator, namn eller skala, så föraren kan inte se om rutten går den väg hen tänkt sig. Start och mål saknar förklaring. Etiketterna 'R 15 m' är kurvradier, alltså ingenjörsspråk, och krockar i liggande läge. Måltyperna skiljs bara med färg, och oliv mot gränsbrunt är i praktiken samma färg vid färgblindhet. Gränsprickens färg är identisk med ruttlinjen.

**Förslag.** Lägg en dämpad rasterbakgrund i temats färger under linjen, cachad som vägdatan, med zoom och panorering. Markera start och mål tydligt (A, flagga). Rita målen med de skyltformer som redan finns i mapview.js (triangel, åttahörning, gränsskylt). Visa 'kurva 20 km/h' i stället för R-etiketter, och bara för de 3–5 viktigaste.

**Bevis.** Kontrollerat: light-13-overview.png (R-etiketter, två mörka prickar i förklaringen). dark-13-overview.png, light-land-13-overview.png. js/mapview.js:9–12, 33–58, 160–163.

**Vid kontroll.** Problemet stämmer. Kartan är bara en linje på sandbakgrund med 'R 26 m'-etiketter (light-13-overview.png). Start är en accentprick och mål en bläckprick, utan förklaring (mapview.js:55–58). --route (#5B4A38) är exakt samma färg som KIND_COLOR.limit (#5B4A38). I liggande läge överlappar R-etiketterna målpricken (light-land-13-overview.png). Förslaget har ett fel: mapview.js har ingen triangel eller åttahörning, bara limitSign (rund gränsskylt) och curveSign (gul ruta) på rad 181–210. En rasterbakgrund betyder dessutom en ny extern tjänst som tar emot position. Det bör vägas mot integritetstexten, där bara utvecklarens server och ORS nämns.

**Åtgärdat (del 2, bakgrund och zoom).** Ingen rasterbakgrund och ingen ny kartleverantör: vägarna ritas ur OSM-datan som redan hämtas. js/mapbg.js (roadLayer, streetLabels, zoomAt/panBy/clampView), js/mapview.js drawOverview (basprojektionen B och vyn P, `keepOut` som håller zoomknapparnas hörn fritt, och `data-roads`/`data-zoom`), drawRoads och drawStreetNames, js/screens/overview.js draw(), roadsOf() och initZoom() (pekare, nyp, hjul och knapparna #ov-zin/#ov-zout/#ov-zreset), index.html `#ov-zoom`, css/app.css `.ov-zoom`/`.ov-zbtn`. Test: test/mapbg.test.mjs och UI-37-testet i test/ui/smoke.spec.mjs (zoomknappar, `data-zoom`, `data-roads`). Skärmbilder: ruttöversikten i `node tools/shots.mjs` (…-13-overview.png); test/ui/baseline/*-over.png visar körvyn i läget över, inte översikten.

<a id="ui-44"></a>
### UI-44 Favoriter och senaste: korta namn, avstånd och ångra

*Hem och sök · nytta medel · insats M · förbättring · prioritet 44*

**Problem.** Favoriterna visar hela adressen och kan inte döpas om. × tar bort direkt utan ångra och ligger nära raden man trycker på för att köra. Senaste kan inte tas bort, och en favorit kan bara sparas från ruttöversikten.

**Förslag.** Ge favoriter ett kort namn och en ikon (Hem, Jobb) med adressen som undertext. Ersätt × med långtryck eller svep och toasten 'Borttagen · Ångra'. Visa avståndet till höger. Lägg en stjärna på sökträffar och senaste.

**Bevis.** light-a-home-favs.png, light-b-search.png. js/app.js:306–321, 444–456. js/store.js:41–42.

<a id="ui-45"></a>
### UI-45 Återuppta bara en pågående körning, inte en gammal ruttöversikt

*Genomgående · nytta låg · insats S · bugg · prioritet 45*

**Problem.** lastTrip med stage 'overview' gäller i 12 timmar. Den som bara tittade på en rutt hamnar nästa gång i den gamla översikten, och rutten hämtas om över nätet.

**Förslag.** Återuppta automatiskt bara stage 'driving', inom cirka 30 minuter. För 'overview': visa hemskärmen med raden 'Fortsätt till Stortorget?'.

**Bevis.** js/app.js:3168–3177, 432–442 (TRIP_MAX_AGE 12 h).

**Vid kontroll.** TRIP_MAX_AGE är 12 h (js/app.js:430), och lastTrip med stage 'overview' återupptas (3168–3177). Men show('home') och back() till Hem sätter stage till null (js/app.js:64, 76). Den som tittar på en rutt och går tillbaka hamnar alltså inte i översikten igen. Det gäller bara den som stänger appen medan översikten är öppen. 'Driving' återupptas inte heller automatiskt: rutten hämtas igen och en toast ber föraren trycka Starta. Förslaget 'återuppta automatiskt bara driving' beskriver därför fel nuläge. Det som återstår är att begränsa tiden för 'driving' och 'overview' och att visa en 'Fortsätt till …'-rad i stället för en ny hämtning.

<a id="ui-46"></a>
### UI-46 Visa alternativa rutter jämförda på hur mycket man kan rulla

*Ruttöversikt · nytta låg · insats L · ny funktion · prioritet 46*

**Problem.** Appen visar alltid exakt en rutt, fast hela idén är att välja en väg där man kan rulla.

**Förslag.** Begär 2–3 alternativ från ORS och visa dem som flikar, med tid, sträcka och antal ställen där bromsen kan behövas. Gör det efter UI-25 och UI-37.

**Bevis.** js/api.js:48–80 (inga alternative_routes). js/app.js:458–483.

## T5 Inställningar och anpassning har vuxit utan struktur

Inställningar är en sida på cirka 2 700 px där vardagsval blandas med OBD-diagnostik, fysik och export. Körvyn har två redigerare som sparar på olika sätt, och den ena kastar ändringar utan varning. Radera allt raderar fel saker.

<a id="ui-10"></a>
### UI-10 Radera allt: behåll raderingsnycklarna och radera även rådatan

*Inställningar · nytta hög · insats S · bugg · prioritet 10*

**Problem.** Radera allt tar bort alla localStorage-nycklar som börjar med 'bromsfri.', även bromsfri.shared med de hemliga nycklar som krävs för 'Ta bort allt jag har delat'. Efteråt kan användaren alltså inte längre ta bort sina loggar på servern. GPS-spår och sensordata i IndexedDB (bromsfri-raw) raderas inte alls. Frågan nämner 'nyckel och kalibrering', som inte längre finns.

**Förslag.** Om något har delats: erbjud först 'Ta bort det jag delat från servern', annars en tydlig varning om att det inte går i efterhand. Kör indexedDB.deleteDatabase('bromsfri-raw') och töm kartcachen. Skriv om frågan så att den räknar upp det som faktiskt raderas: körningar och rådata, inlärd rullning, favoriter och inställningar.

**Bevis.** Kontrollerat: js/app.js:2235–2240 (confirm-text och filter på 'bromsfri.'). js/rawstore.js:19 (DB_NAME 'bromsfri-raw'), och grep deleteDatabase i js/ ger 0 träffar. README.md:187.

<a id="ui-12"></a>
### UI-12 Rätta den tomma miniatyren för Fartmätare, Rullkurva och Släppljus

*Körvyn-anpassning · nytta medel · insats S · bugg · prioritet 12*

**Problem.** renderThumb översätter bara ring, block, tidslinje och karta till CSS-klasser. För de tre nyare visningarna blir klassen 'undefined' och miniatyren tom, just där man väljer visning.

**Förslag.** Lägg till t-meter, t-zon och t-light i .prof-thumb och i uppslaget. Lägg till ett test som kräver en miniatyr för varje värde i VIEW_OPTIONS.instr. Den långsiktiga lösningen är UI-21.

**Bevis.** Kontrollerat: js/app.js:2933 ({ ring: 't-ring', block: 't-block', tidslinje: 't-tl', karta: 't-map' }[view.instr]). thumb-matare.png jämfört med thumb-ring.png. css/app.css:216–231.

<a id="ui-13"></a>
### UI-13 Kasta inte ändringarna på Körvyn utan varning

*Körvyn-anpassning · nytta hög · insats S · bugg · prioritet 13*

**Problem.** Ändringar under Inställningar → Körvyn sparas bara med 'Spara körvyn'. Tillbaka kastar dem utan varning (kontrollerat med Playwright: byte till Block, Tillbaka, vyn var fortfarande Ring). Pennläget sparar däremot varje ändring direkt. Samma sak sparas alltså på två sätt.

**Förslag.** Spara varje val direkt, precis som pennläget. Ta bort 'Spara körvyn', och gör Återställ till 'Återställ till standard' med en toast som erbjuder Ångra.

**Bevis.** js/app.js:2997–3049 (edit kopieras vid öppning och sparas bara i cu-save). js/app.js:2770–2780 (updateView sparar direkt). light-06-customize-full.png.

<a id="ui-29"></a>
### UI-29 Dela upp Inställningar i en kort huvudsida, undersidor och Avancerat

*Inställningar · nytta hög · insats M · omtag · prioritet 29*

**Problem.** Inställningar är en sida på cirka 2 700 px med tio sektioner. Vardagsval (fordon, tema, ljud) blandas med OBD-diagnostik, rullmodell, fysikparametrar, JSON-export och simulering. Dela appen ligger som tredje sektion. Signaler blandar Röst med sidokraft i g och målfarter för väjning och rondell, och Testa ljud ligger långt från Röst. Under Övrigt hamnar knapparna i sicksack (.card .btn + .btn), med tre knappstilar och Radera allt bredvid Simulera.

**Förslag.** Gör huvudsidan till en lista med rader och sammanfattningar som får plats på en skärm: Fordon ›, Körvyn ›, Ljud och röst › (med Testa direkt bredvid), Tema. Under Körning: Körstil › (reaktionsmarginal, kurvor mjukt/lagom/sportigt, väjning, rondell och Återställ standard) och OBD-dosa › med status. Under Dina data: Integritet och körningar ›. Under Om: säkerhetsinformation, Dela appen. Avancerat › innehåller bilens rullning, simulering, JSON och Radera allt sist i rött. Kräver UI-03.

**Bevis.** light-05-settings-full.png, dark-05-settings-full.png. index.html:353–474. css/app.css:147, 605. js/app.js:2017–2021.

<a id="ui-30"></a>
### UI-30 En redigerare för körvyn, i den riktiga förhandsvisningen och med bilder på visningarna

*Körvyn-anpassning · nytta hög · insats M · omtag · prioritet 30*

**Problem.** Formuläret under Inställningar → Körvyn har alla delar men kan inte välja vilka fält rutorna visar. Pennläget kan välja fält men bara byta delar stegvis med ⇄ (instruktionen går runt genom sju lägen). Visningarna väljs bland piller med bara namn ('Rullkurva', 'Släppljus'), som inte går att förstå utan att förhandsvisa. 'Av' står ibland först och ibland sist, och på/av visas som två piller i stället för en brytare. Pennlägets ⇄ och × är 30 px och sitter tätt intill grannens ram, så × kan ta bort fel del utan ångra.

**Förslag.** Låt Inställningar → Körvyn öppna förhandsvisningen direkt i pennläget, med en panel nedtill där delarna är listrader (namn, nuvarande val, ›). Byt ⇄ på instruktionen mot en karusell med riktiga miniatyrer och en rad förklaring per visning. Ge verktygen 44 px träffyta i en rubrikrad inuti delens ram, och visa en Ångra-toast efter ×. Lägg 'Av' sist och använd brytare för på/av. Ta bort det separata pillerformuläret.

**Bevis.** light-06-customize-full.png, light-08-drive-edit-full.png. js/app.js:3023–3036 (inget val för fält). js/profiles.js:8–21 och 396–417. css/app.css:529–533.

**Medvetet beslut som omprövas.** README.md:119 (pennläget med ⇄/× beskrivs som avsiktligt) och README.md:67 (delarna väljs under Körvyn med förhandsvisning) – omprövning, inte hård krock.

<a id="ui-31"></a>
### UI-31 Låt förhandsvisningen visa Värden som de blir utan OBD-dosa

*Körvyn-anpassning · nytta medel · insats S · bugg · prioritet 31*

**Problem.** Förhandsvisningen visar alltid påhittade OBD-värden (gas 0 %, 1 150 rpm). Under riktig körning utan dosa, alltså alltid på iPhone, döljs Värden helt, eftersom alla standardfält kräver OBD. Användaren väljer något som aldrig syns i bilen.

**Förslag.** Skriv 'kräver OBD-dosa' vid Värden och vid OBD-fälten. Har ingen dosa anslutits: visa delen nedtonad med '–' och använd standardfält som fungerar utan dosa (snittfart, körtid, lutning).

**Bevis.** cu-rutor-preview.png. js/app.js:2463–2469 (PREVIEW_OBD). js/profiles.js:42–57 och 65 (DEFAULT_FIELDS med obd: true).

<a id="ui-32"></a>
### UI-32 Visa inte OBD-kortet som ett fel när Bluetooth saknas

*Inställningar · nytta medel · insats S · förbättring · prioritet 32*

**Problem.** OBD-kortet är den största delen av Inställningar. Det har en röd ram och en aktiv knapp 'Anslut OBD-dosa' även i webbläsare utan Web Bluetooth, till exempel alla iPhone, där det först längst ner står att det inte fungerar. När dosan tappar anslutningen under körning syns det bara i en toast i 4 s.

**Förslag.** Utan Bluetooth: neutral ram och bara texten 'Kräver Chrome på Android', utan steg och knapp. Med Bluetooth: en rad med status på huvudsidan och en undersida för anslutningen, med levande värden och PID:er hopfällda under Diagnostik. När dosan tappas i körvyn visar OBD-chipet ett överstruket läge så länge det gäller.

**Bevis.** light-05-settings-full.png (OBD-DOSA). index.html:387–424. js/app.js:2335–2343, 2370–2377.

**Vid kontroll.** Kortet stämmer. light-05-settings-full.png visar OBD-kortet med terrakottafärgad ram (.obd-card.off, css/app.css:605), steg och en aktiv knapp 'Anslut OBD-dosa', och texten 'Den här webbläsaren saknar Bluetooth' står sist (js/app.js:2574). Påståendet att en tappad anslutning bara syns i en toast är fel. OBD-chipet får klassen 'lost' (js/app.js:2375) och .obd-chip.lost har redan text-decoration: line-through (css/app.css:642), plus aria-label 'OBD-dosan tappad, ansluter igen'. Den delen av förslaget är alltså redan gjord. Möjligen behövs ett tydligare läge än genomstrykningen.

<a id="ui-40"></a>
### UI-40 Rätta inaktuella texter om rullprov och visa inlärningen

*Inställningar · nytta låg · insats S · bugg · prioritet 40*

**Problem.** 'Glöm inlärda rullningar' ger toasten 'Rullprovet gäller', men något rullprov finns inte längre (README). Knappen säger inte vilket fordon den gäller. Värdena A och C syns bara som tooltip, som inte går att se på en telefon. Under körning står bara 'rullkurva · justerad'.

**Förslag.** Ändra toasten till 'Inlärningen för Personbil är borttagen. Typvärden används tills appen lärt sig igen.' och knappen till 'Glöm personbilens rullningar'. Visa framsteget som text: 'Inlärt av 4 rullningar – säkrare efter cirka 10'. Ta bort ordet 'justerad'.

**Bevis.** js/app.js:2209–2228 (toast och title), js/app.js:1585. README.md:29. light-05-settings-full.png (BILENS RULLNING).

**Vid kontroll.** Toasten säger 'Rullprovet gäller' (js/app.js:2227), och A och C visas bara som title (2216). Knappen nämner inte fordonet. Rullprov togs bort (README:29), men gamla användare kan ha ett sparat (README:146), så texten stämmer bara för dem. Inlärningen visas redan som text, 'Inlärt av N rullningar.' (js/app.js:2212). Bara 'säkrare efter cirka 10' är nytt. 'rullkurva · justerad' (1585) är dokumenterat beteende i README:148, så att ta bort ordet kräver att README uppdateras och att man tar ställning.

**Medvetet beslut som omprövas.** README.md:148 beskriver 'rullkurva · justerad' som avsiktlig visning av live-justeringen.

## T6 Grund för att kunna göra om gränssnittet

Nästan all UI-logik ligger i js/app.js (3 182 rader) med globalt tillstånd och lyssnare som binds vid import. Det saknas router, UI-tester och skärmbildsskript, och körvyns delar finns på sju ställen i koden. Det här behövs innan en visuell omdesign, annars kommer regressioner.

<a id="ui-16"></a>
### UI-16 Lägg ett skärmbildsskript och fasta UI-tillstånd i repot

*Kod · nytta hög · insats M · teknisk skuld · prioritet 16*

**Problem.** Skärmbilderna i docs/screenshots är inaktuella. De visar till exempel ett expertläge som inte längre finns och saknar sex av sju visningar. Det finns inget skript för att ta nya. Ett visst läge (Rullar, Släpp nu, Pausad i en viss visning) går inte att nå utan att vänta i realtid, och sökning och översikt beror på nätet. Utan det här kan ingen omdesign jämföras före och efter.

**Förslag.** Lägg till tools/shots.mjs (npm run shots) som tar alla skärmar i 390×844 och 844×390, ljust och mörkt tema. Lägg till en testkrok, ?demo=drive&mode=coasting&instr=block&theme=dark, som återanvänder previewDrive, och window.__bromsfri.simStep(n). Mocka nätet med page.route och fixturer. Ta också bilder vid 150 % text.

**Bevis.** git log docs/screenshots. js/store.js:27 (expertDrive). js/app.js:761–773 (simuleringen går på väggklocktid), js/app.js:3058–3074 (previewDrive bygger redan en fast vy). light-04-home-search.png (ingen träff, beroende på nätet).

<a id="ui-17"></a>
### UI-17 Kör UI-röktester och visuell jämförelse i CI

*Kod · nytta hög · insats M · teknisk skuld · prioritet 17*

**Problem.** Alla 26 testfiler testar logik. Inget test laddar index.html eller app.js, och pages.yml kör bara npm test. Fel som att ✕ hamnar utanför skärmen, den tomma miniatyren och att bakåt lämnar appen upptäcks därför först av föraren.

**Förslag.** Lägg till test/ui/*.spec.mjs med Playwright i ett eget CI-jobb. Röktester: första start → Hem; svep genom alla visningar utan pageerror; ✕ inom skärmen med kurvskylt vid 360 px; håll in ✕ → sammanfattning; bakåt under körning lämnar inte körvyn. Lägg till toHaveScreenshot för fem nyckellägen i stående och liggande, ljust och mörkt tema, med tillstånden från UI-16.

**Bevis.** test/*.test.mjs (inget använder document; pages.test.mjs läser bara filer som text). .github/workflows/pages.yml.

<a id="ui-21"></a>
### UI-21 Samla körvyns delar i ett register

*Kod · nytta hög · insats M · teknisk skuld · prioritet 21*

**Problem.** En visning eller modul finns på minst sju ställen: VIEW_OPTIONS och VIEW_LABELS, markup, applyDriveView, if-kedjan i renderDrive, EDIT_TARGETS och PART_NAMES, sizeInstr, renderThumb och CSS. Släppvyerna glömdes redan i miniatyren (UI-12). README beskriver körvyn som byggd av delar, men i koden finns ingen sådan enhet, så varje omtag av körvyn (UI-19, UI-23, UI-24) blir långsamt och lätt att göra fel i.

**Förslag.** Skapa js/drive/parts.js med en post per del, till exempel {key:'instr', value:'block', el, label, editName, render(view, ins), size(box), thumb}. applyDriveView, renderDrive, sizeInstr, renderEditUi och renderThumb loopar över registret. Lägg till ett test som kräver render, thumb och label för varje värde i VIEW_OPTIONS.

**Bevis.** js/profiles.js:9, 20. index.html:198–330. js/app.js:2708–2736, 1568–1574, 2791–2795, 1768–1796, 2931–2936. css/app.css:216–231.

<a id="ui-22"></a>
### UI-22 Bryt ut instruction() till en ren, testad modul

*Kod · nytta hög · insats M · teknisk skuld · prioritet 22*

**Problem.** Det föraren läser ('Släpp om', 'Släpp nu', 'Rullar', avstånd) räknas fram i instruction() och renderDrive(), som läser direkt från de globala objekten drive (cirka 58 fält som blandar sensorer, logg och UI-flaggor) och plan. Förhandsvisningen skriver över den globala planen. Texterna i UI-05, UI-06 och UI-18 går därför inte att ändra säkert eller testa.

**Förslag.** Flytta logiken till js/drive/instruction.js med signaturen instruction(view, {approachDist, now, flashUntil, coastStart, free}), och skriv enhetstester för alla lägen. Dela drive i driveSession och driveUi. Förhandsvisningen får en egen plan som argument. Gör detta före eller tillsammans med UI-05.

**Bevis.** Kontrollerat: js/app.js:1512–1557 (instruction läser drive.flashUntil, drive.coastStart och plan). js/app.js:542–545 (drive), 549–613 och 3056–3091 (previewDrive/endPreview byter global plan).

<a id="ui-33"></a>
### UI-33 Dela upp js/app.js per skärm och ta bort sidoeffekter vid import

*Kod · nytta hög · insats L · teknisk skuld · prioritet 33*

**Problem.** js/app.js har 3 182 rader, cirka 210 toppnivåfunktioner och 72 addEventListener som körs vid import. Alla skärmar delar globala variabler. Filen kan inte importeras utan DOM, så ingen UI-logik är testbar, och varje UI-ändring kräver att man har hela filen i huvudet.

**Förslag.** Dela upp i steg utan att ändra beteendet: js/ui/nav.js, js/screens/{home,settings,logs,privacy,customize,overview,summary}.js och js/drive/{render,edit,preview}.js. Varje modul exporterar init(), som main.js anropar. Börja med logs, privacy och settings och ta körvyn sist. Bör vara klart innan den visuella omdesignen (UI-19, UI-29) börjar på allvar.

**Bevis.** js/app.js:1–3182, där avsnittsrubrikerna på rad 58, 110, 119, 144, 541, 719, 776, 1960, 2010, 2242, 2655, 2788, 2995, 3053 och 3097 redan visar uppdelningen. test/pages.test.mjs:27 läser bara app.js som text.

**Vid kontroll.** 3182 rader och 72 addEventListener stämmer, och avsnittsrubrikerna finns på exakt de angivna raderna. Antalet funktioner är för högt: 156 function-deklarationer och 6 pilfunktioner på toppnivå, alltså cirka 160, inte 210. test/pages.test.mjs:26–27 läser app.js som text. Projektet har redan mönstret med logik utan DOM (js/profiles.js 'Ren logik utan DOM, så att den går att testa i Node'), så förslaget följer en befintlig linje.

<a id="ui-34"></a>
### UI-34 Gemensamma UI-komponenter för listrader, tomlägen och val

*Kod · nytta medel · insats M · teknisk skuld · prioritet 34*

**Problem.** Listrader byggs för hand med createElement, innerHTML och esc på minst fem ställen. Tomlägen är fria HTML-strängar, och CSS har sex varianter av rader och val. Varje tryck på ett piller i Anpassa bygger om hela formuläret, och då tappas fokus. Radera-knappen i loggarna står kvar på 'Tryck igen för att radera'. Varje visuell ändring måste därför göras på många ställen.

**Förslag.** Skapa js/ui/components.js med listRow, emptyState, choiceGroup (som bara byter aria-checked) och confirmButton (som återställs efter 3 s). Samla CSS i .list-row och .choice, med samma valda tillstånd överallt (i dag har fordon bock, tema accentfyllt segment och körvyn bläckfyllda piller).

**Bevis.** js/app.js:280–284, 313–318, 451–453, 740–744, 2066–2096, 3007–3051, 2813–2835, 2089–2090. css/app.css:168, 183, 237, 247, 260, 269, 286.

<a id="ui-35"></a>
### UI-35 Samla färger, textstorlekar och mått i tokens, även i canvas

*Kod · nytta medel · insats M · teknisk skuld · prioritet 35*

**Problem.** CSS:en har 61 hex-värden, varav flera utanför :root, 23 textstorlekar, sju radier och 516 px-värden mot 11 rem. mapview.js har 28 hårdkodade färger från ljust tema (KIND_COLOR syns fel i mörk ruttöversikt), och speedgraph.js har en gammal blå reservpalett. --radius, --warn-bg och --zone-yellow används aldrig. Följden blir att mörkt tema och omdesignen i UI-08 och UI-19 missar ställen.

**Förslag.** Inför en typskala (--fs-*), en avståndsskala och tre radier, med rem för text. Lägg alla canvasfärger i en gemensam theme() som läser tokens, och ge kartans måltyper tokens per tema. Ta bort de oanvända variablerna, och lägg till en stylelint-regel mot hex utanför :root.

**Bevis.** css/app.css:14–50, 221–222, 328–342. js/mapview.js:10–11, 184–206, 247. js/speedgraph.js:81–82, 229–230. dark-13-overview.png.
