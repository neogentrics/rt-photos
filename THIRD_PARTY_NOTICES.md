# Third-party notices

RT Photos is proprietary (see [LICENSE](LICENSE)). It includes open-source components, each under its own licence. This list is kept in step with every library that ships, with the licence read from the package itself, or for the installer's parts from each project's own page. **Nothing here is GPL or AGPL.** No HEVC decoder is included.

## In the app (7 December 2026, updated 19 December)

| Component | Licence | Used for |
|---|---|---|
| Electron 45 | MIT (read from the package's `LICENSE`) | The window |
| Chromium and what it carries, inside Electron | Chromium's own notices, which come with Electron as `LICENSES.chromium.html` and must ship with the app. Includes FFmpeg under the LGPL | Decoding the pictures |
| Toolbar icon shapes from recon-theme v0.6.0, some the same as or adapted from Feather and Lucide | MIT (Feather) and ISC (Lucide); both notices are in [docs/licences/icons.md](docs/licences/icons.md), which ships with the app | The icons on the toolbar |
| electron-updater 6.8.11 and what it needs: builder-util-runtime 9.7.0, debug 4.4.3, fs-extra 10.1.0, graceful-fs 4.2.12, js-yaml 4.3.3, argparse 2.0.1, jsonfile 6.2.1, lazy-val 1.0.5, lodash.escaperegexp 4.1.2, lodash.isequal 4.5.0, ms 2.1.3, sax 1.6.1, semver 7.7.4, tiny-typed-emitter 2.1.0, universalify 2.0.1 | MIT, except graceful-fs and sax (BlueOak-1.0.0), semver (ISC) and argparse (Python-2.0), all read from the packages; each package's licence file ships inside the app with it | Downloading and installing an update, after the person has said yes. Reached through recon-core's updater v0.7.0 (`src/renderer/shared-core/updater/`, locked by `core.lock`) |
| recon-theme v0.7.2 (Recon Towers' own) | Recon Towers' own, proprietary | The shared looks, copied under `src/renderer/shared/theme/` and locked by `theme.lock` |
| Six typefaces from recon-theme v0.7.2: Atkinson Hyperlegible Next, Lexend, OpenDyslexic, Inter, Literata and JetBrains Mono | SIL Open Font License 1.1; each family's licence file ships beside its font files, under `src/renderer/shared/theme/fonts/` | The typeface choices in the theme pop-up |
| Readers for TIFF, QOI, TGA, PNM and the HEIF container (`src/renderer/tiff.js`, `qoi.js`, `tga.js`, `pnm.js`, `heif.js`, `profile.js`) | Recon Towers' own, proprietary. Written for this app from the published format descriptions (TIFF 6.0 and Adobe's Technical Note 2, the QOI specification, the TGA 2.0 specification, the Netpbm format pages); no code was taken from any library. Deflate inside a TIFF is unpacked by the window's own decompressor (Chromium) | Opening those pictures |
| Readers for Photoshop, DDS, Radiance HDR and OpenEXR, and for the picture carried inside camera RAW, Krita, OpenRaster, Sketch, Procreate and Mac icon files (`src/renderer/psd.js`, `dds.js`, `hdr.js`, `embedded.js`) | Recon Towers' own, proprietary. Written from the published layouts (Adobe's file format specification, Microsoft's DDS reference, the Radiance and OpenEXR documentation, the Exif and ZIP specifications); no code was taken from any library. Deflate is unpacked by the window's own decompressor (Chromium) | Opening those files |
| LibRaw 0.22.3, built to WebAssembly (`src/renderer/vendor/libraw/libraw.js`, a file of its own that can be rebuilt and swapped) | LibRaw is offered under the LGPL 2.1 or the CDDL 1.0 as one chooses; **used here under the CDDL 1.0** (`LICENSE.CDDL` and LibRaw's `COPYRIGHT` ship beside the file). Copyright (C) 2008-2025 LibRaw LLC; uses code from dcraw.c by Dave Coffin; DCB demosaic and FBDD denoise by Jacek Gozdz and the X3F library by Roland Karlsson (both BSD-style); pieces of the Adobe DNG SDK (MIT). The source is LibRaw's own, unchanged: <https://github.com/LibRaw/LibRaw/tree/0.22.3>; our door into it and the build commands are in `scripts/libraw/`. No GPL demosaic pack, and no zlib, libjpeg, LCMS, RawSpeed or DNG SDK library, is built in | Developing a camera RAW file at full size |
| What Emscripten compiles into that same file: its JavaScript and C runtime, musl and LLVM's libc++ | Emscripten: MIT or University of Illinois/NCSA; musl: MIT; libc++ and compiler-rt: Apache 2.0 with the LLVM exception. Their texts ship beside the file | Running LibRaw |

## The picture decoders inside Chromium (read on 19 December 2026)

Chromium decodes the pictures it opens for us (JPEG, PNG and animated PNG, GIF, WebP, AVIF, JPEG XL, BMP, ICO, CUR and SVG). Their names and licences below are read from `LICENSES.chromium.html` in Electron 45's own package, the file that ships with every build of the app (the installed-app tests check that it is there). Each licence's full text is in that file.

| Picture type | Decoder in Chromium | Licence, as that file prints it |
|---|---|---|
| JPEG | libjpeg-turbo; zune-jpeg | libjpeg-turbo: BSD-style (IJG and BSD, with a zlib-style part); zune-jpeg: Apache 2.0 |
| PNG, animated PNG | png (the Rust crate) | Apache 2.0 |
| GIF | GifPlayer Animated GIF Library | Apache 2.0 |
| WebP | libwebp | BSD-style (three clauses) |
| AVIF | CrabbyAvif, with dav1d and libgav1 for the AV1 pictures | CrabbyAvif: Apache 2.0; dav1d: BSD-style (VideoLAN); libgav1: Apache 2.0 |
| JPEG XL | jxl (the JPEG XL Project) | BSD-style (three clauses) |
| BMP, ICO, CUR, SVG | Skia and Chromium's own readers; FreeType for text in an SVG | Skia: BSD-style (Google); FreeType: the FreeType Project License |
| Shared by the above | zlib; libyuv; Brotli | zlib licence; BSD-style; MIT |

None is GPL or AGPL. FFmpeg is in Electron too, under the LGPL (see above); the app does not use it to open a picture. We ship no HEVC decoder (on Linux's test machines Electron found none): HEIC is decoded by the computer's own decoder, or not at all. The decoders we wrote ourselves are in the table at the top.

## In the Windows installer and portable file

Read on 7 December 2026 from the pages linked. Which parts go in follows from electron-builder 26.18.0's installer scripts and our settings; the built files were not unpacked to confirm it.

| Component | Licence, as its source states it | Used for |
|---|---|---|
| [NSIS](https://nsis.sourceforge.io/License) | zlib/libpng. Its LZMA module is CPL 1.0, with an exception that lets other code link to it | The installer and the portable file's wrapper |
| [Nsis7z](https://nsis.sourceforge.io/Nsis7z_plug-in) plug-in, by Nik Medved | "follows 7-Zip source code license": [LGPL 2.1 or later](https://www.7-zip.org/license.txt) for most of it, parts BSD. Based on 7-Zip, (C) Igor Pavlov | Unpacking the app |
| [StdUtils](https://github.com/lordmulder/stdutils) plug-in, (C) LoRd_MuldeR | LGPL 2.1 or later | Installer and portable file helpers |
| [UAC](https://nsis.sourceforge.io/UAC_plug-in) plug-in, by Anders | zlib | Installer |
| [elevate 1.3.0](https://code.kliu.org/misc/elevate/), (c) Kai Liu | BSD 2-clause (text below), as recorded in [electron-builder's build script](https://github.com/electron-userland/electron-builder-binaries/blob/master/packages/nsis/assets/nsis-elevate.sh) | In the portable file only, and never run. 0.1.0-alpha.1 has it in the installer too |

The LGPL's text ships with the installed app as `LGPL-2.1.txt` ([here](docs/licences/LGPL-2.1.txt)). The LGPL parts are used unchanged; their source is at the links above.

The WinShell plug-in, which electron-builder's installer script uses to give the shortcuts an app id and to unpin them, gives only the word "Freeware" for a licence. It is not used: `npm run dist:win` first takes every call to it out of the installer script (`scripts/no-winshell.cjs`), and NSIS packs a plug-in only when the script calls it. The shortcuts are made and removed by NSIS itself.

The nsProcess and SpiderBanner plug-ins state no licence. Our installer does not call them (SpiderBanner is for one-click installers only), so they are not packed.

### elevate

```
Copyright (c) 2011, Kai Liu
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
   disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Used to test and build, not shipped in the app

| Component | Licence | Used for |
|---|---|---|
| playwright-core 1.65.2 | Apache-2.0 (read from the package) | Driving the app in the app tests |
| electron-builder 26.18.0 | MIT (read from the package) | Making the installer and the portable file |
| 7-Zip, downloaded by electron-builder | LGPL (read from its `COPYING` in the build) | Packing, on the build machine |

The pictures and clips under `test/pictures/`, `test/heic/`, `test/formats/`, `test/motion/` and `test/previews/` were made for these tests and are ours (`test/motion/` by `scripts/make-test-motion.py` and `test/previews/` by `scripts/make-test-camera.py`, with ffmpeg and x264 on a developer's computer). Those in `test/formats/` were made with ImageMagick and ffmpeg on a developer's computer, or written by `scripts/make-test-formats.py` (neither program is part of the app or of this repository), so the readers are checked against files they did not write. The hostile files are made by `test/hostile-files.cjs` while the tests run. Those in `test/heic/` were encoded with ffmpeg and x265 on a developer's computer (`scripts/make-test-heic.py`); neither is part of the app or of this repository.
