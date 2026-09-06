# STATUS — stanje diplomskog rada

> Ažurira Claude na kraju svake sesije, Aleksandar komituje. Čita se na početku
> svake sesije zajedno sa `00-NACIN-RADA.md`. Poslednja izmena: **2026-09-06** (sesija 2: sekcija 4.3 + drugi jezički pregled).

## Poglavlja

Stanja: `skica` (samo naslovi) → `nacrt` (tekst napisan) → `pregledano`
(Aleksandar pročitao i ispravio) → `zaključano` (ne menja se bez razloga).

| Fajl | Poglavlje | Budžet | Stanje | Reči | Napomena |
|---|---|---|---|---|---|
| `00-sazetak.md` | Сажетак / Abstract | 1 + 1 | skica | 0 | piše se poslednje; ključne reči predložene |
| `skracenice.md` | Скраћенице | — | u toku | 13 | dopunjava se usput |
| `01-uvod.md` | 1. Увод | 2 | skica | 0 | piše se pretposlednje |
| `02-agentski-sistemi.md` | 2. Агентски системи ВИ | 9–10 | skica | 0 | plan: `research/02-istrazivanje.md` |
| `03-tehnologije.md` | 3. Технологије | 6–7 | skica | 0 | |
| `04-itinera.md` | 4. Itinera | 13–14 | **kompletan nacrt** (4.1, 4.2 pregledano; 4.3 nacrt) | 5044 | 8 slika, 4 tabele, 8 segmenata koda; 19 strana |
| `05-funkcionalnost-evaluacija.md` | 5. Функционалност, тестирање, евалуација | 7–8 | skica | 0 | brojke iz `00-NACIN-RADA.md` §6, proveriti u repou |
| `06-zakljucak.md` | 6. Закључак | 1 | skica | 0 | piše se poslednje |
| `literatura.json` | Литература | 2 | u toku | 55 izvora | u spisak ulaze samo citirani |

Redosled pisanja: **4 → 5 → 3 → 2 → 1 → 6 → sažetak**.

## Alati

| Alat | Stanje |
|---|---|
| `template/zavrsni-rad-template.docx` | gotov (06.09.); sadržaj naslovne/komisije menja Aleksandar u Wordu |
| `tools/build.py` | radi: naslovi sa brojevima, pasusi, slike, tabele, kod, liste, fusnote, citati, literatura, sadržaj, numeracija strana, PDF |
| `tools/lint.py` | radi: pismo, slike/tabele + reference u tekstu, citati ↔ literatura, nivoi naslova, termini, interpunkcija |
| `figures/src/` | 8 PlantUML dijagrama za poglavlje 4 (4-01 … 4-08) + `_stil.iuml`; render u `figures/rendered/` |
| `figures/screenshots/` | prazno — **lista za snimanje je spremna**: `research/05-screenshot-lista.md`, 14 obaveznih + 2 opciona snimka |

Provera montaže (06.09.): probno poglavlje sa svim elementima → PDF; naslovna =
strana 0, brojevi od uvoda, sadržaj tačan posle 2 prolaza, XSD validacija prošla.
**Aleksandar da otvori `build/zavrsni-rad.docx` u Wordu** i potvrdi da Word
prikazuje isto (page break-ovi, footer, sadržaj posle F9) — LibreOffice je
proveren, Word još nije.

## Odluke o tekstu (dnevnik)

