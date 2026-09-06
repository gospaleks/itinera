#!/usr/bin/env python3
"""Jednokratna priprema Word template-a za montažu diplomskog rada.

Ulaz:  Aleksandrov početni .docx (naslovna, unutrašnja naslovna, sažetak,
       abstract, skraćenice, sadržaj) sa Word default stilovima.
Izlaz: template/zavrsni-rad-template.docx sa stilovima po fakultetskoj formi
       (A4, margine 2,5 cm, prored 1, uvučen prvi red, Calibri, naslovi masni
       16/14/12 pt), definicijama stilova koje build.py koristi (Body Text,
       Caption, Code, List Bullet/Number, Table Grid, Figure, Bibliography…),
       numbering.xml za liste, TOC poljem i podelom na sekcije za numeraciju
       strana (naslovna = 0, unutrašnje strane se broje, brojevi se prikazuju
       od glavnog teksta).

Upotreba:
    python prepare_template.py <ulaz.docx> <izlaz.docx>

Skripta se čuva radi reproduktivnosti; template se menja ručno samo za sadržaj
(naslovna, komisija, datumi), ne za stilove.
"""
from __future__ import annotations

import copy
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

from lxml import etree

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"w": W, "r": R}


def w(tag: str) -> str:
    return f"{{{W}}}{tag}"


def el(tag: str, **attrs) -> etree._Element:
    e = etree.Element(w(tag))
    for k, v in attrs.items():
        e.set(w(k), str(v))
    return e


def sub(parent: etree._Element, tag: str, **attrs) -> etree._Element:
    e = el(tag, **attrs)
    parent.append(e)
    return e


# ---------------------------------------------------------------- styles.xml

# Redosled dece u <w:style> po šemi: name, aliases, basedOn, next, link,
# autoRedefine, hidden, uiPriority, semiHidden, unhideWhenUsed, qFormat,
# locked, personal*, rsid, pPr, rPr, tblPr, trPr, tcPr, tblStylePr.
PPR_ORDER = [
    "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr",
    "widowControl", "numPr", "suppressLineNumbers", "pBdr", "shd", "tabs",
    "suppressAutoHyphens", "kinsoku", "wordWrap", "overflowPunct",
    "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
    "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents",
    "suppressOverlap", "jc", "textDirection", "textAlignment",
    "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr", "sectPr",
    "pPrChange",
]
RPR_ORDER = [
    "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike",
    "dstrike", "outline", "shadow", "emboss", "imprint", "noProof",
    "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern",
    "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd",
    "fitText", "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout",
    "specVanish", "oMath",
]


def order_children(parent: etree._Element, order: list[str]) -> None:
    def key(child):
        local = etree.QName(child).localname
        return order.index(local) if local in order else len(order)

    children = sorted(list(parent), key=key)
    for c in list(parent):
        parent.remove(c)
    for c in children:
        parent.append(c)


def get_or_make(parent: etree._Element, tag: str) -> etree._Element:
    found = parent.find(f"w:{tag}", NS)
    if found is None:
        found = sub(parent, tag)
    return found


def set_ppr(style: etree._Element, **props) -> etree._Element:
    """props: keepNext=True, spacing={'before':..}, ind={...}, jc='both', …"""
    ppr = get_or_make(style, "pPr")
    for k, v in props.items():
        old = ppr.find(f"w:{k}", NS)
        if old is not None:
            ppr.remove(old)
        if v is None or v is False:
            continue
        if v is True:
            sub(ppr, k)
        elif isinstance(v, dict):
            sub(ppr, k, **v)
        else:
            sub(ppr, k, val=v)
    order_children(ppr, PPR_ORDER)
    # pPr mora biti pre rPr u <w:style>
    rpr = style.find("w:rPr", NS)
    if rpr is not None:
        style.remove(rpr)
        style.append(rpr)
    return ppr


