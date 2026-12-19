# Bromsfri körning

Webbapp som säger till när du ska släppa gasen, så att bilen rullar ner till rätt fart före stopplikt, väjningsplikt, kurvor, rondeller och sänkta hastighetsgränser – utan att bromsen behövs.

> **Bromsen används alltid vid behov.** Appen planerar bara för det som finns på kartan, inte för bilen framför, fotgängare, köer eller rött ljus: trafikljus räknas som gröna.

## Så fungerar det

1. **Rutt** hämtas med höjddata från OpenRouteService (HeiGIT), via utvecklarens server (se *Nyckeln till OpenRouteService* nedan).
2. **Vägdata** längs rutten hämtas från OpenStreetMap via Overpass: `maxspeed`, trafikljus, stopp- och väjningsplikt och rondeller.
   - Rutten delas i rutor på ca 500 m som sparas i telefonen i 30 dagar. De första 3 km hämtas först i egna, små anrop; därefter går Starta att trycka på och resten hämtas i bakgrunden. När den kommer läggs stopp, väjning och gränser längre fram till i den pågående körningen (händelsen `osm-complete` i körloggen).
   - Har början inte kommit inom 15 s (t.ex. när alla servrar hänger) går det ändå att starta, med bara kurvor; vägdata läggs till om den kommer.
   - Anropen sprids över tre Overpass-servrar, upp till tre samtidigt. Svarar en server inte inom 5 s (2,5 s för början av rutten), eller svarar med fel, skickas samma fråga till nästa server och första svaret används.
3. **Fartmål** byggs: stopplikt = 0 (stopp), väjningsplikt ≈ 20 km/h (inget stopp), trafikljus = inget mål (räknas som grönt; de visas ändå i körvyn och översikten), rondell ≈ 25 km/h, kurva = √(a_lat · R), ny lägre gräns = gränsen. I ruttöversikten visas antalet trafikljus som *N trafikljus (räknas som gröna)*, med neutral grå punkt. På kartorna ritas trafikljusen inte ut.
4. **Fysikmodell** för rullning med släppt gas: `a(v, s) = A + C·v² + g·θ(s)`, där θ är lutningen ur ruttens höjddata. A och C lärs in under körning (se nedan). Från början används typvärden från en verklig bil (A = 0,15 m/s², C = 0,00025 1/m: ca 0,2 m/s² vid 70 km/h och 0,3 m/s² vid 110 km/h på plan väg).
5. **Släpp-punkt**: appen räknar baklänges från varje fartmål. Det mål som kräver tidigast släpp styr, och signalen ges 1–2 s (reaktionsmarginal) före släpp-punkten.
6. **Fart utan broms** (`buildEnvelope` i `js/physics.js`): en fartkurva för hela rutten, räknad i ett pass baklänges. Vid varje punkt är den den högsta farten från vilken bilen når alla fartmål framåt bara genom att släppa gasen, och den ligger aldrig över gränsen + 4 km/h. Den som håller sig under kurvan och släpper gasen när kurvan nås behöver i teorin aldrig bromsa. I ruttöversikten heter grafen över kurvan *Så fort du kan köra och ändå bara rulla*.
   - Sänkta gränser behöver inga egna mål: taket sjunker och kurvan rullar ner dit. En kurvas fart gäller hela kurvan (från insläppet till `sEnd`); sammanslagna slingriga sträckor håller den lägsta farten hela vägen, som signalen. Där gränsen är okänd är taket 120 km/h (för lastbil fordonets högsta fart).
   - Kurvan är teoretisk (ett experiment) och följer rullmodellen också i nedförsbackar: där rullningen ökar farten måste bilen vara långsammare före backen, och före en lång, brant backe kan kurvan gå nästan ner till noll. Där även en stillastående bil rullar fortare (brantare än ca 1,5 %) är kurvan noll och sträckan visas röd: där går det inte utan broms.
   - Kurvan visas under kartan i ruttöversikten och som en bred, ljusblå linje (*bromsfri*) bakom rullkurvan i fartgrafen. Den räknas om när vägdata kommer in eller rullmodellen lär sig nya värden. Signalerna under körning styrs än så länge av släpp-punkterna ovan.

## Kom igång

- Öppna sidan i Chrome (Android) eller Safari (iPhone) och installera den. På Android och i Chrome/Edge på datorn visar startsidan en knapp *Installera*; på iPhone visar den hur man väljer *Dela → Lägg till på hemskärmen*. Samma ruta finns under Inställningar så länge appen inte är installerad. Installerad startar appen i helskärm och öppnas utan täckning.
- Första gången visas säkerhetsinformationen och sedan fordonsvalet (se *Fordon, körvy och tema*); därefter kommer man direkt till startsidan. Inga frågor om samtycke ställs i förväg: efter en körning frågar sammanfattningen om man vill skicka den (se *Samtycke och integritet*). Säkerhetsinformationen finns sedan under Inställningar → Om → Säkerhetsinformation.
- Sökning och rutter fungerar direkt, utan konto eller nyckel (se nedan).
- **Dela med vänner:** *Inställningar → Om → Dela appen* delar en länk till appen. Gamla länkar med `?key=…` eller `#key=…` fungerar fortfarande: nyckeln tas bort ur adressfältet och används inte.
- Plats frågas första gången man söker ett mål eller startar en körning; rörelsesensorerna (iPhone) när körningen startar.
- Det finns inget rullprov att göra: appen lär sig hur bilen rullar under körning.

## Nyckeln till OpenRouteService

