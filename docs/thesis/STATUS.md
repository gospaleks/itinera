# STATUS — stanje diplomskog rada

> Ažurira Claude na kraju svake sesije, Aleksandar komituje. Čita se na početku
> svake sesije zajedno sa `00-NACIN-RADA.md`. Poslednja izmena: **2026-09-17** (sesija 7: humanizacija teksta po primedbama mentora).

## Poglavlja

Stanja: `skica` (samo naslovi) → `nacrt` (tekst napisan) → `pregledano`
(Aleksandar pročitao i ispravio) → `zaključano` (ne menja se bez razloga).

| Fajl | Poglavlje | Budžet | Stanje | Reči | Napomena |
|---|---|---|---|---|---|
| `00-sazetak.md` | Сажетак / Abstract | 1 + 1 | **humanizovano** | 356 + 432 | svaki na svojoj strani; 6 ključnih reči |
| `skracenice.md` | Скраћенице | — | **kompletan** | 27 + 1 | revidiran 09.09.; redosled po prvom pominjanju |
| `01-uvod.md` | 1. Увод | 2 | **humanizovano** | 961 | **2 strane**, tačno u budžetu; bez slika i tabela |
| `02-agentski-sistemi.md` | 2. Агентски системи ВИ | 9–10 | **humanizovano** | 3822 | 4 slike, 2 tabele, 34 reference; **11 strana** |
| `03-tehnologije.md` | 3. Технологије | 6–7 | **humanizovano** | 2124 | 2 tabele, 19 referenci, jedan segment koda; **6 strana** — u budžetu |
| `04-itinera.md` | 4. Itinera | 13–14 | **humanizovano** | 4607 | 8 slika, 4 tabele, 8 segmenata koda; **20 strana** |
| `05-funkcionalnost-evaluacija.md` | 5. Функционалност, тестирање, евалуација | 7–8 | **humanizovano** | 4752 | 15 slika, 5 tabela, 10 referenci; **17 strana** (v. odluku 07.09.) |
| `06-zakljucak.md` | 6. Закључак | 1 | **humanizovano** | 483 | **1 strana**, tačno u budžetu; bez slika i tabela |
| `literatura.json` | Литература | 2 | u toku | 55 izvora | u spisak ulaze samo citirani |

Redosled pisanja: **4 → 5 → 3 → 2 → 1 → 6 → sažetak**.

Kolona „Reči" je od 10.09. za sva poglavlja računata istom merom — samo proza,
bez tabela, segmenata koda, natpisa slika i naslova — pa se brojevi ne mogu
porediti sa onima upisanim pre tog datuma.

## Alati

| Alat | Stanje |
|---|---|
| `template/zavrsni-rad-template.docx` | gotov (06.09.); sadržaj naslovne/komisije menja Aleksandar u Wordu |
| `tools/build.py` | radi: naslovi sa brojevima, pasusi, slike, tabele, kod, liste, fusnote, citati, literatura, sadržaj, numeracija strana, PDF |
| `tools/lint.py` | radi: pismo, slike/tabele + reference u tekstu, citati ↔ literatura, nivoi naslova, termini, interpunkcija |
| `figures/src/` | 12 PlantUML dijagrama: 2-01 … 2-04 i 4-01 … 4-08, uz `_stil.iuml`; render u `figures/rendered/` |
| `research/06-odbrana-prezentacija.md` | nit odbrane, predlog toka od 12 slajdova sa vremenima, očekivana pitanja komisije i gde je odgovor |
| `figures/screenshots/` | 15 snimaka, obrađenih; originali u `raw/`, obrada `tools/prepare-screenshots.py` (deterministična, ne dirati ručno) |
| `tools/prepare-screenshots.py` | radi: iseca bočnu traku i polje za unos, sažima praznine, upisuje DPI za zadatu širinu u cm |

