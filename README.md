# RT Photos

One safe picture viewer for Windows, macOS and Linux, for every common and new photo type. Works offline, no telemetry; it checks for new versions only if you say it may.

**Version 1.4.1.** Downloads for Windows, Linux (`.deb`, `.rpm` for Fedora, AppImage) and macOS are on the [releases page](https://github.com/neogentrics/rt-photos/releases). Windows: 10 version 22H2 (build 19045) or later, 64-bit; Windows Server is not supported. Tested automatically on all three; the Linux and macOS builds have not been used by a person yet.

It opens and zooms a picture, shows a folder as a grid, compares two pictures side by side, saves copies in other formats, and renames, moves or copies a picture or puts it in the Recycle Bin or Trash. It never changes what is inside a picture file, never writes over one, and never deletes one for good.

RT Photos is part of the RT Essentials family, with RT Calculator and RT Media Player.

To run it: `npm ci`, then `npm start`. Tests: `npm test`, and `npm run test:app` (needs a display). The Windows files: `npm run dist:win`.

## Screenshots

Taken on Linux from the real app (`node scripts/make-screenshots.cjs`), with pictures drawn for this page.

| | |
|---|---|
| ![A picture open in the Recon colours, dark](docs/screenshots/viewer-dark.png) | ![A picture open in the Recon colours, light](docs/screenshots/viewer-light.png) |
| ![The message for a kind it cannot open yet](docs/screenshots/cannot-open.png) | ![The Crystal look in the Ocean colours](docs/screenshots/crystal-blue.png) |
| ![The Theme pop-up: light, dark or auto, the colour families, the looks and the typefaces](docs/screenshots/theme-picker.png) | |

- [Roadmap](ROADMAP.md): every version and feature
- [Design note](docs/design-note.md): how it works, formats, licences, safety
- [Open decisions](docs/decisions.md)

Proprietary software: the source is public to read, not to reuse. See [LICENSE](LICENSE), [CONTRIBUTING](CONTRIBUTING.md), [SECURITY](SECURITY.md) and [SUPPORT](SUPPORT.md).
