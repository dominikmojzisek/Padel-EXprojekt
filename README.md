# Padel & Squash – losování a žebříček

Webová aplikace do telefonu pro partu, která chodí hrát padel nebo squash. Rozlosuje vyrovnané zápasy, hlídá, aby se spoluhráči i soupeři střídali, počítá rating hráčů a vede žebříček.

**Spuštění:** <https://dominikmojzisek.github.io/Padel-EXprojekt/>

Aplikaci jde přidat na plochu telefonu (v prohlížeči „Přidat na plochu“) a funguje i bez internetu.

## Jak ji používat

1. **Hráči** – přidej hráče a u každého zvol úroveň. Přepínačem označ, kdo dnes přišel.
2. **Kolo** – vyber způsob losování a klepni na „Losovat“. Po zápase zapiš skóre.
3. **Žebříček** – pořadí za dnešní den i celkově, přehled kdo s kým a proti komu hrál, detail hráče s historií zápasů.
4. **Víc** – dny, nastavení bodování, pravidla dvojic, zálohy a synchronizace.

Padel a squash se přepínají nahoře. Hráči jsou společní, rating, žebříček a nastavení má každý sport vlastní.

### Způsoby losování

| Režim | Co dělá |
|---|---|
| Vyvážené | Silný hráč se slabším, týmy vyrovnané, spoluhráči i soupeři se střídají |
| Vyrovnané | Co nejvyrovnanější zápasy podle ratingu |
| Střídání | Hlavně aby každý hrál s každým a proti každému |
| Mexicano | Podle dnešního pořadí: na kurtu 1 hrají čtyři nejlepší, 1. + 3. proti 2. + 4. |

Kdo má pauzu, určuje podíl odehraných kol. Kdo minule pauzoval, hraje; kdo přijde později, zařadí se normálně.

V padelu jde nastavit **pravidla dvojic**: kdo má hrát vždy spolu a kdo spolu nikdy.

### Data a synchronizace

Data jsou uložená v prohlížeči telefonu. V „Víc → Data a sdílení“ jde:

- uložit nebo nahrát zálohu jako soubor (při nahrání lze data sloučit, nebo nahradit),
- připojit Dropbox. Data z více telefonů se pak **slučují** při spuštění aplikace a po každém dokončeném kole, takže výsledky můžou zapisovat dva lidé zároveň.

Kód připojení k Dropboxu funguje jako heslo – posílej ho jen lidem, kterým věříš.

## Soubory

| Soubor | Obsah |
|---|---|
| `index.html` | kostra stránky |
| `styles.css` | vzhled |
| `core.js` | data a výpočty: rating, losování, kontrola a slučování dat |
| `app.js` | obrazovky a ovládání |
| `dropbox.js` | synchronizace přes Dropbox |
| `sw.js`, `manifest.webmanifest`, `icon*.png`, `icon.svg` | instalace na plochu a provoz bez internetu |
| `core.test.js` | testy výpočtů |
| `404.html` | přesměrování starých adres |

Nic se nesestavuje, žádné závislosti. Po nahrání do větve `main` se aplikace sama nasadí na GitHub Pages (`.github/workflows/pages.yml`); před nasazením proběhnou testy.

## Úpravy

- Testy: `node --test` (Node.js 20 nebo novější).
- Místní spuštění: `python3 -m http.server` a otevřít <http://localhost:8000>.
- Po změně souborů aplikace zvyš číslo `CACHE` v `sw.js`, aby se telefonům načetla nová verze.
