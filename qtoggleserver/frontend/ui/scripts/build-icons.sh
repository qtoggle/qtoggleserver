#!/bin/bash
# Builds public/icons/ from icons/launcher-icon.svg, whose first page is the light icon and second page the dark one.
# Needs inkscape, rsvg-convert and magick. Run it with `npm run icons` after changing the source.

set -euo pipefail

cd "$(dirname "$0")/.."
SRC=icons/launcher-icon.svg
OUT=public/icons
TILE=white

for tool in inkscape rsvg-convert magick; do
    command -v $tool >/dev/null || { echo "$tool is missing" >&2; exit 1; }
done

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

inkscape --export-page=1 --export-plain-svg --export-filename="$TMP/light.svg" "$SRC" 2>/dev/null
inkscape --export-page=2 --export-plain-svg --export-filename="$TMP/dark.svg" "$SRC" 2>/dev/null

# One favicon with both pages; the browser shows the one that matches its theme.
body() { sed -e '1{/^<?xml/d}' "$1"; }
{
    echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
    echo '<style>.dark{display:none}@media (prefers-color-scheme:dark){.light{display:none}.dark{display:inline}}</style>'
    body "$TMP/light.svg" | sed '0,/<svg/s/<svg/<svg class="light"/'
    body "$TMP/dark.svg" | sed -e 's/id="/id="dark-/g' -e 's/href="#/href="#dark-/g' -e 's/url(#/url(#dark-/g' \
        -e '0,/<svg/s/<svg/<svg class="dark"/'
    echo '</svg>'
} >"$OUT/favicon.svg"

# The logo, cropped to its edges, at a big size to scale down from.
rsvg-convert -w 1024 -h 1024 "$TMP/light.svg" | magick - -trim +repage "$TMP/logo.png"

# tile <file> <size> <logo % of size> <corner radius % of size>: the light logo centered on a tile.
tile() {
    local n=$2 logo=$(($2 * $3 / 100)) r=$(($2 * $4 / 100)) shape
    if [ "$r" = 0 ]; then shape="rectangle 0,0 $((n - 1)),$((n - 1))"; else shape="roundrectangle 0,0 $((n - 1)),$((n - 1)) $r,$r"; fi
    magick -size "${n}x${n}" xc:none -fill $TILE -draw "$shape" \
        \( "$TMP/logo.png" -resize "${logo}x${logo}" \) -gravity center -composite -strip -define png:exclude-chunks=gAMA,cHRM,sRGB,iCCP "PNG32:$OUT/$1"
}

# Android and desktop. In the maskable one the logo stays inside the circle Android may crop it to; about 71% is the limit.
tile app-192.png 192 71 22
tile app-512.png 512 71 22
tile app-maskable-512.png 512 58 0
# iOS rounds the corners itself and fills transparent parts with black.
tile app-180.png 180 71 0

echo "Built $OUT: $(cd "$OUT" && echo *)"
