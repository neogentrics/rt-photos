# RT Photos design note

Written 7 December 2026. The v0.2 viewer is being built. Questions for the owner are in [decisions.md](decisions.md); versions are in [ROADMAP.md](../ROADMAP.md).

## What it is

A picture viewer that opens every common and new photo type on Windows, macOS and Linux, so nobody has to install a string of codecs and converters of unknown origin. It stands alone: it needs no other Recon app.

Promises: works offline, no telemetry, no account, never changes your original file, never runs anything found inside a file.

## Built with (recommended)

Electron and plain JavaScript, like the suite apps, with looks from recon-theme and shared code from recon-core (the standard update card in recon-core `docs/update-notice.md`).

Why it fits a photo viewer in particular: Electron carries Chromium, whose picture decoders are among the most heavily attacked and tested there are, and which runs them inside a sandbox. We get JPEG, PNG, GIF, WebP, AVIF, BMP, ICO and SVG without writing or shipping any decoder of our own.

The cost: a large download, more memory than a small native viewer, and a duty to ship a new version whenever Electron fixes a security hole.

## How a picture gets opened

1. The main process reads the bytes. It does not interpret them.
2. The format is told from the first bytes, not the file name.
3. Formats Chromium knows are shown by Chromium in a sandboxed window with no Node access and a content policy that blocks all network requests.
4. Every other format goes to an add-on decoder compiled to **WebAssembly**, running in a separate worker, one picture at a time. A memory bug there stays inside the decoder's own block of memory. The worker is thrown away on a crash, a time-out or too much memory.
5. Limits apply before decoding: pixel count, file size, frame count, and unpacked size for compressed files (SVGZ, PSD, TIFF).
6. We ship no native (C or C++) add-on of our own.

Picture decoding is an attack surface. libwebp had a hole used in real attacks in 2023, and libheif had several memory-safety holes reported in 2026. So: build each decoder with only the parts we need, prefer Rust decoders, pin versions, watch their security notices, and run hostile test files before every release. The sandbox and WebAssembly reduce the harm a bug can do. They do not make bugs impossible, and the app will not be advertised as unhackable.

SVG is shown only as a picture (`<img>`), so its scripts and outside links never run. Metadata is treated as untrusted text and never as HTML.

## Formats, licences and patents

| Format | Decoder (recommended) | Licence | Patent or other limit |
|---|---|---|---|
| JPEG, PNG, GIF, WebP, BMP, ICO | Chromium | Comes with Electron | None known to block shipping |
| AVIF | Chromium | Comes with Electron | AV1 is offered royalty-free by its makers; some outside patent holders dispute that |
| SVG | Chromium, picture mode | Comes with Electron | None known |
| JPEG XL | Chromium if Electron has it, else jxl-rs or jxl-oxide | Permissive | Offered royalty-free |
| HEIC/HEIF | Our reader of the container, the computer's own decoder for the picture | Ours | **HEVC is patented**, see below |
| TIFF, QOI, TGA, PNM | Our own readers (December 2026, see below) | Ours | None known; the specifications are public |
| EXR, HDR, DDS | Rust decoders, or our own | MIT / Apache, or ours | None known; each checked when added |
| PSD/PSB | ag-psd or a Rust reader | MIT | Adobe's format; we show the saved flattened picture, which some files lack |
| KRA, ORA | Our reader of the preview inside the ZIP | Ours | None known |
| Camera RAW, preview | Our reader of the embedded JPEG | Ours | The preview can be smaller than the real photo |
| Camera RAW, full | LibRaw | LGPL-2.1 or CDDL-1.0, our choice | Brand-new cameras and some compressed modes may not open; colours differ from the maker's software |
| Ultra HDR, motion photos | Chromium plus our reader | Ours | HDR needs an HDR screen; the clip in a motion photo may be HEVC, with the same limit as HEIC |

Every licence above is checked again, for the exact version used, when the decoder is added. A GPL or AGPL decoder is not added without asking the owner first (the licence rule in `docs/app-suite.md` in rt-markdown-reader); the real licence is named before anything is turned down. LGPL parts ship as separate replaceable files with their licence and source.

## The plain formats: our own readers (December 2026)

TIFF, QOI, TGA and PNM are read by small readers of our own in plain JavaScript (`src/renderer/tiff.js`, `qoi.js`, `tga.js`, `pnm.js`, and `raster.js` for what they share), instead of the Rust decoders compiled to WebAssembly that this note first planned. Why: QOI, TGA and PNM are a few dozen lines each; TIFF is bigger but its parts are all well described, and Deflate inside it is unpacked by the window's own decompressor. No library means no outside licence to check, no bundle to build and pin, and no second sandbox to prove; the readers run in the sandboxed viewing window, under the same time limit and memory watch as everything else.

