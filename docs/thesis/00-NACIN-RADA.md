# 00 — Način rada na diplomskom radu (Itinera)

> Dokument za predaju između sesija. Sadrži sve što je ustanovljeno 05.09.2026.
> o **načinu rada** i **načinu pisanja** dokumenta. Čita se na početku svake
> sesije pre bilo kog pisanja. Nalazi se u `docs/thesis/00-NACIN-RADA.md` i kao
> kopija u project knowledge.
>
> Status: živ dokument. Poslednja izmena: 2026-09-17 (sesija 7: humanizacija
> teksta po primedbama mentora; pravila pisanja u §3.1).
>
> Konvencija repoa je dokumentacija na engleskom; **`docs/thesis/` je izuzetak** —
> sve u njemu je na srpskom, jer je to jezik rada.

---

## 1. Stanje projekta (polazna tačka)

- Aplikacija je **kompletna, end-to-end funkcionalna i prihvaćena od mentora**.
  Faze 1–5 završene; faza 6 je evaluacija i pisanje.
- Deployed: SPA na `itinera.gospaleks.rs` (Vercel), API na
  `itinera-api.gospaleks.rs` (Azure App Service), baza na Neon (ADR-0007).
- Repo `gospaleks/itinera` je **privatan i mora ostati privatan do posle odbrane**.
- Dokumentacija u repou (`docs/00–08`, planovi `01–05`, ADR `0001–0007`,
  `docs/eval/`) je aktuelna i **jedini je izvor činjenica o sistemu**. Julski
  planski dokumenti (pre implementacije) su zastareli i uklonjeni iz projekta.
- Mentorovo uputstvo (naslov, zadatak, okvirni sadržaj, pravila pisanja) i
  fakultetska forma (`forma-diplomski-rad-2025.pdf`) su u project knowledge.
- Obim: **40+ strana** teksta po formi fakulteta.

---

## 2. Tok rada

### 2.1 Osnovni princip

**Git je izvor istine, Word je završni prikaz.** Tekst rada živi u Markdown
fajlovima u repou, jedan po poglavlju. Word dokument se montira mehanički iz
njih kad je tekst zaključan. Ne piše se direktno u Wordu i ne šalju se .docx
komadi za lepljenje — posle tri sesije ne bi se znalo koja verzija rečenice
važi.

### 2.2 Alat: Cowork na desktopu, iz ovog projekta

Provereno u dokumentaciji 05.09.2026:

- Sesija se pokreće **iz ovog claude.ai projekta**, u Claude Desktop aplikaciji,
  kao **Cowork** sesija. Tako se dobija istovremeno: project knowledge (docs),
  memorija projekta i **direktan pristup folderu `D:\Faks\Diplomski\itinera`**.
- Folder se poveže u sesiji; režim dozvola **Auto** (čitanje automatski, upisi i
  brisanja na pregled) — to je model „Claude piše, Aleksandar orkestrira".
