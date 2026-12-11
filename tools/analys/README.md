# Analys av körloggar

Ett verktyg för att hitta mönster i loggarna från Bromsfri körning och rita diagram av dem.
Det är skrivet för att användas av Claude från kommandoraden: varje kommando skriver en tabell
som text och sparar diagram som PNG, så att resultatet går att läsa direkt.

```
python3 tools/analys/analys.py list
python3 tools/analys/analys.py compare 4 10
python3 tools/analys/analys.py ideas växlar
```

## Kom igång

- Python 3.10 eller nyare och `pip install -r tools/analys/requirements.txt` (numpy, pandas, matplotlib).
- Loggarna (`.json` eller `.json.gz`, appens fulla logg) läggs **utanför repot**. Verktyget letar i
  `$BROMSFRI_LOGGAR`, annars i mappen `bromsfri-loggar` bredvid repot. `--loggar MAPP` pekar ut en annan.
- Diagram, ljud och CSV hamnar i `tools/analys/ut/` (ändras med `--ut` eller `$BROMSFRI_UT`).

Loggarna innehåller positioner, och det gör diagrammen och tabellerna också. Därför checkas varken
loggar eller `ut/` in (se `.gitignore`), och inga platser eller koordinater ska skrivas in i koden,
testerna eller dokumenten.

## Välja körningar

`list` numrerar loggarna i tidsordning, från 1. De flesta kommandon tar noll eller flera körningar:

| Skriv | Betyder |
|---|---|
| (inget) eller `alla` | alla körningar med minst en minuts data |
| `4` | körning 4 |
| `3-6` | körning 3 till 6 |
| `kyrka` | körningar vars mål, id eller filnamn innehåller ordet |

Korta loggar (under en minut) tas bara med när de pekas ut med nummer.

## Kommandon

`analys.py KOMMANDO --help` visar alla flaggor och vad tabellens kolumner betyder.

**Överblick**

| Kommando | Vad det ger |
|---|---|
| `list` | en rad per körning. `--allt` visar alla nyckeltal, `--kol a,b` ett urval |
| `info N` | en loggs innehåll: tabeller, takt, hål, händelser |
| `columns` | ordlista: varje kolumn, enhet och betydelse. `--tabell obd` visar en annan tabell |
| `events` | händelser per typ, eller en typ som tabell (`--typ coast`) |
| `trend -y a,b` | nyckeltal körning för körning (lärkurva) |
| `relate -y l100` | vilka andra nyckeltal följer ett nyckeltal? (rangkorrelation) |
| `ideas [ord]` | idékatalogen `IDEER.md`, hela eller de avsnitt som innehåller orden |

**Diagram**

| Kommando | Vad det ger |
|---|---|
| `plot N -y a+b,c` | valfria kolumner mot tid eller sträcka. Komma = ny ruta, plus = samma ruta |
| `routes` | vilka körningar som delar väg |
| `compare A B` | körningar på samma sträcka, lagda mot varandra efter position |
| `map N --color kol` | spåret, färgat efter en kolumn eller efter körläge |
| `around -e TYP -y a,b` | medianen av kolumner före och efter en sorts händelse |

**Bränsle och energi:** `states` (tid, sträcka och bränsle per körläge), `fuelmap` (bilens bränslekarta),
`steady` (förbrukning per fart på plan väg, med backar och fartökning borträknade), `cold` (vad kall motor kostar), `energy` (vart bränslets energi tog vägen), `ghost` (vad som sparats om
varje bromsning varit en rullning).

**Appens råd och modell:** `advice` (släpp-signalerna från signal till mål), `coast` (rullningarna),
`model` (rullmodellen över körningarna), `curves` (kartans kurvor mot de uppmätta).

**Bilen:** `carlife` (km utan logg, tankning, tomgång före start, omstarter), `health` (motorns värden),
`gears` (utväxlingar), `mass` (bilens vikt ur bränsleeffekten), `weather` (temperatur, lufttryck, ljus, vindtecken),
`skid` (hjulspinn, låsning och sladd i sidled: var och hur mycket), `skidfilm` (spinnen och sladdarna som film
i fågelvy på kartans vägar, MP4; kräver ffmpeg).

**Telefonen och mätningen:** `quality` (takt, hål, GPS, kartdata), `lag` (klockor, fartskala och varje kanals fördröjning),
`phone` (hur telefonen sitter och när den flyttas), `spectrogram N` (frekvenser över tid),
`vibration` (vägens ojämnhet och gupp), `wheel` (hjulets omkrets ur vibrationerna).

**Föraren:** `driver` (pedalens småarbete, mjukhet, åksjukedos, förutsägbarhet, kraftdiagram).

**Platser:** `stops` (varje stopp och vad bilen stod vid), `places` (förlustkarta i rutor).

**Övrigt:** `anomalies` (udda ögonblick utan hypotes), `sonify N` (körningen som ljud).

Gemensamma flaggor: `--csv FIL` sparar tabellerna, `--json` skriver resultatet som JSON,
`--rader N` visar fler rader, `--loggar` och `--ut` byter mappar.

## Kolumner

`plot`, `map`, `compare` och `around` tar kolumnnamn. Utan prefix menas tabellen med en rad per sekund:

| Namn | Källa |
|---|---|
| `vKmh`, `pedal`, `fuelLh`, `grade`, `a`, `state` … | sekundtabellen: appens värden plus härledda (se `columns`) |
| `rough`, `roughLow`, `roughMid`, `roughHigh`, `bump` | lodrät skakning per sekund ur accelerometern |
| `gear`, `ratio` | vanligaste utväxlingarna och varv per km/h |
| `obd.rpm`, `obd.pedalRaw` … | bilens rådata, ca 4 gånger per sekund |
| `slow.oilC`, `slow.moduleV`, `slow.fuelLevelPct` … | övriga värden från bilen, lästa glest |
| `gps.acc`, `compass.heading` | positionens och kompassens rådata |
| `motion.vert`, `motion.mag`, `motion.rot`, `motion.ax` … | rörelsesensorerna, ca 60 gånger per sekund |