def set_rpr(style: etree._Element, **props) -> etree._Element:
    rpr = get_or_make(style, "rPr")
    for k, v in props.items():
        old = rpr.find(f"w:{k}", NS)
        if old is not None:
            rpr.remove(old)
        if v is None or v is False:
            continue
        if v is True:
            sub(rpr, k)
        elif isinstance(v, dict):
            sub(rpr, k, **v)
        else:
            sub(rpr, k, val=v)
    order_children(rpr, RPR_ORDER)
    return rpr


def find_style(styles: etree._Element, style_id: str) -> etree._Element | None:
    for s in styles.findall("w:style", NS):
        if s.get(w("styleId")) == style_id:
            return s
    return None


def new_style(styles, style_id, name, kind="paragraph", based_on="Normal",
              next_style=None, link=None, ui_priority=None, qformat=True,
              custom=True):
    old = find_style(styles, style_id)
    if old is not None:
        styles.remove(old)
    s = el("style", type=kind, styleId=style_id)
    if custom:
        s.set(w("customStyle"), "1")
    sub(s, "name", val=name)
    if based_on and kind in ("paragraph", "character"):
        sub(s, "basedOn", val=based_on)
    if next_style:
        sub(s, "next", val=next_style)
    if link:
        sub(s, "link", val=link)
    if ui_priority is not None:
        sub(s, "uiPriority", val=ui_priority)
    if qformat:
        sub(s, "qFormat")
    styles.append(s)
    return s


CALIBRI = {"ascii": "Calibri", "hAnsi": "Calibri", "cs": "Calibri",
           "eastAsia": "Calibri"}
CONSOLAS = {"ascii": "Consolas", "hAnsi": "Consolas", "cs": "Consolas",
            "eastAsia": "Consolas"}


