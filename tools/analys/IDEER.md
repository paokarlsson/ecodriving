# Idékatalog

Allt som går att undersöka i körloggarna, och hur man tar upp det. Varje avsnitt har frågan,
kommandot som svarar på den, och vad som återstår. `analys.py ideas ORD` visar avsnitten som
innehåller ordet.

Läget anges så här: **klart** = ett kommando svarar på frågan. **delvis** = kommandot ger underlaget
men svaret kräver fler körningar eller en bättre metod. **recept** = inget eget kommando, men stegen står här.

Inga resultat från enskilda körningar skrivs in här. Loggarna innehåller positioner och hör inte hemma i repot.

---

# Bränsle och körstil

## Vad förklarar skillnaden i förbrukning mellan körningar?
Läge: delvis. `relate -y l100` rangordnar alla andra nyckeltal efter hur väl de följer förbrukningen.
`list` och `trend -y l100,snittKmh,stopp,kylStartC` visar dem sida vid sida.
Återstår: med få körningar går fart, stopp, kyla och körstil inte att skilja åt. Jämför hellre samma
sträcka med `compare`, där vägen är densamma och bara körningen skiljer.

## Bilens egen bränslekarta
Läge: klart. `fuelmap` ger flödet per fart och acceleration och per varvtal och last, en rå tabell vid
jämn fart och tomgångsflödet. `--varm` tar bara med varm motor. För plan väg, se `steady`.

## Förbrukning per fart på plan väg
Läge: klart. `steady` bokför allt bränsle under körning med gas på farten själv, stigningen och
fartökningen, och ger l/100 km per fart med ett spann. Sträckor med jämn fart räknas separat som kontroll,
och en tabell per körning visar hur mycket det skiljer mellan dagar. Kommandot ger också vad en meter
stigning och en fartökning kostar i bränsle.
Stigningen tas ur GPS-höjden, eftersom appens höjdprofil delvis bygger på bränsleflödet.
Återstår: låga farter (under 50 km/h) och farter över 90 har lite körning med gas och varm motor.
De fylls på med fler körningar. Vinden går att ta ut först när samma väg körts åt båda hållen.

## Motorbroms mot rullning, och vad varje släpp sparar
Läge: klart. `states` visar tid, sträcka och bränsle i lägena gas, rullar (bränsle på), motorbroms
(bränsle av), broms och stilla. `coast` delar rullningarna efter andelen med bränslet avstängt (cutPct)
och visar att de bromsar olika mycket. `events --typ saved` listar appens egen räkning per släpp.
Återstår: rullmodellen har en enda kurva för båda sorterna. Två kurvor (bränsle av, bränsle på) går
att anpassa ur `derive.coast_points()` med cutPct som urval.

## Kall motor
Läge: klart. `cold` visar kylvätskan över tiden och flödet jämfört med varm motor i samma fart och
acceleration, och räknar ut vad uppvärmningen kostade per körning.

## Hur tiden fördelas mellan gas, rullning, motorbroms och stillastående
Läge: klart. `states`, `plot N -y vKmh --strip` (remsa med körläget) och `map N --color state`.

# Appens råd

## Följs råden, och hur lång är reaktionstiden?
Läge: klart. `advice` följer varje signal från släpp till mål: följd eller sen, reaktionstid, om
gasen trycktes ned igen. `trend -y följdaPct,reaktS` visar utvecklingen.

## Kom bilen fram i planerad fart?
Läge: klart. `advice` jämför planerad och faktisk fart vid målpunkten, per sorts mål.
Mål som passeras i full fart är oftast inte mål alls: skylten gäller en annan väg. Den listan är ett
underlag för att rätta kartläsningen i appen.

## Är appens siffra för sparat bränsle rimlig?
Läge: delvis. `list --kol nr,bränsleL,sparatL,sparatSignalL` ställer den mot uppmätt förbrukning, och
`events --typ saved` visar posterna. Återstår: en oberoende räkning. Receptet är att för varje rullning
ta flödet vid jämn fart ur `fuelmap` (samma fart) minus uppmätt flöde under rullningen.

# Rullmodellen

## Hur A och C ändras körning för körning
Läge: klart. `model` ritar förutsagd inbromsning vid 50, 70 och 90 km/h med modellen före varje körning,
och jämför med en egen anpassning av alla rullningar.

## Uppmätt mot förutsagd inbromsning
Läge: klart. `coast` visar varje rullnings avvikelse (resid) och justeringarna under rullning (liveCoast).
`weather` grupperar avvikelserna på färdriktning. `relate -y rullResidMedian` letar samband med temperatur,
fart och annat.

