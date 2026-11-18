#!/usr/bin/env python3
"""Montaža diplomskog rada: docs/thesis/*.md + template → .docx

Upotreba (iz docs/thesis/):
    python tools/build.py                 # ceo rad → build/zavrsni-rad.docx
    python tools/build.py --pdf           # + PDF preko LibreOffice (za pregled)
    python tools/build.py --only 04       # samo poglavlje 4 (za pregled)
    python tools/build.py --out put.docx

Konvencije u .md izvorima (vidi 00-NACIN-RADA.md §3.4):
    NN-ime.md            NN ≥ 01 → poglavlje NN; jedan '#' naslov po fajlu,
                         '##' i '###' su potpoglavlja. Brojevi naslova (4., 4.1.,
                         4.1.1.) dodaje ova skripta — ne pišu se u .md.
    00-sazetak.md        '## Сажетак' … '## Abstract' … (ulazi u prednji deo)
    skracenice.md        tabela | skraćenica | značenje |  (+ opciono '## Ознаке')
    literatura.json      reference; [@kljuc] u tekstu → [n] po redosledu pojave
    ![Слика 4.1. Опис](figures/rendered/x.png)   slika + natpis ispod
    'Табела 4.1. Опис' u pasusu neposredno iznad markdown tabele → natpis iznad
    ```lang … ```        blok koda (Consolas 9 pt, jedan pasus po redu)
    [^id] … [^id]: tekst fusnota
    <!-- … -->           komentar, ne ulazi u rad (budžet strana, beleške)
    Pasus posle bloka koda ili liste nema uvučen prvi red (nastavak misli);
    pasus posle slike ili tabele ima (novi pasus).

Zahteva: python-docx, markdown-it-py, lxml. PDF zahteva LibreOffice (soffice).
"""
from __future__ import annotations

import argparse
import warnings as _warnings
_warnings.filterwarnings("ignore")
import copy
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from lxml import etree
from markdown_it import MarkdownIt

HERE = Path(__file__).resolve().parent
THESIS = HERE.parent
TEMPLATE = THESIS / "template" / "zavrsni-rad-template.docx"
BUILD_DIR = THESIS / "build"
MAX_IMG_WIDTH_CM = 16.0
MAX_IMG_HEIGHT_CM = 20.0

CITE_RE = re.compile(r"\[(@[^\]]+)\]")
FOOTNOTE_DEF_RE = re.compile(r"^\[\^([^\]]+)\]:\s*(.+)$", re.M)
FOOTNOTE_REF_RE = re.compile(r"\[\^([^\]]+)\]")
TABLE_CAPTION_RE = re.compile(r"^Табела\s+\d+\.\d+\.\s")
FIGURE_CAPTION_RE = re.compile(r"^Слика\s+\d+\.\d+\.\s")
CHAPTER_FILE_RE = re.compile(r"^(\d\d)-(.+)\.md$")


# ------------------------------------------------------------------ literatura