- Ako Claude odgovara kao da je u `/home/claude` i ne vidi `D:\`, sesija je
  krenula u cloudu bez mosta ka disku: isključiti *Settings → Cowork → „Run new
  tasks in the cloud"* i pokrenuti ponovo.
- Cowork ne menja sadržaj project knowledge; ono se ažurira ručno, na
  prekretnicama (vidi §2.5). Pošto je folder povezan, docs se ionako čitaju
  uživo sa diska.
- Rezerva ako Cowork nije dostupan: u običnom chatu se uploaduje ZIP repoa
  (`git archive --format=zip -o ..\itinera.zip HEAD`, samo praćeni fajlovi),
  Claude generiše fajlove kao download, Aleksandar ih kopira u repo.

### 2.3 Podela uloga

| Claude | Aleksandar |
|---|---|
| Istražuje (spec, dokumentacija, literatura, kod) i piše tekst poglavlja u `docs/thesis/` | Čita, ispravlja (direktno u .md ili usmeno), donosi odluke o sadržaju |
| Vodi `STATUS.md`, `terminologija.md`, `literatura.json` | Komituje — **svaki commit je njegov**, ništa ne ide u git bez pregleda |
| Pravi dijagrame kao kod i .docx montažu | Pravi screenshot-ove sa `itinera.gospaleks.rs`, pravi Word template, unosi naslovnu |
| Predlaže scope i redosled | Odlučuje scope i redosled |

Cilj je da Aleksandar kroz rad sekciju po sekciju **vlada celim dokumentom**,
jer iz njega pravi prezentaciju i brani ga pred komisijom.

### 2.4 Struktura `docs/thesis/`

```
docs/thesis/
├─ 00-NACIN-RADA.md        # ovaj dokument
├─ STATUS.md               # stanje po poglavlju, otvorena pitanja, odluke o tekstu
├─ terminologija.md        # eng. termin → srpski prevod → skraćenica → gde je prvi put uveden
├─ literatura.json         # reference sa ključevima; numeracija se generiše pri montaži
├─ 00-sazetak.md           # sažetak (srp.) + abstract (eng.) + ključne reči → prednji deo
├─ skracenice.md           # spisak skraćenica (i oznaka) → prednji deo
├─ 01-uvod.md … 06-zakljucak.md   # poglavlja; NN u imenu = broj poglavlja
├─ research/               # istraživački izveštaji pre pisanja (02-istrazivanje.md …)
├─ figures/
│   ├─ src/                # dijagrami kao kod (PlantUML/Mermaid), natpisi na srpskom
│   ├─ rendered/           # PNG/SVG za Word
│   └─ screenshots/        # snimci ekrana iz deployed aplikacije
├─ template/
│   └─ zavrsni-rad-template.docx   # Aleksandrov Word template (naslovna, zadatak,
│                                  # sažetak, skraćenice, sadržaj) + stilovi po formi
├─ tools/
│   ├─ build.py            # montaža .md + template → build/zavrsni-rad.docx (+ --pdf)
│   ├─ lint.py             # provere pre montaže (pismo, slike, tabele, reference, termini)
│   ├─ prepare-screenshots.py  # raw/ → screenshots/: isecanje, sažimanje praznina, DPI
│   └─ prepare_template.py # jednokratno: stilovi i sekcije u template-u (reproduktivnost)
└─ build/                  # IZLAZ montaže — gitignore-ovan (`build/` je u .gitignore repoa)
```

Stanja poglavlja u `STATUS.md`: `skica` → `nacrt` → `pregledano` → `zaključano`.

### 2.5 Ritam i kontinuitet

1. **Jedna sesija = jedno poglavlje ili jedna veća celina.** Ne više.
2. **Početak sesije**, šablon poruke (tri reda su dovoljna):
   > Radimo diplomski. Pročitaj `docs/thesis/00-NACIN-RADA.md` i `docs/thesis/STATUS.md`.
   > Danas: poglavlje X, sekcije Y.
3. **Kraj sesije**: Claude ažurira `STATUS.md` (šta je urađeno, šta je otvoreno,
   koje odluke o tekstu su donete), Aleksandar komituje. Tek onda se sesija zatvara.
4. **Prekretnice** (poglavlje zaključano): kopija tog poglavlja + `STATUS.md` +
   `terminologija.md` u project knowledge, da svaka nova sesija krene od tačnog stanja.
5. Ako sesija bude kompaktovana, ništa se ne gubi: sve što važi je u repou i u
   project knowledge, ne u transkriptu.

### 2.6 Reference, termini, slike — kako se ne gubi sinhronizacija

- **Reference**: u tekstu se piše ključ, npr. `[@mcp-spec-2025-11]`. Grupa
  citata mora stati **u jedan red** u .md izvoru — `build.py` to sada i sam
  ispravlja, ali prelomljen citat je nekad završavao doslovno u dokumentu. Pri montaži
  skripta numeriše po **redosledu prvog pojavljivanja** i generiše spisak
  „Литература" u IEEE stilu (svi autori, prezime + inicijal, pun naslov, URL sa
  datumom pristupa). Nikad ručno prenumerisanje. Reference koje nisu citirane ne
  ulaze u spisak.
- **Termini**: `terminologija.md` se popunjava pre pisanja poglavlja, ne posle.
  Prevod se odlučuje jednom i važi u celom radu.
- **Slike i tabele**: numeracija `Слика <poglavlje>.<redni broj>` i
  `Табела <poglavlje>.<redni broj>`, upisana eksplicitno u .md tekstu (bez Word
  polja). Dijagrami se pišu kao kod u `figures/src/`, natpisi na srpskom;
  renderuju se u `figures/rendered/`. Screenshot-ove pravi Aleksandar; originali
  idu u `figures/screenshots/raw/`, a verzije za rad pravi
  `tools/prepare-screenshots.py` (v. §5).
- **Lint pre montaže**: skripta proverava mešano pismo unutar reči (latinično
  slovo u ćiriličnoj reči je čest tipo), da svaka `Слика`/`Табела` ima
  referencu u tekstu, da svaki `[@ključ]` postoji u `literatura.json`, i da
  svaki termin iz `terminologija.md` ima engleski original pri prvom pominjanju.

### 2.7 Montaža Word dokumenta

- Template je Aleksandrov `zavrsni-rad.docx` (naslovna, unutrašnja naslovna sa
  zadatkom i komisijom, sažetak/abstract, skraćenice, sadržaj), koji je
  `tools/prepare_template.py` jednom doveo na fakultetsku formu: A4, margine
  2,5 cm, prored 1, obostrano, uvučen prvi red 1,27 cm, **Calibri** 12 pt;
  naslovi masni crni Calibri 16/14/12 pt (Heading 1/2/3), Caption, Code
  (Consolas 9 pt), liste, Table Grid, fusnote 10 pt, Bibliography. Sadržaj
  template-a (imena, datumi, komisija) menja Aleksandar direktno u Wordu;
  stilove ne dira niko ručno.
- **Numeracija strana** je rešena sekcijama u template-u: naslovna je strana 0
  (bez broja), unutrašnje strane se broje, brojevi se prikazuju od prve strane
  glavnog teksta (dole, centrirano) — tačno kako forma traži.
- Montaža: iz `docs/thesis/` pokrenuti `python tools/lint.py` pa
  `python tools/build.py --pdf`. Skripta iz `.md` fajlova generiše Heading 1/2/3
  sa brojevima (4., 4.1., 4.1.1.), `Body Text` pasuse, slike sa natpisom ispod,
  tabele sa natpisom iznad, blokove koda, liste, fusnote, citate `[@ključ]` →
  `[n]` po redosledu pojavljivanja i spisak „ЛИТЕРАТУРА“ (IEEE). Svako
  poglavlje počinje na novoj strani (`pageBreakBefore` u stilu Heading 1, bez
  praznih pasusa). Sadržaj je TOC polje; sa `--pdf` skripta ga i statički
  popuni (brojevi strana iz PDF obeleživača, više prolaza dok se ne ustale),
  a Word ga na otvaranju/F9 regeneriše. PDF za pregled pravi LibreOffice
  (Carlito je metrički jednak Calibri-ju, pa prelom odgovara Wordu).
- `python tools/build.py --only 04` — samo jedno poglavlje za pregled.
- Zahtevi: Python 3 + `python-docx`, `markdown-it-py`, `lxml`, `pypdf`;
  LibreOffice za PDF. Postoje i u Cowork VM-u i u cloud sesiji.
- Claude u Wordu (add-in) se, eventualno, koristi samo za završno jezičko
  peglanje u gotovom dokumentu — **ne za pisanje**, jer tamo nema projekat ni kod.

---

## 3. Pravila pisanja dokumenta

### 3.1 Odluke o tekstu

- **Pismo: ćirilica**, u celom radu. Ostaju latinicom u originalu: imena
  tehnologija i proizvoda (Mastra, NestJS, PostgreSQL), nazivi paketa i
  identifikatori iz koda (`requireApproval`, `travel-profile`), URL-ovi, sve u
  kod-blokovima, i engleski originali termina u zagradi.
- **Jezik je srpski, ne hrvatski.** „interfejs", ne „sučelje". Ovo je lako
  prevideti jer su hrvatski oblici česti u tehničkim tekstovima na internetu.
- **Oblik pri prvom pominjanju je `превод (енгл. *original*)`.** Tako, sa
  skraćenicom „енгл." i originalom u kurzivu — jedan oblik kroz ceo rad, da
  čitalac ne pogađa šta zagrada znači. Dalje se koristi prevod, original ili
  skraćenica, kako je zapisano u `terminologija.md`.
- **Termin koji se ne prevodi lepo se ne prevodi nasilno.** Doslovan prevod koji
  zvuči nespretno („zaštitna ograda" za *guardrail*, „snimak" za *snapshot*,
  „kuka" za *hook*, „iscrtavanje na serveru" za *SSR*) gori je od engleskog
  naziva. Postupak: pri prvom pominjanju objasniti **opisno šta stvar radi**, pa
  dalje koristiti engleski naziv latinicom — ili naći srpski izraz koji stvarno
  opisuje funkciju („sačuvano stanje izvršenja", „provera odobrenja", „funkcija
  za pristup podacima"). Odluka se upisuje u `terminologija.md` sa napomenom šta
  se **ne** koristi, da se sledeća sesija ne vrati na staro.
- **Ne kalkirati englesku reč po reč.** „fail open" nije „otkazuje ka
  puštanju" nego „pri sopstvenoj grešci propušta pitanje dalje"; „pinned" nije
  „zakovan" nego „fiksiran"; „surface" nije „površina" nego ono što ta površina
  konkretno jeste — API, interfejs, skup ruta. Ako srpska rečenica ne bi bila
  razumljiva nekome ko ne zna kako glasi engleski original, kalk je.
- **Ime radnog okvira se piše, ne podrazumeva.** Samostalno „оквир" je nejasno:
  piše se „Mastra" kad se misli na taj radni okvir, a „радни оквир" kad se
  govori uopšteno. Nikad goli „оквир".
- **Bez dugih crta (—).** Odluka 17.09.2026, posle mentorovog pregleda: duga crta
  je bila najčešća zamerka na prvi nacrt i precrtana je gotovo svuda u prvih 30
  strana. Umesto nje ide zarez, dvotačka, tačka (rečenica se prelomi) ili obična
  crtica „ - " tamo gde je crta zaista potrebna. `tools/lint.py` sada upozorava na
  „—" i „ – ".
- **Podebljanje samo za termin pri prvom pominjanju i za uvodnu reč pasusa.**
  Tvrdnje, brojevi i „važne" rečenice se ne podebljavaju (mentor: „skini bold").
- **Ne graditi rečenicu na obrascu „nije X nego Y"** kad se isto može reći
  potvrdno. Taj obrazac, u gomili, najviše doprinosi utisku da tekst nije pisao
  čovek. Ostaje samo tamo gde je sam kontrast tvrdnja rada.
- **Imenički i pasivni red reči umesto inverzije.** „Директан позив SDK-а
  провајдера је одбачен као могућност" (mentorova formulacija), ne „Одбачена
  могућност је директан позив SDK-а провајдера".
- **Zamenica mora imati jasan antecedent.** Ako je subjekat iz prethodne
  rečenice, ime se ponavlja: „Mastra нуди…", ne „он нуди…".
- **Bez aforizama i efektnih poenti.** Rečenica koja zvuči kao naslov („Та тврдња
  се често наводи, а ретко наплаћује") ne nosi informaciju i briše se.
- **Kad prevod nije očigledan — pitati Aleksandra**, ne improvizovati.
- **Odbrana se ne pominje u tekstu rada.** Nalaz se navodi zato što je tačan, a
  ne zato što bi ga neko mogao pitati; rad ne argumentuje protiv zamišljenog
  prigovora. „Uz to ide i nalaz…", a ne „…jer bi ga inače neko na odbrani pitao".
- **Izbegavati izmišljene prideve i metafore** („identitetska osobina",
  „kapija koja piše unapred"). Umesto toga: „Treće svojstvo se tiče identiteta",
  „mehanizam koji upiše pa onda pita ne kontroliše ništa".
- **Naslov rada** (konačan, od mentora):
  „Агентски АИ систем заснован на великим језичким моделима и Model Context
  Protocol-у за интелигентно планирање путовања".
- **Zadatak rada** — tekst mentora, ulazi *italic* na unutrašnju naslovnu.
- Poglavlje 4 (Itinera) je **centralni deo i najveći** po obimu — to izričito
  traži i fakultetska forma.
- Ton: stručan, precizan, bez fraza i opštih mesta. Svaka arhitekturalna odluka
  se navodi **sa obrazloženjem** (izvor: ADR-ovi i `docs/`) — rad treba da
  odgovori na „zašto niste uradili X" pre nego što komisija pita.
- Ograničenja se **navode, ne skrivaju** (letovi van opsega, simulirana ponuda,
  semantička pretraga kao dalji rad, stdio bez identiteta itd.).

### 3.2 Mentorova pravila (obavezna)

1. Naslovi glavnih poglavlja (1, 2, 3…) počinju **na novoj strani**.
2. Slike: `Слика <Бр_поглавља>.<Рбр_у_поглављу>`; u tekstu se referenciraju
   („На слици 4.1 приказана је архитектура…"); naslov ispod slike počinje velikim slovom.
3. Reference: na mestu referenciranja ili na kraju rečenice, **pre tačke**,
   kao `[1]`. Spisak literature na kraju, numerisan po pojavljivanju.
4. Stručni engleski termini se **prevode**; pri prvom pominjanju u zagradi ide
   originalni engleski naziv. Dalje se može koristiti prevod ili original.
5. Skraćenice se uvode posle celog termina: „Java Virtual Machine (JVM)" — dalje
   samo skraćenica. Opciono spisak skraćenica na kraju.
6. **Ne prikazuje se ceo kod** — samo ilustrativni segmenti koji pokazuju nešto
   bitno za temu (definicija agenta, alata, MCP integracija, poziv alata…).
7. Naslovi potpoglavlja iz okvirnog sadržaja su smernice: sme da se doda,
   izostavi ili promeni ako je u skladu sa urađenim.

### 3.3 Fakultetska forma (iz `forma-diplomski-rad-2025.pdf`)

| Element | Pravilo |
|---|---|
| Papir, font | A4; **Calibri 12 pt** (odluka 06.09.2026 — forma navodi TNR kao preporuku, ne zahtev); ćirilica |
| Prored, poravnanje | 1 red; obostrano (justified) |
| Margine | gore/dole 2,5 cm; levo/desno 2,5 cm |
| Pasusi | uvučen prvi red 12,7 mm (1 tab) |
| Naslovi | masna slova, 16 pt (poglavlje) / 14 pt (potpoglavlje), odvojeni redom; **strana se ne završava naslovom** |
| Slike | centrirane; ispod centrirano „Слика X.Y. Опис" |
| Tabele | iznad tabele „Табела X.Y. Опис" |
| Formule | van teksta centrirano, numeracija uz desnu marginu |
| Fusnote | 10 pt, kontinuirano numerisane |
| Brojevi strana | arapski, dole centrirano; broje se od prve unutrašnje strane, prikazuju od prve strane glavnog teksta |
| Uvod | do 2 strane; na kraju uvoda struktura rada (po jedna rečenica po poglavlju) |
| Zaključak | do 1 strane; kratke jasne rečenice, doprinosi, primena, smernice za dalji rad |
| Sažetak | srpski i engleski; do ~500 reči / 1 strana; konkretno šta je urađeno, kojim metodama, doprinosi; 4–6 ključnih reči |
| Interpunkcija | razmak posle tačke/zareza/zagrade; razlika crta (–) i crtica (-); navodnici „”. **U ovom radu se, odlukom od 17.09.2026, koristi obična crtica „ - " i nema dugih crta** (v. §3.1) |
| Literatura | IEEE stil; jedna referenca po broju; svi autori; pun naslov; URL + datum pristupa |

### 3.4 Konvencije u Markdown izvorima

- Jedan `#` naslov po fajlu (poglavlje), `##` za potpoglavlja, `###` za treći
  nivo — mapiraju se na Heading 1/2/3.
