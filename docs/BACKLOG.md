# Backlogg

Önskemål som ska göras. Stryk eller flytta en punkt när den är klar.

## 1. Tid i stället för sträcka till släppet

Körvyn visar i dag hur långt det är kvar till släppet, till exempel
"släpp om 250 m" (`js/app.js`, `distToRelease` i rubrik, tidslinje och
släppvyernas undertext). Visa i stället hur lång tid det är kvar, till exempel
"släpp om 8 s", räknat på nuvarande fart. Släppljuset räknar redan i sekunder
(`tRel` i `js/slappvy.js`), så alla vyer bör säga samma sak.

## 2. OBD-dosan ansluter av sig själv

Appen ska själv koppla in OBD-dosan när den behövs, till exempel när en
körning startar eller dosan får ström vid tändningen, utan att föraren trycker
på OBD-knappen. Dosan som användes senast ska kommas ihåg och anslutas
automatiskt. I dag ansluter `js/obd.js` först när föraren valt dosan, och
försöker sedan igen (`retryTimer`) bara så länge `wanted` är satt. Web
Bluetooth kräver normalt en knapptryckning första gången, men en redan
godkänd dosa kan nås via `navigator.bluetooth.getDevices()`.

## 3. Visa alla repliker som läses upp

Allt som appen säger med rösten (`speak` i `js/audio.js`) ska också stå
utskrivet på skärmen, så att det går att läsa i efterhand. Till exempel en
textrad i körvyn och en lista över replikerna i sammanfattningen och
körloggen.

## 4. Graf: hastighet mot momentan bränsleförbrukning

Rita en graf med hastighet (km/h) på ena axeln och momentan
bränsleförbrukning (l/100 km eller l/h) på den andra. Kurvan beräknas ur alla
sparade körningar tillsammans, inte bara den senaste, och blir bättre ju mer
föraren kör. Data finns i körloggarna (OBD-bränsleflöde) och
bränslemodellen (`js/fuelmodel.js`).

## 5. Vad sparas om man kör 10 km/h långsammare (eller snabbare)?

Räkna ut hur mycket bränsle (och pengar) föraren sparar på att sänka farten
med 10 km/h vid högre hastigheter, till exempel från 110 till 100 km/h, och
hur mycket det kostar att höja den lika mycket. Bygger på samma kurva som
punkt 4 och kan visas bredvid grafen.

## 6. Knapparna längst upp ska få plats

Knapparna i överkanten (körvyns rad med fart, skyltar, OBD-knappen och
helskärm, och verktygsraden på andra skärmar) trängs eller hamnar utanför på
smala skärmar. De ska alltid få plats, till exempel genom mindre knappar,
radbrytning eller en meny för de som inte ryms.