class Bibliography:
    """Numeriše reference po redosledu prvog pojavljivanja."""

    def __init__(self, path: Path):
        self.entries: dict[str, dict] = {}
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            for e in data:
                self.entries[e["key"]] = e
        self.order: list[str] = []
        self.missing: set[str] = set()

    def number(self, key: str) -> int:
        if key not in self.entries:
            self.missing.add(key)
        if key not in self.order:
            self.order.append(key)
        return self.order.index(key) + 1

    def render_citation(self, group: str) -> str:
        keys = [k.strip().lstrip("@") for k in group.split(";")]
        nums = sorted(self.number(k) for k in keys)
        return ", ".join(f"[{n}]" for n in nums)

    # -- IEEE prikaz
    @staticmethod
    def _author(a: str) -> str:
        """'Prezime, Ime Srednje' → 'I. S. Prezime'; organizacija ostaje."""
        if "," not in a:
            return a
        last, first = [x.strip() for x in a.split(",", 1)]
        initials = " ".join(f"{p[0]}." for p in re.split(r"[\s-]+", first) if p)
        return f"{initials} {last}"

    def _authors(self, e: dict) -> str:
        auth = [self._author(a) for a in e.get("authors", [])]
        if not auth:
            return ""
        if len(auth) == 1:
            return auth[0]
        if len(auth) == 2:
            return f"{auth[0]} and {auth[1]}"
        return ", ".join(auth[:-1]) + f", and {auth[-1]}"

    def render_entry(self, key: str) -> list[tuple[str, bool]]:
        """Vraća listu (tekst, italic) segmenata."""
        e = self.entries.get(key)
        if e is None:
            return [(f"?? nedostaje referenca '{key}' u literatura.json", False)]
        t = e.get("type", "online")
        segs: list[tuple[str, bool]] = []
        auth = self._authors(e)
        title = e["title"]
        year = e.get("year", "")
        month = e.get("month", "")
        date = f"{month} {year}".strip() if month else str(year)

        def add(s, it=False):
            if s:
                segs.append((s, it))

        if t == "article":
            add(f"{auth}, “{title},” ")
            add(e.get("journal", ""), True)
            tail = []
            if e.get("volume"):
                tail.append(f"vol. {e['volume']}")
            if e.get("number"):
                tail.append(f"no. {e['number']}")
            if e.get("pages"):
                tail.append(f"pp. {e['pages']}")
            tail.append(date)
            add(", " + ", ".join(tail) + ".")
        elif t == "inproceedings":
            add(f"{auth}, “{title},” in ")
            add(e.get("booktitle", ""), True)
            tail = []
            if e.get("address"):
                tail.append(e["address"])
            tail.append(date)
            if e.get("pages"):
                tail.append(f"pp. {e['pages']}")
            add(", " + ", ".join(tail) + ".")
        elif t == "book":
            add(f"{auth}, ")
            add(title, True)
            tail = []
            if e.get("edition"):
                tail.append(f"{e['edition']} ed")
            pub = ": ".join(x for x in (e.get("address"), e.get("publisher")) if x)
            if pub:
                tail.append(pub)
            tail.append(date)
            add(". " + ", ".join(tail) + ".")
        elif t == "preprint":
            add(f"{auth}, “{title},” ")
            add(f"{e.get('archive', 'arXiv')}:{e.get('eprint', '')}", False)
            add(f", {date}.")
        elif t == "thesis":
            add(f"{auth}, “{title},” {e.get('thesis_type', 'Thesis')}, "
                f"{e.get('school', '')}, {date}.")
        else:  # online / standard / documentation / software
            if auth:
                add(f"{auth}, ")
            add(f"“{title},” ")
            if e.get("container"):
                add(e["container"], True)
                add(", ")
            if e.get("version"):
                add(f"{e['version']}, ")
            if date:
                add(f"{date}. ")
        if e.get("doi"):
            add(f" doi: {e['doi']}.")
        if e.get("url"):
            add(f" [Online]. Available: {e['url']}")
            if e.get("accessed"):
                add(f" [Accessed: {e['accessed']}].")
        return segs


# --------------------------------------------------------------- pomoćne XML

def add_run_props(run, bold=False, italic=False, code=False, superscript=False):
    if bold:
        run.bold = True
    if italic:
        run.italic = True
    if code:
        rpr = run._r.get_or_add_rPr()
        rs = OxmlElement("w:rStyle")
        rs.set(qn("w:val"), "InlineCode")
        rpr.insert(0, rs)
    if superscript:
        run.font.superscript = True


def add_field(paragraph, instr: str, placeholder: str = ""):
    r = paragraph.add_run()
    fc = OxmlElement("w:fldChar")
    fc.set(qn("w:fldCharType"), "begin")
    r._r.append(fc)
    r = paragraph.add_run()
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = f" {instr} "
    r._r.append(it)
    r = paragraph.add_run()
    fc = OxmlElement("w:fldChar")
    fc.set(qn("w:fldCharType"), "separate")
    r._r.append(fc)
    paragraph.add_run(placeholder)
    r = paragraph.add_run()
    fc = OxmlElement("w:fldChar")
    fc.set(qn("w:fldCharType"), "end")
    r._r.append(fc)


def set_page_break_before(paragraph, value: bool):
    ppr = paragraph._p.get_or_add_pPr()
    pb = ppr.find(qn("w:pageBreakBefore"))
    if pb is None:
        pb = OxmlElement("w:pageBreakBefore")
        # redosled: posle keepLines, pre widowControl/numPr/spacing
        anchor = None
        for tag in ("w:keepLines", "w:keepNext", "w:pStyle"):
            anchor = ppr.find(qn(tag))
            if anchor is not None:
                break
        if anchor is not None:
            anchor.addnext(pb)
        else:
            ppr.insert(0, pb)
    pb.set(qn("w:val"), "1" if value else "0")


def insert_paragraph_after(paragraph, text="", style=None):
    new_p = OxmlElement("w:p")
    paragraph._p.addnext(new_p)
    from docx.text.paragraph import Paragraph
    para = Paragraph(new_p, paragraph._parent)
    if style:
        para.style = style
    if text:
        para.add_run(text)
    return para