- Slika: blok `![Слика 4.1. Опис](figures/rendered/xxx.png)` iza koga u tekstu
  **mora** postojati referenca „на слици 4.1".
- Kod: ograđeni blokovi sa jezikom; **najviše 10–15 redova**, skraćeni sa `…`,
  sa kratkim uvodom šta segment pokazuje i iz kog fajla je.
- Reference `[@ključ]`; više odjednom `[@a; @b]`.
- Engleski original pri prvom pominjanju: „велики језички модел (Large Language Model, LLM)".

---

## 4. Sadržaj rada, budžet strana i izvori

Obim računat za Calibri 12, prored 1, margine 2,5 cm: ~470 reči po strani sa
slikama (Calibri je nešto uži od TNR-a). `build.py` ispisuje broj reči i procenu
strana.

| Poglavlje (mentorov okvir) | Strane | Glavni izvori u repou |
|---|---|---|
| **1. Увод** — razvoj i značaj agentske VI; mogućnosti i primena; motivacija i cilj; motivišući scenariji; struktura rada | 2 | `00-project-overview.md` §1–3 (korisničko putovanje §3.1 = motivišući scenariji) |
| **2. Агентски системи ВИ** — pojam i karakteristike; arhitektura i komponente; LLM u agentskim sistemima; alati i upotreba alata; MCP; kontekst i memorija; RAG i vektorske baze; planiranje i orkestracija | 9–10 | Teorija — istraživanje + literatura; MCP spec 2025-11-25; glosar iz `00` §7 |
| **3. Технологије** — pregled arhitekture rešenja; Mastra (+ alternative); OpenRouter (+ alternative); MCP tehnologija i implementacija; alati i spoljni servisi; memorija, skladištenje, RAG; razvojno okruženje | 6–7 | `02-tech-stack.md`, `01-architecture.md` §2, ADR-0002, `07-agent-skills.md` |
| **4. Itinera** — 4.1 zahtevi (funkcionalni, nefunkcionalni); 4.2 arhitektura i dizajn (aplikacija, agentski sistem, UML: use case, component, sequence, model podataka); 4.3 implementacija (web app, agentski sistem, LLM, alati i MCP, memorija i kontekst, baza, biblioteke, značajni segmenti koda) | 13–14 | `01-architecture.md`, `03-backend-conventions.md`, `04-api-contract.md`, `05-security-model.md`, `06-frontend-conventions.md`, planovi 01–05, ADR 0001, 0003, 0005, 0006, 0007, kod |
| **5. Функционалност, тестирање и евалуација** — 5.1 funkcionalnosti sa slikama ekrana (kreiranje plana, izmena i dopuna, alati i spoljni servisi, interakcija sa agentom); 5.2 testiranje; 5.3 evaluacija i analiza; 5.4 ograničenja i unapređenja | 7–8 | `docs/eval/README.md`, `native-vs-mcp.md/.csv`, ADR-0004, `05-security-model.md`, DoD liste planova, screenshot-ovi |
| **6. Закључак** | 1 | sve |
| Литература | 2 | `literatura.json` |
| **Ukupno** | **~41–44** | |

