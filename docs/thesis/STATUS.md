# STATUS — stanje diplomskog rada

> Ažurira Claude na kraju svake sesije, Aleksandar komituje. Čita se na početku
> svake sesije zajedno sa `00-NACIN-RADA.md`. Poslednja izmena: **2026-09-06**.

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
| `04-itinera.md` | 4. Itinera | 13–14 | skica | 0 | **sledeća sesija: 4.1 + 4.2** |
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
| `figures/src/` | prazno — dijagrami se prave uz poglavlje 4 |
| `figures/screenshots/` | prazno — lista za snimanje se daje uz poglavlje 5 |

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

## Otvorena pitanja

Vidi `00-NACIN-RADA.md` §7 i `research/02-istrazivanje.md` (kraj).

## Sledeća sesija

Poglavlje 4, sekcije 4.1 (zahtevi: funkcionalni, nefunkcionalni; letovi van
opsega; tabela real/simulated) i 4.2 (arhitektura aplikacije i agentskog
sistema; use case, komponente, sekvence, model podataka — kao kod u
`figures/src/`, render u `figures/rendered/`). Početak poruke:

> Radimo diplomski. Pročitaj `docs/thesis/00-NACIN-RADA.md` i `docs/thesis/STATUS.md`.
> Danas: poglavlje 4, sekcije 4.1 i 4.2.