class Footnotes:
    """Dodaje fusnote u footnotes.xml deo template-a."""

    def __init__(self, doc):
        self.doc = doc
        self.part = None
        for rel in doc.part.rels.values():
            if rel.reltype.endswith("/footnotes"):
                self.part = rel.target_part
        self.root = etree.fromstring(self.part.blob) if self.part else None
        self.next_id = 1
        if self.root is not None:
            ids = [int(f.get(qn("w:id"))) for f in self.root.findall(qn("w:footnote"))]
            self.next_id = max([0] + ids) + 1

    def add(self, paragraph, text: str) -> None:
        if self.root is None:
            paragraph.add_run(f" [fusnota: {text}]")
            return
        fid = self.next_id
        self.next_id += 1
        fn = etree.SubElement(self.root, qn("w:footnote"))
        fn.set(qn("w:id"), str(fid))
        p = etree.SubElement(fn, qn("w:p"))
        ppr = etree.SubElement(p, qn("w:pPr"))
        ps = etree.SubElement(ppr, qn("w:pStyle"))
        ps.set(qn("w:val"), "FootnoteText")
        r = etree.SubElement(p, qn("w:r"))
        rpr = etree.SubElement(r, qn("w:rPr"))
        rs = etree.SubElement(rpr, qn("w:rStyle"))
        rs.set(qn("w:val"), "FootnoteReference")
        etree.SubElement(r, qn("w:footnoteRef"))
        r = etree.SubElement(p, qn("w:r"))
        t = etree.SubElement(r, qn("w:t"))
        t.set(qn("xml:space"), "preserve")
        t.text = " " + text
        # referenca u tekstu
        run = paragraph.add_run()
        rpr = run._r.get_or_add_rPr()
        rs = OxmlElement("w:rStyle")
        rs.set(qn("w:val"), "FootnoteReference")
        rpr.append(rs)
        ref = OxmlElement("w:footnoteReference")
        ref.set(qn("w:id"), str(fid))
        run._r.append(ref)

    def save(self):
        if self.root is not None:
            self.part._blob = etree.tostring(self.root, xml_declaration=True,
                                             encoding="UTF-8", standalone=True)


class Numbering:
    """Nova instanca numerisane liste (restart od 1) za svaku listu."""

    def __init__(self, doc):
        self.doc = doc
        self.part = doc.part.numbering_part
        self.root = self.part.element

    def new_num(self, abstract_id: int) -> int:
        nums = self.root.findall(qn("w:num"))
        new_id = max(int(n.get(qn("w:numId"))) for n in nums) + 1
        num = OxmlElement("w:num")
        num.set(qn("w:numId"), str(new_id))
        an = OxmlElement("w:abstractNumId")
        an.set(qn("w:val"), str(abstract_id))
        num.append(an)
        for lvl in range(3):
            ov = OxmlElement("w:lvlOverride")
            ov.set(qn("w:ilvl"), str(lvl))
            so = OxmlElement("w:startOverride")
            so.set(qn("w:val"), "1")
            ov.append(so)
            num.append(ov)
        self.root.append(num)
        return new_id


def set_num(paragraph, num_id: int, level: int):
    ppr = paragraph._p.get_or_add_pPr()
    numpr = OxmlElement("w:numPr")
    il = OxmlElement("w:ilvl")
    il.set(qn("w:val"), str(level))
    ni = OxmlElement("w:numId")
    ni.set(qn("w:val"), str(num_id))
    numpr.append(il)
    numpr.append(ni)
    ps = ppr.find(qn("w:pStyle"))
    if ps is not None:
        ps.addnext(numpr)
    else:
        ppr.insert(0, numpr)


# ------------------------------------------------------------------ renderer