Redosled pisanja: **4 → 5 → 3 → 2 → 1 → 6 → sažetak**. Poglavlje 4 ide prvo jer
najviše zavisi od koda i najveće je; uvod, zaključak i sažetak se pišu
poslednji, kad je jasno šta rad zaista sadrži.

---

## 5. Ustanovljeni nalazi koji utiču na tekst

- **2.7 RAG i vektorske baze**: pgvector je instaliran i provizionisan, ali
  semantička pretraga istorije putovanja **nije implementirana** (odloženo).
  Odluka: 2.7 obraditi teorijski; u 4.3 i 5.4 iskreno navesti pgvector kao
  pripremljen, semantic recall kao dalji rad.
- **3.3 OpenRouter**: u Itineri je Google Gemini (free tier) primarni provajder
  preko Mastra Model Router-a, OpenRouter je fallback i alat za poređenje modela.
  Poglavlje pisati kao „Model Router + OpenRouter kao gateway + alternative".
- **Letovi su van opsega** odlukom (ponuda = smeštaj i aktivnosti) — navesti u 4.1.
- **Simulirana ponuda**: iza `SupplySource` interfejsa i env prekidača; tabela
  „real vs simulated" iz `00` §5 ulazi u rad kakva jeste.
- **Prilikom citiranja modela** koristiti par koji je izmeren i deployed:
  `google/gemini-3.6-flash` (chat) + `google/gemini-3.5-flash-lite` (classifier).
  Planirana je zamena jačim modelom pre odbrane — ako se dogodi, rad to beleži
  kao razliku između evaluacionog i demonstracionog modela.
