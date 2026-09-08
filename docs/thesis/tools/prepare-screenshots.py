#!/usr/bin/env python3
"""Priprema snimaka ekrana za poglavlje 5.

Originali (2880x1800, ceo prozor prega.) stoje u figures/screenshots/raw/.
Skripta iz njih pravi verzije koje idu u rad:

  * iseca levu traku aplikacije tamo gde ne nosi informaciju,
  * uklanja polje za unos poruke sa dna snimaka razgovora,
  * sazima duge prazne vertikalne razmake,
  * upisuje DPI tako da build.py sliku postavi na zeljenu sirinu u centimetrima
    (build racuna sirinu kao w_px / dpi * 2.54, ograniceno na 16 cm).

Pokretanje:
    cd docs/thesis/figures/screenshots/raw
    python3 ../../../tools/prepare-screenshots.py ..
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

HDR_KEEP = 103        # px; zaglavlje strane sa linijom ispod njega, uvek se zadrzava
COMPOSER_TOP = 1516   # px; gornja ivica polja za unos poruke na snimku 2880x1800


def collapse(a, keep=56, minrun=140, tol=8):
    """Sazima svaki niz potpuno praznih redova duzi od `minrun` na `keep`."""
    blank = (np.abs(a.astype(int) - 255).max(axis=2) <= tol).all(axis=1)
    keeprows = np.ones(a.shape[0], bool)
    i = 0
    while i < len(blank):
        if blank[i]:
            j = i
            while j < len(blank) and blank[j]:
                j += 1
            if j - i > minrun:
                keeprows[i + keep // 2: j - keep // 2] = False
            i = j
        else:
            i += 1
    return a[keeprows]


def cut_partial_top(a, cut_to):
    """Uklanja presecen red teksta odmah ispod zaglavlja. Granica se zadaje po
    snimku (kolona `top_cut` u JOBS), u koordinatama originala, jer se presecen
    red ne razlikuje pouzdano od kratkog prvog pasusa."""
    return np.vstack([a[:HDR_KEEP], a[cut_to:]])


def run(src, dst, x0=None, x1=None, do_collapse=True, target_cm=16.0,
        drop_composer=False, top_cut=0):
    a = np.asarray(Image.open(src).convert("RGB"))
    if drop_composer:
        a = a[:COMPOSER_TOP]
    if top_cut:
        a = cut_partial_top(a, top_cut)
    if x0 is not None:
        a = a[:, x0:x1]
    if do_collapse:
        a = collapse(a)
    out = Image.fromarray(a)
    w = out.size[0]
    out.save(dst, optimize=True, dpi=(round(w * 2.54 / target_cm),) * 2)
    return out.size, target_cm, round(target_cm * out.size[1] / w, 1)


# izvor u raw/ | ime u radu | isecanje po x | sazimanje | sirina u cm | ukloni unos | seci vrh do
JOBS = [
    ("5-01-pocetni-ekran.png",        "5-01-pocetni-ekran.png",         None, None, False, 16.0, False, 0),
    ("5-14-profil.png",               "5-02-profil-putnika.png",         530, 1780, True,   8.5, False, 0),
    ("5-02-plan-u-toku.png",          "5-03-plan-u-toku.png",            530, 2450, True,  13.0, True, 250),
    ("5-03-gotov-plan.png",           "5-04-gotov-plan.png",             530, 2450, True,  14.0, True, 0),
    ("5-04-mapa.png",                 "5-05-plan-na-mapi.png",          None, None, False, 15.0, False, 0),
    ("5-12-lista-planova.png",        "5-06-lista-planova.png",          530, 2120, True,  12.0, False, 0),
    ("5-06-alat-valuta.png",          "5-07-alat-konverzija-valute.png", 530, 2450, True,  13.0, True, 0),
    ("5-07-izbor-smestaja.png",       "5-08-izbor-smestaja.png",         530, 2450, True,  13.0, True, 0),
    ("5-09-odobrenje.png",            "5-09-odobrenje.png",              530, 2450, True,  13.0, True, 250),
    ("5-10-odobrenje-posle.png",      "5-10-odobrenje-posle.png",        530, 2450, True,  13.0, True, 0),
    ("5-08-izbor-posle.png",          "5-11-rezervacija-odobrena.png",   530, 2450, True,  12.0, True, 0),
    ("5-13-rezervacije.png",          "5-12-rezervacije.png",            530, 2490, True,  13.0, False, 0),
    ("5-11-odbijanje-van-opsega.png", "5-13-odbijanje-van-opsega.png",   530, 2450, True,  13.0, True, 0),
    ("5-14-inspector-alati.png",      "5-14-inspector-alati.png",       None, None, False, 15.0, False, 0),
    ("5-15-inspector-resurs.png",     "5-15-inspector-resurs.png",      None, None, False, 15.0, False, 0),
]

if __name__ == "__main__":
    outdir = Path(sys.argv[1] if len(sys.argv) > 1 else "..")
    outdir.mkdir(parents=True, exist_ok=True)
    total = 0.0
    for s, d, x0, x1, c, t, dc, tc in JOBS:
        size, w, h = run(Path(s), outdir / d, x0, x1, c, t, dc, tc)
        total += h
        print(f"{d:34s} {size[0]:5d}x{size[1]:<5d} -> {w:5.1f} x {h:5.1f} cm")
    print(f"ukupna visina slika: {total:.1f} cm  (~{total / 24.7:.1f} strana)")