class Renderer:
    def __init__(self, doc, bib: Bibliography, base: Path, warnings: list[str]):
        self.doc = doc
        self.bib = bib
        self.base = base
        self.warnings = warnings
        self.footnotes = Footnotes(doc)
        self.numbering = Numbering(doc)
        self.md = MarkdownIt("commonmark").enable("table")
        self.chapter = 0
        self.counters = [0, 0, 0]
        self.list_stack: list[tuple[str, int]] = []   # (tip, numId)
        self.prev_block = None
        self.pending_table_caption = None
        self.footnote_defs: dict[str, str] = {}
        self.first_heading_done = False
        self.figures: list[str] = []
        self.tables: list[str] = []
        self.text_dump: list[str] = []

    # -- ulaz
    def render_file(self, path: Path, chapter: int | None):
        src = path.read_text(encoding="utf-8")
        src = re.sub(r"<!--.*?-->", "", src, flags=re.S)
        # Citat prelomljen preko dva reda mora u jedan red PRE parsiranja:
        # markdown-it pravi softbreak na prelomu i deli tekst u dva tokena, pa
        # `[@a;\n@b]` ne pogodi CITE_RE i ostane doslovno u dokumentu.
        src = re.sub(r"\[@[^\]]*\]",
                     lambda m: re.sub(r"\s+", " ", m.group(0)), src)
        self.footnote_defs = dict(FOOTNOTE_DEF_RE.findall(src))
        src = FOOTNOTE_DEF_RE.sub("", src)
        self.chapter = chapter or 0
        self.counters = [self.chapter, 0, 0]
        tokens = self.md.parse(src)
        self.render_tokens(tokens)

    def render_tokens(self, tokens):
        i = 0
        while i < len(tokens):
            t = tokens[i]
            typ = t.type
            if typ == "heading_open":
                inline = tokens[i + 1]
                self.heading(int(t.tag[1]), inline)
                i += 3
                self.prev_block = "heading"
            elif typ == "paragraph_open":
                inline = tokens[i + 1]
                self.paragraph(inline, tight=t.hidden)
                i += 3
            elif typ == "fence" or typ == "code_block":
                self.code_block(t.content)
                i += 1
                self.prev_block = "code"
            elif typ in ("bullet_list_open", "ordered_list_open"):
                kind = "bullet" if typ == "bullet_list_open" else "ordered"
                num_id = self.numbering.new_num(1) if kind == "ordered" else 1
                self.list_stack.append((kind, num_id))
                i += 1
            elif typ in ("bullet_list_close", "ordered_list_close"):
                self.list_stack.pop()
                i += 1
                if not self.list_stack:
                    self.prev_block = "list"
            elif typ in ("list_item_open", "list_item_close"):
                i += 1
            elif typ == "table_open":
                j = i
                while tokens[j].type != "table_close":
                    j += 1
                self.table(tokens[i:j + 1])
                i = j + 1
                self.prev_block = "table"
            elif typ == "blockquote_open":
                j = i
                depth = 0
                while True:
                    if tokens[j].type == "blockquote_open":
                        depth += 1
                    elif tokens[j].type == "blockquote_close":
                        depth -= 1
                        if depth == 0:
                            break
                    j += 1
                self.blockquote(tokens[i + 1:j])
                i = j + 1
                self.prev_block = "quote"
            elif typ == "hr":
                i += 1
            elif typ == "html_block":
                i += 1
            else:
                self.warnings.append(f"nepodržan blok: {typ}")
                i += 1

    # -- naslovi
    def heading(self, level: int, inline):
        text = self.inline_text(inline)
        if level == 1:
            self.counters = [self.chapter, 0, 0]
            label = f"{self.chapter}. " if self.chapter else ""
        elif level == 2:
            self.counters[1] += 1
            self.counters[2] = 0
            label = f"{self.chapter}.{self.counters[1]}. " if self.chapter else ""
        elif level == 3:
            self.counters[2] += 1
            label = (f"{self.chapter}.{self.counters[1]}.{self.counters[2]}. "
                     if self.chapter else "")
        else:
            self.warnings.append(f"naslov nivoa {level} nije predviđen: {text}")
            label = ""
            level = 3
        p = self.doc.add_paragraph(style=f"Heading {level}")
        p.add_run(label + text)
        if level == 1 and not self.first_heading_done:
            set_page_break_before(p, False)   # već je na početku sekcije
        self.first_heading_done = True
        self.text_dump.append(f"{'#' * level} {label}{text}")

    # -- pasusi
    def paragraph(self, inline, tight=False):
        children = inline.children or []
        # slika kao jedini sadržaj pasusa → figura
        if len(children) == 1 and children[0].type == "image":
            self.figure(children[0])
            self.prev_block = "figure"
            return
        text = self.inline_text(inline)
        if TABLE_CAPTION_RE.match(text):
            self.pending_table_caption = inline
            return
        if self.list_stack:
            kind, num_id = self.list_stack[-1]
            level = len(self.list_stack) - 1
            style = "List Bullet" if kind == "bullet" else "List Number"
            p = self.doc.add_paragraph(style=style)
            set_num(p, num_id, level)
        else:
            style = ("Body Text No Indent"
                     if self.prev_block in ("code", "list") else "Body Text")
            p = self.doc.add_paragraph(style=style)
            self.prev_block = "paragraph"
        self.inline(p, children)
        self.text_dump.append(text)

    def blockquote(self, tokens):
        # citat: pasus uvučen sa obe strane, kurziv
        i = 0
        while i < len(tokens):
            if tokens[i].type == "paragraph_open":
                p = self.doc.add_paragraph(style="Body Text No Indent")
                p.paragraph_format.left_indent = Cm(1)
                p.paragraph_format.right_indent = Cm(1)
                p.paragraph_format.space_before = Pt(6)
                p.paragraph_format.space_after = Pt(6)
                self.inline(p, tokens[i + 1].children or [], italic_all=True)
                i += 3
            else:
                i += 1

    # -- inline
    def inline_text(self, inline) -> str:
        out = []
        for c in inline.children or []:
            if c.type in ("text", "code_inline"):
                out.append(c.content)
            elif c.type == "softbreak":
                out.append(" ")
            elif c.type == "image":
                out.append(c.content)
        return "".join(out)

    def inline(self, p, children, italic_all=False):
        bold = italic = False
        link_href = None
        for c in children:
            if c.type == "text":
                self.text_with_cites(p, c.content, bold, italic or italic_all)
            elif c.type == "softbreak":
                p.add_run(" ")
            elif c.type == "hardbreak":
                p.add_run().add_break()
            elif c.type == "strong_open":
                bold = True
            elif c.type == "strong_close":
                bold = False
            elif c.type == "em_open":
                italic = True
            elif c.type == "em_close":
                italic = False
            elif c.type == "code_inline":
                r = p.add_run(c.content)
                add_run_props(r, code=True)
            elif c.type == "link_open":
                link_href = c.attrGet("href")
            elif c.type == "link_close":
                if link_href and link_href not in self.text_dump[-1:]:
                    pass
                link_href = None
            elif c.type == "image":
                self.warnings.append("slika unutar pasusa sa tekstom — "
                                     "stavi je u poseban pasus")
            elif c.type == "html_inline":
                pass
            else:
                self.warnings.append(f"nepodržan inline: {c.type}")

    def text_with_cites(self, p, text: str, bold: bool, italic: bool):
        # fusnote
        pos = 0
        for m in FOOTNOTE_REF_RE.finditer(text):
            self.cites(p, text[pos:m.start()], bold, italic)
            note = self.footnote_defs.get(m.group(1))
            if note is None:
                self.warnings.append(f"fusnota bez definicije: {m.group(1)}")
                note = "??"
            self.footnotes.add(p, note)
            pos = m.end()
        self.cites(p, text[pos:], bold, italic)

    def cites(self, p, text: str, bold: bool, italic: bool):
        pos = 0
        for m in CITE_RE.finditer(text):
            if m.start() > pos:
                r = p.add_run(text[pos:m.start()])
                add_run_props(r, bold, italic)
            r = p.add_run(self.bib.render_citation(m.group(1)))
            add_run_props(r, bold, italic)
            pos = m.end()
        if pos < len(text):
            r = p.add_run(text[pos:])
            add_run_props(r, bold, italic)

    # -- slike
    def figure(self, token):
        src = token.attrGet("src")
        caption = token.content
        path = (self.base / src).resolve()
        if not FIGURE_CAPTION_RE.match(caption):
            self.warnings.append(f"natpis slike ne počinje sa 'Слика N.M. ': {caption}")
        self.figures.append(caption)
        p = self.doc.add_paragraph(style="Figure")
        if path.exists():
            from PIL import Image
            with Image.open(path) as im:
                w_px, h_px = im.size
                dpi = im.info.get("dpi", (96, 96))[0] or 96
            width_cm = min(MAX_IMG_WIDTH_CM, w_px / dpi * 2.54)
            height_cm = width_cm * h_px / w_px
            if height_cm > MAX_IMG_HEIGHT_CM:
                width_cm = width_cm * MAX_IMG_HEIGHT_CM / height_cm
            p.add_run().add_picture(str(path), width=Cm(width_cm))
        else:
            self.warnings.append(f"slika ne postoji: {src}")
            r = p.add_run(f"[слика недостаје: {src}]")
            r.italic = True
        c = self.doc.add_paragraph(style="Caption")
        c.add_run(caption)
        self.text_dump.append(caption)

    # -- kod
    def code_block(self, content: str):
        lines = content.rstrip("\n").split("\n")
        for idx, line in enumerate(lines):
            style = "Code"
            if idx == 0:
                style = "Code First"
            if idx == len(lines) - 1:
                style = "Code Last"
            p = self.doc.add_paragraph(style=style)
            if len(lines) == 1:
                p.paragraph_format.space_before = Pt(6)
                p.paragraph_format.space_after = Pt(12)
            p.add_run(line.replace("\t", "    "))

    # -- tabele
    def table(self, tokens):
        rows: list[list] = []
        aligns: list[str] = []
        cur = None
        for t in tokens:
            if t.type == "tr_open":
                cur = []
            elif t.type in ("th_open", "td_open"):
                style = t.attrGet("style") or ""
                if t.type == "th_open":
                    aligns.append("center" if "center" in style else
                                  "right" if "right" in style else "left")
            elif t.type == "inline":
                cur.append(t)
            elif t.type == "tr_close":
                rows.append(cur)
        if not rows:
            return
        caption_inline = self.pending_table_caption
        self.pending_table_caption = None
        if caption_inline is not None:
            cp = self.doc.add_paragraph(style="Table Caption")
            self.inline(cp, caption_inline.children or [])
            self.tables.append(self.inline_text(caption_inline))
        else:
            self.warnings.append("tabela bez natpisa 'Табела N.M. …' iznad")
        ncols = max(len(r) for r in rows)
        table = self.doc.add_table(rows=len(rows), cols=ncols)
        table.style = "Table Grid"
        table.alignment = 1  # center
        tblpr = table._tbl.tblPr
        tw = tblpr.find(qn("w:tblW"))
        if tw is None:
            tw = OxmlElement("w:tblW")
            tblpr.append(tw)
        tw.set(qn("w:type"), "pct")
        tw.set(qn("w:w"), "5000")
        for ri, row in enumerate(rows):
            for ci in range(ncols):
                cell = table.cell(ri, ci)
                p = cell.paragraphs[0]
                p.style = "Table Header" if ri == 0 else "Table Text"
                if ci < len(aligns) and aligns[ci] != "left":
                    p.alignment = (WD_ALIGN_PARAGRAPH.CENTER if aligns[ci] == "center"
                                   else WD_ALIGN_PARAGRAPH.RIGHT)
                if ci < len(row):
                    self.inline(p, row[ci].children or [])
        # ponovi zaglavlje na novoj strani
        trpr = table.rows[0]._tr.get_or_add_trPr()
        th = OxmlElement("w:tblHeader")
        trpr.append(th)
        # razmak posle tabele
        self.doc.add_paragraph(style="Body Text No Indent").paragraph_format.space_after = Pt(6)