- **Zaglavlje `docs/plans/05-travel-supply.md`** još kaže „Planned (not started)"
  iako telo beleži završen stage 6 — popraviti pre citiranja.
- Tema **„ograničena autonomija i transparentnost"** se provlači kroz rad:
  HITL odobrenje + selekcija (ADR-0006, dva nivoa kontrole), vidljivi koraci
  agenta, guardrail sa vidljivim odbijanjem, identitet kao granica poverenja
  (ADR-0002, 0003), MCP rezultati kao nepoverljiv ulaz (ADR-0005).
- **MCP spec 2026-07-28** se pominje samo kao aktuelnost/dalji rad; rad je na
  reviziji **2025-11-25**.
- Nalazi o frameworku koji su sami po sebi doprinos i ulaze u rad: `@mastra/nestjs`
  ne postavlja `resourceId` iz autentifikovanog korisnika (ADR-0002);
  `requireApproval` je nem na MCP `tools/call` putu (ADR-0003); stdio ne nosi
  identitet (ADR-0003); chars-per-token heuristika 4 potcenjuje definicije alata
  ~2,5× (ADR-0004).

---

## 6. Brojke za citiranje (iz repoa, stanje 05.09.2026)

| Šta | Vrednost | Izvor |
|---|---|---|
| Guardrail tačnost (posle faze 5) | **35/36 = 97,2 %**; in-scope 19/19, out-of-scope 11/11, borderline 5/6, 0 lažnih prolaza | `docs/eval/README.md`, plan 05 §4.10.76 |
| Ranija vrednost (pre supply slučajeva) | 29/30 = 96,7 % — nije više za citiranje osim kao istorija skupa | plan 03 |
| Native REST vs MCP, latencija (warm median) | native **29,8 ms**, MCP **108,0 ms**, mcp-raw 109,0 ms → **+78 ms, ~3,6×**; wrapper ~1 ms | `native-vs-mcp.md`, ADR-0004 |
| Prompt tokeni za jedan MCP alat | **+594 tokena po turnu** (3 141,5 → 3 735); opis alata sam ~53 tokena | `docs/eval/README.md` §2.4 |
| Chars-per-token za definiciju alata | **1,57** (pretpostavljeno 4,0) → svi raniji token-figure su potcenjeni ~2,5× | isto |
| Parity | vrednosti se slažu; twin gubi datum kursa (rollback) i propušta upstream greške u tekst | `native-vs-mcp.md` layer 3 |
| Mapbox MCP | advertizuje **29** alata (17 offline Turf.js); allowlist **4** | plan 03 §4.5 |
| Selekcija (suspend) — trošak skladištenja | payload 4 opcije **1 211 B** (~266 B/kartica); snapshot 36 443 B (`agentic-loop`) + 99 082 B (`executionWorkflow`) → kartice ~1 % | `docs/eval/README.md` §3 |
| Testovi, faza 3 | 218 unit + 121 e2e = 339 specs | plan 03 §2 |
| Model free tier (chat) | 5 zahteva/min, 20/dan — razlog za merenje na granici alata | ADR-0004 |
| `travel-profile` MCP server | 4 alata, 2 resursa + 1 template familija, 2 prompta; stdio; demo podaci | `00` §4.3, ADR-0003 |

