#!/usr/bin/env python3
"""Lint .md izvora rada pre montaže (docs/thesis/).

Proverava:
  1. mešano pismo unutar reči (latinično slovo u ćiriličnoj reči i obrnuto) —
     najčešći tipo pri kucanju ćirilice; imena tehnologija u latinici su u redu
     dok su cela reč latinična;
  2. da svaka slika ima natpis „Слика N.M. …" sa N = broj poglavlja i da je
     referencirana u tekstu („слици N.M" / „слика N.M");
  3. da svaka tabela ima natpis „Табела N.M. …" iznad i referencu u tekstu;
  4. da svaki [@ključ] postoji u literatura.json i da svaka referenca iz
     literatura.json ima bar jedno citiranje (upozorenje);
  5. da naslovi ne preskaču nivo (# → ### bez ##) i da fajl ima tačno jedan '#';
  6. da termini iz terminologija.md sa engleskim originalom imaju original u
     zagradi pri prvom pominjanju u celom radu (upozorenje);
  7. da blokovi koda nemaju više od 15 redova (mentor, pravilo 6);
  8. interpunkcija: duga crta („—") i crta između razmaka („ – ") — u radu se
     koristi obična crtica („ - "), odluka od 17.09.2026; pravi navodnici „…"
     umesto "…", dupli razmak.

Upotreba:  python tools/lint.py [fajl.md …]     (bez argumenata: sva poglavlja)
Izlaz 0 = bez grešaka (upozorenja ne obaraju).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
THESIS = HERE.parent

CYR = "[Ѐ-ӿ]"
LAT = "[A-Za-zÀ-ɏ]"
MIXED_RE = re.compile(rf"\b(?:\w*{CYR}\w*{LAT}\w*|\w*{LAT}\w*{CYR}\w*)\b")
CITE_RE = re.compile(r"\[(@[^\]]+)\]")
IMG_RE = re.compile(r"^!\[([^\]]*)\]\(([^)]+)\)\s*$", re.M)
FIG_CAP_RE = re.compile(r"^Слика (\d+)\.(\d+)\.\s")
TAB_CAP_RE = re.compile(r"^Табела (\d+)\.(\d+)\.\s", re.M)
FENCE_RE = re.compile(r"^```[^\n]*\n(.*?)^```", re.M | re.S)
INLINE_CODE_RE = re.compile(r"`[^`\n]*`")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$", re.M)
CHAPTER_FILE_RE = re.compile(r"^(\d\d)-(.+)\.md$")


def strip_code(src: str) -> str:
    src = FENCE_RE.sub("", src)
    src = INLINE_CODE_RE.sub("код", src)
    src = re.sub(r"<!--.*?-->", "", src, flags=re.S)
    return src


def main(argv: list[str]) -> int:
    all_chapters = sorted(
        p for p in THESIS.glob("*.md") if CHAPTER_FILE_RE.match(p.name)
        and not p.name.startswith("00-"))
    files = [Path(a) for a in argv] or all_chapters
    errors: list[str] = []
    warns: list[str] = []

    bib_path = THESIS / "literatura.json"
    bib_keys = set()
    if bib_path.exists():
        bib_keys = {e["key"] for e in json.loads(bib_path.read_text(encoding="utf-8"))}
    cited: set[str] = set()

    terms: list[tuple[str, str]] = []
    term_path = THESIS / "terminologija.md"
    if term_path.exists():
        for line in term_path.read_text(encoding="utf-8").splitlines():
            if line.startswith("|") and not line.startswith("|--") and not line.startswith("| ---"):
                cells = [c.strip() for c in line.strip("|").split("|")]
                # „опште" u napomeni = obična reč, ne traži engleski original
                note = cells[-1] if len(cells) >= 4 else ""
                if (len(cells) >= 2 and cells[0] and cells[1]
                        and cells[0] != "Енглески" and "опште" not in note):
                    terms.append((cells[0], cells[1]))

    all_text = ""
    for path in files:
        raw = path.read_text(encoding="utf-8")
        m = CHAPTER_FILE_RE.match(path.name)
        chapter = int(m.group(1)) if m else None
        text = strip_code(raw)
        loc = path.name

        # 5. naslovi
        levels = [len(h.group(1)) for h in HEADING_RE.finditer(raw)]
        if chapter and levels.count(1) != 1:
            errors.append(f"{loc}: očekivan tačno jedan '#' naslov, nađeno {levels.count(1)}")
        prev = 0
        for lv in levels:
            if lv > prev + 1 and prev:
                errors.append(f"{loc}: naslov nivoa {lv} posle nivoa {prev} (preskočen nivo)")
            prev = lv

        # 1. mešano pismo
        for ln, line in enumerate(text.splitlines(), start=1):
            for mm in MIXED_RE.finditer(line):
                word = mm.group(0)
                if re.fullmatch(r"[A-Za-z]+-[Ѐ-ӿ]+", word):
                    continue  # „MCP-а", „Protocol-у" — dozvoljena padežna nastavka
                errors.append(f"{loc}:{ln}: mešano pismo u reči „{word}“")

        # 2. slike
        for im in IMG_RE.finditer(raw):
            cap, src = im.group(1), im.group(2)
            fm = FIG_CAP_RE.match(cap)
            if not fm:
                errors.append(f"{loc}: natpis slike nije „Слика N.M. …“: {cap}")
                continue
            if chapter and int(fm.group(1)) != chapter:
                errors.append(f"{loc}: slika {fm.group(1)}.{fm.group(2)} nije u poglavlju {chapter}")
            ref = re.compile(rf"слиц[иа]\s+{fm.group(1)}\.{fm.group(2)}(?!\d)")
            if not ref.search(text):
                errors.append(f"{loc}: slika {fm.group(1)}.{fm.group(2)} nije referencirana u tekstu")
            if not (THESIS / src).exists():
                warns.append(f"{loc}: fajl slike ne postoji: {src}")

        # 3. tabele
        lines = raw.splitlines()
        for i, line in enumerate(lines):
            if line.startswith("|") and (i == 0 or not lines[i - 1].startswith("|")):
                # početak tabele: natpis mora biti u pasusu neposredno iznad
                j = i - 1
                while j >= 0 and not lines[j].strip():
                    j -= 1
                if j < 0 or not TAB_CAP_RE.match(lines[j]):
                    errors.append(f"{loc}:{i + 1}: tabela bez natpisa „Табела N.M. …“ iznad")
        for tm in TAB_CAP_RE.finditer(text):
            if chapter and int(tm.group(1)) != chapter:
                errors.append(f"{loc}: tabela {tm.group(1)}.{tm.group(2)} nije u poglavlju {chapter}")
            ref = re.compile(rf"табел[иа]\s+{tm.group(1)}\.{tm.group(2)}(?!\d)")
            if not ref.search(text):
                errors.append(f"{loc}: tabela {tm.group(1)}.{tm.group(2)} nije referencirana u tekstu")

        # 4. citati
        for cm in CITE_RE.finditer(text):
            for k in cm.group(1).split(";"):
                k = k.strip().lstrip("@")
                cited.add(k)
                if bib_keys and k not in bib_keys:
                    errors.append(f"{loc}: referenca „{k}“ nije u literatura.json")

        # 7. dužina blokova koda
        for fm in FENCE_RE.finditer(raw):
            n = len(fm.group(1).rstrip("\n").splitlines())
            if n > 15:
                warns.append(f"{loc}: blok koda ima {n} redova (> 15)")

        # 8. interpunkcija
        for ln, line in enumerate(text.splitlines(), start=1):
            if "—" in line:
                warns.append(f"{loc}:{ln}: duga crta „—“ — u radu se koristi crtica „ - “")
            if " – " in line:
                warns.append(f"{loc}:{ln}: crta „ – “ — u radu se koristi crtica „ - “")
            if '"' in line:
                warns.append(f"{loc}:{ln}: pravi navodnici „…“ umesto \"…\"")
            if "  " in line.strip():
                warns.append(f"{loc}:{ln}: dupli razmak")

    # 4b. necitirane reference
    uncited = sorted(bib_keys - cited)
    if uncited:
        warns.append(f"literatura.json: {len(uncited)} od {len(bib_keys)} referenci još nije "
                     f"citirano (neće ući u spisak): {', '.join(uncited)}")

    # 6. termini: prvo pominjanje sa originalom — uvek preko celog rada, jer
    #    termin uveden u poglavlju 2 ne sme da se prijavljuje pri lintu poglavlja 4
    for path in all_chapters:
        all_text += "\n" + HEADING_RE.sub(
            "", strip_code(path.read_text(encoding="utf-8")))
    # 6. termini: prvo pominjanje sa originalom
    for eng, srp in terms:
        srp_base = srp.split("(")[0].strip()
        if not srp_base or len(srp_base) < 4:
            continue
        pos = all_text.lower().find(srp_base.lower())
        if pos == -1:
            continue
        window = all_text[pos:pos + len(srp_base) + 120]
        if eng.split("(")[0].strip().lower() not in window.lower():
            warns.append(f"termin „{srp_base}“: pri prvom pominjanju nema engleski original „{eng}“ u zagradi")

    for e in errors:
        print(f"GREŠKA  {e}")
    for wmsg in warns:
        print(f"upozor. {wmsg}")
    print(f"\n{len(errors)} grešaka, {len(warns)} upozorenja, {len(files)} fajlova")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