# ------------------------------------------------------------ prednji deo

def find_paragraph(doc, predicate):
    """Traži i unutar <w:sdt> (Word tu drži sadržaj), ne samo na nivou body."""
    from docx.text.paragraph import Paragraph
    for el in doc.element.body.iter(qn("w:p")):
        p = Paragraph(el, doc._body)
        if predicate(p.text.strip()):
            return p
    return None


def fill_front_matter(doc, renderer: Renderer, sazetak: Path, skracenice: Path):
    """Sažetak/abstract i skraćenice ulaze na mesta iz template-a."""
    if sazetak.exists():
        src = re.sub(r"<!--.*?-->", "", sazetak.read_text(encoding="utf-8"), flags=re.S)
        parts = re.split(r"^##\s+(.+)$", src, flags=re.M)
        sections = {parts[i].strip().lower(): parts[i + 1] for i in range(1, len(parts), 2)}
        for head, anchor_text in (("сажетак", "САЖЕТАК"), ("abstract", "ABSTRACT")):
            body = sections.get(head)
            anchor = find_paragraph(doc, lambda t, a=anchor_text: t == a)
            if body is None or anchor is None:
                continue
            tokens = renderer.md.parse(body)
            after = anchor
            i = 0
            while i < len(tokens):
                if tokens[i].type == "paragraph_open":
                    inline = tokens[i + 1]
                    text = renderer.inline_text(inline)
                    is_keywords = text.lower().startswith(("кључне речи", "keywords", "key words"))
                    after = insert_paragraph_after(after, style="Body Text No Indent" if is_keywords else "Body Text")
                    if is_keywords:
                        after.paragraph_format.space_before = Pt(12)
                    renderer.inline(after, inline.children or [])
                    i += 3
                else:
                    i += 1
    if skracenice.exists():
        src = re.sub(r"<!--.*?-->", "", skracenice.read_text(encoding="utf-8"), flags=re.S)
        parts = re.split(r"^##\s+(.+)$", src, flags=re.M)
        sections = {parts[i].strip().lower(): parts[i + 1] for i in range(1, len(parts), 2)}
        for head, anchor_text in (("скраћенице", "СКРАЋЕНИЦЕ"), ("ознаке", "ОЗНАКЕ")):
            body = sections.get(head, "")
            anchor = find_paragraph(doc, lambda t, a=anchor_text: t == a)
            if anchor is None:
                continue
            rows = [ln for ln in body.strip().splitlines() if ln.startswith("|")]
            rows = [[c.strip() for c in ln.strip("|").split("|")] for ln in rows]
            rows = [r for r in rows if not all(set(c) <= set("-: ") for c in r)]
            if len(rows) <= 1:
                # nema stavki: ukloni naslov sekcije (npr. ОЗНАКЕ)
                anchor._p.getparent().remove(anchor._p)
                continue
            rows = rows[1:]  # zaglavlje markdown tabele se ne prikazuje
            table = doc.add_table(rows=len(rows), cols=2)
            for ri, row in enumerate(rows):
                for ci in range(2):
                    cell = table.cell(ri, ci)
                    p = cell.paragraphs[0]
                    p.style = "Table Text"
                    p.paragraph_format.space_before = Pt(2)
                    p.paragraph_format.space_after = Pt(2)
                    if ci == 0:
                        p.add_run(row[ci] if ci < len(row) else "").bold = True
                    else:
                        renderer.inline(p, renderer.md.parseInline(row[ci] if ci < len(row) else "")[0].children or [])
            table.columns[0].width = Cm(3)
            table.columns[1].width = Cm(13)
            for row in table.rows:
                row.cells[0].width = Cm(3)
                row.cells[1].width = Cm(13)
            anchor._p.addnext(table._tbl)
            anchor.paragraph_format.space_after = Pt(6)