Sve brojke se **pre citiranja proveravaju u repou** — ovo je indeks, ne izvor.

---

## 7. Otvorena pitanja (Aleksandar odgovara)

- Komisija (članovi 2 i 3); datum prijave u template-u je **26.09.2026** — proveriti
  da li je to planirani datum ili greška.
- Da li „Continue with GitHub" OAuth postoji u finalnoj verziji (`00` §3.3 kaže odloženo).
- Da li se model menja pre odbrane (utiče na 5.3 i 5.4).
- Lista screenshot-ova za poglavlje 5 — Claude daje listu, Aleksandar snima.
- Pitanja iz `research/02-istrazivanje.md` (dubina autorizacije u 2.5, dubina 2.7).

---

## 8. Dnevnik sesija

### Sesija 0 — 06.09.2026 (urađeno)

1. Template `template/zavrsni-rad-template.docx` iz Aleksandrovog .docx-a, doveden
   na formu (`tools/prepare_template.py`); montaža `tools/build.py` i `tools/lint.py`
   isprobane na probnom poglavlju sa svim elementima (slika, tabela, kod, liste,
   fusnota, citati) — prelom, numeracija strana i sadržaj provereni u PDF-u.
2. Skelet poglavlja 01–06 po mentorovom okviru sa budžetom strana u komentaru;
   `00-sazetak.md` i `skracenice.md` (početnih 13 skraćenica).
