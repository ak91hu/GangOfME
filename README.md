<p align="center">
  <img src="docs/logo.svg" alt="GANG OF ME – Rewind Heist" width="900">
</p>

<p align="center">
  <a href="https://ak91hu.github.io/GangOfME/"><img src="https://img.shields.io/badge/%E2%96%B6%20J%C3%81TSSZ-a%20b%C3%B6ng%C3%A9sz%C5%91ben-2EE6FF?style=for-the-badge&labelColor=070B14" alt="Játssz a böngészőben"></a>
  <a href="https://ak91hu.github.io/GangOfME/?demo"><img src="https://img.shields.io/badge/%E2%97%80%E2%97%80%20BEMUTAT%C3%93-Dokk%207-FF4FD8?style=for-the-badge&labelColor=070B14" alt="Bemutató"></a>
</p>

<p align="center">
  <a href="https://github.com/ak91hu/GangOfME/actions/workflows/ci.yml"><img src="https://github.com/ak91hu/GangOfME/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ak91hu/GangOfME/actions/workflows/pages.yml"><img src="https://github.com/ak91hu/GangOfME/actions/workflows/pages.yml/badge.svg" alt="Pages"></a>
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/Canvas%202D-neon%20noir-070B14" alt="Canvas 2D">
  <img src="https://img.shields.io/badge/Web%20Audio-128%20BPM%20szintetiz%C3%A1lt-FFB020" alt="Web Audio">
  <img src="https://img.shields.io/badge/tesztek-20%20%E2%9C%94-3DFF8A?logo=vitest&logoColor=white" alt="Tesztek">
  <img src="https://img.shields.io/badge/szimul%C3%A1ci%C3%B3-determinisztikus%2060%20Hz-2EE6FF" alt="Determinisztikus">
  <img src="https://img.shields.io/badge/nyelv-HU%20%7C%20EN-A3FF4F" alt="HU | EN">
  <img src="https://img.shields.io/badge/offline-j%C3%A1tszhat%C3%B3-8FA3C7" alt="Offline">
  <img src="https://img.shields.io/badge/runtime%20f%C3%BCgg%C5%91s%C3%A9g-0-B36BFF" alt="0 runtime függőség">
</p>

<h3 align="center">A bandád te vagy. Négyszer.</h3>

<p align="center">
  Felülnézetes, időhurkos rablós akciójáték. Egy hurok 60 másodperc. Minden megtartott hurok után a korábbi éned
  hologram-echóként pontosan megismétli, amit csináltál – te pedig mellette, vele együtt, <i>őt kimentve</i> dolgozol tovább.
  A negyedik hurokban négy éned rabol egyszerre.
</p>

<p align="center">
  <img src="docs/teaser.gif" alt="Teaser: a Dokk 7 végső hurka – négy echó, önmentés, robbantás, helikopteres kijutás" width="720">
  <br><sub>A Dokk 7 végső hurka a beépített bemutatóból (3× gyorsítva): a III. Gépágyús leszedi a mesterlövészt, aki az I. hurokban végzett az Árnnyal – <b>önmentés</b> –, a IV. Betörő kirobbantja a trezor oldalfalát, és helikopterrel kijut.</sub>
</p>

---

## Tartalom