Rutter och adressökning kommer från OpenRouteService, som drivs av HeiGIT. Nyckeln finns i utvecklarens server, samma Worker som The Driver använder ([apps-backend](https://github.com/paokarlsson/apps-backend), `src/ors.js`). Appen skickar sina anrop dit (`/ors/bromsfri/…`, se `js/api.js`), och servern lägger till nyckeln och skickar dem vidare till `api.heigit.org`.

- **Vad som passerar servern:** söktexten, positionen som sökningen utgår från, och rutternas start och mål. Servern sparar inget av det. Det står också under *Inställningar → Integritet och körningar*.
- **Kvoten** gäller nyckeln och delas av alla som använder appen. Är den slut, eller kommer det för många anrop från samma telefon (högst 60 i minuten), säger appen att rutttjänsten har för många anrop just nu.
- **Äldre versioner** bad varje användare om en egen nyckel. Den tas bort ur telefonen när appen startar (`bromsfri.orsKey`).
- **Servern måste ha nyckeln** innan den här versionen av appen publiceras: `npx wrangler secret put ORS_API_KEY` och `npx wrangler deploy` i apps-backend. Annars hittar appen ingen rutt.

## Simulerade körningar

Sex kortare rutter i och kring Östersund finns sparade i `data/rutter/ostersund/` (2,7–22,8 km, från Stortorget till sjukhuset, Lugnvik, Frösö kyrka och Brunflo, Odenskog–Torvalla och Frösö kyrka–Orrviken). De hämtades från Valhalla (FOSSGIS, `valhalla1.openstreetmap.de`): rutt, höjd och, per vägdel, hastighetsgräns, rondell och trafikljus ur OpenStreetMap. Attributen är omgjorda till samma OSM-form som Overpass ger (vägar med `maxspeed`, `junction=roundabout`, noder med `highway=traffic_signals`), så att `assignLimits` och `buildTargets` används som vanligt. Gränsen är känd på 74–100 % av vägen. Stopp- och väjningsplikt saknas. `index.json` listar rutterna.

- **I appen:** *Inställningar → Avancerat → Simulera körning*. Välj takt (1×, 2×, 4× eller 10×) och rutt; ruttöversikten visar fart utan broms, och *Starta simulering* kör rutten i den vanliga körvyn. Föraren är `RealCar` (`js/sim.js`): håller gränsen med egen marginal, tar kurvor med högst 0,25 g, släpper gasen vid appens signaler i ca 85 % av fallen och kör på grönt vid trafikljusen, som appen räknar med. Sensorer, OBD, rullningsinlärning, gyroaxel, bränslemodell och körlogg är avstängda, så simuleringen påverkar inte bilens värden och sparas inte.
- **Som skript:** `npm run simulate` (`tools/simulate.mjs`, kärnan i `js/simrun.js`) kör varje rutt flera gånger med två sätt att säga till föraren och skriver en tabell: dagens släpp-signaler (`signal`) och fart utan broms (`kurva`: släpp när farten når kurvan 1,5 s framåt där kurvan ligger under taket, och rulla mot kurvans lägsta punkt; gasa igen 4 km/h under kurvan). Tabellen visar tid, medelfart, antal signaler, inbromsningar som sänker farten minst 5 km/h, bromsenergi (kJ per ton bil), andel av sträckan med släppt gas och andel över fart utan broms. `--route <id>`, `--seeds <n>` och `--json` finns.

## Analys av körloggar

`tools/analys/` är ett Python-verktyg som läser appens körloggar och letar mönster i dem: förbrukning, släpp-signaler, rullmodellen, kurvor, mätningens kvalitet, bilens värden, vägens skakningar, stopp och platser. Varje kommando skriver en tabell och sparar diagram som bilder.

```sh
pip install -r tools/analys/requirements.txt
python3 tools/analys/analys.py list
```

Loggarna läggs i en mapp utanför repot (de innehåller positioner). Kommandon, kolumner och förbehåll står i `tools/analys/README.md`, och `tools/analys/IDEER.md` listar vad som går att undersöka och med vilket kommando. Verktyget följer inte med när appen publiceras.

## Fordon, körvy och tema

**Fordonet** väljs första gången, direkt efter säkerhetsinformationen: *Vad kör du?* visar tre stora knappar med enfärgade bilder (*Personbil*, *Lastbil* med släp, *Övriga*), och ett tryck väljer och går vidare till startsidan. Därefter är fordonet förvalt (`bromsfri.vehicle`). Startsidan visar det som en liten bild uppe till höger; ett tryck där öppnar *Inställningar → Fordon*, där fordonet byts med ett tryck. Bilderna är SVG-symboler i `index.html` (`#v-bil`, `#v-lastbil`, `#v-ovriga`) i textfärgen, med fönster och fälgar som urtag i bakgrundens färg (`--cut`).

- **Övriga** (skåpbil, husbil, buss …) planerar som en personbil men lär sig sina rullningar för sig (nyckeln `other` i `coastLearn`) och utgår från typvärdena, inte från ett gammalt rullprov med bilen.
- **Körvyn** hör till fordonet: varje fordon har en egen (`bromsfri.profiles`, en profil per fordon med fordonets id). *Inställningar → Körvyn* visar en miniatyr, fordonet, en sammanfattning och knappen *Redigera körvyn*, som öppnar förhandsvisningen på testvägen direkt i pennläget (UI-30). Varje ändring där sparas direkt i fordonets körvy, och när förhandsvisningen stängs med ✕ visar Körvyn miniatyren med ändringen. *Återställ till standard* tar tillbaka fordonstypens standardvy, och toasten erbjuder *Ångra*.
- **Tema** gäller hela appen och väljs under Inställningar: *Matcha system* (standard, följer telefonens ljusa eller mörka läge och byter direkt när telefonen byter), *Ljust* eller *Mörkt* (`bromsfri.theme`).
- **Inställningar** är en kort lista: Fordon, Körvyn, Ljud och röst (med *Testa*), Tema; under *Körning*: Körstil (reaktionsmarginal, kurvor, målfart för väjning och rondell, *Återställ standard* med *Ångra*; rösten påverkas inte) och OBD-dosa med status; under *Data och om appen*: Integritet och körningar, Säkerhetsinformation, Avancerat och Dela appen. Huvudsidan får plats på en skärm (360×780). *Avancerat* innehåller fordonets rullning, simulering, export av körningar (JSON) och sist *Radera allt i telefonen*. Varje undersida är en egen skärm, så bakåt går tillbaka till listan (`js/settingsummary.js` ger radernas sammanfattningar).
- **Äldre versioner** hade fria profiler (*Bil – vardag*, *Lastbil – lång tur*, *Kvällskörning* och egna) och en vald profil. Vid start blir den valda profilens fordon valt och dess körvy fordonets körvy, så fordonsvalet visas inte för den som redan använt profiler (`migrateProfiles`). Profilernas tema (och *Efter klockan*) används inte längre.

**Körvyn** byggs av delar som väljs i pennläget, i den riktiga förhandsvisningen på en testväg (*Inställningar → Körvyn → Redigera körvyn*) eller i körvyn när bilen står still:

| Del | Val |
| --- | --- |
| Instruktion | Stor · Tidslinje · Karta · Fartmätare · Rullkurva · Släppljus (i svepet: Stor, Släppljus, Karta) |
| Fart och gräns | Stor · Liten |
| Nästa mål | Bara nästa (kortet *→ Kurva 24 km/h · 1,8 km*, bara när nästa mål ligger inom ca 1 km från det som instruktionen visar) · Lista (tre mål med avstånd) · Av |
| Höjdprofil | På (2 km framåt för bil, 5 km för lastbil, med släpp-punkt och mål) · Av |
| Värden | Gas och varvtal (en rad) · Rutor (1–4 valfria fält, standard gas, förbrukning och varvtal; utan sparad OBD-dosa snittfart, körtid och lutning) · Av. Utan dosa visas Gas och varvtal som rutor. |
| Liten karta | På · Av |
| Mätdata | Fartkurva · G-platta · Av |

Delarna finns samlade i ett register i `js/drive/parts.js` (UI-21): en post per visning (`INSTR_PARTS`: element, ritfunktion, storleksregel och miniatyr) och per modul (`MODULE_PARTS`: element per val och namn i pennläget). `applyDriveView`, `renderDrive`, `sizeInstr`, pennläget och miniatyren i *Körvyn* läser registret, så en ny visning läggs till på ett ställe plus markup, ritfunktion och CSS. Alla sex visningar har en egen miniatyr. `test/parts.test.mjs` kräver element, ritfunktion, etikett och miniatyr för varje värde i `VIEW_OPTIONS`.

Instruktionen tar den höjd som blir över när de valda delarna fått plats: ringen blir så stor som utrymmet tillåter (minst 140 px, högst bredden och höjden minus 8 px), och texten i den växer med, blockets siffra 40–96 px (`instrSize` i `js/profiles.js`). *Stor* visar ringen, men blocket när instruktionen får under 170 px höjd (många moduler på) eller i liggande helskärm (`bigLayout` i `js/profiles.js`, UI-48). Sparade körvyer med den gamla visningen Block blir Stor, och lastbilens standard är Stor. I blocket har förloppsraden en etikett under sig (*till släpp*, *kurva om 110 m*, vid sen signal *sent – släpp nu*), vid släpp står bara *SLÄPP* utan rubrik ovanför, under rullningen upprepas inte *Rullar* som rubrik, och *kvar till målet* visas inte. I det kompakta blocket (t.ex. många delar på, eller liggande helskärm) får etiketten inte plats under raden och står i stället som rubrik under rullningen och vid sen signal (*Kurva om 110 m → 22 km/h*, *Sent – släpp nu SLÄPP*) (`blockText` i `js/drive/instruction.js`). När gasen ska släppas nu blir blocket, tidslinjens kort och kartans kort fyllda.

**Släppvyerna** (`js/slappvy.js`) ritas på en canvas med samma rullkurva som fartgrafen och samma lägesfärger som resten av körvyn: oliv före släpp, senap snart, lera släpp och för fort, grafit rulla. Överst står samma stora rad som ringen säger: *Släpp om 8 s*, *Släpp nu*, *Rullar · kurva om 110 m*, *Pausad*, *Framme* (`instrLine` i `js/drive/instruction.js`, UI-23); i släppljuset står den i mitten under lamporna. Under raden står en mindre rad (`instrSub`): målet före släpp, skälet när det brådskar, och på fri väg och utan rutt samma text om vägen framför som i blocket (UI-20). Fartmätaren upprepar inte i mitten det som redan står i raden överst, och i en låg canvas (under 140 px, t.ex. med många delar på) ritas bara raden överst. Ingen text i släppvyerna säger *Gasa*.
- *Fartmätare*: visaren är farten och ett lerfärgat märke rullkurvans fart där bilen är. Märket sjunker mot visaren; när de möts ska gasen släppas, och sedan ska visaren följa märket. Ytan mellan dem är grön när det finns marginal och lerfärgad när bilen går för fort.
- *Rullkurva*: rullkurvan med bromszon (röd yta ovanför) och rullzon (grön under), din fart som linje och bilen som en prick i fasens färg. Axeltal och etiketter (*bromszon*, *rullzon*, *mål*, *släpp*) är 14 px, och y-axeln börjar vid lägsta relevanta fart i steg om 25 km/h med minst 50 km/h spann (`zonAxis` i `js/slappvy.js`, UI-48).
- *Släppljus*: tio lampor som tänds en i taget de sista 8 sekunderna före släppet (oliv, senap, lera) och blinkar när gasen ska släppas. Efter släppet blir raden ett vattenpass: de två mittlamporna (grafit) betyder att farten följer rullkurvan, ljuset flyttar en lampa per 3 km/h åt höger (lera, för fort) eller vänster (senap, för långsamt).
- Har vyn mer än 400 px höjd visar fartmätaren och släppljuset också en stapel längst ner med sträckan före släpp (oliv) och att rulla (grafit) fram till målet.

**Lastbil** (välj *Lastbil* under Inställningar → Fordon) ställer in totalvikt, släp och högsta fart (80 eller 90 km/h) direkt under fordonen. Då gäller:

- Kurvfarten räknas med högst 0,15 g sidokraft (eller lägre om det är inställt under Signaler).
- Fartmål beaktas 8 km framåt i stället för 5 km, och nedräkningen börjar 1 500 m före släpp-punkten i stället för 800 m.
- Hastighetsgränser över fordonets högsta fart räknas som den farten.
- Typvärdena för rullningen räknas ur vikten: rullmotstånd plus motorbroms, och luftmotstånd delat på fordonets massa (`vehicleModel`). En lastbil på 38 t rullar ungefär dubbelt så långt som typbilen.
- Lastbilen lär sig sina rullningar för sig (nyckeln `truck` i `coastLearn`), så att bilens inlärda värden inte blandas in.
- Körvyn visar vikt och släp som en bricka bredvid hastighetsgränsen.

## Samtycke och integritet

Appen frågar inget om delning när den startas första gången. Delning är frivillig och sker en körning i taget:

- **Efter körningen** visar sammanfattningen ett kort, *Vill du skicka körningen till utvecklaren?*, med *Skicka med GPS*, *Skicka utan GPS* och *Fråga inte efter körningar*. Kortet säger vad som följer med i varje fall, så knappen är svaret och ingen extra fråga visas. Trycker man *Klar* skickas inget. Loggen skickas på samma sätt som från Exportera data (se *Skicka till utvecklaren* nedan).
- **Fråga inte efter körningar** döljer kortet (`bromsfri.askShare`). Det slås på igen under *Inställningar → Integritet och körningar → Fråga efter körningen*.
- **Under Exportera data** går varje sparad logg att skicka i efterhand, efter en fråga.

Sökningar och rutter går via utvecklarens server, som skickar dem vidare till OpenRouteService utan att spara dem (se *Nyckeln till OpenRouteService*).

Loggarna skickas under ett slumpat ID (t.ex. `K7F3-92QX`, se `js/anonid.js`), som sparas i telefonen (`bromsfri.consent`; namnet är kvar från en äldre version så att ID:t behålls). Någon automatisk delning finns inte: ingen körlogg skickas utan att användaren trycker på Skicka.

**Inställningar → Integritet och körningar** har *Fråga efter körningen*, visar och byter ID, och har *Hämta en kopia av det jag delat* (laddar ner ID:t, de skickade loggarna och serverns lista som JSON) och *Ta bort allt jag har delat* (tar bort alla skickade loggar från servern, från alla ID:n telefonen har använt).

*Inställningar → Avancerat → Radera allt i telefonen* raderar körningar och rådata (GPS-spår och sensordata i IndexedDB `bromsfri-raw`), inlärd rullning, favoriter, inställningar och sparad vägdata. Har något skickats till utvecklaren frågar appen först om det ska tas bort från servern. Annars sparas nycklarna (`bromsfri.shared`), så att *Ta bort allt jag har delat* fungerar efteråt (`js/wipe.js`, `deleteRawDb` i `js/rawstore.js`).

## Utseende

Stil A, *Teak & Terrakotta*: varm sandbakgrund (`#F4EDE1`), bläckbrun text, mörk lera för knappar, senap och oliv i grafiken. Rubriker, siffror och knappar i Jost, brödtext i Newsreader; båda typsnitten ligger i `fonts/` så att appen ser likadan ut utan täckning. I körvyn är all text i Jost (en medveten omprövning av Stil A för läsbarhet i farten), och ingen text är mindre än 16 px. Det som läses i farten (nästa mål) är 20 px, och text i canvas är minst 14 px och följer telefonens textstorlek. Newsreader används för brödtext utanför körvyn. Knapparna är piller, korten har tunna linjer eller en mörkare sandyta, och inget har skugga. Det mörka temat har bläck som bakgrund och senap som accent; vilket som gäller väljs under Inställningar → Tema (standard: som telefonen). Lägesfärgerna har djupa toner för text och linjer (`--approach-ink`, `--release-ink`, `--paused-ink`), så att de har minst 3:1 mot bakgrund, kort och ringspår. Körlägena har ett eget färgsystem, skilt från accenten (UI-19): `--state-fri` (oliv), `--state-snart` (senap), `--state-slapp` (lera), `--state-rulla` (grafit) och `--state-over` (som släpp). Inget av dem är `--accent`, så knappar och *Släpp nu* ser aldrig likadana ut. Körskärmen får `data-state` (fri/snart/slapp/rulla/paus/framme, `driveState` i `js/drivestate.js`), och ring, block, tidslinje, karta och släppvyer tar färgen därifrån (`--sc`); paus och framme är neutrala (`--muted`). Bara Släpp nu fyller ytan. Släpp mot rulla och snart mot rulla skiljer minst 1,8:1 i ljushet. Övriga par klarar inte 1,8:1, eftersom det inte går att förena med 3:1 mot bakgrunden: snart–släpp (cirka 1,2) skiljs med kulör och form (fylld ring, SLÄPP), fri–snart (1,33 ljust, 1,49 mörkt), fri–släpp (1,60 ljust, 1,06 mörkt) och ljust fri–rulla (1,75). Fri mot släpp i mörkt tema skiljs alltså bara med kulör; de förväxlas inte i tid eftersom snart alltid ligger emellan. Paren är låsta på nuvarande nivå i testet. För hög fart visas också med form: en ram runt farten och överskottet (*+9*). Alla tryckytor är minst 44 px (UI-38): prickarna, OBD-chipet, pillren, och reglagen i Inställningar, som har ett runt tumgrepp på 28 px med 44 px träffyta. Knappar, piller, fält och prickar har kanter i `--control-line` (minst 3:1), medan `--line` bara används för avdelare. Ringen är tjockare (20 av 200 i stället för 11) och gaspedalens båge i ringen använder `--approach-ink`. Kontrasten kontrolleras i `test/contrast.test.mjs` (med `js/contrast.js`).

## Körskärmen och sammanfattningen

- Körskärmen visar vad du ska göra (*Fri väg*, *Släpp om*, *Släpp nu*, *Rullar*) och varför, plus fart, skyltar och resmål med sträcka kvar längst ner. Resten bestäms av fordonets körvy (se ovan). Före släppet visar instruktionen tiden kvar till släppet på nuvarande fart (*8 s*) med *till släpp* under, och bågen krymper mot noll. Under ca 7 km/h, eller när det är mer än 99 s kvar, visas sträckan i stället. När gasen ska släppas står bara *SLÄPP* på en helt fylld ring. *Släpp nu* står kvar tills släppet märks, antingen via pedalen (OBD) eller genom att GPS-farten sjunker, i högst cirka 8 s. Kommer ingen reaktion inom 3 s upprepas ljudet en gång (inte rösten) och texten blir *Sent – släpp nu* (*sent – släpp nu* under SLÄPP i ringen). När släppet märks visas ett kvitto: *✓ Rullar* (med dosa: *Gas släppt efter 0,6 s*), i ringens bricka i Stor och som en rad under instruktionen i övriga visningar. Annars visas *Gasen släpptes inte* i dämpad ton, utan ljud. Ljudet som upprepas är samma som signalen (varningsljudet om broms kan behövas). Signalens tid räknas på körningens klocka (GPS-tid, eller simulerad tid i simuleringen), och motorns uppföljningsfönster (marginal 1,5 s + 6,5 s) slutar vid samma tak på ca 8 s. Reaktionen sparas per signal i `driveSession.reactions` (`js/releasecue.js`), och utfallet per signal (mål, målfart, sent släpp, följd eller inte, reaktionstid) i `driveSession.signalLog`, som sammanfattningen använder. Under rullningen är målfarten störst (*→ 22 km/h*) med vad och hur långt under (*kurva om 110 m*), och ringen är fylld i grafit så länge farten följer rullkurvan. Ligger farten mer än 3 km/h över kurvan växer en båge i lera (`--state-over`) från klockan 12, tills den är hel vid 15 km/h över (`ringOver` i `js/slappvy.js`, samma avvikelse som släppvyerna räknar i `slappFas`). Under *Släpp nu* och utan rullkurva visas ingen båge. Blocket och rösten säger överskottet bara via brickan *X km/h för fort för rullning*. Ett avstånd eller en tid står alltid med vad det gäller. Blocket, tidslinje, karta, fartmätare och släppljus säger samma sak (`fmtTimeTo` och `instrText` i `js/format.js`): block, tidslinje och karta säger *Släpp nu* som ringen (*Sent – släpp nu*), medan rösten säger *Släpp gasen, kurva 25*. Kurvskylten i toppraden döljs när instruktionen gäller samma kurva. Rösten säger farten: *Släpp gasen, kurva 25*. Kan broms behövas visas en fylld röd bricka med bromssymbol under instruktionen, med skälet: *Sent – broms kan behövas* (signalen kom för sent), *Nedförsbacke – broms kan behövas* eller *6 km/h för fort för rullning* (farten ligger över rullkurvan). Rösten säger samma sak (`brakeText` i `js/format.js`, skälet från `brakeInfo` i `js/drive.js`). För hög fart (mer än 3 km/h över gränsen eller kurvan) får farten en ram och *+N* i lera. Okänd gräns visas som en grå skylt med *?*. I *Fri väg* står vad appen vet om vägen framför: *Trafikljus om 300 m – räknas som grönt* när ett trafikljus kommer före nästa fartmål, och *Bara kurvor kända här* där vägdata saknas (hämtningen misslyckades) eller ännu inte har kommit. Medan vägdata för resten av rutten hämtas visas en liten prick vid gränsskylten, och när hämtningen är klar visas brickan *Vägdata klar*, eller *Vägdata saknas – bara kurvor* / *Vägdata saknas för delar av rutten* om hela eller delar av hämtningen misslyckades (`roadDataAt`, `freeRoadNote`, `roadDataDoneText` i `js/format.js`, `signalsAlong` i `js/osm.js`).
- **Byt visning under körningen**: svep åt sidan på instruktionen (åt vänster nästa, åt höger förra) eller tryck på prickarna under den (vänster halva går till förra visningen, höger halva till nästa; träffytan är 44 px hög, `dotsDir` i `js/profiles.js`, UI-38), så byts instruktionen mellan Stor, Släppljus och Karta (`SWIPE_INSTR` i `js/profiles.js`, UI-23). Prickarna visar vilken som syns, och på datorn fungerar piltangenterna. Tidslinje, Fartmätare och Rullkurva väljs i pennläget (karusellen för Instruktion); när en sådan visning är vald lyser ingen prick, och ett svep går till Stor (åt höger till Karta). Valet sparas i fordonets körvy, så nästa körning börjar med det; i förhandsvisningen ändras bara det som förhandsvisas. Loggen får händelsen `view` med vald instruktion. Svep, prickar och piltangenter byter bara visning under ca 10 km/h; i högre fart visas toasten *Stanna för att ändra körvyn* och inget sparas, så den som rättar telefonen i hållaren byter inte visning av misstag. Förhandsvisningen är inte låst.
- **Toppraden**: farten till vänster och knapparna (helskärm, penna, ljud och ✕) i en egen kolumn längst till höger, där ✕ alltid ligger ytterst. Farten och kolumnen flyttas inte, varken i sidled eller höjdled, när skyltar kommer och går. På smala skärmar (under 480 px) ligger gränsskylt, kurvskylt, lastbilsbricka och OBD-chip på en egen rad under farten, och raden har samma höjd så länge skyltarna ryms på en rad, så att instruktionen inte hoppar. Under 380 px är kanterna smalare. Under 340 px (till exempel 360 px med 150 % zoom) får knapparna en egen rad överst, med farten och skyltarna under, så att farten alltid syns. Över ca 5 km/h visas bara ljud och ✕; helskärm och penna kommer tillbaka när bilen stannar (under ca 3 km/h) och syns alltid i förhandsvisningen. I simuleringen visas en neutral bricka *SIM 10×* i stället för den röda raden.
- **Liggande telefon** (UI-24): när skärmen ligger och är högst 500 px hög visas körvyn i två kolumner över hela bredden. Instruktionen tar vänster halva i full höjd, så att ringen blir cirka 340 px på 844×390. Fart, skyltar, knappar, prickar, valda delar och fotraden ligger i höger kolumn (`@media (orientation: landscape) and (max-height: 500px)` i `css/app.css`). Helskärm och redigeringsläget behåller sin vanliga layout.
- **Helskärm**: knappen med fyra hörn i körvyns överkant visar bara farten och instruktionen (övriga delar döljs men finns kvar i körvyn) och ber webbläsaren om helskärm där det går. Samma knapp, eller att lämna webbläsarens helskärm, går tillbaka. På iPhone i Safari ändras bara layouten; installerad som app är den redan utan ramar. I fart döljs knappen, men helskärmen ligger kvar tills du lämnar den. I helskärm döljs prickarna, ringen tar hela bredden och farten flyttas in under ringen (för tidslinje och karta, och för Stor i liggande helskärm där blocket visas, ligger farten kvar överst). Byte av visning går med svep.
- **GPS:en tystnar** (tunnel, indragen platsbehörighet, strypt telefon): kommer ingen ny position på 3 s tonas instruktionen, farten, skyltarna, modulerna (Sedan, listan) och *km kvar* ner, och skylten *Ingen GPS – senaste värde* visas på en egen rad ovanför instruktionen. Efter 8 s pausas körningen (*Pausad · Ingen GPS*, farten visas som –, fartmätaren saknar visare och farten blir aldrig röd; i Stor när den är låg står skälet i raden ovanför) med pausljudet; pauskortet syns i full kontrast medan de gamla avstånden runt om förblir nedtonade och rösten *Pausad, ingen GPS*. När en god position kommer tillbaka spelas återupptagningsljudet. Innan första positionen visas *Väntar på GPS…* utan paus. Vakten körs varje sekund (`gpsSilence` och `DriveEngine.noGps` i `js/drive.js`), också i simuleringen, men inte i förhandsvisningen. Svag GPS (noggrannhet sämre än 30 m) pausar som förut med *Svag GPS*.
- **Redigera körvyn när bilen står still**: tryck på pennan uppe till höger. Börjar bilen rulla stängs pennläget automatiskt med toasten *Stanna för att ändra körvyn*. Varje del får en streckad ram med en rubrikrad inuti: delens namn, *Byt* (⇄, öppnar valen) och × (tar bort delen; toasten erbjuder *Ångra* i 6 s och lägger tillbaka samma val). Knapparna är 44×44 px, och ramen ger plats åt rubrikraden så att den inte täcker innehållet. Ett tryck på farten växlar mellan stor och liten. Under delarna listar panelen *Delar* alla delar med en rad per del: namn, nuvarande val och ›; ett tryck öppnar valen i ett ark nederst, där *Av* alltid står sist. Höjdprofil och Liten karta har i stället en brytare i raden, och Liten karta står som *Ingår i kartan* när Karta är instruktionen. Instruktionen väljs i en karusell, ett vågrätt rullbart band med ett kort per visning: miniatyr, namn och en rad förklaring, där det valda kortet har accentram. En ruta i *Värden* byts med ett tryck (väljaren visar alla fält, märker OBD-fälten med *kräver OBD-dosa* och har *Ta bort rutan*), och *Lägg till*-rutan ger en ruta till, högst fyra. Fälten är gas, bränsle, varvtal, motorlast, kylvätska och sparat bränsle (OBD, visas som – utan dosa) samt lutning, snittfart, körtid och körd sträcka (utan dosa; finns något av dem syns rutorna även utan OBD). Förhandsvisningen visar Värden som de blir i bilen (UI-31): utan sparad dosa visas inga påhittade OBD-värden, gas och varvtal blir rutor och orörda standardfält blir snittfart, körtid och lutning; OBD-fält du själv valt tonas ned med – och raden säger *kräver OBD-dosa* (`shownValues`, `NO_OBD_FIELDS` i `js/profiles.js`; i rutan står snittfart, körtid, lutning och körd sträcka kort som *Snitt*, *Tid*, *Lutn.* och *Sträcka*, och med fyra rutor blir etiketterna tätare och *Lägg till* heter *Ny*; panelen *Delar* och arket för Värden visar det som syns, så utan dosa är *Rutor* valt, *Gas och varvtal* märks *kräver OBD-dosa* och raden Värden får samma text när ett OBD-fält visas; det sparade valet ändras inte, så det kommer tillbaka när en dosa sparas). Tryck på bocken när du är klar. Under redigeringen får körvyn skrolla. Ändringarna sparas direkt i fordonets körvy (`view`, rutorna i `view.falt`), så nästa rutt börjar med dem, och loggen får händelsen `view`. Förhandsvisningen som startas från *Körvyn* sparar också varje ändring; annars ändras bara det som förhandsvisas. Logiken finns i `js/profiles.js` (`partOptions`, `isTogglePart`, `editRows`, `INSTR_HINTS`, `removePart`, `addPart` som också används för *Ångra*, `setField`, `addField`, `removeField`; `swapPart` och `addableParts` finns kvar med tester men används inte längre av UI:t). Låsningen i fart finns i `driveLocks` i `js/profiles.js` (`EDIT_LOCK_KMH` 5, `SWIPE_LOCK_KMH` 10, med 2 km/h hysteres).
- **Avsluta**: håll in ✕ i knappt en sekund. En röd ring runt knappen fylls medan du håller (den syns utanför tummen). Ett kort tryck avslutar inte, så ett feltryck under färd kostar inte resan.
- **Sammanfattningen** visar sträcka, tid, följda släpp-signaler, sena signaler (följda, räknade som i listan) och bromsvarningar (om några) och, med OBD-dosa, sparat bränsle. Under rutorna finns en minikarta med släpp-punkterna (grafit = följd, senap = följd efter sen signal, lera = gasen släpptes inte, grå = ej avgjord; start är en ring och mål en kvadrat, med en förklaring under kartan), en jämförelse med förra körningen till samma mål (*80 % följda, upp från 60 % förra gången hit.*), en rad om vad appen lärde sig (*Appen lärde sig av 2 rullningar hur bilen rullar.*, inte i simuleringen) och listan *Signalerna* med en rad per signal: mål och målfart (utan målfart när den är 0, t.ex. *Mål*), utfall (*Följd*, *Följd, sen signal*, *Gasen släpptes inte* eller *Ej avgjord* om körningen slutade innan fönstret gick ut) och reaktionstid (`js/summary.js`). Kartan ritas om när skärmen vrids. Kartan och jämförelsen visas inte vid körning utan rutt. Rubriken är *Framme* bara när rutten är körd till slut. Under sammanfattningen finns *Klar* och, när körningen hade en rutt och startpunkten är känd, *Kör tillbaka*: den planerar en rutt från där du är till startpunkten och öppnar ruttöversikten (*Tillbaka till start*). Knappen visas inte vid körning utan rutt, i simuleringen eller om du är närmare än 200 m från starten, och returresan hamnar inte i Senaste, kan inte sparas som favorit och jämförs inte med tidigare körningar. Startpunkten är där körningen började, även om rutten har planerats om under vägen (`backTarget` i `js/summary.js`). Allt övrigt finns i den exporterade loggen.

## Startsidan och navigering

- **Tom startsida**: är både favoriter och senaste tomma, och har ingen riktig körning gjorts, visas kortet *Prova en simulerad körning (2 min)*. Det startar den kortaste testvägen i 4× och slutar med sammanfattningen. Under kortet står *Mål du sparar som favorit hamnar här*. Kortet försvinner när det finns en favorit eller en senaste, eller efter första riktiga körningen (nyckeln `drivenOnce`). En simulering räknas inte som körning (`js/home.js`).
- **Bakåt**: skärmarna följer webbläsarens historik (`js/router.js`), så Androids bakåtgest och bakåtknappen i en installerad PWA går en skärm bakåt i stället för att lämna appen. I körvyn ignoreras bakåt och toasten *Håll in ✕ för att avsluta körningen.* visas. I förhandsvisningen visas *Tryck på ✕ för att stänga förhandsvisningen.* Efter sammanfattningen och efter välkomst och fordonsval går det inte att backa in i den avslutade körningen eller i fordonsvalet; bakåt från hem lämnar appen.
- **Ruttöversikten** ritar rutten och visar sträcka och tid så snart rutten har kommit från OpenRouteService. Medan resten hämtas visar en checklista i kartytan *Position*, *Rutt* och *Vägdata n/m* (`overviewSteps` i `js/format.js`). *Starta* öppnas när början av rutten har vägdata. Går positionen eller rutten inte att hämta stannar appen kvar i översikten med ett felkort på vanlig svenska (`routeErrorText` i `js/format.js`), *Försök igen* och *Kör utan rutt*. Tjänstens statuskod skrivs bara till konsolloggen. Fel i höjd- eller vägdata ger som förut bara en varning under kartan. Överst visas rutor med sträcka, tid och *N ställen att rulla* (`summaryStats` i `js/screens/overview.js`). Täckningen av hastighetsgränser visas inte som siffra, bara som varning under kartan när gränsen är känd för mindre än 60 % av rutten. Teckenförklaringen visar sänkta gränser som de faktiska sänkningarna, t.ex. *80→50* (`limitDrops`). Grafen *Så fort du kan köra och ändå bara rulla* har *km/h* på axeln och *gräns* vid den streckade linjen, och delar där bromsen kan behövas är randiga i för fort-färgen (`--state-over`). Rubriken står på en rad och kortas med ellips (hela namnet finns i `title`).

## Sökning

- Söker i Sverige via OpenRouteService adressökning (Pelias): adresser, orter, byar och namngivna platser i OpenStreetMap. Kategorier som "bensinstation" fungerar inte.
- Medan man skriver (från 3 tecken, efter en kort paus) används `autocomplete`, som klarar början av ord. Sök-knappen gör en vanlig sökning med upp till 10 träffar.
- Varje träff visar typ (adress, ort, plats …) och avstånd fågelvägen från din position; träffar närmare än 50 m visas utan avstånd (`searchMeta` i `js/format.js`).
- Misslyckas sökningen visas *Ingen kontakt med söktjänsten* i träfflistan med knappen *Försök igen* (kvot- och åtkomstfel visas med tjänstens egen text). Kommer nätet tillbaka görs en misslyckad sökning om.
- Saknar telefonen nät visas en rad under sökfältet (händelserna `online`/`offline`).
- Sökfältet har en egen rensa-knapp (44×44 px) i stället för webbläsarens.

## Kurvor

- **Kurvradien** räknas hörn för hörn i ruttens linje: varje hörn får den största båge som ryms i linjens geometri (avviker högst 5 m från hörnet och får plats på halva sträckorna till grannhörnen). Glest ritade hörn blir då mjuka kurvor som på den verkliga vägen, tätt ritade kurvor får sin riktiga radie och tvära korsningar förblir skarpa. Varje punkt får också radien för cirkeln genom linjen 20 m före och efter, och den större gäller: en liten sidoförskjutning i en nästan rak väg (täta hörn åt var sitt håll) blir då ingen skarp kurva, medan en sväng på 90° i en korsning får ca 14 m. Mot uppmätta kurvor i körloggarna var radien förut ca 40 % av den körda, nu ca 80 %. Kurvor med mindre än 150 m emellan slås ihop.
- **Kurvskylten** visar bara kurvfarten; avståndet till kurvan står i instruktionen.
- **Rekommenderad kurvfart** räknas ur kurvradien och vald sidokraft (standard 0,25 g; 1 g = 9,81 m/s²). Över 50 km/h sänks sidokraften gradvis till 65 % vid 110 km/h.

## Uppmätt kurvkraft (gyro)

- Gyrot mäter bilens vridhastighet kring lodlinjen (oberoende av hur telefonen sitter); sidokraften är `a = v · ω` med farten från GPS.
- Sidokraften syns på g-plattan (Mätdata → G-platta i körvyn). Loggens händelse `curve` har varje kurva med kurvradie (R, från kartan) och, när kurvan är mätt, radien bilen faktiskt körde (fart delat med vridhastighet vid toppen). Appen ställer inga frågor och sidokraften ändras bara i Inställningar → Körstil.
- Telefoner anger gyrots axlar, enheter och tecken olika (en inspelning visade en webbläsare som lade x-rotationen i `alpha`). Appen lär sig därför vilken kombination av gyrots tre axlar som är "sväng": gyrots vridning summeras mellan två GPS-positioner och jämförs med GPS-kursens ändring (eller ruttens, om kursen saknas) över samma tid, med minsta kvadrat över intervallen. Det kräver ungefär en minuts körning med några svängar och sparas till nästa körning. Att jämföra mätvärde för mätvärde fungerar inte, eftersom GPS-kursen kommer en gång i sekunden och ligger efter. Stötar över ca 70°/s ignoreras.
- Accelerometern (med tyngdkraft, tyngdkraften utjämnad över 20 s) ger en kontroll: i tydliga kurvor ska den visa ungefär samma sidokraft som gyrot. Skiljer de sig mer än en faktor 2–2,5 i fem kurvor varnar appen för lös hållare. Accelerometerns topp per kurva loggas (`accPeakG`).
- Kurvor där gyrot och kartan inte stämmer (t.ex. lös hållare) räknas inte.

## Rullmodellen lär sig under körning

Varje rullning efter en släpp-signal blir ett litet rullprov; det är så appen kalibreras. Appen hittar rullningen i GPS-farten, klipper bort början (foten lämnar gasen), slutet och allt efter gas (farten ökar) eller broms (inbromsning 0,8 m/s² mer än modellen två sekunder i rad, eller en ihållande stöt i accelerometern). Inbromsningen korrigeras för backen med ruttens höjddata.

Rena rullningar (minst 5 s och 4 km/h, 30–110 km/h, god GPS) vägs ihop med typvärdena (eller ett rullprov sparat av en äldre version av appen), som väger från början som ca 7 rullningar och en rullning som högst 3 mätpunkter, så modellen ändras gradvis. Nyare rullningar väger mer: för varje ny rullning väger alla tidigare 7 % mindre (halveras efter ca 10 rullningar), och typvärdena tappar vikt på samma sätt men aldrig under 15 % av sin fulla vikt. Då följer modellen däckbyten, årstider och last. Rullningar som bromsar mycket mer än modellen sorteras bort (broms). Rullningar som är lättare än väntat godkänns, eftersom bilar som frikopplar när gasen släpps rullar så; bara en rullning som inte tappar någon fart på plan väg (lutningen borträknad) sorteras bort, eftersom den betyder gas eller fel höjddata. Rullningar som inte börjar vid en släpp-signal loggas men räknas inte, eftersom en halv gaslättning annars skulle se ut som en lätt rullning. Inlärningen är alltid på; *Glöm inlärda rullningar* finns under Inställningar → Avancerat → Bilens rullning.

**Under rullningen** jämförs bilens faktiska inbromsning (backen borträknad) med modellen. Efter 3 s rullning börjar avvikelsen läggas på A, gradvis tills hela avvikelsen gäller efter 8 s (högst −0,25 till +0,4 m/s²). Den justerade modellen styr bromsvarningen (brickan *X km/h för fort för rullning* när farten ligger mer än ca 4 km/h över rullkurvan) och fartkurvan, som då visar ”rullkurva · justerad”. Justeringen gäller bara den pågående rullningen; när den tar slut gäller den sparade modellen igen och rullningen lärs in som vanligt. Loggen får händelsen `liveCoast` och fältet `coastAdj` i varje prov.

## Ny rutt vid annan väg

- Bilen räknas som utanför rutten när den i 4 s har varit längre bort än 15 m + 2 × GPS-noggrannheten (25–40 m), så att en parallell väg syns vid god GPS. Över ca 30 km/h och med god GPS räknas det också som avvikelse när GPS-kursen skiljer sig mer än 60° från ruttens riktning, t.ex. i en avfart.
- Den nya rutten börjar i färdriktningen (GPS-kursen, eller riktningen från en position minst 20 m bakåt), så att den inte vänder bilen. Hittar tjänsten ingen sådan rutt görs ett försök utan riktning.
- Misslyckas omberäkningen (t.ex. utan täckning) försöker appen igen så länge bilen är utanför rutten, efter 5, 10, 20, 40 och sedan var 60:e sekund. Felet visas bara första gången.
- Står bilen still (under ca 7 km/h) utanför rutten räknas ingen ny rutt förrän den rör sig igen; förut räknades den om var femte sekund när man parkerat en bit från målet.
- Inom 150 m från målet räknas en avvikelse från rutten som framme (sista biten är ofta en infart eller parkering som rutten inte följer).

## OBD-dosa (frivillig)

En ELM327-kompatibel dosa med Bluetooth 4.0/BLE (t.ex. Vgate iCar Pro BLE) kan anslutas under Inställningar → OBD-dosa. Det kräver Web Bluetooth, alltså Chrome på Android (eller Chrome/Edge på datorn); Safari på iPhone saknar det, och dosor med Bluetooth 3.0 eller Wi-Fi går inte att nå från en webbsida. Dosan ska inte parkopplas i telefonens Bluetooth-inställningar, den väljs i Chromes lista. Utan Web Bluetooth (alla iPhone) visar kortet bara *Kräver Chrome på Android* med neutral ram, utan steg och knapp (en sparad dosa går ändå att glömma), och raden på huvudsidan säger detsamma. Med Bluetooth ligger levande värden och PID:er hopfällda under *Diagnostik* i kortet (`obdCardMode` i `js/screens/obd.js`, UI-32).

- **Test vid anslutning:** dosan startas (`ATZ`, `ATE0`, `ATS0`, `ATSP0` …) och appen läser vilka värden bilen redovisar (`0100`, `0120`, `0140`). Kortet visar dosa, protokoll och om fart, varvtal, gaspedal, bränsle och avstängt bränsle finns. Det som saknas tas från GPS som förut.
- **Övrigt:** appen läser alla mode 01-värden bilen redovisar (`0100` … `01C0`), ett varannat varv så att pedalen fortfarande läses ofta. Kylvätsketemperatur (`05`) och motorlast (`04`) läses varannan gång, resten i tur och ordning. Ett värde som inte svarar tre gånger i rad hoppas över en stund och prövas sedan igen (efter 30 s, sedan dubbelt så länge varje gång, högst 10 min). Kylvätska och last visas bara om de lästs den senaste minuten. Kända värden avkodas (t.ex. `intakeC`, `mapKpa`, `stft1Pct`, `ltft1Pct`, `timingDeg`, `baroKpa`, `moduleV`, `ambientC`, `oilC`, `catB1S1C`, `fuelLevelPct`, `odometerKm`, `torqueActualPct`); övriga sparas som hex (`pidXX`). Kylvätska, last och övrigt visas live under *Diagnostik* i OBD-kortet (Inställningar → OBD-dosa), och kylvätska och last i körvyn.
- **Gaspedalen** läses i första hand som relativ pedal (`5A`), annars pedal D (`49`), relativt gasspjäll (`45`) eller gasspjäll (`11`). Givarna visar sällan 0 utan fot, så viloläget lärs in som det lägsta värdet; gasen räknas som släppt under 3 % och nedtryckt över 8 %.
- **Farthållare:** med farthållaren på visar pedalgivaren 0 fast motorn drar. Appen känner igen det på att pedalen är släppt men bränsleflödet ligger klart över tomgång (minst dubbla tomgången och 1 l/h över den, tomgången mäts när bilen står still) i 3 s, över 25 km/h och utan avstängt bränsle. Då räknas gasen som på: signalen räknas inte som följd, rullningen mäts inte förrän farthållaren slås av (bränslet går ner till tomgång eller stängs av).
- **Momentan förbrukning** (l/100 km, under 10 km/h l/h) visas i körvyn bredvid varvtalet, ur bränsleflödet (`5E`) eller luftflödet (`10`), utjämnad över ca 3 s; 0 när bränslet är avstängt.
- **I körvyn** visas pedalen som en båge i ringen (grön när gasen är släppt). Under instruktionen står, efter körvyns val *Värden*, gasen i % (eller *farthållare*) och varvtalet, eller rutor med valda fält (standard gas, momentan förbrukning och varvtal), samt *Motorbroms* eller *Bränsle av* (bränslesystemets status `03` = 4 med släppt gas). Raden visas så länge dosan ger färska värden. Övriga värden (motorlast, kylvätska) finns under *Diagnostik* i Inställningar → OBD-dosa. Kvittot efter en signal (se Körskärmen) får med dosan reaktionstiden: *Gas släppt efter 0,6 s*. Med pedalen avgör den, inte GPS-farten, om signalen följdes, och en rullning avbryts när gasen trycks ned igen.
- **Rullmodellen:** rullningar där pedalen visar att gasen var helt släppt hela tiden räknas även om de inte började vid en släpp-signal, och gas under rullningen avbryter mätningen.
- **Loggen** (`stats.obd`) har reaktionstid (median), bränsle (bränsleflöde `5E`, annars beräknat ur luftflödet `10` för bensin), sträcka med motorbroms eller avstängt bränsle och tiden till släppt gas per signal. Sammanfattningen visar sparat bränsle.
- Tappas anslutningen fortsätter appen med GPS och ansluter igen av sig själv (efter 2, 4, 8 och sedan var 10:e s; dosan får ofta ström först när tändningen slås på). Med *Anslut automatiskt när körningen startar* ansluter appen till den sparade dosan vid Starta om webbläsaren minns den (`getDevices`); annars ansluter man med OBD-knappen i körvyn. Ett tappat OBD-chip i körvyn är överstruket och streckat i accentfärg så länge det gäller.
- Körloggen får fälten `pedal`, `rpm`, `obdKmh`, `pedalRaw`, `gas`, `fuelLh`, `maf` och `fuelCut`, händelserna `obd` (ansluten/tappad) och `follow` med `byPedal`, och sammanfattningen `obd`. Rådatan får tabellen `obd` (`t, kmh, rpm, pedal, pedalRaw, maf, fuelLh, fuelCut, released, fuelLhCar, cruise`) med varje värde från dosan (ca 4 per sekund), och `obdx` (`t, pid, value, A, B, C, D`) med varje övrigt värde: avkodat och svarets databytes.

## Körlogg (JSON)

Varje körning sparas i telefonen (de 10 senaste). Exporten finns bara under Inställningar → Avancerat → *Exportera data (JSON)*:

- **Kopiera för analys**: kompakt JSON att klistra in i en chatt. Körningar upp till 15 minuter får alla mätpunkter (en per sekund); längre körningar en mätpunkt var 5:e sekund plus varje byte av läge (ca 50 kB per timme). Alla händelser är alltid med.
- **Spara fil / Dela**: samma sak med alla mätpunkter (en per sekund).
- **Skicka med GPS / Skicka utan GPS**: skickar loggen med rådata till utvecklaren, för kalibrering (se nedan).

### Skicka till utvecklaren

Kortet i sammanfattningen efter en körning, och två knappar under varje logg i Exportera data (efter en fråga), skickar loggen till samma Worker som The Driver använder ([apps-backend](https://github.com/paokarlsson/apps-backend), `PUT /logs/bromsfri/…`). Loggen skickas med all rådata och gzippas i telefonen (`js/upload.js`).

- **Med GPS:** hela loggen som den är, med spåret från start till mål och resmålet.
- **Utan GPS:** koordinater (`lat`, `lon`), kurs (`heading`), resmål, vägnamn (`name`), kompassen, API-svaren (rutt och vägdata) och höjdprofilens koordinater tas bort. Fart, höjd, sträcka längs rutten, tider, sensorer och OBD är kvar, eftersom kalibreringen behöver dem.
- Loggen skickas under det anonyma ID:t. Varje ID får en hemlig nyckel som bara finns i telefonen (`bromsfri.shared`), och bara den nyckeln kan lista eller ta bort ID:ts loggar. Efter *Byt ID* finns de gamla nycklarna kvar, så *Ta bort allt* tar bort även det som skickats under tidigare ID:n.
- Listan visar *skickad med GPS* / *utan GPS* på loggar som har skickats.

Innehåll: `kind` (`drive` | `calibration`), `dest`, `settings`, `model` (A, C och källa), `route` (längd, andel med känd gräns, fartmål och kurvor), `stats`, `events` och `samples`.
`samples.rows` har fälten i `samples.fields`: `t` (s från start), `s` (m längs rutten), `lat`, `lon`, `kmh`, `acc` (GPS-noggrannhet, m), `mode`, `limit` (km/h), `g` (sidokraft), `side` (sidokraft med tecken, positiv = trycker åt höger), `rel` (m till släpp-signal), `alt` (m), `pedal` (%), `rpm`, `obdKmh`, `heading` (GPS-kurs, grader), `lonG` (kraft längs bilen, g, positiv = gas), `coastAdj` (m/s²), `pedalRaw` (givarens värde, %), `gas` (1 = nedtryckt, 0 = släppt), `fuelLh` (l/h), `maf` (g/s), `fuelCut` (1 = bränslet avstängt), `coolant` (kylvätska, °C), `load` (motorlast, %), `cruise` (1 = farthållaren drar), `fuelL100` (momentan förbrukning, l/100 km), `altFused` (höjd ur OBD och GPS, m), `gradeObd` (backen enligt bilen, %) och `other` (övriga OBD-värden som lästs sedan förra mätpunkten, `{namn: värde}`; i kompakt logg följer de med till nästa mätpunkt som behålls). Tomma fält i slutet av en rad utelämnas (saknas = null). Händelsen `obd` vid anslutning har också dosans version, bränsletyp och vilka PID:er bilen redovisar (`pids`, hex).
Händelser: `coast` (rullning: sträcka, tid, fart, medelinbromsning, avvikelse från modellen, om den användes och varför inte), `release`, `follow`, `reached`, `pause`, `resume`, `gpsLost` (ingen position på 8 s: sträcka, fart och antal tysta sekunder), `offroute`, `reroute` (med färdriktning och antal försök), `rerouteFailed`, `view` (bytt instruktion under körningen), `curve` (planerad mot uppmätt sidokraft, radie, svängvinkel gyro/karta), `arrived`, `stopped`. Äldre loggar kan också ha rullprov (`kind: "calibration"`) med `cue`, `done` och `failed`.

## Rådata

Varje riktig körning sparar också all rådata i telefonens databas (IndexedDB, eftersom localStorage bara rymmer ca 5 MB):

| Data | Fält | Frekvens |
| --- | --- | --- |
| GPS | `t, lat, lon, alt, acc, altAcc, speed, heading` | varje position (ca 1/s) |
| Rörelse | `t, ax, ay, az` (utan tyngdkraft), `gx, gy, gz` (med tyngdkraft), `alpha, beta, gamma` (gyro, grader/s) | varje sensorhändelse (ca 50–60/s) |
| Kompass | `t, heading` | varje händelse |
| API | ruttsvaret (koordinater med höjd, sträcka, tid) och vägdatan från Overpass | vid planering och ny rutt |
| Utan rutt | `osmnet`: vägnätet som användes (celler, fel, alla element); `horizon`: varje väg framåt med geometri och mål | vid varje hämtning och omräkning |
| OBD | se OBD-dosa ovan | varje värde från dosan |

`t` är sekunder sedan starten. *Spara fil* / *Dela* i körloggarna ger loggen med rådatan under `raw`; *Kopiera för analys* är som förut kompakt utan rådata. Rådatan raderas tillsammans med sin logg, och de 10 senaste loggarna sparas. *Radera allt i telefonen* tar bort hela rådatabasen.

## Kör utan rutt

*Kör utan rutt* på startsidan (med undertexten *Appen följer vägen du kör och varnar för kurvor och gränser.*) ger samma körvy som med rutt, utan resmål och utan anrop till OpenRouteService. Allt loggas som vid en vanlig körning (logg och rådata), och rullmodellen, gyrot och bränslemodellen lär sig som vanligt.

- **Vägnätet** runt bilen (alla körbara vägar, ca 1,3 km åt varje håll) hämtas från Overpass i samma rutor som vägdatan för rutter, närmast först, och sparas i telefonen i 30 dagar (eget förråd, `osmnet1.`). Vägnät längre bort än ca 2,6 km släpps under körningen.
- **Vägen framåt** (`js/horizon.js`): bilen matchas mot närmaste väg som går åt färdriktningen (enkelriktat respekteras). Därifrån följer appen samma väg, annars samma vägnamn, annars den väg som går rakt fram (högst 45° sväng och minst 30° rakare än nästa). In- och utfarter (`service`, `track`) räknas inte som val. Vägen framåt slutar efter 1,5 km, i en T-korsning, där två vägar är lika raka, strax in i en rondell eller där vägen tar slut.
- Vägen framåt blir en vanlig rutt för körmotorn: stopplikt, väjningsplikt, rondeller, kurvor och sänkta gränser ger släpp-signaler som med rutt. När bilen lämnar vägen framåt (mer än 20 m + GPS-noggrannheten, eller kursen skiljer mer än 50°) räknas en ny fram direkt; den förlängs när mindre än 700 m återstår. Ett mål som redan har gett signal känns igen på platsen och signaleras inte igen, och en pågående rullning fortsätter.
- Utan känd väg (vägnätet saknas, eller bilen står still) visas hastighetsgränsen om den är känd men inga mål.
- **Körvyn**: tid och sträcka i stället för kvar, ringen säger *Utan rutt*, raden under ringen visar vägens namn och gräns, och kartan visar vägarna runt bilen, ditt spår (blått, ca 3 km) och vägen framåt streckad.
- **Sammanfattningen** visas alltid: sträcka, tid och signaler, sena signaler och bromsvarningar (och sparat bränsle med OBD), och listan *Signalerna* med utfallet per signal. Utan rutt finns ingen minikarta och ingen jämförelse med förra körningen.
- Loggen har `kind: "free"`, händelserna `network` (hämtat vägnät) och `horizon` (ny väg framåt: namn, orsak till slutet, längd och mål), och `stats.horizons` (antal omräkningar).

## Bränslemodell och backen ur bilen (OBD)

Appen ger inga råd om gasnivå: det enda rådet är när gasen ska släppas, före sänkta gränser, snäva kurvor och korsningar/rondeller. Med OBD-dosan lär den sig ändå bilens bränsleflöde, som behövs för att räkna vad rullningarna sparar och för backen som bilen känner den (`js/fuelmodel.js`).

- **Bränslemodellen** (`FuelModel`) lär sig flödet som håller farten per 10 km/h på plan väg (bara där höjddatan säger under 2 % lutning, omräknat till plan väg), hur mycket extra flöde accelerationen kräver (l/h per m/s² · m/s, typvärde 0,5) och tomgången. Typvärdet innan dess: tomgång + 0,5 l/h + 0,5 · (rullmotstånd ur rullmodellen) · fart, ca 4 l/h vid 60 och 4,5 l/h vid 70 km/h. Den sparas efter varje körning (`store.fuelModel`).
- **Backen** ur bilen: med gas ur flödet mot accelerationen, med släppt gas ur inbromsningen utöver rullmodellen. Den används i höjdprofilen nedan.
- Accelerationen tas över ca 3 s: bilens fart kommer i hela km/h, och 1 km/h på 1 s är redan 0,28 m/s².

## Höjdprofil ur bilen (OBD och GPS)

Ruttens höjddata stämmer ofta dåligt: i en verklig körning skilde lutningen 2,7 procentenheter (rms per 150 m) mot både bilen och GPS:en, som i sin tur stämde väl med varandra (korrelation 0,85). Appen bygger därför en egen höjdprofil (`js/elevation.js`).

- **Kalmanfilter längs körd sträcka** med två tillstånd: höjden och felet i OBD-lutningen. OBD-backen (se *Bränslemodell och backen ur bilen*; släppt gas med mer än 0,8 m/s² inbromsning utöver rullmodellen är broms och räknas inte) ger lutningen på kort sikt. GPS-höjden håller nivån; dess fel hänger ihop över minuter, så den vägs in högst var 200:e meter med minst 8 m osäkerhet (`altitudeAccuracy` om telefonen ger den, annars 1,5 × den horisontella noggrannheten). Under 25 km/h och vid broms finns ingen OBD-lutning och GPS:en tar över.
- **Efter körningen** jämnas profilen ut bakåt (Rauch–Tung–Striebel), så att varje punkt får både tidigare och senare GPS-höjder. Med konstruerade data blir höjden ca 2,3 m fel mot GPS:ens ca 5 m, lutningen 0,45 % fel per 150 m (OBD ensamt 0,47 %, men med fel i nivån), och felet i OBD-lutningen hittas.
- **Sparas per kartruta** (ca 22 × 25 m, högst 8 000 rutor ≈ 200 km väg, äldsta tas bort först, `store.elevMap`), sammanvägd över körningar efter osäkerheten. Höjden är i GPS:ens nollplan (ellipsoiden), ca 30 m över ruttens höjddata här.
- **Loggen** får fälten `altFused` (m) och `gradeObd` (%) per mätpunkt och händelsen `elevation` vid slutet: profilen var 20:e meter (`[m, höjd, osäkerhet, lat, lon]`), antal rutor, skillnaden mot GPS och ruttens höjddata (`gpsGradeRms`, `demOffsetM`, `demGradeRms`) och felet i OBD-lutningen (`biasEnd`), som också visar om bränsle- eller rullmodellen ligger fel.
- Profilen används **inte ännu** för släpp-punkterna; först jämförs den med verkligheten efter några körningar.

## Bränsle sparat genom rullning (OBD)

En rullning börjar när gasen släpps över 20 km/h och slutar när gasen trycks ned igen eller bilen stannar (`js/fuelsave.js`). Bränslet som gick åt (med bränsleavstängning ofta 0) jämförs med att hålla farten från början av rullningen över samma sträcka och sedan bromsa ner till samma fart, vilket inte kostar bränsle. Flödet som håller farten kommer från bränslemodellen, med backen ur höjddatan över rullningens sträcka. Blir det negativt (tomgång i nedförsbacke i låg fart) räknas 0. Rullningar kortare än 30 m räknas inte.

- Rullningar som börjar inom 8 s efter en släpp-signal räknas som följda signaler.
- I körvyn visas *Rullningen sparade ca 35 ml* efter varje rullning efter en signal, och efter andra rullningar som sparade minst 20 ml.
- Sammanfattningen visar det sparade totalt (uppskattat); loggen har också hur mycket av det som kom efter signaler (`stats.obd.fuelSavedL`, `fuelSavedSignalL`, `savedCoasts`); loggen har händelsen `saved` per rullning (`distM`, `v0Kmh`, `usedL`, `altL`, `savedL`, `signal`, `reason`).
- I en verklig körning (11 km, 0,77 l) gav sex rullningar ca 80 ml, ungefär 10 %.

## Vad kostar farten? (Inställningar → Fordon)

Under Fordon visas vad det sparar att köra 10 km/h långsammare och vad det kostar att köra 10 km/h fortare, för en vald fart (70–120 km/h, förvalt 110; lastbil högst sin högsta fart, och raden för högre fart utelämnas vid den). Bränslet per 100 km är flödet som håller farten på plan väg ur bränslemodellen (`js/fuelmodel.js`, inlärt med OBD-dosa, annars typvärden), delat med farten. Kronor räknas med 18 kr/l, och tiden som minuter per 100 km. Med typvärden sparar 110 → 100 km/h ca 0,4 l/100 km (8 kr) och tar ca 5 min längre per 100 km; 110 → 120 km/h kostar ca 0,5 l/100 km (9 kr). En skillnad under 0,05 l/100 km visas som *ingen tydlig skillnad*. Typvärdena gäller en bensinbil, så för lastbil och övriga visas inga siffror förrän appen lärt sig fordonet med OBD-dosan; i stället står att typvärden bara finns för personbil. Beräkningen finns i `js/speedcost.js`. Grafen i B-04 ska använda samma kurva.

## Utveckling

Ingen byggprocess – rena ES-moduler. Önskemål som väntar finns i [docs/BACKLOG.md](docs/BACKLOG.md).

```sh
npm test          # enhetstester (node --test)
npm start         # http://localhost:8080 (sensorer och GPS kräver HTTPS eller localhost)
```

| Fil | Innehåll |
| --- | --- |
| `js/physics.js` | Modellen, baklängesintegrering, släpp-punkt, anpassning av A och C |
| `js/route.js` | Omsampling (10 m), lutning, kartmatchning, kurvfart |
| `js/osm.js` | Overpass-frågor, `maxspeed`, fartmål |
| `js/calibration.js` | Rullprovets beräkning (används inte längre i appen) och beskrivning av modellen |
| `js/drive.js` | Körmotorn: väljer styrande mål, signaler, pausning, statistik |
| `js/api.js` | OpenRouteService (rutt, geokodning) via utvecklarens server, och Open-Meteo (höjd) |
| `js/backend.js` | utvecklarens server (apps-backend) |
| `js/sensors.js`, `js/audio.js`, `js/mapview.js` | Webbläsarens sensorer, ljud/röst, karta på canvas |
| `js/app.js` | Vyer och flöden; skärmarna flyttas stegvis ut till js/screens/ (UI-33) |
| `js/screens/logs.js` | Skärmen Körloggar: listan och knapparna per logg; init(ctx) och enter(), inga sidoeffekter vid import |
| `js/screens/privacy.js` | Skärmen Integritet och körningar: fråga efter körning, anonymt ID, export och radering av skickat |
| `js/screens/settings.js` | Huvudsidan Inställningar: sammanfattningsraderna, navigering till undersidorna, Dela appen och Radera allt; init(ctx), enter(), renderObdRow() |
| `js/screens/prefs.js` | Inställningars undersidor: fordon, ljud, körstil, avancerat och tema; init(ctx), enterVehicle(), enterSound(), enterStyle(), enterAdv(), renderThemeSettings() |
| `js/screens/obd.js` | OBD-kortet under Inställningar → OBD-dosa: status, testresultatet, livevärdena och knapparna Anslut, Testa igen, Koppla från och Glöm; init(ctx), enter(), renderCard(), renderLive(). Anslutningen och körningens OBD-data finns i app.js |
| `js/drive/edit.js` | Pennläget i körvyn: ramarnas rubrikrad (namn, Byt, ×/Ångra), panelen Delar med brytarna, väljaren med karusellen för instruktionen och fältväljaren, helskärm, låsningen i fart och svepet mellan visningarna; init(ctx), setEditing(), renderEditUi(), setFocus(), updateDriveLocks(), resetDriveLocks(), renderThumb(). Renderingen av körvyn finns i js/drive/render.js |
| `js/drive/render.js` | Körvyns rendering: ringen, instruktionsvisningarna, G-plattan, lutningen, skyltarna och fartkurvan; init(ctx), renderDrive(), sizeInstr(), setRing(), setBrakeBadge(), renderGMeter(), drawGField(), resetSpeedGraph(), recordSpeed(), speedGraphData(), renderObdDrive() (bilvärdena: OBD-raden, pedalbågen, brickan; obd och obdActive via ctx). Läser planen via drivePlan(); inga sidoeffekter vid import. Körningens logik och OBD-anslutningen finns i app.js |
| `js/screens/customize.js` | Körvyn under Inställningar: miniatyren, sammanfattningen, Återställ (med Ångra) och Redigera körvyn; init(ctx), enter(), render(), syncView() |
| `js/drive/preview.js` | Förhandsvisningen av körvyn på testvägen, utan GPS, med en egen plan i `driveUi.previewPlan` så att en planerad rutt inte rörs; init(ctx), show(), end() och rena previewPlan()/previewView() |
| `js/drive/state.js` | Körningens tillstånd `driveSession` (motor, sensorer, logg, signaler, simulering) och körvyns UI-tillstånd `driveUi` (förhandsvisning, pennläge, helskärm, låsningar, senaste vy, ljud av); fabriker och nyckellistor (UI-33) |
| `js/screens/home.js` | Hem och sök: sökningen medan man skriver, favoriter, senaste, fordonsknappen och nätstatus; init(ctx), enter() |
| `js/screens/summary.js` | Sammanfattningen efter körningen: rutorna, minikartan, signallistan, Kör tillbaka och delningskortet; init(ctx), show(), redrawMap(). De rena hjälpfunktionerna finns i js/summary.js |
| `js/screens/overview.js` | Ruttöversikten: planRoute och laddningen i steg, felkortet med Försök igen och Kör utan rutt, kartan, grafen Så fort du kan köra och ändå bara rulla och Starta/Spara som favorit; init(ctx), enter(), leave(), render(), redrawMap() |
| `js/ui/nav.js` | Navigering: skärmstacken, show/back/resetTo och bakåtgesten via historiken (router.js); init(ctx). Posten i screens är en enter-funktion eller { enter, leave } (ren hooks()); leave anropas på skärmen som lämnas |
| `js/home.js` | Startsidan: när kortet *Prova en simulerad körning* visas och vilken testväg det startar |
| `js/router.js` | Skärmarna i webbläsarens historik: vad bakåtgesten ska göra |
| `js/rawstore.js` | Rådata (GPS, gyro, accelerometer, kompass, API-svar) i IndexedDB |
| `js/logbook.js` | Körlogg som JSON och lagring av de senaste loggarna |
| `js/coastlearn.js` | Rullningar under körning: hitta, rensa och väga ihop till A och C |
| `js/lateral.js` | Gyro → sidokraft, kurvföljning och inlärning |
| `js/demohook.js` | Testkroken `?demo=drive` för skärmbilder |
| `js/releasecue.js` | Släppsignalens livscykel: *Släpp nu* tills släppt, upprepning och kvitto (UI-18) |
| `js/drive/instruction.js` | Vad instruktionen säger i varje läge (*Släpp om*, *Släpp nu*, *Rullar*, *Pausad*, *Framme*), avstånd och båge, och `instrLine` med raden överst i släppvyerna (UI-23); ren logik som tar plan och släppsignalens fas som argument (UI-22) |
| `js/demo.js`, `js/sim.js` | Testbana (även förhandsvisningen av körvyn) och simulerade bilar för testerna |
| `js/profiles.js` | Fordon och deras körvy (en profil per fordon), flytt av äldre profiler, lastbilens gränser och rullning, tema och storlek på instruktionen |
| `js/anonid.js` | anonymt ID för skickade körloggar |
| `js/horizon.js` | Vägen framåt utan rutt ur OSM:s vägnät |
| `js/fuelmodel.js` | Bränslemodellen och backen ur OBD |
| `js/fuelsave.js` | Bränsle sparat genom rullning |
| `js/speedcost.js` | Vad det sparar eller kostar att köra 10 km/h långsammare eller fortare (B-05) |
| `js/elevation.js` | Höjdprofil ur OBD-backen och GPS-höjden, sparad per kartruta |

### Skärmbilder och testkrok

- `npm run shots [-- --out dir]` tar alla skärmar i 360x780, 390x844 och 844x390, ljust och mörkt, samt en uppsättning vid 150 % text. 150 % sätts som rotens teckenstorlek och påverkar därför bara text i rem; det mesta i `css/app.css` är i px, så bilderna visar inte hur 150 % systemtext ser ut förrän UI-43 är gjord. Kräver Playwright med Chromium och python3. Nätet mockas med fixturen `test/fixtures/ost-brunflo.json` (geokodning, rutt, höjd och Overpass, `test/ui/netmock.mjs`) och positionen sätts till ruttens start, så bilderna omfattar även sökträffar (`-search`), ruttöversikten (`-overview`) och sammanfattningen (`-summary`, efter en simulerad körning). Bilderna hamnar i `shots/`, som inte versionshanteras.
- Testkroken `index.html?demo=drive&mode=approach|release|late|coasting|over|paused|arrived&instr=ring|tidslinje|karta|matare|zonkurva|slappljus&theme=light|dark` öppnar körvyn i ett fast läge på testvägen (`ring` är Stor; `block` tolkas som `ring`) (`release` är *Släpp nu*, `late` är *Sent – släpp nu*, `coasting` är *Rullar*, `over` är *Rullar* 9 km/h över rullkurvan). Den kräver att välkomst och fordonsval är klara, och temat sparas inte.
- `window.__bromsfri.simStep(n)` stegar en pågående simulerad körning n sekunder framåt utan att vänta.
- `npm run test:ui` kör röktesterna i `test/ui/` med Playwright och Chromium samt python3, med avstängt nät och porten `PORT` (standard 8765). De täcker: första start → Hem; alla visningar och lägen utan sidfel; ✕ inom skärmen med kurvskylt vid 360 px och liggande; håll in ✕ → sammanfattning; bakåt under körning stannar i körvyn. Den visuella jämförelsen (`test/ui/visual.spec.mjs`, nedan) ingår också. `npm test` kör dem inte.
- `test/ui/visual.spec.mjs` jämför körvyn (ring, fem lägen) i 390x844 och 844x390, ljust och mörkt, pixel för pixel mot `test/ui/baseline/`; testet felar om mer än 0,5 % av pixlarna skiljer mer än 16 i någon kanal, eller om mer än 10 % skiljer i någon ruta om 32 x 32 pixlar (så att en liten kontroll som ✕ inte kan flytta eller försvinna obemärkt; felet anger rutan). Avvikelser (`.actual.png`, `.expected.png`, `.diff.png` med avvikelserna i rött) hamnar i `test/ui/out/`, som CI laddar upp som artefakten `ui-diff`. `UPDATE_BASELINE=1 npm run test:ui` skriver om baslinjen; saknas en baslinjebild hoppas jämförelsen över och bilden sparas som `.actual.png` i `test/ui/out/`. Ändras körvyn medvetet: uppdatera baslinjen (helst ur CI-artefakten, så att den kommer från samma miljö som CI) i samma commit. Baslinjen i repot är tagen utanför CI, så i CI får jämförelsen tills vidare fela utan att stoppa publiceringen (`continue-on-error` i `.github/workflows/pages.yml`; röktesterna stoppar den fortfarande). Ta fram CI:s baslinje genom att köra arbetsflödet manuellt med `update_baseline`, checka in artefakten `ui-baseline` i `test/ui/baseline/` och ta sedan bort `continue-on-error`.

## Publicering

`.github/workflows/pages.yml` kör `npm test` och, i ett eget jobb `ui`, röktesterna (`npm run test:ui`), och publicerar appen på GitHub Pages vid push till `main`. Publiceringen kräver att båda jobben går igenom. Aktivera en gång under *Settings → Pages → Source: GitHub Actions*.

## Kända begränsningar (version 1)

- Bilar som rullar i växel med motorbroms. Friläge och elbilar/hybrider med regenerering ingår inte.
- Trafikljusens fas är okänd, så appen räknar alltid som om det är grönt och ger ingen signal före ljuset. Slår det om till rött får föraren bromsa.
- Väjningsplikt planeras som en lägre fart (*Målfart väjningsplikt*, standard 20 km/h), inte som stopp. Stopplikt är alltid stopp.
- Stopp- och väjningsplikt-noder på korsande vägar kan ibland hamna på rutten om de ligger inom 10 m från den.
- Följda signaler i sammanfattningen mäts med GPS-farten (fartminskning efter signalen), inte med accelerometern.

Vägdata © OpenStreetMap-bidragsgivare.