## Vilka rullningar godtas och varför avvisas resten?
Läge: klart. `coast` räknar skälen och visar godkända och avvisade i samma diagram.

# Kurvor

## Kartans radie mot uppmätt, och varför kurvor blir ogiltiga
Läge: klart. `curves` jämför radie, planerad och uppmätt sidkraft och räknar skälen till ogiltiga kurvor.

## Vilken sidkraft väljer föraren själv?
Läge: klart. `curves` ger förarens sidkraft i kurvorna, `driver` ger sidP95 och kraftdiagrammet.
Återstår: att föreslå ett eget värde på inställningen aLat. Ta medianen av uppmätt sidkraft i giltiga
kurvor över minst ett tjugotal kurvor.

# Samma sträcka flera gånger

## Vad skiljer en bra körning från en dålig på samma väg?
Läge: klart. `routes` hittar körningar som delar väg (även åt motsatt håll). `compare A B -y vKmh,pedal`
lägger dem mot varandra efter position och visar bränsle sedan start och tidsskillnad.

## Platser där det alltid blir broms eller stopp
Läge: klart. `places` (bromsenergi per ruta), `places --efter stopp`, och `stops` för varje enskilt stopp.
`--minst 3` tar bara rutor som passerats flera gånger.

# Mätningens kvalitet

## GPS-noggrannhet, pauser och omräknade rutter
Läge: klart. `quality` för alla körningar, `quality N` för ett diagram över en körning.

## GPS-fart mot bilens fart
Läge: klart. `lag` ger skalfaktor, nivåskillnad och tidsförskjutning. `anomalies --signal gpsfart`
hittar ögonblicken där de går isär, till exempel de första sekunderna av en logg.

## Höjd: GPS, höjdkartan och bilens egen lutning
Läge: klart. `quality` visar höjdkartans avvikelse från GPS och lutningens brus.
`plot N -y alt+altFused+h,grade,gradeObd -x dist` ritar dem mot varandra.

## Kartdata som saknas
Läge: klart. `quality` listar misslyckade hämtningar och andelen av rutten med känd hastighetsgräns.

## Bilens anslutning: tapp och ojämn takt
Läge: klart. `quality` (takt och hål per ström), `info N`, `events --typ obd`.

# Bilens hälsa

## Bränslekorrigering, lambda, temperaturer, spänning
Läge: klart. `health` ger median och spann per körning för de värden bilen lämnar.
`plot N -y slow.ltft1Pct,slow.stft1Pct,slow.oilC` visar dem över tiden.
Att hålla ögonen på: långtidskorrigeringen (LTFT) ändras efter en tankning och ska sedan ligga stilla.

# Bilens liv utanför loggarna

## Hur mycket körs utan appen?
Läge: klart. `carlife` jämför bilens egen vägmätare mellan loggarna med loggad sträcka.
Mätaren visar hela kilometer, så varje lucka är osäker på en kilometer.

## Tankningar och tankens storlek
Läge: klart. `carlife` hittar tankningar (nivån stiger varaktigt) och skattar tankens storlek ur
förbrukat bränsle mot fallande nivå. Givaren skvalpar flera procent, så skattningen är grov.
Återstår: förbrukning mellan två tankningar, när loggarna täcker en hel tank.

## Motorn går innan loggen börjar
Läge: klart. `carlife` (motorIgångFöreS). Tomgångsflödet ur `fuelmap` gånger tiden ger kostnaden.

## Omstarter mitt i en körning
Läge: klart. `carlife` (motorstarter) och `quality N`, där hålen i loggen syns.

## Utetermometern som värms av motorn
Läge: klart. `weather` visar första och lägsta värdet. Använd det lägsta (uteMinC).

# Telefonen som mätinstrument

## Vägens yta ur skakningarna
Läge: delvis. `vibration` ger skakning per fart och band, de skakigaste hundrametersavsnitten och enstaka
gupp. `map N --color rough` och `places --efter skak --minst 3` ritar det på kartan.
Återstår: att skilja asfalt, grus, snö och is. Det kräver avsnitt där underlaget är känt, att jämföra
bandens fördelning mot. Jämför samma väg vid olika temperatur med `compare A B -y roughMid,roughHigh`.

## Hjulets omkrets, obalans och dubbar
Läge: delvis. `wheel` letar en ton som följer farten och ger omkretsen. `spectrogram N --omkrets M`
ritar hjulvarvet i spektrogrammet. Tonen är svag när telefonen sitter mjukt, och resultatet räknas som
tydligt bara om flera körningar ger samma omkrets.
Återstår: dubbar ger en ton vid antal dubbar gånger hjulvarvet, långt över vad 60 mätningar per sekund
visar direkt. Den viks ner i spektrumet (se `sig.fold`) och går att leta på samma sätt som hjultonen.