- [Hogyan működik?](#hogyan-működik)
- [Képek](#képek)
- [Irányítás](#irányítás)
- [Mechanikák](#mechanikák)
- [Pontozás](#pontozás)
- [Játékmódok és meta](#játékmódok-és-meta)
- [Akadálymentesség](#akadálymentesség)
- [Technika](#technika)
- [Fejlesztés](#fejlesztés)
- [Eltérések a specifikációtól](#eltérések-a-specifikációtól)

## Hogyan működik?

<p align="center"><img src="docs/loops.svg" alt="Négy hurok, egy rablás" width="900"></p>

1. **Eligazítás** – megnézed a pálya térképét (őrök, kamerák, zsákmány, kijáratok), kitet, beszivárgási pontot, kütyüt és felszerelést választasz.
2. **Felvétel** – 60 másodperced van. Lopakodsz, lősz, zsákmányt viszel ki. Ha meghalsz: *„Ez nem a vég. Ez az első hurok.”*
3. **◀◀ Visszatekerés** – VHS-effekt, a szalag visszapörög.
4. **Vágóasztal** – térkép az összes úttal, többsávos idővonal (halál ✕, felvétel ◆, kijutás ⇥, riadó ⚠), lejátszófej, amit húzva az echók szellempöttyei mozognak. Döntesz: **Megtartás**, **Újra**, **Időzár** vagy **Visszavonás**.
5. **Következő hurok** – a korábbi éned echóként ismétel. Ha valaki elállja az útját, *elakad* – a világ fizikailag reagál, a pillangóhatás valódi.
6. **Időzár** – a végső idővonal kimentett zsákmánya számít. Bélyegző, minősítés, felszerelés-veszteség, megosztható visszajátszás-kód.

## Képek

| Vágóasztal | Eligazítás |
|:--:|:--:|
| <img src="docs/shot-cutting-room.png" alt="Vágóasztal" width="430"> | <img src="docs/shot-briefing.png" alt="Eligazítás" width="430"> |
| **Önmentés** | **Robbantás a trezornál** |
| <img src="docs/shot-selfsave.png" alt="Önmentés" width="430"> | <img src="docs/shot-breach.png" alt="Robbantás" width="430"> |
| **Négy éned egyszerre** | **Eredmény** |
| <img src="docs/shot-final-loop.png" alt="Végső hurok" width="430"> | <img src="docs/shot-results.png" alt="Eredmény" width="430"> |

## Irányítás

| Művelet | Billentyűzet + egér | Kontroller | Érintőképernyő |
|---|---|---|---|
| Mozgás | `WASD` / nyilak | bal kar | bal oldali lebegő kar |
| Célzás / tűz | egér / bal gomb | jobb kar / `RT` | jobb oldali tűzkar (koppintás = célsegédes lövés) |
| Kitérés (2 töltet) | `Space` | `B` | `»` |
| Interakció | `E` | `A` | `E` (zsákmány közelében világít) |
| Kit-képesség | `F` | `Y` | `F` |
| Kütyü | `Q` | `X` | `Q` |
| Időtörés (Kronit) | jobb egérgomb / `Shift` | `LT` | `◷` |
| Átszállás egy echódba (végső hurok) | `1`–`4` | – | dupla koppintás a névjegyen |
| Hurok újraindítása | `R` nyomva tartva | `Select` nyomva tartva | `↺` nyomva tartva |
| Szünet | `Esc` / `P` | `Start` | `II` |

Célsegéd (ki / gyenge / normál / erős), automatikus tűz és balkezes tükrözés a beállításokban.

## Mechanikák

| | |
|---|---|
| **Echó** | A megtartott hurok útvonala és akciói (nem a nyers bemenet) játszódnak újra. Ha az echót elállják, *vár*, majd legfeljebb 1,5× sebességgel behozza a lemaradást. Ha egy interakció 0,2 s türelmi idő után sem sikerül, *tévesztés* (?) jelenik meg. |
| **Önmentés** | Ha egy korábbi hurokban végzett veled valaki, és most egy másik éned előbb intézi el – az echó túléli a saját halálát. +300 ₵ és fehér villanás. |
| **Őrszem** | Ha egy echó túllép a felvett útvonala végén (mert túlélte), helyben marad, és 60%-os pontossággal fedez. |
| **Átadás** | Ami egy echónál van, azt egy másik éned átveheti tőle (őrszemtől is). |
| **Átszállás** | A végső hurokban egyszer átveheted bármelyik élő echód irányítását – az addigi jelened őrszemmé válik. |
| **Időtörés** | Kronitért (ölés, felvétel, kombó) 2 másodpercre negyedére lassul az ellenfelek ideje; a zene mélyszűrőn szól. |
| **Riadó** | Kamera, drón, torony vagy hangos fegyver indítja. +12 s: zárókapuk, +16 s: erősítés. A zene torzított basszusra vált. |
| **Kitek** | **Betörő** (sörétes, robbanótöltet, nehéz zsákmány) · **Árny** (hangtalan géppisztoly, Fátyol, gyors interakció) · **Gépágyús** (golyószóró, Pajzsfal, lefogás) · **Technikus** (ívpisztoly láncvillámmal, kamera/torony/kapu feltörése) |
| **Kütyük** | füstgránát (megtöri a látóvonalat), csali-hologram, EMP, stimulátor |
| **Pálya** | fedezék (50%), betörhető gyenge falak, üvegfal, zárókapuk, lézerkapu + nyomólap, időablakos helikopter (0:36–0:56), robbanó hordók |
| **Ellenfelek** | Őr, Rohamosztagos, Mesterlövész (lézeres célzás), Pajzsos (elölről sebezhetetlen), Drón, Torony, Kamera – állapotjelzővel (`?` gyanakvó, `!` riadó) és látókúppal |

## Pontozás

```
végösszeg = (kimentett zsákmány + 300 ₵ × önmentés) × (1 + bónusz %)
bónusz %  = csendes munka 25% + teljes csapat 20% + 15% / ki nem használt hurok + stílus (kombó, max 10%)
minősítés = végösszeg / irányszám:  S ≥ 120% · A ≥ 90% · B ≥ 60% · C
```

A specifikáció mindkét számpéldáját (3 565 ₵ → C, 10 700 ₵ → A) teszt ellenőrzi.

## Játékmódok és meta

- **Kampány** – 5 kerület (Kikötő, Belváros, Laborkomplexum, Kaszinótorony, Kronosz-mag), két tutoriál (*Az echó*, *Önmentés*), a kézzel épített **Dokk 7**, és kerületenként seedelt, procedurális megbízások. Csillagok: A-minősítés, csendes munka, teljes csapat (+ platina).
- **Kronosz-mélység** – roguelite futam procedurális szintekkel; minden mélység előtt három anomália közül választasz (köd, páncélozott őrség, gyorsított idő, paradoxon…), utána **kiszállás vagy mélyebbre**. Bukásnál a nem bankolt zsákmány fele elvész, 5 mélységenként őrpont.
- **Napi anomália / Heti hajsza** – dátumból seedelt pálya és anomália, mindenkinek ugyanaz.
- **Gyakorló** (korlátlan visszavonás) és **Vasember** (nincs visszavonás és újrafelvétel, 1,5× jutalom).
- **Bázis** – Műhely (barkácsolás: gyakori / ritka / epikus tárgyak), Echó-labor (+hurokhossz, 5. hurok, második visszavonás), Infószoba (járőrutak, kameralátóterek a térképen), Feketepiac (eladás, Időzseb), Fegyverraktár (kitszint). Nincs energia, nincs várakozás – minden fejlesztés azonnali.
- **Visszajátszás** – a megosztókód csak a bemeneteket tartalmazza (4 bájt/tick, RLE + base64); lejátszás előtt a játék újraszimulálja és ellenőrzi.
- **Bemutató** – a Dokk 7 tervezői referenciamegoldása autopilóttal, rendezői kamerával (`?demo`).

## Akadálymentesség

Színvak módok (deutero-, proto-, tritanópia) és **alakkódolt echók** (▲ ■ ◆ ●) · mozgás- és villanáscsökkentés · kamerarázás csúszka · sebzésszámok ki/be · szövegméret · nagy kontraszt · balkezes tükrözés · célsegéd és automatikus tűz · lassabb ellenfelek opció a kampányban · rezgés három erősséggel · teljes HU/EN lokalizáció, a szövegek azonosítókkal, kódba égetett felirat nélkül.

## Technika

```
src/
├─ core/                 determinisztikus szimuláció – DOM nélkül, Node-ban is fut
│  ├─ fixed.ts           Q16.16 fixpont, 4096-os szinusztábla, egész atan2/isqrt, PCG32, számláló-alapú hash-RNG
│  ├─ map.ts             csempék, ütközés, látóvonal, sugárkövetés, A* útkeresés
│  ├─ world.ts           60 Hz-es szimuláció: echók, ellenfél-AI negyed-tick időskálával, riadólánc, zsákmány, FNV-1a állapot-hash
│  ├─ raid.ts            Megtartás / Újra / Visszavonás / Időzár, pontozás, visszajátszás-fájl és -kód, újraszimuláció
│  ├─ level.ts · procgen.ts   kézzel épített pályák és a moduláris procedurális generátor
│  ├─ bot.ts · plans.ts  autopilóta és tervezői referenciamegoldások (golden replay, bemutató, teaser)
│  └─ balance.json       minden hangolható szám egy helyen
├─ game/                 böngészős kliens
│  ├─ render.ts          Canvas 2D: sütött neon térkép, látókúp-sugárkövetés, hologram-echók, részecskék, eső, VHS-visszatekerés
│  ├─ hud.ts             szalagszámláló, hurokpöttyök, mini-idővonal, névjegyek, Kronit-gyűrű, képernyőn kívüli nyilak, érintőgombok
│  ├─ audio.ts           Web Audio: 128 BPM adaptív zene (echónként új sáv, riadó-torzítás, utolsó 4 ütem riser) és effektek
│  ├─ input.ts           billentyűzet/egér, kontroller, kétujjas érintés, célsegéd
│  ├─ app.ts             képernyők és játékhurok;  minimap.ts · session.ts · catalog.ts · save.ts · i18n.ts
└─ main.ts
```

- **Determinizmus:** csak egész aritmetika, rögzített iterációs sorrend, a véletlen a világ magjából és az entitás/tick azonosítókból számolt hash – így ugyanaz a bemenet mindig ugyanazt az idővonalat adja, a pillangóhatás pedig fizikai, nem véletlen.
- **Golden replay tesztek:** a három referenciamegoldás hash-sorozata rögzítve (`tests/golden/golden.json`); ha egy balanszváltozás elrontja valamelyik pálya megoldhatóságát, a CI elbukik.
- **Méret:** ~185 kB JS (64 kB gzip), runtime-függőség nincs (a betűtípusok önhostoltak).

## Fejlesztés

```bash
npm install
npm run dev            # fejlesztői szerver
npm test               # 20 teszt: fixpont, pontozás, visszajátszás, golden replay, procgen
npm run build          # típusellenőrzés + produkciós build (dist/)
npm run golden:update  # golden replay hash-ek újragenerálása (szándékos balanszváltozás után)

# README-média (Chrome + vite preview kell hozzá)
npm run build && npm run preview &
npm run capture:shots  # docs/shot-*.png
npm run capture:gif    # docs/teaser.gif – a bemutató képkockánként léptetve
npm run smoke          # végponttól végpontig teszt valódi billentyűbemenettel
```

Segédszkriptek: `npx tsx scripts/sim.ts dokk7` (fej nélküli szimuláció), `scripts/events.ts` (idővonal-események), `scripts/gen.ts <seed> <mélység>` (procedurális pálya ASCII-ben).

## Eltérések a specifikációtól

A specifikáció Godot 4 / C++ / Blender eszközláncot ír elő; ez a megvalósítás **böngészős prototípus** (TypeScript + Canvas 2D), hogy telepítés nélkül, bármilyen eszközön játszható legyen. A szimulációs mag ugyanazokat az elveket követi (fix 60 Hz, fixpont, determinisztikus RNG, 4 bájtos bemeneti keretek, újraszimulációs ellenőrzés), így portolható.

Ami (még) nincs benne:
- online szolgáltatások: ranglisták, szerveroldali visszajátszás-ellenőrzés, felhőmentés (a visszajátszás-ellenőrzés helyben fut);
- a Trezorgólem főellenség és a kerület-specifikus mechanikák (Időőr, liftek, gyorsított idejű zónák) – a 2–5. kerület seedelt procedurális megbízásokból áll;
- 3D-s modellek és animációk – a grafika kódból generált 2D neon-noir;
- a zene és minden hang kódból szintetizált (Web Audio), nincs felvett hanganyag.

---

<p align="center"><sub>Betűtípusok: Chakra Petch, Inter, JetBrains Mono (SIL Open Font License 1.1) · grafika és hang kódból generálva</sub></p>