- A reader never has a memory-corruption bug of the kind a C decoder has: JavaScript checks every read. What it can have is a wrong or slow answer, so each number in a file is checked before it is used, a size is claimed against the file's length and the limits before any memory is taken (a few bytes cannot claim a whole picture), a block can only unpack to the size its place in the picture gives it, and every loop moves forward.
- The main process reads only each header (the size and page count), as before. A TGA has no magic number, so a file is called one only when its header is exactly right and the file is as long as it says.
- Pages: a TIFF's pages are decoded one at a time, when asked for. Each page turn restarts the time limit (the window tells the main process it is starting work).
- Not read yet, and said so on screen: BigTIFF, CMYK, Lab, fax (CCITT), old JPEG packing, decimal samples, PFM. 16-bit samples are brought down to 8. A colour profile in a TIFF or HEIC file is applied by the window's engine (`src/renderer/profile.js`).
- The readers are checked against files that other programs wrote (ImageMagick with libtiff, and ffmpeg), not only ones we wrote, and against made-up hostile files and thousands of scrambled copies (`test/hostile.test.cjs`).

## Camera and artist files: the picture already inside (December 2026)

For 1.2 the app develops nothing and draws no layers. A camera RAW file, a Krita or OpenRaster file, a Sketch or Procreate file and a Mac icon each carry a ready-made JPEG or PNG; `src/renderer/embedded.js` takes it out and Chromium decodes it. For RAW the reader takes the largest ordinary JPEG anywhere in the file, because every maker keeps the preview somewhere different; sensor data stored as lossless JPEG is passed over. Photoshop, DDS, Radiance HDR and OpenEXR are read by our own readers (`psd.js`, `dds.js`, `hdr.js`) in the same sandboxed window as the other plain formats. No WebAssembly or outside decoder was needed for any of this.

HDR and EXR hold more light than a screen shows: values up to 0.8 are shown as they are and brighter ones are eased in under white.

## HEIC, said plainly

HEIC pictures are compressed with HEVC, which is covered by patents licensed through patent pools. An open-source licence on a decoder gives no patent permission. I found no exemption for free apps. This is not legal advice.