# ------------------------------------------------------------- glavni tok

def chapter_files(only: list[str] | None) -> list[tuple[int, Path]]:
    files = []
    for p in sorted(THESIS.glob("*.md")):
        m = CHAPTER_FILE_RE.match(p.name)
        if not m:
            continue
        num = int(m.group(1))
        if num == 0:
            continue
        if only and m.group(1) not in only:
            continue
        files.append((num, p))
    return files


def add_main_section(doc):
    """Section break: glavni tekst, brojevi strana dole centrirano."""
    section = doc.add_section(WD_SECTION.NEW_PAGE)
    section.different_first_page_header_footer = False
    footer = section.footer
    footer.is_linked_to_previous = False
    for p in footer.paragraphs:
        p.text = ""
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.style = "Footer"
    add_field(p, "PAGE", "1")
    header = section.header
    header.is_linked_to_previous = False
    for hp in header.paragraphs:
        hp.text = ""
    return section


def fill_toc(doc, entries: list[tuple[int, str, int]]):
    """Statički sadržaj (nivo, tekst, strana) unutar TOC polja, da bude tačan
    i pre nego što Word ažurira polje. Word ga na F9 regeneriše sam."""
    placeholder = find_paragraph(doc, lambda t: t.startswith("Садржај се ажурира"))
    if placeholder is None or not entries:
        return
    p_el = placeholder._p
    parent = p_el.getparent()
    idx = list(parent).index(p_el)
    parent.remove(p_el)
    from docx.text.paragraph import Paragraph
    new_ps = []
    for i, (level, text, page) in enumerate(entries):
        el = OxmlElement("w:p")
        parent.insert(idx + i, el)
        para = Paragraph(el, placeholder._parent)
        para.style = f"toc {level}"
        ppr = el.get_or_add_pPr()
        tabs = OxmlElement("w:tabs")
        tab = OxmlElement("w:tab")
        tab.set(qn("w:val"), "right")
        tab.set(qn("w:leader"), "dot")
        tab.set(qn("w:pos"), "9062")
        tabs.append(tab)
        ps = ppr.find(qn("w:pStyle"))
        ps.addnext(tabs)
        if i == 0:
            r = para.add_run()
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), "begin")
            fc.set(qn("w:dirty"), "true")
            r._r.append(fc)
            r = para.add_run()
            it = OxmlElement("w:instrText")
            it.set(qn("xml:space"), "preserve")
            it.text = ' TOC \\o "1-3" \\h \\z \\u '
            r._r.append(it)
            r = para.add_run()
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), "separate")
            r._r.append(fc)
        para.add_run(f"{text}\t{page}")
        if i == len(entries) - 1:
            r = para.add_run()
            fc = OxmlElement("w:fldChar")
            fc.set(qn("w:fldCharType"), "end")
            r._r.append(fc)
        new_ps.append(para)