3. `terminologija.md` (~100 termina, tri grupe) i `literatura.json` (55 izvora,
   provereni web pretragom 06.09.2026; akademski sa svim autorima, DOI gde postoji).
4. `research/02-istrazivanje.md` — plan poglavlja 2 po sekcijama, sa izvorima,
   slikama i tabelama. Nalaz: aktuelna MCP revizija **2026-07-28** je veliki lom
   (bez sesija i `initialize`, `server/discover`, MRTR umesto elicitation/sampling
   koje inicira server, Roots/Sampling/Logging zastareli) — rad ostaje na
   2025-11-25, promena se obrađuje u jednom pasusu u 2.5 i kao dalji rad u 5.4.
5. `STATUS.md` napravljen. Grana u repou: `docs/thesis`.

### Sesija 1 — 06.09.2026 (urađeno)

Poglavlje 4, sekcije 4.1 (zahtevi, obim i granice) i 4.2 (arhitektura i dizajn),
sa osam PlantUML dijagrama. Ustanovljeno usput:

- **Dijagrami se pišu kao PlantUML**, uz zajednički `figures/src/_stil.iuml`
  (DejaVu Sans, jer podrazumevani font PlantUML-a nema ćirilicu). Renderuje se
  `java -jar plantuml.jar -tpng -charset UTF-8 -o ../rendered src/*.puml`;
  PlantUML za dijagrame komponenti i slučajeva korišćenja traži Graphviz.
