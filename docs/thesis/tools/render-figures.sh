#!/usr/bin/env bash
# Renderuje sve PlantUML dijagrame iz figures/src/ u figures/rendered/.
#
#   bash tools/render-figures.sh              # svi dijagrami
#   bash tools/render-figures.sh 4-02 4-05    # samo ti
#
# Zahteva Javu i Graphviz (`dot`) — dijagrami komponenti, slučajeva korišćenja
# i modela podataka ne renderuju se bez Graphviza; sekvence bi prošle i bez
# njega. `plantuml.jar` se preuzima jednom u tools/ i NIJE u gitu (27 MB).
#
# Odnos stranica: cilj je oko 1,4 : 1 (širina : visina). Na 16 cm širine sloga
# to daje ~11 cm visine i natpise ≥ 8 pt. Skripta na kraju ispiše dimenzije i
# procenu, pa se odmah vidi koji dijagram treba stanjiti — vidi 00-NACIN-RADA.md.
set -euo pipefail

cd "$(dirname "$0")/.."
JAR="tools/plantuml.jar"
VERSION="1.2026.0"

command -v java >/dev/null || { echo "Java nije nađena."; exit 1; }
command -v dot  >/dev/null || echo "UPOZORENJE: Graphviz (dot) nije nađen — proći će samo sekvence."

if [ ! -f "$JAR" ]; then
  echo "Preuzimam plantuml.jar $VERSION …"
  curl -sSL -o "$JAR" \
    "https://github.com/plantuml/plantuml/releases/download/v${VERSION}/plantuml-${VERSION}.jar"
fi

if [ "$#" -gt 0 ]; then
  FILES=()
  for pat in "$@"; do FILES+=(figures/src/${pat}*.puml); done
else
  FILES=(figures/src/[0-9]*.puml)
fi

java -jar "$JAR" -tpng -charset UTF-8 -o "$PWD/figures/rendered" "${FILES[@]}"

python3 - "${FILES[@]}" <<'PY'
import sys, pathlib
from PIL import Image
print(f"\n{'дијаграм':<34} {'px':>12}  {'висина@16cm':>12}  {'натпис':>8}")
for src in sys.argv[1:]:
    png = pathlib.Path("figures/rendered") / (pathlib.Path(src).stem + ".png")
    if not png.exists():
        print(f"{png.name:<34} NIJE RENDEROVAN")
        continue
    w, h = Image.open(png).size
    pt = 36 / w * 16 / 2.54 * 72          # 13 pt na 200 dpi = 36 px
    flag = "  <-- stanjiti" if (h / w > 0.95 or pt < 7.5) else ""
    print(f"{png.name:<34} {w:>5}x{h:<6} {16*h/w:>10.1f} cm {pt:>7.1f} pt{flag}")
PY