def toc_from_pdf(pdf_path: Path) -> list[tuple[int, str, int]]:
    """Naslovi i strane iz PDF obeleživača (LibreOffice ih izvozi iz naslova).
    Prikazani broj strane = fizička strana (naslovna je strana 1, ali se broj
    na prednjem delu ne štampa)."""
    try:
        from pypdf import PdfReader
    except ImportError:
        return []
    reader = PdfReader(str(pdf_path))
    entries: list[tuple[int, str, int]] = []

    def walk(items, depth):
        for it in items:
            if isinstance(it, list):
                walk(it, depth + 1)
            else:
                page = reader.get_destination_page_number(it) + 1  # fizička
                entries.append((min(depth + 1, 3), it.title, page))

    walk(reader.outline, 0)
    return entries


def to_pdf(out: Path) -> Path | None:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        print("PDF: LibreOffice (soffice) nije nađen")
        return None
    subprocess.run([soffice, "--headless", "--convert-to", "pdf",
                    "--outdir", str(out.parent), str(out)],
                   check=False, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, timeout=180)
    pdf_path = out.with_suffix(".pdf")
    return pdf_path if pdf_path.exists() else None


def build(out: Path, only: list[str] | None, pdf: bool,
          toc_entries: list | None = None, toc_pass: int = 0) -> int:
    warnings: list[str] = []
    doc = Document(str(TEMPLATE))
    bib = Bibliography(THESIS / "literatura.json")
    renderer = Renderer(doc, bib, THESIS, warnings)

    fill_front_matter(doc, renderer, THESIS / "00-sazetak.md", THESIS / "skracenice.md")
    if toc_entries:
        fill_toc(doc, toc_entries)

    add_main_section(doc)
    for num, path in chapter_files(only):
        renderer.render_file(path, num)

    # -- literatura
    if bib.order:
        p = doc.add_paragraph(style="Heading 1")
        p.add_run("ЛИТЕРАТУРА")
        for i, key in enumerate(bib.order, start=1):
            p = doc.add_paragraph(style="Bibliography")
            p.add_run(f"[{i}]\t")
            for text, italic in bib.render_entry(key):
                r = p.add_run(text)
                r.italic = italic
    for key in sorted(bib.missing):
        warnings.append(f"referenca nije u literatura.json: {key}")

    renderer.footnotes.save()
    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    (out.with_suffix(".txt")).write_text("\n".join(renderer.text_dump), encoding="utf-8")

    words = sum(len(t.split()) for t in renderer.text_dump)
    print(f"docx: {out}")
    print(f"reči u glavnom tekstu: {words}  (~{words / 470:.1f} strana pri ~470 reči/strani)")
    print(f"slike: {len(renderer.figures)}, tabele: {len(renderer.tables)}, "
          f"reference: {len(bib.order)}")
    for wmsg in warnings:
        print(f"UPOZORENJE: {wmsg}")

    if pdf:
        # PDF radi brojeva strana → statički sadržaj → novi prolaz, dok se
        # brojevi ne ustale (sadržaj sam pomera glavni tekst za stranu-dve)
        pdf_path = to_pdf(out)
        entries = toc_from_pdf(pdf_path) if pdf_path else []
        if entries and entries != toc_entries and (toc_pass or 0) < 4:
            print(f"sadržaj: {len(entries)} stavki iz PDF obeleživača, prolaz {(toc_pass or 0) + 1}…")
            return build(out, only, pdf, toc_entries=entries, toc_pass=(toc_pass or 0) + 1)
        if pdf_path:
            try:
                from pypdf import PdfReader
                n = len(PdfReader(str(pdf_path)).pages)
                print(f"pdf: {pdf_path}  ({n} strana ukupno, sa prednjim delom)")
            except Exception:
                print(f"pdf: {pdf_path}")
    return 1 if warnings else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=BUILD_DIR / "zavrsni-rad.docx")
    ap.add_argument("--only", nargs="*", help="samo navedena poglavlja, npr. 04 05")
    ap.add_argument("--pdf", action="store_true", help="i PDF preko LibreOffice")
    args = ap.parse_args()
    sys.exit(build(args.out, args.only, args.pdf))


if __name__ == "__main__":
    main()