Recommended: ship **no HEVC decoder**. The app reads the file's structure and asks the computer's own decoder (through Chromium's WebCodecs) to decode the picture; the system or chip maker is the one that supplies HEVC.

**What was used instead of libheif (December 2026).** libheif was the planned reader. It is built to decode the picture itself, through decoder plugins it calls and waits for; WebCodecs answers later, so the two don't fit without extra machinery. The ready-made WebAssembly package (`libheif-js`) brings libheif's own HEVC decoder, which we don't ship, and leaving it out would mean building libheif ourselves. So the app has its own small reader (`src/renderer/heif.js`), in plain JavaScript, which finds the tiles, their setup records, the turning, mirroring and cropping, and the colour profile, and decodes nothing. It reads the main picture only (not thumbnails, depth or HDR gain maps), whether one HEVC image or a grid of tiles.

- The reader and the putting together run in the sandboxed viewing window. The decoding itself runs where Chromium puts it (its media/GPU process and the system's driver), not in that window.
- The pixel limit is checked before anything is decoded, and the time limit covers the whole opening. The memory limit watches the viewing window only, not the decoding process.
- Colour: a Display P3 profile (what iPhones save) is labelled as such; any other profile is handed to the engine to apply.

What that costs you:

- It depends on the computer. On Windows and Linux, Chromium decodes HEVC with the graphics chip only; macOS has its own decoder ([a Chromium HEVC guide](https://github.com/StaZhu/enable-chromium-hevc-hardware-decoding), not Chromium's own documentation). Where there is none the app says so.
- It is **not yet tested** in Electron. Step zero tests it. If it fails, the next choice is the system's own picture service (built into macOS; on Windows it needs Microsoft's HEIF and HEVC extensions).
- It lowers the patent risk. Whether it removes it is a question for a lawyer.

The owner chose this on 7 December 2026 and would accept adding a decoder where a computer has none. The app first points to the system's own (on Windows a newer graphics driver; Microsoft's Store extension is not known to help, since Chromium does not need or use it for this). A decoder shipped or offered by us waits for a legal check.

This is the one place where "any picture on any system with nothing else installed" may not be met.

## Privacy and the network

The viewing window has no network access. The only thing that goes online is the update check in the main process, which asks GitHub whether there is a newer version and sends no information about you or your pictures. GitHub still sees your internet address, as with any download. Location data in a photo is shown as numbers, with no online map.

## Updates

Security fixes in Electron and the decoders matter more here than in most apps, so releases follow them closely. The card, the Later button and the rest follow recon-core's standard. Mac builds and Linux `.deb` can't replace themselves and offer the download page.

## Cutting out a background, without AI

Proposed as v1.7; plans only. Idea from the owner's friend Rahat. It removes a background using colour and contrast, with no model and no network, all in our own code (nothing copied from a GPL project). The original file is never changed; the result is saved as a new PNG with transparency.

How it would work:

1. **Sample.** The person clicks the background, as many times as needed (a sky and a floor, say). Each click adds a colour to a list. A tolerance slider sets how far from those colours still counts as background.
2. **Measure in OKLab.** Distance is measured in a perceptual colour space, so "close" looks close to the eye. Plain RGB distance would treat a dark shadow and a dark object alike.
3. **Mark the background.** Two modes: fill outward from the picture's edges (only background touching the edge goes, so a white shirt on a white wall is not eaten from the inside), or key the colour across the whole picture (for holes between a person's arm and body).
4. **Contrast guard.** The fill stops where the colour changes sharply, found with a Sobel edge map, so a faint tolerance leak does not run through a thin line.
5. **Clean up.** Feather the edge, grow or shrink the cut, remove specks, fill small holes. Each is a slider with a live preview.
6. **Despill.** Edge pixels carry the old background's colour (a green or blue halo). We estimate the true colour from nearby kept pixels and pull the edge toward it.
7. **Preview and save.** Live on a checkerboard, with undo. Save as PNG with transparency, beside the original, never over it.
8. **Mac.** Nothing here depends on the system: plain canvas and typed arrays, run in a worker so a big picture does not freeze the window. Rahat can test on a Mac build from CI. Photos on his Mac are his own; test pictures in the project are ours only.

Safety: the picture is decoded by the same sandboxed path as every other picture. The cut-out only works on pixels already decoded, so it adds no new file reader. Large pictures get the same size and memory limits.

What it can't do, honestly:

- A busy background, or one close in colour to the subject (a brown dog on a brown floor, hair against a similar wall), will leave gaps or eat into the subject. Soft edges such as hair, fur and glass are the hardest; a model does better there.
- It needs a few tries with the slider and the clean-up tools, and some pictures will still need touching up by hand, so it includes a simple erase and restore brush (the full brushes wait for the editor in v3.0).
- It is for pictures with a fairly plain or even background: product shots, scans, logos, pictures taken against a wall or sky.

For the hard pictures, v2.5 keeps a separate "remove the background with a model" item. It would be a second, optional way, local only. It does not replace this.

## Saved copies and "made with AI" labels

Proposed; plans only. Platforms such as Instagram and Facebook decide a picture is AI-made in two ways, and only one is ours to control.

- **Labels in the file.** Standard tags (C2PA content credentials, and the IPTC "digital source type" field) say how a picture was made. Our rule: the classic tools (resize, crop, enlarge, colour, cut-out) write no AI tag, because no AI was used. A saved copy keeps the original's tags unless the person chooses to remove private details. The v2.5 model tools would add such a tag only if the person turns it on; the default is off, and the choice is shown plainly at save time.
- **Marks in the pixels.** Invisible watermarks (for example Google's SynthID) and the platforms' own guessing programs work on the picture itself. Nothing we write in the file touches them. A picture never made or changed by a model carries no such mark, so our classic tools do not create one. A picture that already has a mark keeps it, and a heavy model edit may make a guessing program suspicious. We can't promise how any platform will judge a picture.

What we will not build: a feature whose purpose is to hide that a genuinely AI-made picture is AI-made, or to forge credentials. The ordinary "remove location and private details" option (v1.5) strips tags in general, and its words will say so, not promise to beat a detector.

## Testing

Every format has sample files that must open and broken files that must fail cleanly. Hostile-file testing runs in CI. Colour and rotation are checked against reference images. Builds run in CI on three systems; macOS and Linux are called untested until a person has used them.

## Not verified yet

- JPEG XL on macOS and Linux (it works on Windows, see [step zero](step-zero.md)).
- A real HEIC file, and any HEVC decoding on macOS and Linux (one HEVC frame decodes on Windows).
- Size and speed of the WebAssembly decoders, large RAW files above all.
- How well HDR displays through Electron on each system.
- The motion photo specification (not read yet).
- Exact licences of the decoder versions we would pick.

## Sources

- [libheif](https://github.com/strukturag/libheif)
- [libheif heap overflow report, Wordfence](https://www.wordfence.com/blog/2026/09/wordfence-argus-discovers-critical-vulnerability-in-libheif-the-library-that-opens-iphone-photos-on-your-server/)
- [CVE-2026-32740](https://nvd.nist.gov/vuln/detail/CVE-2026-32740)
- [LibRaw](https://github.com/LibRaw/LibRaw)
- [Electron 45](https://www.electronjs.org/blog/electron-45-0)
- [Chrome and JPEG XL, BetaNews](https://betanews.com/article/google-chrome-now-supports-jpeg-xl-images-and-animations-for-improved-efficiency/)
- [Ultra HDR format](https://developer.android.com/media/platform/hdr-image-format)