## Motorns vibration mot varvtalet
Läge: klart. `spectrogram N` ritar motorns varv som linje. `--signal mag` eller `ax` byter riktning.

## Växlar och utväxling
Läge: klart. `gears` hittar de vanliga utväxlingarna, tid och bränsle i var och en, och prövar om lådan
är stegad eller steglös. `plot N -y ratio,obd.rpm,vKmh` visar förloppet.

## Telefonens beteende: flyttad, lyft, tappad takt
Läge: klart. `phone` hittar ögonblick då telefonen bytt läge varaktigt och perioder med låg takt.
`events --typ view` visar när visningen i appen ändrats.
Återstår: skärmtryck loggas inte, så användning under färd syns bara som rörelse.

# Bilen som våg och väderstation

## Väga bilen
Läge: delvis. `mass` anpassar bränsleeffekt mot effektbehov och ger massa delat med verkningsgrad, och
en massa för antagen verkningsgrad (`--eta`). Skillnaden mellan körningar (passagerare, last) syns om
den är större än spridningen som kommandot redovisar.
`steady` ger samma kvot på ett annat sätt, ur vad en meter stigning kostar med GPS-höjden som mått.
`mass` räknar med appens höjdprofil, som delvis bygger på bränsleflödet, så `steady` är det oberoende talet.
Återstår: en känd punkt. Väg bilen en gång, eller kör en känd last, så blir verkningsgraden bestämd.

## Väggrepp: spinn, låsning och sladd
Läge: delvis. `skid` hittar hjulspinn och låsning ur hjulens fart mot GPS-farten, med storlek, längd,
gas, varvtal och gata, och ritar varje händelse. Sladd i sidled skattas ur gyrot mot GPS-kursen men
är säker bara när hjulen slirar samtidigt. Antalet tillfällen med kraftig gas står bredvid, så att
andelen som slutar i spinn går att följa. `skidfilm` gör en film i fågelvy av varje händelse: bilen på
kartans vägar, däckspår som mörknar där hjulen slirar, och fart, gas och sladdvinkel bredvid.
Återstår: sladd i sidled behöver en bättre färdriktning än GPS-kursen, till exempel kartans väg.
Med fler körningar kan spinn per kraftig gas bli ett mått på väglaget, att ställa mot utetemperaturen.

## Rullmotståndet som väglagsgivare
Läge: delvis. `weather` ställer medelinbromsningen i rullningarna mot utetemperaturen.
`relate -y rullResidMedian` letar andra samband. Återstår: fler körningar i olika väglag, och en
anteckning om väglaget per körning att jämföra med.

## Luftmotståndet som vindmätare
Läge: delvis. `weather` visar rullningarnas avvikelse per färdriktning: motvind syns som plus åt ett håll
och minus åt det motsatta. `routes` hittar tur och retur på samma väg, `compare` lägger dem mot varandra.
Återstår: vindstyrkan. Avvikelsen i m/s² delad med 2·C·v ger vindens fart längs vägen.

## Väder: lufttryck, temperatur och höjd ur trycket
Läge: klart. `weather` ger temperatur, tryck och tryck omräknat till havsnivå.
`plot N -y slow.baroKpa,h` visar trycket mot höjden. Givaren har hela kilopascal, ungefär 85 meter i höjd.

## Batteri och generator
Läge: delvis. `health` (moduleV), `trend -y voltMin,voltMed`, `plot N -y slow.moduleV,obd.rpm --span 0:120`.
Återstår: kallstarten själv ligger oftast före loggens början. Lägsta spänning under en omstart mitt i
en körning är det närmaste som går att få.

# Människan

## Pedalens småarbete
Läge: klart. `driver` ger pedalväg, vändningar per minut och darr, bara när föraren själv gasar.
`trend -y pedalVändMin,pedalDarr` över körningarna, `plot N -y obd.pedalRaw --span A:B` för detaljen.
Återstår: förändring inom en körning (trötthet). Dela körningen i tiondelar och räkna samma mått per del.

## Mörker
Läge: delvis. `driver --per ljus` grupperar på dagsljus, skymning och mörker (solhöjd ur tid och plats).
`weather` visar solhöjden per körning. Återstår: körningar i dagsljus att jämföra med.

## Komfort och åksjuka
Läge: delvis. `driver` ger ryck, de hårdaste 5 procenten åt varje håll, och en åksjukedos ur de långsamma
svängningarna (0,1–0,5 Hz). Dosen räknas på sekunddata och jämför körningar med varandra.
Återstår: vägning enligt ISO 2631 på rörelsedatan i full takt, för värden som går att jämföra med gränsvärden.

