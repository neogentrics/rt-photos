# Step zero results

Run with `npm run step-zero`.

## HEIC, GitHub CI, 8 December 2026

[Run 48000090737](https://github.com/neogentrics/rt-photos/actions/runs/48000090737). The picture is our own: a 480 × 400 HEIC made of four HEVC tiles.

| Where | The computer's own decoder |
|---|---|
| macOS | **Decoded**, and all four colour blocks came out in place |
| Windows, from source and installed | None offered; the app said so |
| Linux (Ubuntu) | None offered; the app said so |

Tile placing, cropping, turning and colour profiles are checked on every system with a stand-in for the decoder, which says nothing about decoding. No photo from a phone has been tried.

## The app with the sandbox on, GitHub CI, 7 December 2026

[Run 47994752308](https://github.com/neogentrics/rt-photos/actions/runs/47994752308). All 14 app tests passed in each row, with no `--no-sandbox`.

| Where | What the sandbox test saw for the viewing process |
|---|---|
| Windows, run from source | sandboxed, integrity level "untrusted" |
| Windows, installed by the installer | sandboxed, integrity level "untrusted" |
| macOS | sandboxed |
| Linux (Ubuntu) | under a seccomp filter (mode 2). CI gives Electron's sandbox helper its root ownership first |

Also shown by those tests, with the sandbox on: a looping picture is stopped by the memory limit and by the time limit, a crash **made on purpose** is recovered from, and a picture full of web links sends nothing. The portable file opened a picture.

Not shown: a real picture that crashes the engine, what a taken-over viewing process could reach, or anything on a person's own desktop. The machines are GitHub's test servers.

Playwright adds `--no-sandbox` on Linux by itself unless told not to; the first CI run caught this because the sandbox test failed.

## Linux x64, 7 December 2026 (Electron 45.6.1, Chromium 156)

A virtual machine with no GPU, on a virtual display.

**The sandbox was not exercised.** Electron's sandbox helper is not set up on that machine and the probe would not start with the sandbox on, so it was run by hand with `--no-sandbox`. The app tests ran the same way (`RPHOTOS_TEST_NO_SANDBOX=1`). Nothing on this machine says anything about the sandbox; the CI run above does. No app code, script or build turns the sandbox off.

| Test | Result |
|---|---|
| JPEG XL, real decode of a sample | Works, built into the engine |
| AVIF, real decode of a sample | Works |
| Engine says it decodes | JPEG, PNG, GIF, WebP, AVIF, JPEG XL, BMP |
| Engine says it does not | TIFF, HEIC, HEIF, QOI (and ICO through this check; ICO and CUR do open as pictures, see the app tests) |
| One HEVC frame, the data inside HEIC | Not decoded ("Unsupported configuration") |

With no GPU, this says nothing about a Linux desktop that has hardware HEVC decoding.

On this machine, with the sandbox off, the app tests showed: a picture built to loop forever is stopped by the memory limit, and in a second run by the time limit, and the next picture then opens; a picture full of web links sends nothing.

## Windows x64, 7 December 2026 (Electron 45.5.0, Chromium 156)

| Test | Result |
|---|---|
| JPEG XL, real decode of a sample | Works, built into the engine |
| AVIF, real decode of a sample | Works |
| Engine says it decodes | JPEG, PNG, GIF, WebP, AVIF, JPEG XL, BMP |
| Engine says it does not | TIFF, HEIC, HEIF, QOI (and ICO through this particular check; ICO is still to be tested as a picture) |
| One HEVC frame, the data inside HEIC | Decoded by this PC's hardware |
| The same, software only | Not available |

What it means: JPEG XL needs no add-on on Windows. HEIC looks workable without shipping a decoder, on computers whose hardware or system can decode HEVC. This is one PC and one bare frame, **not yet a real HEIC file**.

Still to do: a real HEIC photo, the full probe on macOS, a Linux desktop with a GPU, the WebAssembly decoders, and a fuller test picture collection.