Provera montaže (06.09.): probno poglavlje sa svim elementima → PDF; brojevi
strana se ispisuju od uvoda, sadržaj tačan posle 2 prolaza, XSD validacija prošla.
**Izmenjeno 10.09.: naslovna je strana 1, a ne 0** — v. odluku ispod.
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
| 07.09. | **Snimci ekrana se obrađuju skriptom, ne ručno.** Originali u `figures/screenshots/raw/`, izlaz u `figures/screenshots/` iz `tools/prepare-screenshots.py`. Skripta iseca bočnu traku i polje za unos poruke, sažima duge praznine i **upisuje DPI** tako da `build.py` sliku postavi na zadatu širinu u cm |
| 07.09. | **Snimak ekrana ide na 12–15 cm, ne na 16.** Puna širina sloga je za dijagrame; snimak na 16 cm troši 10 cm visine a ništa ne dobija na čitljivosti, jer je tekst u njemu ionako ~5 pt. Isecanje prazne površine je ono što stvarno poveća razmeru |
| 07.09. | Poglavlje 5 ima 16 strana umesto planiranih 7–8, zbog 15 snimaka (≈ 5 strana). Odluka: **ostaje**, ali je držano ispod poglavlja 4 (19 strana), koje po formi mora ostati najveće. Ako ukupan obim bude problem, prvo se skraćuje 2, pa 5 |
| 07.09. | „Измена и допуна плана" nije zasebno potpoglavlje 5.1.x nego pasus u 5.1.1 — snimak za nju nije napravljen, a poruka sa slike 5.3 je već izmena plana u istoj niti |
| 07.09. | Model se **ne menja** pre odbrane: 5.3 citira `google/gemini-3.6-flash` (chat) i `google/gemini-3.5-flash-lite` (klasifikator) — izmereni i deployed par |
| 08.09. | **Rečenica mora da zvuči napisano, ne prevedeno** (`terminologija.md` pravilo 5). Stručni termin sme da bude stručan, ali konstrukcija oko njega je običan srpski; izraz koji se ne razume bez engleskog originala iza njega je kalk i menja se opisom onoga što stvar radi |
| 08.09. | Odbačeni prevodi iz prvog pregleda poglavlja 5: *arm* → **„путања"**, ne „рука“; *wrapper* → **„заштитни слој"**, ne „омотач“ (sprovedeno i kroz poglavlje 4); *test suite* → **„скуп тестова"**, ne „тестни пакет“; *production build* → **„верзија за продукцију"**; *tool call handler* → **„део радног оквира који обрађује позив алата"**, ne „руковалац“ |
| 08.09. | **Ne piše se „инсталација"** — ništa se ne instalira, aplikacija je *podignuta* na adresi. I ne pominje se da je SPA tamo gde to ne nosi informaciju |
| 08.09. | „нит разговора" ostaje termin u tabelama i u poglavlju 4, ali se u tekućem tekstu piše samo **„разговор"** („листа разговора", „у истом разговору") |
| 08.09. | **Nit odbrane i motivacije je N×M priča**, zapisana u `research/06-odbrana-prezentacija.md`: problem koji se množi → protokol koji ga svodi na zbir → prava razlika je trenutak u kom se veza uspostavlja. Ista nit otvara 1.3, razrađuje je 2.5, meri 5.3.2 |
| 08.09. | **Ne piše se „REST API je za ljude, MCP za modele"** — netačno je (REST piše programer za program) i komisija to obara u jednoj rečenici. Precizna formulacija svuda, i u prezentaciji: REST ugovor se vezuje dok se piše kod, MCP sposobnost se otkriva u toku izvršavanja |
| 08.09. | Dalje odbačeni prevodi: *adapter* → **ne „прилагођивач"**; kad se misli na `@mastra/nestjs`, piše se šta ta stvar jeste — „тај интерфејс", „готове руте". *string* → **ne „ниска"**; piše se „текст облика `провајдер/модел`" ili „име модела". *host machine* → **ne „домаћин"**; „директно на рачунару на ком се ради" |
| 08.09. | Priča u prezentaciji ide **generički pa Itinera**: prvo zamišljene dve aplikacije i deset servisa, pa tek onda šta je od toga urađeno |
| 08.09. | **Odbrana bez žive demonstracije** — besplatni nivo provajdera dozvoljava 20 zahteva dnevno, što jedno probno pokretanje i dva pitanja potroše. Snimak ekrana ili kratak video |
| 09.09. | **Prvi doprinos u zaključku su dva nivoa kontrole**, pa tek onda merenje: zaključak počinje od odobrenja i izbora kao garancija izvršnog okruženja, jer je to crvena nit rada |
| 09.09. | **Šest ključnih reči**: pet postojećih plus „евалуација" / „evaluation" |
| 09.09. | **ФЗ se objašnjava jednom**, u 4.1.1 iznad tabele 4.1, i ulazi u spisak skraćenica; do sada je oznaka korišćena 26 puta a nigde razrešena |
| 09.09. | **HITL se pominje jednom**, u 2.4 uz opcioni korak odobrenja na slici 2.3, umesto da stoji u spisku skraćenica bez ijedne upotrebe u tekstu |
| 09.09. | Spisak skraćenica se **ne dopunjava usput nego se revidira na kraju**, poređenjem spiska sa svim velikim skraćenicama u tekstu; redosled je po prvom pominjanju |
| 09.09. | **Uvod, zaključak i sažetak se drže strože od ostatka** — čitaju se prvi, pa se posle prvog nacrta radi zaseban jezički prolaz: nema rečenice koja se čita dvaput |
| 09.09. | Odnos i razlika se **ne mešaju u istoj rečenici**: piše se „кошта око 3,6 пута више по позиву, односно око 78 ms" (kao u 5.3.2), nikad „траје 3,6 пута дуже… 78 ms више", jer to daje dva različita čitanja iste brojke |
| 09.09. | **Poruka za komit se piše na engleskom** (Aleksandar, 09.09.) |
| 10.09. | **Pun jezički prolaz pre slanja mentoru**: prepravlja se sve što se čita dvaput, plus dužina i tok rečenice; smisao tvrdnji se ne menja. Sadržinske greške koje se mogu potvrditi u repou ili u poglavlju 5 ispravljaju se odmah, ostalo se javlja (Aleksandar, 10.09.) |
| 10.09. | **„фајл" se ne piše** — svuda „датотека". Isto i „еродирати" → „нарушити" |
| 10.09. | **„производни" se ne koristi u smislu *production*** ni uz mehanizam ni uz konfiguraciju: piše se „мера употребљивости", „конфигурација која се користи у продукцији" |
| 10.09. | **Naslovna strana se broji kao strana 1**, ne kao 0 (Aleksandar, 10.09.). Uvod je zato strana 8, a ne 7. Menja se na dva mesta zajedno: `w:pgNumType w:start` u prvom `sectPr` template-a i računanje strane u `toc_from_pdf` u `build.py` — ako se promeni samo jedno, sadržaj i futer se raziđu za jedan |
| 17.09. | **Duge crte (—) se ne koriste.** Umesto njih ide zarez, dvotačka, tačka ili obična crtica „ - " (Aleksandar, 17.09.). Mentor i prvi čitalac precrtali su gotovo svaku dugu crtu u prvih 30 strana; `tools/lint.py` sada upozorava na „—" i na „ – ", a ne više na „ - " |
| 17.09. | **Podebljanje samo za termin pri prvom pominjanju i za uvodnu reč pasusa.** Tvrdnje i brojevi u rečenici se ne podebljavaju (mentor: „skini bold", dva mesta u 3.5) |
| 17.09. | **Ne graditi rečenicu na obrascu „nije X nego Y"** kad se isto može reći potvrdno. Obrazac ostaje samo tamo gde je sam kontrast tvrdnja rada (ljudska kontrola kao svojstvo izvršnog okruženja, a ne uputstvo modelu) |
| 17.09. | **Imenički, pasivni red reči umesto inverzije**: „Директан позив SDK-а провајдера је одбачен као могућност" (mentorova formulacija), ne „Одбачена могућност је директан позив…" |
| 17.09. | **Zamenica mora imati jasan antecedent**; ako je subjekat iz prethodne rečenice, ponavlja se ime („Mastra нуди…", ne „он нуди…") |
| 17.09. | **Ne piše se „руковалац"** (tool call handler) — po `terminologija.md` ide „део радног оквира који обрађује позив алата"; poslednji preživeli slučaj bio je u 4.3.6 |
| 17.09. | **„близанац" (twin) se ne koristi** za MCP verziju istog servisa — piše se „MCP верзија" |
| 17.09. | **„туђи" se koristi samo za tuđe korisnike** („туђи профил", „туђа пауза"); za servise i servere piše se **„спољни"** |
| 17.09. | **„досегнут/досеже" se ne koristi** kao kalk za *reached*; piše se „позван", „приступа се" |

## Otvorena pitanja

Vidi `00-NACIN-RADA.md` §7 i `research/02-istrazivanje.md` (kraj). Zatvoreno
07.09.: model se **ne menja** pre odbrane — 5.3 citira izmereni par
`google/gemini-3.6-flash` + `google/gemini-3.5-flash-lite`.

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

## Urađeno u sesiji 3 (07.09.)

Poglavlje 5 u celini — nacrt, 4 860 reči, **16 strana**, 15 slika, 5 tabela, 10
citiranih referenci. Struktura je mentorova, uz jednu izmenu: „Измена и допуна
плана" nije zasebno potpoglavlje nego pasus u 5.1.1 (odluka Aleksandra), a
dodato je 5.1.4 „Излагање преко MCP-а, виђено споља" sa dva snimka MCP
Inspector-a. Sadržaj:

- 5.1 funkcionalnosti sa 15 snimaka: početni ekran i profil; planiranje, izmena,
  čuvanje, mapa i lista planova; nativni alat sa `date`/`requestedDate`; izbor
  smeštaja, odobrenje pre i posle, rezervacija, lista rezervacija, odbijanje van
  opsega; `travel-profile` server viđen iz MCP Inspector-a.
- 5.2 testiranje: 720 unit + 261 e2e = 981 (backend), 9 fajlova / 70 (frontend);
  tri pravila koja od testova prave tvrdnje (baza se ne zamenjuje, tuđi HTTP se
  zamenjuje parametrom a ne modulom, granice su statički testovi); tabela 5.1
  „tvrdnja → provera"; šta se namerno ne proverava; CI.
- 5.3 evaluacija: guardrail 35/36 = 97,2 % i priča o skupu koji je zastareo;
  native vs MCP (+78 ms / 3,6×, +594 tokena po alatu po iteraciji, 1,57 znakova
  po tokenu, paritet i gubitak datuma kursa, nalaz o fair-use politici servisa);
  trošak suspenzije (kartice ≈ 1 % sačuvanog stanja); demonstracija otpornosti
  na ubrizgavanje (a ne merenje).
- 5.4 ograničenja: simulacija bez kapaciteta, letovi van obima, „consumes, does
  not serve" za Streamable HTTP, `requireApproval` nem na MCP putanji, stdio bez
  identiteta, semantička pretraga, mera protiv ubrizgavanja kao savet a ne
  granica, brisanje naloga i niti, nema automatizacije pregledača, kvota
  provajdera, revizija 2026-07-28.

Provereno: `lint.py` bez grešaka, montaža u PDF prošla, slike centrirane sa
natpisom ispod, tabele sa natpisom iznad, sve slike i tabele referencirane u
tekstu.

**Pregledano 08.09. (prvi prolaz).** Aleksandrove primedbe na jezik sprovedene su
kroz celo poglavlje 5 i, gde je termin isti, kroz poglavlje 4: „рука", „омотач",
„тестни пакет", „тестна подршка", „производни пакет", „производни контејнер",
„инсталација", „једнострана" (tamo gde ne nosi informaciju), „листа нити
разговора", „консумиран", „руковалац", „посумњичио", „троши Streamable HTTP",
„Он се јесте чува", „функција се улази изнова". Prepisane su i tri rečenice koje
nisu bile jasne: uvod u 5.1.3 (dve vrste kontrole), objašnjenje zašto se baza ne
zamenjuje u 5.2.1, i podebljano pravilo o zastarelom eval skupu u 5.3.1.
Oznaka p95 u `skracenice.md` više nije prevod imena nego objašnjenje.

**Za Aleksandra:**

1. Pročitati poglavlje 5 još jednom posle jezičkih ispravki.
2. Proveriti da su brojke u 5.2 i 5.3 one koje želiš da braniš (sve su iz repoa,
   ali `981 spec` i `35/36` su datirani 26.08. — ako se od tada nešto pokrenulo,
   vredi ponoviti `npm test` i `npm run eval:scope`).
3. I dalje otvoreno iz sesije 2: otvoriti `build/zavrsni-rad.docx` u Wordu i
   potvrditi da Word prikazuje isto što i LibreOffice.

## Urađeno u sesiji 3, nastavak (08.09.) — poglavlje 3

Poglavlje 3 — nacrt, 2 179 reči, **6 strana**, 2 tabele, 19 citiranih referenci,
jedan segment koda (`.env.example`). Bez slika: 4.1 i 4.2 već nose raspored, pa bi
nova slika bila ponavljanje. Sadržaj po sekcijama:

- 3.1 pregled sa tabelom 3.1 (sloj → izbor → odbačeno → razlog), uz pravilo da je
  spisak zavisnosti dokument koji se menja u istoj izmeni kao i kod;
- 3.2 Mastra naspram golog AI SDK-a i LangGraph.js, sa cenom izbora: ritam
  izdavanja i tačno fiksirane verzije, dokumentacija koja zaostaje;
- 3.3 Model Router i OpenRouter — model kao stavka konfiguracije, tri modela po
  ulozi, kvota koja je oblikovala merenje u 5.3;
- 3.4 revizija 2025-11-25 i zašto ne 2026-07-28 (četiri razloga);
- 3.5 alati i spoljni servisi, tabela 3.2, Frankfurter v2 naspram v1, zašto nema
  HTTP biblioteke, Mapbox preko MCP-a i ograničenje potrošnje;
- 3.6 jedna baza za četiri vrste podataka, zašto Drizzle a ne TypeORM, RAG kao
  dalji rad;
- 3.7 Docker Compose, Mailpit, Debian umesto Alpine-a, klijentski deo.

Usput: termini koji se po `terminologija.md` uvode u poglavlju 3 sada tu i dobijaju
original u zagradi, pa su ispravljena i prva pominjanja u poglavlju 4
(`endpoint`, `object-relational mapping`, `migration`, `seeded deterministic
generator`), a original uz `rate limiting` se preselio iz 5.2 u 3.5, jer poglavlje
3 dolazi pre.

**Pregledano 08.09. (prvi prolaz).** Aleksandrove primedbe sprovedene: „прилагођивач"
(i u 4.2.1), „ниска" i „покреће се на домаћину". Pravila su u dnevniku odluka gore.

## Urađeno u sesiji 4 (09.09.) — poglavlje 2

Poglavlje 2 — nacrt, 3 842 reči, **11 strana** (budžet je bio 9–10; ostaje, jer je
poglavlje 4 i dalje najveće sa 19), 4 slike, 2 tabele, 34 citirane reference. Time
su **sve 55 referenci iz `literatura.json` bar jednom citirane.**

Sve teorijske tvrdnje su pre pisanja proverene na izvoru (09.09.2026), a ne
napisane iz sećanja: specifikacija MCP-a 2025-11-25 (Overview, Architecture,
Transports, Tools, Authorization), oba changelog-a, OWASP MCP Top 10 v0.1 beta,
najava MCP-a, „Building effective agents", apstrakt `hou-mcp-2025` i zvanični blog
o anotacijama alata. Ono što izvor ne kaže nije napisano — `hou-mcp-2025` govori o
„fragmentaciji", ne o N×M, pa se tako i citira.

Slike 2.1–2.4 su nacrtane kao PlantUML (`figures/src/2-0*.puml`), u istom stilu kao
one iz poglavlja 4. **Slika 2.1 deli raspored sa slikom 4.2** — 4.2 je njena
popunjena verzija, što je poglavlje 4 već tvrdilo u tekstu.

Odluke iz ove sesije:

- **elicitation se obrađuje samo kao primitiv protokola.** U repou jeste
  implementiran (`update_preferences` traži potvrdu, Inspector 13.08.2026), ali
  poglavlja 4 i 5 ga ne pominju, pa 2.5 ne tvrdi da ga Itinera koristi.
- **Autorizacija dobija kratak pasus** u 2.5: OAuth 2.1, resursni server, metapodaci
  o zaštićenom resursu, provera publike tokena — što je tačno cena koju 5.4 navodi
  kao razlog zašto sistem ne služi Streamable HTTP.
- Termini su preraspoređeni: pošto poglavlje 2 sada dolazi pre 3, 4 i 5, ono uvodi
  većinu njih. Prva pominjanja u poglavlju 4 su dopunjena (`autonomous agent`,
  `scope classifier`, `turn`, `allowlist`), a „латенција" i „радни оквир" su vraćeni
  poglavljima 5 i 3 tako što ih poglavlje 2 više ne koristi u nominativu.
- `terminologija.md`: red za *agent loop* razdvojen je od *agentic loop*, jer je lint
  tražio ceo niz sa kosom crtom kao doslovan tekst.

**Za Aleksandra:** pročitati poglavlje 2 i ispraviti jezik — prvi prolaz.

## Otvoreno posle sesije 4

1. **Elicitation.** Implementiran je i Inspector-om dokazan, ali nigde u radu nije
   prijavljen. Ako se doda, ide kratak pasus u 4.3.5 i rečenica u 5.1.4.
2. **Preostalih 5 lint upozorenja** su termini koje po `terminologija.md` uvodi
   poglavlje 1 (агент, велики језички модел, ограничена аутономија, профил путника,
   план путовања). Spisak je upisan u komentar `01-uvod.md` da se ne zaboravi.

## Urađeno u sesiji 4, nastavak (09.09.) — poglavlje 1

Poglavlje 1 — nacrt, 983 reči, **tačno 2 strane**, koliko forma i dozvoljava. Pet
potpoglavlja po mentorovom okviru, bez slika i tabela.

- 1.1 vodi od jezičkog modela do agenta: dodaju se alati i petlja, pa se usko grlo
  seli sa sposobnosti modela na inženjerstvo oko njega.
- 1.2 imenuje tri osobine zadatka koji traži agenta (ne da se unapred razložiti,
  traži podatke kojih u modelu nema, ima posledicu) i pokazuje da planiranje
  putovanja ima sve tri.
- 1.3 nosi N×M nit iz `research/06-odbrana-prezentacija.md` §1 i **iznosi rezultate
  kao doprinose** (odluka Aleksandra): +78 ms i 3,6×, +594 tokena po alatu,
  potcenjenost procene ~2,5×, guardrail 35/36, tri nalaza o radnom okviru.
- 1.4 je **jedan scenario ispričan do kraja** (odluka Aleksandra) — svaki njegov
  korak najavljuje po jednu temu rada, sa uputom na 5.1.
- 1.5 daje po jednu rečenicu za svako poglavlje.

**Lint je sada čist: 0 grešaka i 0 upozorenja.** Svaki termin iz `terminologija.md`
ima engleski original pri prvom pominjanju u celom radu. Pošto poglavlje 1 dolazi
prvo, ono je preuzelo uvođenje termina koje su ranije nosila poglavlja 2 i dalje
(`tools`, `server`, `tokens`, `large language model`), pa su dupli oblici u
poglavlju 2 uklonjeni.

Citat u 1.4 je namerno **bez kurziva**: Calibri kurzivnu ćirilicu crta ruskim
oblicima slova (д liči na *g*), što na dužem pasusu smeta. Kratke naglašene reči u
kurzivu ostaju kakve jesu u poglavljima 3–5.

**Za Aleksandra:** pročitati poglavlje 1.

## Urađeno u sesiji 5 (09.09.) — poglavlje 6, sažetak, skraćenice

Poglavlje 6 — nacrt, 453 reči, **tačno 1 strana**, koliko forma i dozvoljava. Tri
doprinosa navedena redom, pa primena izvan teme, pa dalji rad.

- Prvi doprinos su **dva nivoa ljudske kontrole** kao svojstvo izvršnog okruženja
  (odluka Aleksandra), sa dokazom iz 5.3.4 — model napisan da posluša napadača
  pozove alat, izvršenje se suspenduje, podaci ostaju nepromenjeni.
- Drugi je merenje: +78 ms i 3,6×, +594 tokena po alatu po iteraciji, 1,57 znakova
  po tokenu umesto 4,0, klasifikator 35/36, 981 test.
- Treći su tri nalaza o radnom okviru iz pročitanog instaliranog koda: HTTP
  interfejs bez identiteta, `requireApproval` bez dejstva na MCP putanji, agent do
  svog alata dolazi pozivom u procesu.
- Dalji rad je dat **redom po isplativosti**: Streamable HTTP sa identitetom po
  korisniku, označen skup napada ubrizgavanjem, vezivanje opisa alata za otisak.

Sažetak (343 reči) i abstract (380 reči) — svaki staje na svoju stranu. Struktura
je ista u oba: šta je izgrađeno → nosivi princip i tehnologije → **kako je mereno**
→ šta je izmereno. Metod je naveden pre brojeva, jer je poštenje postupka deo
doprinosa. Ključnih reči je šest (odluka Aleksandra, dodata „евалуација").

`skracenice.md` je revidiran: sa 14 na **27 skraćenica**, poređenjem spiska sa svim
velikim skraćenicama u tekstu poglavlja 1–6. Dodati su ФЗ, HTTP, TLS, SQL, SMTP,
RPC, RFC, OWASP, HNSW, LTS, IP, SHA i ADR; redosled je sada po prvom pominjanju.
Namerno **nisu** unete `GET`, `POST` (imena HTTP metoda, ne skraćenice) ni `AI`
(pojavljuje se samo u imenu proizvoda „AI SDK").

Dve popravke u tekstu koje su iz toga proizašle:

- **4.1.1**: iznad tabele 4.1 rečenica sada kaže da svaki zahtev nosi oznaku ФЗ
  (funkcionalni zahtev) i redni broj. Oznaka je do sada korišćena 26 puta a nigde
  razrešena — to je bio stvaran nedostatak, ne stilska sitnica.
- **2.4**: uz opcioni korak odobrenja na slici 2.3 dodata je rečenica da se taj
  obrazac u literaturi zove čovek u petlji odlučivanja (HITL). HITL je do sada
  stajao u spisku skraćenica a u tekstu ga nije bilo.

**Lint je čist: 0 grešaka i 0 upozorenja.**

**Za Aleksandra:** pročitati poglavlje 6 i sažetak; proveriti da li se šest ključnih
reči slaže sa onim što mentor očekuje na prijavi rada.

## Pun jezički prolaz kroz poglavlja 2–5 (10.09., sesija 6)

Drugi prolaz, pre slanja mentoru na pregled. **111 izmena**: 25 u poglavlju 2, 21 u
poglavlju 3, 37 u poglavlju 4 i 21 u poglavlju 5, plus dve završne. Smisao nijedne
tvrdnje nije menjan; lint ostaje čist.

**Stvarne greške, ne stil:**

- **4.3.3: „тура са три корака"** — `terminologija.md` izričito zabranjuje „тура"
  (turn = итерација). Jedini preživeli slučaj u celom radu.
- **4.3.6: „на MCP путањи *она* нема дејство"** — zamenica bez antecedenta; „поље"
  je srednjeg roda. Sada „то поље нема дејство".
- **4.3.6: „…при свакој итерацији *и и даље* наводио промпт"** — dupli veznik.
- **2.1: „агент је све што *окружење опажа* преко сензора"** — čitalo se naopako.
- **5.2.3: „превише на свакој измени а *премало* да би се откривало тек после
  спајања"** — „премало" obara smisao; sada „а превише важно да би се откривало".
- **5.3.1: „*тролисна* ознака"** — nije reč; sada „тровредносна".
- **3.6: „*Изабрана* је PostgreSQL 18"** → „Изабран".
- **3.5: „ограничење броја захтева *ка разговору*"** — provereno u
  `docs/04-api-contract.md`: limit je 10/min na `POST /agent/chat`, pa sada stoji
  „на крајњој тачки разговора".

**Rečenice koje su bile nečitljive, pa su razložene:** tri pravila simulacije u
4.1.3 (jedna rečenica, tri stavke u različitim padežima → tri rečenice); rečenica o
kvoti i zaglavljima u 4.2.5 (60+ reči); CoALA podela memorije u 2.2 (tri ugnežđene
apozicije); „непознато мора да значи непоуздано, јер супротан избор отказује у
смеру у ком…" u 4.3.5; „поука раније миграције" u 4.2.6; rečenica o starijoj
verziji servisa za kurseve u 3.5.

**Izrazi koji su zamenjeni svuda:** „фајл" → „датотека"; „еродирати" → „нарушити";
„намеће троје" → „намеће три ствари"; „Оквир" → „Радни оквир"; „одговор је логички"
→ „одговор је да или не"; „може модел да преговори преко ње" → „може да наведе
модел да је занемари"; „производни, а не безбедносни" → „ради употребљивости, а не
ради безбедности"; „веза коју корисник кликће" → „веза на коју корисник кликће".

**Dodato radi jasnoće:** engleski originali uz „међудоменски" (*cross-origin*) i
„истоместан" (*same-site*) u 4.2.1 — termin se nigde drugde ne pojavljuje.

Posle prolaza rad ima **68 strana** (bila 67): poglavlje 4 je poraslo za stranu i
sada ima 20, poglavlje 5 ima 17. Poglavlje 4 je i dalje najveće, kako mentor traži.

## Jezički prolaz kroz uvod, zaključak i sažetak (09.09., sesija 5)

Napomena Aleksandra: uvod, zaključak i sažetak čitaju se prvi, pa moraju da budu
gramatički tačni i lepo sročeni, strože nego ostatak teksta. Prolaz je urađen kroz
sva tri; smisao nijedne tvrdnje nije menjan.

Šta je popravljeno:

- **Zaključak**: „Доприноси су три, и наводе се редом по томе шта носе" (napomena
  Aleksandra) → „Из тога произлазе три доприноса". Uvodna rečenica je iz aktiva bez
  vršioca („Овај рад је izgradio") prebačena u pasiv koji je za ovu formu tačniji.
  „Ови налази nisu vezani za temu" → „Ништа од овога", jer se odnosi na ceo
  zaključak a ne samo na prethodni pasus.
- **Uvod**: „**Агентом** га чине две ствари" → „Модел постаје **агент** тек уз две
  ствари"; „алати за анализу који сами бирају које упите ће поставити" →
  „…које ће упите поставити" (mesto enklitike); „ВИ деценијама је описивана кроз
  системе који нешто одлучују" → „постојала као скуп система који одлучују у уском
  и унапред одређеном домену"; „Сва су изложена" → **„Сви су изложени"** (налаз je
  muškog roda — to je bila stvarna greška); dodat zarez u „како ће циљ остварити, а
  човек одлучује"; „Guardrail механизам" → „Механизам који агента задржава у домену
  путовања" (guardrail po `terminologija.md` uvodi poglavlje 2, ne 1).
- **Sve tri celine**: brojka o MCP-u sada svuda glasi kao u 5.3.2 — „кошта око
  3,6 пута више по позиву, односно око 78 ms". Ranija formulacija „траје 3,6 пута
  дуже… односно 78 ms више" meša odnos (108/30) i razliku (108−30), pa se ista
  brojka može pročitati na dva načina.
- **Sažetak**: „над великим језичким моделом и протоколом Model Context Protocol"
  → „заснованог на… и протоколу…" (bilo je „протокол Protocol"); duga rečenica o
  tehnologijama razložena na dve; „а од којих је сваки" → „; сваки од њих".
- **Abstract**: „3.6 times a native call" → „about 3.6 times as much per call —
  some 78 ms more"; ista podela duge rečenice o tehnologijama.

Aleksandar je u međuvremenu izmenio `template/zavrsni-rad-template.docx`; nova
verzija je preuzeta sa računara i montaža je ponovo izvedena nad njom.

## Humanizacija teksta po primedbama mentora (17.09., sesija 7)

Mentor je vratio `zavrsni-rad-aleksandar-gospavic-v1 - DS.pdf` sa **68 anotacija**,
sa napomenom da tekst previše liči na mašinski pisan. Anotacije su iz dva pera:
prvi čitalac je prošao strane 3–10 (sažetak i uvod) i precrtavao duge crte, a
mentor strane 16–31 (poglavlja 2 i 3 i početak 4). **Strane 32–68 nisu
pregledane**, pa je za njih prolaz rađen po istim pravilima koja slede iz
pregledanog dela.

Sve anotacije su sprovedene, a ista ispravka je primenjena kroz ceo rad, ne samo
na prijavljenom mestu. Mapa primedbi:

| Strana | Primedba | Šta je urađeno |
|---|---|---|
| 3 | duge crte u sažetku (2×) | zarezi; rečenica o latenciji prepisana |
| 8 | „две ствари које му се додају — скуп алата" | dvotačka |
| 9 | „допринос конкретни су" | „допринос су конкретни" |
| 9 | duge crte oko apozicije „профил путника" | dve rečenice, bez crta |
| 9 | „систем Itinera — његове захтеве" | zarez |
| 10 | „Систем Itinera је агент — редослед корака бира модел —" | „…је агент, јер редослед корака бира модел, али…" |
| 16 | „Разлику… вреди изрећи прецизно, зато што се лако изрече нетачно" (*preformuliši*) | „Разлику између MCP-а и класичног REST API-ја потребно је прецизно објаснити. Често се погрешно каже…" |
| 17 | „да ли је измена **разорна**" (*bolja reč*) | „да ли може неповратно да измени или обрише податке" |
| 18 | „реченица која их све квалификује — MCP…" | jedna rečenica bez crte: „Уз њих наглашава и да MCP…" |
| 18 | „као да долази од корисника — показано на…" | „…, што је показано на…" |
| 18 | „иконе као метаподатак" | „метаподатке" |
| 21 | „била боља — јер избор који нема цену…" | „…била боља, јер ниједан избор није без недостатака" |
| 21, 22 | „**Голи** AI SDK" (*bolji termin*) | „AI SDK, када се користи самостално"; u tabeli 3.1 samo „AI SDK" |
| 22 | podebljano „клијент **и** сервер" | „и клијент и сервер за MCP у истом пакету" (bez podebljanja) |
| 22 | „је јачи у ономе што овај систем не тражи — експлицитан граф" | dvotačka |
| 22 | „не би **платио** додатну апстракцију" | „не би оправдала додатну апстракцију" |
| 22 | „у **једном** извршном окружењу" | „у истом извршном окружењу" |
| 22 | „Оно што је… предмет анализе **он** нуди" | „Mastra механизме који су предмет анализе… нуди" |
| 23 | „без измене кода — и због поређења" | zarez |
| 23 | „не постоји у коду — прослеђују се" | „…у коду, већ се прослеђују" |
| 23 | „OpenRouter [41] — посредник" | „…се користи OpenRouter [41], као посредник" |
| 23 | „Одбачена могућност је директан позив SDK-а. **Он** је краћи…" | „Директан позив SDK-а провајдера је одбачен као могућност. Овакав позив има један слој мање…" |
| 24 | „ту ревизију не **преговарају**" (*?*) | „још не подржавају ту ревизију"; isto i u tabeli 4.4 |
| 25 | podebljano „прећутно изоставља" i cela rečenica o HTTP biblioteci | podebljanje uklonjeno |
| 25 | „Оно у чему би TypeORM био бољи **наводи се без ублажавања** — има…" | „Оно у чему би TypeORM био бољи **је да** има…" |
| 26 | „Клијентски део **гради се** алатом Vite" | „развијен је коришћењем алата Vite и библиотеке React" |
| 27 | „заједно са границом обима" | „заједно са ограничењима" |
| 29 | „што их **поглавље 5 може извештавати** бројевима" | „што их **у поглављу 5 можемо приказати** бројевима" |
| 29 | „Три алата који **пишу** декларишу" | „Три алата који **уписују у базу** декларишу" |
| 30 | „Обим је сужаван свесно, и то на местима где би шире захватање дало више посла а не више доказа" (*preformuliši*) | „Обим рада сужен је тамо где би проширење захтевало много додатног посла, без стварног доприноса циљу рада" |
| 31 | „Најважнија особина овог **распореда**" | „…ове **архитектуре**" |

Jedina primedba koja nije bila jednoznačna je ona sa strane 22: precrtano je
podebljano „и" u „клијент **и** сервер", a upisano „И". Pročitano je kao zamerka na
podebljanje jedne veznice, pa je naglasak prenet na srpsku konstrukciju
„и клијент и сервер", bez podebljanja. **Vredi proveriti sa mentorom.**

**Šta je još rađeno, van prijavljenih mesta** (isti razlozi, ceo tekst):

- **Duge crte: 205 → 0.** Većina je zamenjena zarezom, dvotačkom ili tačkom, a ne
  crticom, jer je crta uglavnom stajala tamo gde rečenica ionako treba da se
  prelomi. Crtice u naslovima (`Mastra - агентски радни оквир…`) su namerne.
- **Podebljanja: 213 → 60.** Ostala su uz termin pri prvom pominjanju i uz uvodnu
  reč pasusa u 4.2.2, 4.3.5, 5.1.3 i 5.4.
- **Duge rečenice razložene**, posebno u 4.2.5 (redosled provera kod izbora),
  4.3.3 (imenovana polja), 5.3.2 (tri nivoa merenja) i 5.3.3 (trošak pauze).
- **Uklonjena ponavljanja između 4.2 i 4.3**: slojevi modula, `jsonb` dokument,
  „Mastra poseduje svoje tabele" i klasifikator kao ulazni obrađivač opisani su
  sada jednom, a na drugom mestu stoji uput.
- **Izbačene aforistične rečenice** koje ne nose informaciju („Та тврдња се често
  наводи, а ретко наплаћује", „механизам који упише па онда пита не контролише
  ништа", „То је поштенија формулација него тврдња да је покривено" i slične).
- **Brojke su sada jednoznačne**: svuda „спорији… око 3,6 пута, односно за око
  78 ms" (i odnos i razlika vezani za isti pridev), umesto „кошта 3,6 пута више,
  односно 78 ms".
- **Naslovi koji su zvučali kao pitanje ili beleška** preimenovani su:
  „Шта сервер нуди, а шта клијент" → „Могућности сервера и клијента";
  „Безбедност: шта спецификација тражи, а шта не може да наметне" →
  „Безбедносна начела и претње"; „Пут идентитета" → „Пренос идентитета
  корисника"; „Промпт који се саставља по захтеву" → „Састављање системског
  промпта"; „Људска контрола у коду" → „Имплементација људске контроле";
  „Излагање преко MCP-а, виђено споља" → „Приступ MCP серверима из спољног
  клијента"; „Шта чини ове тестове тврдњама" → „Правила писања тестова".
- **Nijedna tvrdnja, brojka, referenca, slika ni tabela nije menjana.** Provereno
  skriptom koja poredi citate, natpise slika i tabela, blokove koda i sve brojeve
  u staroj i novoj verziji.

Obim: 17 537 reči (bilo 18 001). Rad i dalje ima **68 strana**, poglavlje 4 je i
dalje najveće (20 strana), a `lint.py` je čist (0 grešaka, 0 upozorenja).

## Drugi jezički prolaz po primedbama Aleksandra (17.09.)

Posle humanizacije Aleksandar je pročitao tekst i poslao spisak mesta koja mu
„ne zvuče kao srpski". Sve su ispravljene, a zatim je urađen i širi prolaz kroz
tehničke delove — ukupno **oko 100 izmena** u poglavljima 1–6.

Konkretne primedbe i šta je urađeno:

| Primedba | Gde | Rešenje |
|---|---|---|
| Šta su „прегледни радови" | 2.5.1, 2.5.6, 2.5.7, 2.7 | Fraza izbačena. Sada: „У литератури се MCP описује…", „Ти протоколи и MCP упоређени су у раду [X]", „Како се приступ даље развијао описано је у раду [X]" |
| „иконе као метаподатке" i „дијалект" | 2.5.7 | Ceo nabrajački pasus prepisan u četiri rečenice: „Сервер уз алате и ресурсе сада шаље и иконе, које клијент приказује у свом интерфејсу"; „дијалект" → „Описи улаза алата подразумевано прате стандард JSON Schema, у издању 2020-12" |
| „оркестратор са радницима" | 2.8 | „оркестратор са извршиоцима (енгл. *orchestrator-workers*)" |
| „Иста библиотека шема" | 3.1 | „Истом библиотеком [X] описују се и тело HTTP захтева и улаз алата агента" |
| „комплет за развој" | 3.4, 5.1.4, skraćenice | „званична библиотека за TypeScript"; u skraćenicama SDK → „развојни пакет за програмере" |
| „може поновљиво подићи" | 3.7 | „циљ је да се окружење на једном рачунару подигне једном командом и увек на исти начин" |
| „Слика контејнера" bez engleskog originala | 3.7 | „из слике контејнера (енгл. *container image*)"; rečenica preokrenuta da ne počinje rečju „Слика" (lint bi je čitao kao natpis slike) |
| „његове руте идентификатор ресурса читале" | 4.2.1, 3.2 | „а његове руте узимају идентификатор ресурса из тела захтева, дакле од самог клијента" |
| „управљана услуга Neon" | 4.2.1 | „база на сервису Neon"; ceo spisak preformulisan u „делови система размештени на три платформе" |

Širi prolaz (nije bio tražen poimence, ali je iz istog razloga):

- **Padeži i kongruencija:** „клијент и сервер једно другом" → „један другом";
  „Свако тело захтева, упит и параметар пролазе" → „сваки … пролази"; „одобрење
  или избор могу се обрадити" → „може се обрадити"; „нема дејство" → „нема
  дејства" (negacija traži genitiv, 3 mesta); „у стању потврђено" → „у
  потврђеном стању".
- **Red reči:** glagol vraćen sa kraja rečenice na oko petnaest mesta („MCP ова
  начела не може да наметне" → „MCP не може да наметне ова начела"; „алат
  `save_trip` план чува" → „чува план"; „Mastra механизме … нуди" → „Механизме
  … Mastra нуди").
- **Kalkovi:** „представља" kao kopula, „у смислу OAuth-а" → „какав прописује
  OAuth", „подржава као уграђену могућност" → „има уграђену подршку", „нема
  генерисање страница" → „не генерише странице", „показује на табелу" →
  „упућује на табелу".
- **Izmišljene kovanice:** „истоместан (енгл. *same-site*)" → „остаје унутар
  истог сајта (енгл. *same-site*)".
- **Nedeklinirani strani nazivi kao subjekat:** svuda dodata noseća imenica —
  „радни оквир Mastra", „могућност elicitation", „помоћу могућности roots".
- **Doslednost:** „опциони" → „необавезан" (4 mesta, uključujući natpis slike
  2.3); „логови" → „записи"; „guardrail механизма" → „класификатора опсега".
- **Logička greška:** „превише важна да би се грешка открила тек после спајања"
  (5.2.3) značilo je suprotno od nameravanog → „превише важна да би се
  изоставила, јер би се грешка иначе открила тек после спајања".

Provera skriptom koja poredi citate, natpise slika i tabela, blokove koda i sve
brojeve: **nijedna tvrdnja, brojka, referenca, slika ni tabela nije menjana**
osim natpisa slike 2.3. `lint.py` je čist (0 grešaka, 0 upozorenja), rad i dalje
ima **68 strana**, poglavlje 4 i dalje 20, a u PDF-u nema nijedne duge crte.
Tekst je duži za oko 180 reči (16 883 → 17 061 po meri `build.py`), jer je
nekoliko sabijenih sintagmi razvijeno u punu rečenicu.

Isti popravci preneti su i u dek (`prezentacija/odbrana.html`): „нема дејства",
„библиотека за ту ревизију", „какав прописује OAuth", „траже упола мање посла
око припреме података".

## Prezentacija za odbranu prerađena (17.09.)

U istoj sesiji, posle humanizacije teksta, prerađen je i dek za odbranu
(`prezentacija/odbrana.html`). Tri primedbe kandidata: previše tehničkih
detalja, premalo MCP-a, previše brojeva na platnu.

**Struktura:** bilo 19 slajdova izlaganja + 7 dodatka, sada **15 + 11**.

- Novi slajd **„Зашто планирање путовања"** — domen se brani strukturom zadatka
  (ne da se unapred razložiti, traži podatke spolja, ima posledicu koju čovek
  odobrava), a ne zanimljivošću teme.
- Novi slajd **„Шта се добија, а шта плаћа"** — obećanje protokola i njegova
  cena na istom slajdu. To je sada zglob cele priče.
- Izbačeni iz izlaganja, **prešli u dodatak**: „Захтеви и граница обима" (Д8),
  „Технологије" (Д9, sada samo izabrano + razlog, bez odbačenog), „Како je
  тестирано" (Д10), „Агент није засебан сервис" (Д11). Ništa nije izgubljeno —
  materija se i dalje brani ako pitanje dođe.
- Merenja više nisu tri zasebna slajda: brojevi se pominju jednom, zaokruženo
  („око три и по пута дуже", „око шест стотина токена по алату"), a tabele,
  merne tačke i postupak stoje u Д1–Д3.

**Tekst:** ceo dek je prošao istu humanizaciju kao rad — 0 dugih crta, bez
aforizama, bez nizanja „не X него Y". Govorne beleške su znatno proširene na
zahtev kandidata (čita ih kad uči i vežba izlaganje): po slajdu 3–5 pasusa
izgovorenog teksta, a poslednji pasus je pripremljen odgovor na pitanje koje se
na tom mestu očekuje.

**Dizajn:** uklonjeni „čipovi", senke i jake boje. Jedan prigušen akcenat
(teal), dijagrami kao tanke linije na papirnoj podlozi, Source Serif 4 za
naslove i Inter za tekst.

**Vreme:** 15,75 min govora, sa tri slajda označena kao skrativa pada na 13,25.

`research/07-prezentacija-scenario.md` je prepisan uz novu strukturu. **Pun
govor više nije u tom dokumentu** — beleške žive u samom deku (taster **S**), a
scenario drži šta ulazi, kojim redom, zašto i koliko traje.

## Stanje rada posle sesije 7

Rad je **kompletan, jezički pročešljan i humanizovan** po primedbama mentora:
sažetak, abstract, skraćenice, poglavlja 1–6 i literatura. **68 strana** ukupno,
27 slika, 13 tabela, svih 55 referenci citirano.

Od 10.09. **ispisani broj strane je jednak fizičkoj strani** — naslovna je strana
1, brojevi se prosto ne štampaju na prednjem delu.

| Deo | Strane |
|---|---|
| Naslovna, komisija, sažetak, abstract, skraćenice, sadržaj | 1–7 |
| 1. Увод | 8–9 |
| 2. Агентски системи ВИ | 10–20 |
| 3. Технологије | 21–26 |
| 4. Itinera | 27–46 |
| 5. Функционалност, тестирање, евалуација | 47–63 |
| 6. Закључак | 64 |
| Литература | 65–68 |

Poglavlje 4 je i dalje najveće (20 strana), kako mentor traži.

## Sledeća sesija

1. **Pročitati humanizovanu verziju** (`build/zavrsni-rad.pdf`) i poslati je
   mentoru — prvo poglavlja 2, 3 i 4.1–4.2, koja je već pregledao, da potvrdi da
   su primedbe sprovedene onako kako je mislio.
2. **Provera sa mentorom:** čitanje precrtanog „и" na strani 22 (v. gore) i da li
   mu odgovara obična crtica „ - " tamo gde je crta ostala (forma pominje razliku
   crte i crtice; zamena „ - " → „ – " je jedan globalni replace ako je zatraži).
3. **Otvoriti `build/zavrsni-rad.docx` u Wordu** i potvrditi da Word prikazuje
   isto što i LibreOffice (prelomi, footer, sadržaj posle F9). I dalje
   neprovereno.
4. **Elicitation** (v. „Otvoreno posle sesije 4") — odlučiti ulazi li u rad. Ako
   ulazi: kratak pasus u 4.3.5 i rečenica u 5.1.4.
5. **Prezentacija je prerađena 17.09.** (v. gore) — ostaje da se otvori
   `prezentacija/odbrana.html` u pregledaču i pročitaju beleške (taster **S**)
   od početka do kraja, sa štopericom, pa da se vreme po slajdu uskladi sa
   tabelom u `research/07-prezentacija-scenario.md`.
6. Proveriti da li PowerPoint verzija (rezerva) treba da se prepravi po novoj
   strukturi ili se od nje odustaje.

Početak poruke:

> Radimo diplomski. Pročitaj `docs/thesis/00-NACIN-RADA.md` i `docs/thesis/STATUS.md`.
> Danas: <tema>.