## Lärkurvan
Läge: klart. `trend -y följdaPct,reaktS,bromsKJtKm,rullarPct,pedalVändMin` visar körning för körning.
Återstår: längre uppehåll mellan körningar, för att se om det lärda försvinner.

## Vad händer när rösten säger något?
Läge: klart. `around -e release -y pedal,abs:jerk,vKmh` lägger alla signaler på varandra och visar
medianen före och efter. `--where` väljer en sorts signal. Samma kommando fungerar för alla händelser
och för övergångar till ett körläge (`-e state:broms`).

# Staden

## Trafikens rytm
Läge: delvis. `stops` listar varje stopp med klockslag, plats och vad bilen stod vid (trafikljus,
väjning, stopplikt eller annat, ur kartdatan i loggarna). `places --efter stopp` lägger ihop väntan per ruta.
Återstår: samma plats vid olika klockslag kräver många passager. Gruppera `stops --csv` på plats och timme.

## Gröna vågor
Läge: delvis. `stops` visar per trafikljus hur många passager som slutade i stopp och lägsta farten
genom korsningen. Återstår: farten in mot ljuset för passager med och utan stopp, för att hitta farten som bär.
Receptet är `around -e state:stilla -y vKmh --före 40 --efter 5` för stoppen, mot `compare` för passagerna utan.

## Förlustkarta
Läge: klart. `places` färgar rutor efter bromsenergi, väntan, tomgångsbränsle, bränsle, tid eller skakning,
i summa eller per passage, och namnger vägen.

# Fysik och information

## Energibudget
Läge: klart. `energy` delar bränslets energi på luftmotstånd, rullmotstånd och friktion, broms, höjd,
tomgång och förluster i motor och drivlina. Massan antas om den inte ges med `--massa`.

## Spöket
Läge: delvis. `ghost` räknar för varje bromsning var gasen hade behövt släppas för att rulla ner till
samma fart på samma plats, och vad det hade sparat i bränsle och kostat i tid.
Återstår: den bästa möjliga körningen över hela sträckan (även lägre toppfart och tidigare släpp före
backar). Det är ett optimeringsproblem över höjdprofilen och hastighetsgränserna, som finns i loggen.

## Förutsägbarhet
Läge: klart. `driver` ger hur mycket farten ändras på fem sekunder och hur mycket av det som en rak
fortsättning missar (överraskning5sKmh). De oväntade ögonblicken hittas med `anomalies --signal a,jerk`.

## Hoptryckbarhet
Läge: klart. `driver` (bitarPerS): fart och pedal som steg per sekund, packade. Lågt värde = jämn körning.
Måttet behöver varken karta eller modell.

## Körningen som ljud
Läge: klart. `sonify N` skriver en ljudfil där tonen följer varvtalet, styrkan följer gasen och
bromsning hörs som brus. `--fart` väljer hur mycket snabbare än verkligheten.

# Tid och fel

## Klockornas drift och fördröjningen i varje kanal
Läge: klart. `lag` ger bilens fördröjning mot GPS, för körningens båda halvor (driften), och kompassens
vridning mot färdriktningen. Den mäter också varje kanals fördröjning mot accelerometern, på samma
händelser: OBD-farten (även per slingvarv, så att väntan i slingan skiljs från bilens egen), GPS-farten,
GPS-positionen och GPS-kursen (mot gyrot).
Återstår: hur sent en GPS-position når appen. Loggen har bara positionens egen tidsstämpel; med
mottagningstiden bredvid (telefonens klocka när värdet kom) går den att mäta. Varvtalet och pedalen
går inte att mäta så här: motorn varvar upp innan bilen accelererar, så där blandas fysik in.

## Det som inte passar in
Läge: klart. `anomalies` jämför varje sekund med alla andra körningar, i tretton signaler, och slår ihop
sekunderna till ögonblick. Det visar också platser där samma signal avviker i flera körningar.
Nästa steg efter en träff är alltid att titta: `plot N -y vKmh,pedal,fuelLh,obd.rpm --span A:B --strip`.

# Inte byggt

## Läsa loggar direkt från lagringen
Verktyget läser filer från en mapp. Att hämta delade loggar från appens lagring kräver en läsnyckel
som inte finns i repot. Exportera loggarna från appen och lägg dem i loggmappen.

## Flera bilar
Den gemensamma rullmodellen och bränslekartan förutsätter att alla inlästa loggar kommer från samma bil.
Med flera bilar: en mapp per bil, och `--loggar` för att välja.