`around` tar också `abs:kolumn` (beloppet) och `d:kolumn` (ändring per sekund).

## Arbetsgång

1. `list` och `routes` för att se vad som finns och vilka körningar som går att jämföra.
2. Ett färdigt kommando för frågan, eller `ideas ord` för att hitta rätt.
3. `plot N -y … --span A:B --strip` för att titta närmare på ett avsnitt som en tabell pekat ut.
4. Öppna PNG-filen och titta på den innan något påstås om den.

Samma sak från Python, när inget kommando räcker:

```python
import sys; sys.path.insert(0, 'tools/analys')
from bromslogg import load_all, select, derive
runs = load_all()                       # alla loggar, numrerade
derive.FLEET = [r for r in runs if r.usable]   # den gemensamma rullmodellen räknas på dessa
r = select(runs, ['4'])[0]
r.frame        # en rad per sekund, med härledda kolumner
r.obd, r.motion, r.gps, r.slow          # rådata på loggens tidsaxel (kolumnen t)
r.ev('coast')  # händelser av en typ
```

## Så räknas det, och vad som är osäkert

- **Tid.** Alla tabeller har `t` i sekunder från loggens första mätpunkt. Rådatan har egna klockor
  (GPS: positionens tid, övrigt: telefonens klocka) och läggs på samma axel genom att para ihop
  samma positioner i rådata och logg.
- **Fördröjning.** Rörelsedata och OBD stämplas när värdet når appen; OBD-slingan frågar efter flera
  värden i tur och ordning och stämplar varvet när alla är besvarade. GPS stämplas med positionens tid.
  `lag` mäter varje kanals fördröjning mot accelerometern, som är snabbast. Varvtal och pedal går inte
  att mäta så, eftersom motorns svar blandas in.
- **Sträcka.** `dist` är körd sträcka sedan start. Appens `s` börjar om vid varje ny rutt.
- **Bränsle** räknas ur bilens rådata med samma regel som appen (högst 2 s per värde) och ska stämma med
  loggens `stats.obd.fuelL`. Ger bilen inget flöde räknas det ur luftflödet, som i appen.
- **Rullmodellen.** Analysen använder en gemensam modell, anpassad till alla godkända rullningar i alla
  inlästa körningar, så att körningar går att jämföra. Appens modell per körning finns kvar i `list` och `model`.
- **Broms är en skattning.** Loggen har ingen bromsgivare. Körläget `broms` betyder släppt gas och minst
  0,3 m/s² mer inbromsning än rullmodellen väntar, två mätpunkter i rad. Mjuk bromsning missas, och en
  brant backe som höjddatan inte känner till kan se ut som broms.
- **Farthållare.** När farthållaren drar visar pedalen 0 fast bränslet går. Körläget räknar det som `gas`.
- **Höjd och lutning.** `h` och `grade` kommer ur appens höjdprofil, som delvis bygger på bränsleflödet
  (backen som bilen känner den). Den duger för körläge och energibudget, men inte för att räkna bort
  backarnas bränsle: då förklarar bränslet sig självt. `steady` tar därför stigningen ur GPS-höjden.
- **Spinn, låsning och sladd** har ingen egen givare. `skid` jämför hjulens fart (bilens hastighetsgivare)
  med bilens fart (GPS-dopplern): skillnader över 3–4 km/h är säkra, men under 10 km/h visar givaren
  fart fast bilen står, och GPS-farten är för låg de första sekunderna efter start och efter hål.
  Sladdvinkeln är gyrots vridning kring lodlinjen minus GPS-kursens. Vissa webbläsare anger gyrots
  axlar i annan ordning än standarden, så ordningen väljs efter GPS-kursen. Accelerometerns värden
  utan tyngdkraft filtreras i webbläsaren och följer inte långvarig acceleration; lodlinjen tas därför
  ur värdena med tyngdkraft. Sladdvinklar under 5–10 grader går inte att skilja från GPS-kursens brus.
- **Massa** är antagen (1 500 kg) i `energy` om den inte ges med `--massa`. `mass` kan bara skilja massa
  från verkningsgrad om den ena är känd.
- **Hål.** När appen ligger i bakgrunden saknas data. Diagrammen lämnar hålen tomma, `stops` skiljer
  väntan från hål, och `quality` listar dem.
- **Få körningar.** `relate`, `weather` och `trend` visar samband som lätt uppstår av en slump med
  ett tiotal körningar. De är uppslag att titta närmare på.
- **Tidszon.** Klockslag visas i Europe/Stockholm (ändras med `$BROMSFRI_TZ`).

## Bygga vidare

- Ett kommando är en funktion med `@command(...)` i `bromslogg/commands/`. Den får ett `ctx` med
  `ctx.runs`, `ctx.args` och `ctx.out` (`table`, `note`, `fig`).
- Ett nyckeltal per körning läggs till med `@metrics.provider`. Då syns det i `list --allt`, `trend` och `relate`.
- Diagram följer `bromslogg/style.py`: en palett i fast ordning, en y-axel per ruta, förklaring bara
  vid minst två serier, och `style.title()` anropas sist.
- Nya uppslag skrivs in i `IDEER.md` under en egen `## `-rubrik, med kommandot som tar upp dem.

## Test

```
python3 -m unittest discover -s tools/analys -p 'test_*.py'
```

Testet bygger en påhittad logg och kör alla kommandon mot den. Det använder inga riktiga körningar.
