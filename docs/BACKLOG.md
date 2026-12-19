# Backlogg

Önskemål som ska göras. Stryk eller flytta en punkt när den är klar.

Listan har ägarens önskemål (B-01–B-05) och punkterna från granskningen av gränssnittet (UI-01–UI-46). Önskemål 6 ingick i UI-01 och är klart. Bevis för UI-punkterna (skärmbilder och fil:rad) och rättelserna från kontrollen finns i [backlogg/README.md](backlogg/README.md).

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
- Punkter som görs tillsammans i samma workflow (till exempel UI-05 och B-01, eller UI-19 och UI-08) delar på förstå-steget och blir billigare än summan.

## Översikt

| # | Punkt | Område | Nytta | Insats | Tokens | Typ |
| --- | --- | --- | --- | --- | --- | --- |
| 47 | [UI-43](#ui-43) Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext | Genomgående | medel | M | 1 M | teknisk skuld |
| 48 | [UI-40](#ui-40) Rätta inaktuella texter om rullprov och visa inlärningen | Inställningar | låg | S | 0,2 M | bugg |
| 49 | [UI-42](#ui-42) Skärmläsare och rörelse: aria-live vid lägesbyte och reduced-motion i släppljuset | Körvyn | låg | S | 0,25 M | förbättring |
| 50 | [UI-45](#ui-45) Återuppta bara en pågående körning, inte en gammal ruttöversikt | Genomgående | låg | S | 0,2 M | bugg |
| 51 | [UI-46](#ui-46) Visa alternativa rutter jämförda på hur mycket man kan rulla | Ruttöversikt | låg | L | 3 M | ny funktion |
| 52 | [UI-44b](#ui-44b) Förhämta rutten för favoriterna när positionen är känd | Hem | låg | S | 0,2 M | förbättring |
| 53 | [UI-37b](#ui-37b) Fler gator i ruttöversiktens bakgrund | Ruttöversikt | låg | S | 0,3 M | förbättring |

**Summa:** ca 5,15 M tokens för de 7 punkter som är kvar, med Ultracode: 1 M för medel nytta, 4,15 M för låg nytta.

## Nytta medel, insats M

<a id="ui-43"></a>
### 47. UI-43 Gör texten skalbar utanför körvyn och testa körvyn med 150–200 % systemtext

*Genomgående · nytta medel · insats M · ca 1 M tokens · teknisk skuld*

**Gjort hittills.** -apple-system-body bakom @supports, text i rem via typskalan (UI-35), gränsskylten växer i em (64 px vid 150 %, 85 px vid 200 %), foten och resmålet bryts på högst två rader, blocksiffran krymps så att den ryms (fitBlockNum), kortet för nästa mål bryts på ordgräns med avståndet på egen rad, Rullar-kortets '→ 50 km/h' stannar i kortet, kartans text och symboler skalas med rotens storlek (scaledFont), skärmbilder vid 130/150/200 % i tools/shots.mjs och röktester vid 200 % för ring, block och karta.

**Kvar.** Inställningarna vid 150–200 %: radernas titel och undertext överlappar, temaväljaren och rubriken i listen flödar över i sidled. I körvyn vid 200 % (360 px): farten '70 km/h' hamnar under verktygsknapparna i karta, Värden-rutorna visar 'SN…'/'LU…' och '54 km/h' går in i '12:40', Rullar-kortets rubrik klipps med …, kartan i karta-vyn trycks ihop till nästan ingenting, och i liggande läge hamnar foten under skärmen vid 150–200 %. Röktesterna vid 200 % saknar tidslinje och mätare.

**Problem.** All text är satt i px, så appen följer inte Dynamisk text på iPhone. På Android vid 150 % bryts körvyn: '70' går utanför gränsskylten och nästa mål och foten kapas. Canvastexten skalas aldrig.

**Förslag (kvar).** Låt inställningsraderna och temaväljaren bryta rad och växa i höjd vid stor text. Ge fartraden i körvyn plats under knapparna (eller flytta ned den) och låt Värden-rutorna gå till två rader eller färre kolumner vid stor text. Ge liggande läge en layout där foten ryms. Utöka röktesterna vid 200 % med tidslinje, mätare och inställningarna.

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

<a id="ui-44b"></a>
### 52. UI-44b Förhämta rutten för favoriterna när positionen är känd

*Hem · nytta låg · insats S · ca 0,2 M tokens · förbättring*

**Problem.** Rest från UI-44 (och tidigare UI-25): ett tryck på en favorit väntar på ruttberäkningen, fast målet är känt i förväg.

**Förslag.** När Hem visas och positionen är känd, hämta rutten till de första favoriterna i bakgrunden (bara på nät, med en enkel cache per mål och startpunkt), så att ruttöversikten öppnas direkt.

Bevis: [backlogg/README.md](backlogg/README.md#ui-44)

<a id="ui-37b"></a>
### 53. UI-37b Fler gator i ruttöversiktens bakgrund

*Ruttöversikt · nytta låg · insats S · ca 0,3 M tokens · förbättring*

**Problem.** Rest från UI-37. Bakgrunden ritas ur den OSM-data som redan hämtas, men i ruttläge hämtar `overpassQuery` (js/osm.js) bara vägar med maxspeed-tagg, rondeller och skyltnoder i celler på ca 500 m längs rutten. Kartan visar därför få gator utöver rutten, och föraren ser sämre om rutten går den väg hen tänkt sig.

**Förslag.** Hämta alla körbara vägar (DRIVABLE, som `networkQuery` gör) i ruttens celler, gärna med lite större marginal, från samma Overpass-tjänst och med samma cache. Ingen ny kartleverantör. Håll svaret litet (bara geometri, namn och vägklass för vägar utan gräns).

Bevis: [backlogg/README.md](backlogg/README.md#ui-37)

## Nytta låg, insats L

<a id="ui-46"></a>
### 51. UI-46 Visa alternativa rutter jämförda på hur mycket man kan rulla

*Ruttöversikt · nytta låg · insats L · ca 3 M tokens · ny funktion*

**Problem.** Appen visar alltid exakt en rutt, fast hela idén är att välja en väg där man kan rulla.

**Förslag.** Begär 2–3 alternativ från ORS och visa dem som flikar, med tid, sträcka och antal ställen där bromsen kan behövas. Gör det efter UI-25 och UI-37.

Bevis: [backlogg/README.md](backlogg/README.md#ui-46)

## Klart

- UI-01 Håll ✕ (Avsluta) alltid synlig i körvyns topprad (önskemål 6). Körvyns topprad är ett rutnät med knapparna i en fast högerkolumn, och under 340 px får knapparna en egen rad så att farten syns. Fart och knappar flyttas inte när skyltar kommer och går. Verktygsraden på hem kortar ett långt fordonsnamn med …, så inställningsknappen får plats. Raderna på de andra skärmarna (tillbaka och rubrik) får plats ner till 240 px.
- UI-02 Visa när GPS:en tystnar i stället för att frysa instruktionen
- UI-04 Lås pennläget och svepet under färd och rensa toppraden
- UI-07 Ta bort taket på ringens storlek och gör helskärm meningsfull
- UI-08 Höj kontrasten för lägesfärger, linjer och ringspår
- UI-09 Läsbar text i körvyn: Jost, golv på 16 px och bort med 'SEDAN'
- UI-10 Radera allt: behåll raderingsnycklarna och radera även rådatan
- UI-11 Visa delningskortet även när körningen når målet
- UI-13 Spara Körvyn direkt i stället för att kasta ändringarna
- UI-14 Låt inte sökningen misslyckas tyst och visa när nätet saknas
- UI-27 Prova en simulerad körning på den tomma hemskärmen
- UI-03 Bakåtgesten följer webbläsarens historik (utom enter/leave för alla skärmar, som flyttats till UI-33)
- UI-05 Gör kommandot störst vid släppet och låt siffran bara betyda en sak (utom att ringen blir avvikelsemätare för fort/rätt: ringen är fylld under rullningen; flyttad till UI-47)
- B-01 Tid i stället för sträcka till släppet
- UI-06 Ge 'broms kan behövas' ett eget element och ett skäl
- UI-16 Lägg ett skärmbildsskript och fasta UI-tillstånd i repot (mockat nät för sök, översikt och sammanfattning flyttat till UI-17)
- UI-17 Kör UI-röktester i CI, visuell jämförelse och mockat nät i skärmbilderna
- UI-18 Låt körvyn reagera på vad föraren gör: 'Släpp nu' tills släppt och kvitto på varje signal
- UI-19 Eget färgsystem för körlägena, skilt från accenten och lika i alla visningar (avvikelsemätaren i Rullar från UI-05 är flyttad till UI-47)
- UI-20 Skilj på 'inget framför' och 'vet inte': okänd gräns, saknad vägdata och trafikljus
- UI-47 Ringen i Rullar som avvikelsemätare: för fort eller rätt fart mot rullkurvan
- UI-21 Samla körvyns delar i ett register
- UI-12 Rätta den tomma miniatyren för Fartmätare, Rullkurva och Släppljus (gjord i UI-21: egna miniatyrer t-meter, t-zon och t-light och test per visning)
- UI-22 Bryt ut instruction() till en ren, testad modul (instruction() i js/drive/instruction.js med enhetstester; att dela drive i driveSession och driveUi och att ge förhandsvisningen en egen plan är inte gjort, flyttat till UI-33)
- UI-23 Färre instruktionsvisningar med ett gemensamt språk (svepet Ring, Släppljus, Karta; samma rubrik överallt; resten i UI-48)
- UI-48 Ring och Block som en visning (Stor), blockets etiketter och rullkurvans axlar
- UI-25 Ruttöversikten: rita rutten direkt, visa laddningen i steg och stanna kvar vid fel (förhämtning av rutt för favoriter flyttad till UI-44b)
- UI-28 Sammanfattningen som återkoppling på körningen (minikarta med släpp-punkter, en rad per signal med utfall och reaktionstid, sena släpp och bromsvarningar, inlärningsraden och jämförelse med förra körningen till samma mål; "Kör tillbaka" gjordes i UI-49)
- UI-49 Knappen 'Kör tillbaka' i sammanfattningen
- UI-29 Dela upp Inställningar i en kort huvudsida, undersidor och Avancerat
- UI-30 En redigerare för körvyn, i den riktiga förhandsvisningen och med bilder på visningarna
- UI-24 Ge körvyn en egen layout för liggande telefon
- UI-33 Dela upp js/app.js per skärm och ta bort sidoeffekter vid import (12 steg: js/screens/*, js/ui/nav.js, js/drive/{render,edit,preview,state}.js; förhandsvisningen med egen plan, leave i navigeringen, drive delat i driveSession och driveUi)
- UI-26 Gör siffrorna och grafen i ruttöversikten begripliga
- UI-31 Förhandsvisningen visar Värden som de blir utan OBD-dosa
- UI-32 OBD-kortet utan Bluetooth: neutral ram och Kräver Chrome på Android, Diagnostik hopfälld
- UI-38 Tryckytor på minst 44 px i körvyn och i reglagen
- B-05 Vad sparas om man kör 10 km/h långsammare (eller snabbare)?
- UI-15 Flytta toasten från knapparna och ge fel en åtgärd
- UI-34 Gemensamma UI-komponenter för listrader, tomlägen och val (choiceGroup, emptyState, confirmButton, listRow för sökträffarna; gemensam CSS .list-row/.choice och resterande listrader är kvar i UI-34b)
- UI-34b Gemensam CSS för rader och val (.list-row/.choice) och resterande listrader
- UI-35 Samla färger, textstorlekar och mått i tokens, även i canvas
- UI-36 Mina körningar på hemskärmen och loggexporten som en enkel lista
- B-02 OBD-dosan ansluter av sig själv
- UI-39 Pålitligt ljud och en släpp-signal som inte avbryts
- B-03 Visa alla repliker som läses upp
- UI-41 Ruttöversikten i två kolumner i liggande läge
- UI-44 Favoriter och senaste: korta namn, ikon, avstånd, stjärna och Ångra (förhämtning av rutt för favoriter flyttad till UI-44b)
- B-04 Graf: hastighet mot momentan bränsleförbrukning
- UI-37 Ruttöversikten: begripliga markörer (A, flagga, skyltformer, kurvetiketter, trafikljus) och dämpad vägbakgrund med zoom och panorering (fler gator flyttat till UI-37b)