| Datum | Odluka |
|---|---|
| 05.09. | Ćirilica; naslov rada od mentora; poglavlje 4 centralno; ton stručan, ograničenja se navode |
| 05.09. | Rad je na MCP reviziji 2025-11-25; 2026-07-28 se pominje kao aktuelnost/dalji rad |
| 05.09. | 2.7 RAG teorijski; pgvector „pripremljen“, semantic recall dalji rad |
| 05.09. | 3.3 = Model Router + OpenRouter kao gateway + alternative; Gemini primarni |
| 06.09. | **Font Calibri 12** umesto TNR (forma ga navodi kao preporuku); naslovi masni crni 16/14/12 |
| 06.09. | Git je izvor istine, Word završni prikaz — potvrđeno; .docx je template, ne radni dokument |
| 06.09. | Brojevi naslova (4., 4.1., 4.1.1.) generiše `build.py`; u .md se ne pišu |
| 06.09. | Više citata odjednom: `[1], [3]` rastuće; oznake u literaturi na engleskom po IEEE („vol.“, „pp.“, „[Online]. Available:“, „[Accessed: …]“) kao u primeru iz fakultetske forme |
| 06.09. | Pasus posle bloka koda/liste bez uvlačenja (nastavak misli); posle slike/tabele sa uvlačenjem |
| 06.09. | Sekcija „Ознаке“ se ne prikazuje dok nema stavki (build je uklanja) |
| 06.09. | Montažni izlaz u `docs/thesis/build/` (gitignore-ovan); skripte u `tools/` |
| 06.09. | Dijagrami se pišu kao PlantUML u `figures/src/`, renderuju u `figures/rendered/`. Zajednički stil je `_stil.iuml` (DejaVu Sans zbog ćirilice). Render: `java -jar plantuml.jar -tpng -charset UTF-8 -o ../rendered src/*.puml` |
| 06.09. | **Dijagram se drži u odnosu širina : visina oko 1,4 : 1.** Na 16 cm širine to daje ~11 cm visine i tekst ≥ 8 pt. Uži dijagram ima krupniji tekst ali pojede celu stranu; širi je nečitljiv. Sadržaj se smanjuje, ne razmera |
| 06.09. | Zahtevi se numerišu ФЗ-1 … ФЗ-21; nefunkcionalni se pišu tako da ih neki test ili merenje mogu oboriti |
| 06.09. | „Itinera" ostaje latinicom i ne deklinira se ćirilicom — piše se „систем Itinera", „у Itinera-и" izbegavati |
| 06.09. | **Jezik: srpski, ne hrvatski** („интерфејс", ne „сучеље"). Termin koji ne trpi doslovan prevod se objasni opisno pa koristi engleski naziv. Kad prevod nije očigledan — pitati Aleksandra. Detaljno u `00-NACIN-RADA.md` §3.1 |
| 06.09. | **Odbrana se ne pominje u tekstu rada.** Nalaz se navodi zato što je tačan, ne zato što bi ga neko mogao pitati |
| 06.09. | **Oblik pri prvom pominjanju je `превод (енгл. *original*)`** — jedan oblik kroz ceo rad |
| 06.09. | **Ne kalkirati reč po reč**: „fail open" nije „отказује ка пропуштању" nego „при сопственој грешци пропушта питање даље"; „pinned" nije „закован" nego „фиксиран"; „surface" nije „површина" nego ono što jeste — API, interfejs, skup ruta |
| 06.09. | **Ime radnog okvira se piše, ne podrazumeva**: „Mastra" za taj radni okvir, „радни оквир" uopšteno, nikad goli „оквир" |
| 06.09. | Dalje odbačeni prevodi: *hook* → „функција за приступ подацима (енгл. *hooks*)", ne „кука"; *SSR* → „генерисање страница на серверу", ne „исцртавање"; *dependency injection* → „уградња зависности", ne „убризгавање"; *flag* → „поље", ne „заставица"; *trace* → „запис о извршењу", ne „траг" |
| 06.09. | *guardrail* ostaje **guardrail** (ne „заштитна ограда“); *snapshot* → „сачувано стање извршења“ (ne „снимак“); *turn* → „итерација разговора“ (ne „тура“); *approval gate* → „провера одобрења“ (ne „капија“) |
| 06.09. | Segment koda u tekstu: skraćen na potpis, polje ili granu koja nosi odluku — ne cela funkcija; ispod svakog ide rečenica „Сегмент је из фајла …" |
| 06.09. | Poglavlje 4 je ispalo 19 strana umesto planiranih 13–14. Odluka: **ostaje**, jer je centralno poglavlje i ništa u njemu nije popuna. Ako se ukupan obim pokaže kao problem, prvo se skraćuje 2, ne 4 |
| 06.09. | Ispravljena greška u `build.py`: grupa citata prelomljena preko dva reda (`[@a;\n@b]`) ostajala je doslovno u dokumentu, jer markdown-it deli tekst na softbreak-u. Sada se citat spaja pre parsiranja |

## Otvorena pitanja

Vidi `00-NACIN-RADA.md` §7 i `research/02-istrazivanje.md` (kraj).

## Urađeno u sesiji 1 (06.09.)