- **Odnos stranica dijagrama je ograničenje, ne estetika.** Na 16 cm širine
  (cela širina sloga) natpis od 13 pt u PlantUML-u ispadne ~8 pt kad je slika
  široka 1 900 px. Uži dijagram ima krupniji tekst, ali visok dijagram pojede
  celu stranu i ostavi pola strane prazno. Cilj je odnos oko **1,4 : 1**, što
  daje ~11 cm visine. Kad je dijagram previsok, **smanjuje se sadržaj** (manje
  čvorova, kraći natpisi, spojeni koraci sekvence) — razmera ne pomaže.
- `tools/lint.py` proveru termina radi nad **svim** poglavljima i kad mu se
  prosledi jedan fajl, jer termin uveden u poglavlju 2 nije greška poglavlja 4.
  Obične reči u `terminologija.md` nose napomenu „опште" i preskaču proveru.

### Sesija 2 — 06.09.2026 (urađeno)

Sekcija 4.3 (implementacija) i drugi jezički pregled celog poglavlja 4. Detalji
u `STATUS.md`.

### Sesija 3 — 07.09.2026 (urađeno)

Poglavlje 5 u celini — 16 strana, 15 snimaka ekrana, 5 tabela. Ustanovljeno
usput:

- **Snimci ekrana se obrađuju skriptom, ne ručno.** `tools/prepare-screenshots.py`
  čita `figures/screenshots/raw/` i piše `figures/screenshots/`. Za svaki snimak
  iseca levu traku aplikacije gde ne nosi informaciju, uklanja polje za unos
  poruke sa dna (fiksna granica, isti prozor na svim snimcima), sažima duge
  prazne vertikalne razmake i **upisuje DPI** tako da `build.py` sliku postavi na
  zadatu širinu u cm. Izlaz je determinističan, pa se snimci nikad ne diraju
  ručno — menja se red u tabeli `JOBS` i skripta se pokrene ponovo.
- **`build.py` širinu slike računa kao `w_px / dpi * 2.54`, ograničeno na 16 cm.**
  To je jedina poluga za veličinu slike u dokumentu i zato je DPI deo obrade, a
  ne slučajna vrednost iz alata za snimanje.
- **Snimak ekrana ide na 12–15 cm, ne na 16.** Tekst u snimku prozora širine
  1440 px ispadne ~5 pt i na punoj širini sloga, pa se čitljivost ne dobija
  širinom nego **isecanjem prazne površine** — sve što se ukloni povećava
  razmeru sadržaja koji je ostao.
- **Poglavlje 5 sa slikama ne staje u 7–8 strana.** 15 snimaka je ≈ 5 strana
  samo slika. Granica koja se stvarno mora poštovati je da poglavlje 4 ostane
  najveće (19 strana), pa je 5 držano na 16.

### Sesija 7 — 17.09.2026 (urađeno)

Humanizacija teksta po primedbama mentora na prvi nacrt (68 anotacija u
`zavrsni-rad-aleksandar-gospavic-v1 - DS.pdf`, strane 3–31). Sve anotacije
sprovedene, plus jezički prolaz kroz ceo rad po pravilima koja iz njih slede:
nema dugih crta, minimum podebljanja, kraće rečenice, bez obrasca „nije X nego
Y" i bez aforizama. Detalji i mapa primedbi u `STATUS.md`. Ustanovljeno usput:

- **Pravila pisanja iz §3.1 dopunjena su sa šest stavki** koje su direktno iz
  mentorovog pregleda; sledeća sesija ih čita odatle, ne iz ovog dnevnika.
- **`tools/lint.py` sada proverava interpunkciju po novoj odluci**: upozorava na
  „—" i na „ – ", a ne više na „ - ". Bez te izmene lint bi na svaku ispravku
  prijavljivao upozorenje.
- **Prelom `.md` izvora je mehanički**, na 80 kolona, uz pravilo da se nikad ne
  prelamaju „(енгл. …)", `[@citat]`, kod u crticama i podebljani termin — jer
  lint traži engleski original u istom „prozoru" teksta kao i prevod.

### Sledeća sesija

Vidi `STATUS.md` → „Sledeća sesija": slanje humanizovane verzije mentoru, dva
pitanja za njega (čitanje precrtanog „и" na strani 22 i crtica naspram crte),
provera `.docx`-a u Wordu, odluka o elicitation-u, pa prezentacija za odbranu.
