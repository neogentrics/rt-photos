#!/bin/sh
# Builds src/renderer/vendor/libraw from LibRaw's own source and wrapper.cpp. It downloads nothing.
#   sh scripts/libraw/build.sh <LibRaw source folder> <folder of em++>
# The versions the committed copy was built with are in src/renderer/vendor/libraw/VERSION.
set -eu
src=$(cd "$1" && pwd)
emxx="$2/em++"
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../../src/renderer/vendor/libraw"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
flags="-std=c++17 -O3 -fwasm-exceptions -DLIBRAW_NOTHREADS -I$src -w"
# The *_ph.cpp files are empty stand-ins for builds that leave a part out.
for f in $(cd "$src" && find src -name '*.cpp' ! -name '*_ph.cpp' | LC_ALL=C sort); do
  "$emxx" $flags -c "$src/$f" -o "$work/$(echo "$f" | tr / _).o"
done
"$emxx" $flags -c "$here/wrapper.cpp" -o "$work/wrapper.o"
mkdir -p "$out"
"$emxx" -O3 -fwasm-exceptions "$work"/*.o -o "$out/libraw.js" \
  -sMODULARIZE=1 -sEXPORT_NAME=LibRawModule -sENVIRONMENT=web,worker,node -sSINGLE_FILE=1 -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sSTACK_SIZE=5MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8
cp "$src/LICENSE.CDDL" "$src/COPYRIGHT" "$out/"
# What Emscripten compiles in beside LibRaw, under its own terms.
cp "$2/LICENSE" "$out/LICENSE.emscripten"
cp "$2/system/lib/libc/musl/COPYRIGHT" "$out/LICENSE.musl"
cp "$2/system/lib/libcxx/LICENSE.TXT" "$out/LICENSE.libcxx"
printf 'LibRaw %s\nEmscripten %s\n' "$(cd "$src" && sh -c 'grep -E "define LIBRAW_(MAJOR|MINOR|PATCH)_VERSION" libraw/libraw_version.h | awk "{print \$3}" | paste -sd.')" \
  "$("$emxx" -dumpversion)" > "$out/VERSION"