Poglavlje 4, sekcije 4.1 i 4.2 — nacrt, 2 875 reči, 8 slika, 3 tabele, 14
citiranih referenci. Sadržaj:

- 4.1.1 funkcionalni zahtevi (ФЗ-1 … ФЗ-21, sedam oblasti), 4.1.2 nefunkcionalni
  (15 zahteva sa načinom ispunjenja), 4.1.3 obim i granice + tabela stvarno/simulirano.
- 4.2.1 arhitektura aplikacije, 4.2.2 arhitektura agentskog sistema, 4.2.3 use case,
  4.2.4 komponente, 4.2.5 tri sekvence (tura sa MCP alatom, odobrenje, izbor),
  4.2.6 model podataka.

Provereno u PDF-u: slike centrirane sa natpisom ispod, tabele sa natpisom iznad,
citati `[n]` po redosledu pojavljivanja, obostrano ravnanje, uvučen prvi red.
XSD validacija prolazi.

**Pregledano 06.09.** Aleksandar je pročitao 4.1 i 4.2 i uneo sitne ispravke;
jezičke primedbe su sprovedene kroz tekst i kroz svih osam dijagrama, a pravila
su upisana u `00-NACIN-RADA.md` §3.1 i u `terminologija.md` da se ne ponove.

Otvoreno posle pregleda:

1. **„итерација разговора" za engl. *turn*** — reč je Aleksandrov predlog i
   sprovedena je kroz ceo tekst, ali vredi je potvrditi pre nego što je poglavlje
   5 preuzme (tamo se meri „po iteraciji").
2. Slike 4.1–4.8 još nisu izričito potvrđene — izvor je `figures/src/*.puml`,
   menja se tekst dijagrama pa `bash tools/render-figures.sh`.

## Urađeno u sesiji 2 (06.09.)

Sekcija 4.3 — implementacija, 1 963 reči, 8 segmenata koda, jedna tabela.
Devet potpoglavlja umesto mentorovih osam: struktura serverskog dela, put
identiteta, definicija agenta, promptovi, alati, ljudska kontrola u kodu,
memorija i baza, klijentski deo, biblioteke. **Zasebno potpoglavlje „značajni
segmenti koda" je izostavljeno** — kod je smešten tamo gde pripada, uz odluku
koju ilustruje, umesto u dodatak na kraju koji čitalac ne može da poveže sa
tekstom.

Poglavlje 4 je time kompletan nacrt: 19 strana (10–28 u probnoj montaži).

**Pregledano 06.09. (drugi prolaz).** Aleksandrove primedbe na 4.3 sprovedene su
kroz celo poglavlje, ne samo na prijavljenim mestima — „оквир" samostalno, „кука",
„заставица", „површина", „неизрециво", „отказује ка пропуштању", „закован",
„исцртавање", „опсежена", „међусобно доделиви", „траг извршења". Konvencija
`превод (енгл. *original*)` je upisana u `00-NACIN-RADA.md` §3.1 i u
`terminologija.md`, a obaveza da se `guardrail` uvede u poglavlju 2 u
`research/02-istrazivanje.md` §2.1.

**Za Aleksandra:**

1. Pročitati 4.3 još jednom posle jezičkih ispravki.
2. **Snimiti ekrane po `research/05-screenshot-lista.md`** — 14 obaveznih
   snimaka, u `figures/screenshots/`. To je blokirajući ulaz za 5.1; sve ostalo
   u poglavlju 5 može bez njih.
3. Otvoriti `build/zavrsni-rad.docx` u Wordu i potvrditi da Word prikazuje isto
   što i LibreOffice (i dalje neprovereno).

## Sledeća sesija

Poglavlje 5, sekcije 5.2 (testiranje) i 5.3 (evaluacija i analiza rezultata) —
one ne zavise od snimaka ekrana, pa mogu i pre njih. Brojke se **proveravaju u
repou pre citiranja**, `00-NACIN-RADA.md` §6 je indeks a ne izvor. Ako snimci
budu gotovi, ide 5.1 prvo. Početak poruke:

> Radimo diplomski. Pročitaj `docs/thesis/00-NACIN-RADA.md` i `docs/thesis/STATUS.md`.
> Danas: poglavlje 5, sekcije 5.2 i 5.3.