def patch_styles(xml: bytes) -> bytes:
    root = etree.fromstring(xml)

    # -- docDefaults: prored 1, bez razmaka posle pasusa
    ppr_default = root.find("w:docDefaults/w:pPrDefault/w:pPr", NS)
    sp = ppr_default.find("w:spacing", NS)
    sp.set(w("after"), "0")
    sp.set(w("line"), "240")
    sp.set(w("lineRule"), "auto")

    # -- Normal: eksplicitno Calibri (ne zavisimo od teme), jezik srpski ćirilica
    normal = find_style(root, "Normal")
    set_rpr(normal, rFonts=CALIBRI, sz="24", szCs="24",
            lang={"val": "sr-Cyrl-RS"})

    # -- Naslovi: masni, crni, Calibri 16 / 14 / 12 pt
    h1 = find_style(root, "Heading1")
    set_ppr(h1, keepNext=True, keepLines=True, pageBreakBefore=True,
            spacing={"before": "0", "after": "240"}, outlineLvl="0")
    set_rpr(h1, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="32",
            szCs="32")
    h1c = find_style(root, "Heading1Char")
    set_rpr(h1c, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="32",
            szCs="32")

    h2 = find_style(root, "Heading2")
    set_ppr(h2, keepNext=True, keepLines=True,
            spacing={"before": "240", "after": "120"}, outlineLvl="1")
    set_rpr(h2, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="28",
            szCs="28")
    h2c = find_style(root, "Heading2Char")
    set_rpr(h2c, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="28",
            szCs="28")

    h3 = find_style(root, "Heading3")
    set_ppr(h3, keepNext=True, keepLines=True,
            spacing={"before": "120", "after": "120"}, outlineLvl="2")
    set_rpr(h3, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="24",
            szCs="24")
    h3c = find_style(root, "Heading3Char")
    set_rpr(h3c, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="24",
            szCs="24")

    # -- TOC Heading nasleđuje Heading 1, ali ne sme da lomi stranu (već je
    #    iza eksplicitnog page break-a) niti da uđe u sadržaj (outlineLvl 9).
    toch = find_style(root, "TOCHeading")
    set_ppr(toch, pageBreakBefore={"val": "0"},
            spacing={"before": "0", "after": "240"}, outlineLvl="9")
    set_rpr(toch, rFonts=CALIBRI, b=True, bCs=True, color=None, sz="32",
            szCs="32", lang={"val": "sr-Cyrl-RS"})

    # -- TOC nivoi: 12 pt kao tekst, nivo 1 masno
    for sid, bold, left in (("TOC1", True, None), ("TOC2", False, "440"),
                            ("TOC3", False, "880")):
        s = find_style(root, sid)
        set_ppr(s, spacing={"after": "60", "line": "240", "lineRule": "auto"},
                ind={"left": left} if left else None, tabs=None)
        set_rpr(s, rFonts=CALIBRI, b=bold or None, bCs=bold or None, sz="24",
                szCs="24", lang={"val": "sr-Cyrl-RS"})

    # -- Body Text: pasus glavnog teksta
    bt = new_style(root, "BodyText", "Body Text", link="BodyTextChar",
                   ui_priority="1", custom=False)
    set_ppr(bt, spacing={"after": "0", "line": "240", "lineRule": "auto"},
            ind={"firstLine": "720"}, jc="both")
    btc = new_style(root, "BodyTextChar", "Body Text Char", kind="character",
                    based_on="DefaultParagraphFont", link="BodyText",
                    qformat=False, custom=False)

    # -- Body Text (bez uvlačenja): nastavak pasusa posle liste/slike/koda
    btn = new_style(root, "BodyTextNoIndent", "Body Text No Indent",
                    based_on="BodyText", next_style="BodyText", ui_priority="1")
    set_ppr(btn, ind={"firstLine": "0"})

    # -- Caption (slike, ispod, centrirano) i Table Caption (iznad tabele)
    cap = new_style(root, "Caption", "caption", next_style="BodyText",
                    ui_priority="35", custom=False)
    set_ppr(cap, keepLines=True,
            spacing={"before": "120", "after": "240"}, jc="center")
    set_rpr(cap, sz="22", szCs="22")
    tcap = new_style(root, "TableCaption", "Table Caption", based_on="Caption",
                     next_style="BodyText", ui_priority="35")
    set_ppr(tcap, keepNext=True, keepLines=True,
            spacing={"before": "240", "after": "120"}, jc="center")

    # -- Figure: pasus koji nosi sliku
    fig = new_style(root, "Figure", "Figure", next_style="Caption",
                    ui_priority="35")
    set_ppr(fig, keepNext=True, keepLines=True,
            spacing={"before": "240", "after": "0"}, jc="center")

    # -- Code: blok koda, jedan pasus po redu
    code = new_style(root, "Code", "Code", next_style="BodyText",
                     link="CodeChar", ui_priority="20")
    set_ppr(code, keepLines=True,
            shd={"val": "clear", "color": "auto", "fill": "F2F2F2"},
            spacing={"before": "0", "after": "0", "line": "240",
                     "lineRule": "auto"},
            ind={"left": "284", "right": "284"}, jc="left")
    set_rpr(code, rFonts=CONSOLAS, sz="18", szCs="18", noProof=True,
            lang={"val": "en-US"})
    codec = new_style(root, "CodeChar", "Code Char", kind="character",
                      based_on="DefaultParagraphFont", link="Code",
                      qformat=False)
    set_rpr(codec, rFonts=CONSOLAS, sz="18", szCs="18", noProof=True)
    # razmak pre i posle bloka koda nosi poseban pasus prve/poslednje linije
    codef = new_style(root, "CodeFirst", "Code First", based_on="Code",
                      next_style="Code", ui_priority="20", qformat=False)
    set_ppr(codef, spacing={"before": "120", "after": "0", "line": "240",
                            "lineRule": "auto"})
    codel = new_style(root, "CodeLast", "Code Last", based_on="Code",
                      next_style="BodyText", ui_priority="20", qformat=False)
    set_ppr(codel, spacing={"before": "0", "after": "240", "line": "240",
                            "lineRule": "auto"})

    # -- Inline kod
    ic = new_style(root, "InlineCode", "Inline Code", kind="character",
                   based_on="DefaultParagraphFont", ui_priority="20")
    set_rpr(ic, rFonts=CONSOLAS, sz="20", szCs="20", noProof=True)

    # -- Liste
    lb = new_style(root, "ListBullet", "List Bullet", next_style="ListBullet",
                   ui_priority="30", custom=False)
    set_ppr(lb, numPr=None, spacing={"before": "60", "after": "60"},
            contextualSpacing=True, jc="both")
    lb_num = sub(get_or_make(lb, "pPr"), "numPr")
    sub(lb_num, "numId", val="1")
    order_children(lb.find("w:pPr", NS), PPR_ORDER)
    ln = new_style(root, "ListNumber", "List Number", next_style="ListNumber",
                   ui_priority="30", custom=False)
    set_ppr(ln, spacing={"before": "60", "after": "60"}, contextualSpacing=True,
            jc="both")
    ln_num = sub(get_or_make(ln, "pPr"), "numPr")
    sub(ln_num, "numId", val="2")
    order_children(ln.find("w:pPr", NS), PPR_ORDER)

    # -- Tabele
    tt = new_style(root, "TableText", "Table Text", ui_priority="40")
    set_ppr(tt, spacing={"before": "20", "after": "20", "line": "240",
                         "lineRule": "auto"}, jc="left")
    set_rpr(tt, sz="20", szCs="20")
    th = new_style(root, "TableHeader", "Table Header", based_on="TableText",
                   ui_priority="40")
    set_rpr(th, b=True, bCs=True)
    tg = new_style(root, "TableGrid", "Table Grid", kind="table",
                   based_on="TableNormal", ui_priority="39", qformat=False,
                   custom=False)
    sub(tg, "basedOn", val="TableNormal")
    order_children(tg, ["name", "basedOn", "uiPriority", "qFormat", "pPr",
                        "rPr", "tblPr"])
    tpr = sub(tg, "tblPr")
    bdr = sub(tpr, "tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        sub(bdr, side, val="single", sz="4", space="0", color="auto")
    mar = sub(tpr, "tblCellMar")
    sub(mar, "left", w="80", type="dxa")
    sub(mar, "right", w="80", type="dxa")

    # -- Fusnote
    ft = new_style(root, "FootnoteText", "footnote text", link="FootnoteTextChar",
                   ui_priority="99", qformat=False, custom=False)
    set_ppr(ft, spacing={"after": "0", "line": "240", "lineRule": "auto"},
            jc="both")
    set_rpr(ft, sz="20", szCs="20")
    ftc = new_style(root, "FootnoteTextChar", "Footnote Text Char",
                    kind="character", based_on="DefaultParagraphFont",
                    link="FootnoteText", qformat=False, custom=False)
    set_rpr(ftc, sz="20", szCs="20")
    fr = new_style(root, "FootnoteReference", "footnote reference",
                   kind="character", based_on="DefaultParagraphFont",
                   ui_priority="99", qformat=False, custom=False)
    set_rpr(fr, vertAlign="superscript")

    # -- Literatura
    bib = new_style(root, "Bibliography", "Bibliography", next_style="Bibliography",
                    ui_priority="37", custom=False)
    set_ppr(bib, spacing={"after": "80", "line": "240", "lineRule": "auto"},
            ind={"left": "567", "hanging": "567"}, jc="both")
    set_rpr(bib, sz="22", szCs="22")

    # -- Formula (centrirano, broj uz desnu marginu preko tab-a)
    eq = new_style(root, "Equation", "Equation", next_style="BodyText",
                   ui_priority="20")
    ppr = set_ppr(eq, spacing={"before": "120", "after": "120"}, jc="left")
    tabs = sub(ppr, "tabs")
    sub(tabs, "tab", val="center", pos="4536")
    sub(tabs, "tab", val="right", pos="9072")
    order_children(ppr, PPR_ORDER)

    return etree.tostring(root, xml_declaration=True, encoding="UTF-8",
                          standalone=True)


# ------------------------------------------------------------- numbering.xml

NUMBERING = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:multiLevelType w:val="hybridMultilevel"/>
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:hint="default"/></w:rPr></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8211;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:hint="default"/></w:rPr></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#9642;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="2160" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:hint="default"/></w:rPr></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:multiLevelType w:val="hybridMultilevel"/>
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/><w:lvlText w:val="%3."/><w:lvlJc w:val="right"/><w:pPr><w:ind w:left="2160" w:hanging="180"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>
"""


# ------------------------------------------------------------- document.xml

def para_text(p: etree._Element) -> str:
    return "".join(t.text or "" for t in p.iter(w("t")))


def patch_document(xml: bytes) -> bytes:
    root = etree.fromstring(xml)
    body = root.find("w:body", NS)
    paras = body.findall("w:p", NS)

    # -- A4 + margine 2,5 cm na završnoj sekciji
    sect = body.find("w:sectPr", NS)
    pgsz = sect.find("w:pgSz", NS)
    pgsz.set(w("w"), "11906")
    pgsz.set(w("h"), "16838")
    pgmar = sect.find("w:pgMar", NS)
    for side in ("top", "right", "bottom", "left"):
        pgmar.set(w(side), "1417")
    pgmar.set(w("header"), "708")
    pgmar.set(w("footer"), "708")

    # -- Sekcija 1 = naslovna. Prazan pasus sa page break-om iza naslovne
    #    postaje kraj sekcije 1 (nextPage), broj strane 0, titlePg zadržan
    #    (footer prve strane nosi studenta i mentora).
    cover_break = None
    for p in paras:
        if p.find(".//w:br[@w:type='page']", NS) is not None and not para_text(p):
            cover_break = p
            break
    assert cover_break is not None, "nema page break-a iza naslovne"
    for r in list(cover_break.findall("w:r", NS)):
        cover_break.remove(r)
    ppr = cover_break.find("w:pPr", NS)
    if ppr is None:
        ppr = etree.SubElement(cover_break, w("pPr"))
        cover_break.insert(0, ppr)
    sect1 = copy.deepcopy(sect)
    for child in list(sect1):
        if etree.QName(child).localname == "docGrid":
            sect1.remove(child)
    sub(sect1, "type", val="nextPage")
    pgnum = el("pgNumType", start="0")
    sub(sect1, "docGrid", linePitch="360")
    order_children(sect1, ["headerReference", "footerReference", "footnotePr",
                           "endnotePr", "type", "pgSz", "pgMar", "paperSrc",
                           "pgBorders", "lnNumType", "pgNumType", "cols",
                           "formProt", "vAlign", "noEndnote", "titlePg",
                           "textDirection", "bidi", "rtlGutter", "docGrid"])
    # pgNumType posle pgMar
    sect1.insert(list(sect1).index(sect1.find("w:pgMar", NS)) + 1, pgnum)
    ppr.append(sect1)

    # -- Sažetak počinje na novoj strani: page break na početku pasusa sa
    #    naslovom rada koji prethodi pasusu „САЖЕТАК" (u originalu nije
    #    postojao — prelom je dolazio od proreda 1,15 i razmaka).
    for idx, p in enumerate(paras):
        if para_text(p).strip() == "САЖЕТАК" and idx > 0:
            prev = paras[idx - 1]
            if prev.find(".//w:br[@w:type='page']", NS) is None:
                r = el("r")
                sub(r, "br", type="page")
                ppr_prev = prev.find("w:pPr", NS)
                if ppr_prev is not None:
                    ppr_prev.addnext(r)
                else:
                    prev.insert(0, r)
            break

    # -- Sekcija 2 (prednji deo, do glavnog teksta): bez titlePg, bez brojeva.
    tp = sect.find("w:titlePg", NS)
    if tp is not None:
        sect.remove(tp)

    # -- TOC polje umesto "No table of contents entries found."
    #    (Word je TOC već stavio u <w:sdt>; polje ostaje, samo se označi kao
    #    "dirty" da Word ponudi ažuriranje i promeni tekst placeholder-a.)
    toc_placeholder = None
    for p in body.iter(w("p")):
        if "No table of contents entries found" in para_text(p):
            toc_placeholder = p
    assert toc_placeholder is not None
    for fc in toc_placeholder.iter(w("fldChar")):
        if fc.get(w("fldCharType")) == "begin":
            fc.set(w("dirty"), "true")
    for t in toc_placeholder.iter(w("t")):
        if "No table of contents" in (t.text or ""):
            t.text = "Садржај се ажурира при отварању документа (F9)."

    # -- Ukloni završni prazan pasus sa page break-om (build dodaje section break)
    #    Sve prazne pasuse iza sadržaja (sa ili bez page break-a) ukloniti —
    #    prelom donosi section break koji dodaje build.py; inače Word/LO
    #    naprave praznu stranu između sadržaja i uvoda.
    for child in reversed(list(body)):
        local = etree.QName(child).localname
        if local == "sectPr":
            continue
        if local == "sdt":
            break          # sadržaj — ispred njega ne diramo ništa
        if local == "p" and not para_text(child).strip():
            body.remove(child)
        else:
            break

    return etree.tostring(root, xml_declaration=True, encoding="UTF-8",
                          standalone=True)


# -------------------------------------------------------------- settings.xml

def patch_settings(xml: bytes) -> bytes:
    root = etree.fromstring(xml)
    if root.find("w:updateFields", NS) is None:
        uf = el("updateFields", val="true")
        anchor = root.find("w:footnotePr", NS)
        if anchor is None:
            anchor = root.find("w:compat", NS)
        anchor.addprevious(uf)
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8",
                          standalone=True)


def patch_content_types(xml: bytes) -> bytes:
    if b"numbering.xml" in xml:
        return xml
    return xml.replace(
        b"</Types>",
        b'<Override PartName="/word/numbering.xml" ContentType="application/'
        b'vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'
        b"</Types>")


def patch_rels(xml: bytes) -> bytes:
    if b"numbering.xml" in xml:
        return xml
    ids = [int(x) for x in re.findall(rb'Id="rId(\d+)"', xml)]
    new_id = max(ids) + 1
    rel = (f'<Relationship Id="rId{new_id}" Type="http://schemas.openxmlformats'
           f'.org/officeDocument/2006/relationships/numbering" '
           f'Target="numbering.xml"/>').encode()
    return xml.replace(b"</Relationships>", rel + b"</Relationships>")


def main(src: Path, dst: Path) -> None:
    tmp = Path(tempfile.mkdtemp())
    with zipfile.ZipFile(src) as z:
        z.extractall(tmp)
    (tmp / "word/styles.xml").write_bytes(
        patch_styles((tmp / "word/styles.xml").read_bytes()))
    (tmp / "word/document.xml").write_bytes(
        patch_document((tmp / "word/document.xml").read_bytes()))
    (tmp / "word/settings.xml").write_bytes(
        patch_settings((tmp / "word/settings.xml").read_bytes()))
    (tmp / "word/numbering.xml").write_text(NUMBERING, encoding="utf-8")
    (tmp / "[Content_Types].xml").write_bytes(
        patch_content_types((tmp / "[Content_Types].xml").read_bytes()))
    (tmp / "word/_rels/document.xml.rels").write_bytes(
        patch_rels((tmp / "word/_rels/document.xml.rels").read_bytes()))

    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        dst.unlink()
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
        # [Content_Types].xml mora biti prvi
        z.write(tmp / "[Content_Types].xml", "[Content_Types].xml")
        for p in sorted(tmp.rglob("*")):
            if p.is_file() and p.name != "[Content_Types].xml":
                z.write(p, p.relative_to(tmp).as_posix())
    shutil.rmtree(tmp)
    print(f"template: {dst}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
