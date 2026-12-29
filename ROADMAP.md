# RT Photos roadmap

One safe picture viewer for Windows, macOS and Linux. This file is the master list of every version and feature. The online roadmap page is built from it (`node docs/roadmap-page/build.mjs`), so change this file first.

Marks: `[ ]` planned, `[~]` being built, `[x]` done, `[?]` proposed and not yet agreed. Versions up to 2.0 follow [the owner's decisions](docs/decisions.md). The aim is one app for everything to do with pictures; 2.1 onward is a first list for the owner to keep, cut or reorder. No dates are promised.

## v0.1 | Step zero: prove it
Status: being built
Goal: Measure before building. Nothing is released.

- [~] Test which formats the app's own engine (Chromium) opens on Windows, macOS and Linux, JPEG XL included (the v0.2 formats open on all three in CI; the full probe has not run on macOS)
- [~] Test HEIC through the computer's own HEVC decoder on all three systems (a tiled test file decodes in macOS CI; Windows: one bare frame on one PC; none in Windows or Linux CI)
- [~] Prove the sandbox: a crashing or looping picture cannot take the app down or reach the network (CI, sandbox on, all three systems: looping stopped, a forced crash recovered, nothing sent; no real crashing picture tried yet)
- [~] Collect test pictures we are allowed to keep, including broken and hostile ones (small ones of our own so far)

## v0.2 | Alpha: the safe viewer
Status: being built
Goal: Open the everyday pictures, safely. Ticked items are proven by automatic tests on Windows, macOS and Linux; no person has tried them on Windows or macOS yet.

- [x] Open JPEG, PNG, animated PNG, GIF, WebP, AVIF, BMP, ICO, CUR and SVG
- [x] Open JPEG XL
- [~] Open by double-click, drag and drop, or the Open button (drag and drop, Open, and a file given to the installed app are tested; a real double-click has not been tried)
- [x] Next and previous picture in the same folder
- [x] Zoom, pan, fit to window, actual size, full screen
- [x] Rotate the view (the file is not changed)
- [x] Tell the format from the file's contents, not its name
- [x] Size, memory and time limits on every picture
- [x] No network access from the viewing window
- [x] A plain message when a picture can't be opened, saying why
- [x] Shared Recon looks from recon-theme, light and dark
- [x] Windows installer and portable file
- [x] Menu bar (File, View, Go, Help), with the supported file types and the version

## v0.3 | Beta: the new formats
Status: being built
Goal: Open what other viewers don't.

- [~] HEIC and HEIF (iPhone and many Android phones) (a tiled test file really decodes on macOS; not yet shown on Windows or Linux, and no phone photo tried)
- [x] If the computer has no HEIC decoder, say so and show how to add the system's own (the advice itself has not been tried)
- [x] TIFF, including files with several pages (plain, LZW, Deflate, PackBits and JPEG packing; strips and tiles; 1 to 16 bits; black-and-white, grey, palette, RGB and RGB with see-through; either byte order; the way-up tag; page buttons, `[` and `]`. Not yet, and said so on screen: BigTIFF, CMYK, Lab, fax packing, old JPEG packing, decimal samples. Colour profiles are not applied yet. JPEG packing is tested in the app only, since it uses the window's own JPEG decoder)
- [x] QOI, TGA and the PNM family (QOI; TGA plain or run-length, colour-mapped, grey, 15 to 32 bits, any corner to start; PBM, PGM, PPM in text or bytes up to 16 bits, and PAM. Not yet: PFM, the floating-point kind). Our own readers, from the published descriptions; no outside code
- [x] Take recon-theme v0.5.0, as the owner asked on 8 December: `buttons.css` is linked after our own styles and the looks, our button names (`.tb-btn`, `.tb-primary`) are the ones it knows, and Crystal is the fourth look. A test measures every button in every theme and look from a picture of the real window (3:1 against the bar, words 4.5:1, each with a 0.2 margin); the one-theme Colour-safe/Sapphire switch is not offered, as the app has no Colour-safe setting. No release goes out without it (see `docs/app-suite.md` in rt-markdown-reader, "Theme v0.5.0")
- [~] Correct colours from the picture's colour profile (HEIC, tested with a stand-in decoder; HEIC opened on Windows with a real phone photo, 22 December)
- [~] Correct way up from the camera's rotation tag (HEIC, tested with a stand-in decoder; TIFF, tested in the real window)

## v1.0 | First release
Status: released (owner's call, 22 December: the checks that need a person on each system and a screen reader are done after release, on his devices)
Goal: The first official release: opens everything on the list safely, on all three systems, and is good enough to use every day. The owner moved the thumbnail strip, info panel and default-viewer offer to v1.1 on 9 December so this comes out sooner.

- [~] Linux and macOS builds (pass every automatic test installed, sandbox on; no person has used them yet: the owner does it after 1.0)
- [x] The standard Recon update card, with the update question on first start
- [~] Help, keyboard shortcuts and screen-reader labels (shortcuts and file types are under Help, every button has a name; not yet tried with a real screen reader: the owner does it after 1.0)
- [x] Automated hostile-file testing of every decoder before release (the readers we wrote, QOI, TGA, PNM and TIFF, the HEIC reader, the header reader and the decoders inside Chromium: cut, scrambled and lying files, in unit tests in CI on all three systems and in the real window; the computer's own HEVC decoder is not ours to test)
- [x] Third-party notices for every decoder (the ones we wrote, and each decoder inside Chromium for our picture types, named with its licence read from Electron's own licence file; a test fails if one goes missing or a licence file loses one)

- [x] recon-theme v0.6.0: Neon Glow, Matte, Retro CRT, Holographic and Carbon, and the approved icons
- [x] A `.sha256` beside the Windows portable file; a portable copy knows it is one and doesn't update itself

## v1.1 | Comforts and phone photos
Status: released in 1.2.0 (24 December); the unticked items follow in a later version
Goal: Make it nicer for every day, and show what modern phones actually save.

- [x] Offer to be the default viewer for chosen file types (moved from v1.0; File, Make Default Viewer. Windows and macOS keep the choice to themselves, so there the app takes the person to it. Not yet tried on an installed copy)
- [x] Appear in each system's "Open with" list and open a picture by double-click, with the file types registered by the installers (moved from v1.0 on 19 December; an old install's file types must not be disturbed)
- [x] Correct colours from the colour profile for TIFF, and finish it for HEIC (moved from v1.0; HEIC with a real phone photo was tried on Windows, the rest with test pictures)
- [ ] Build the add-on decoders to WebAssembly and measure size and speed (moved from v0.1)
- [x] Thumbnail strip for the open folder (moved from v1.0)
- [x] Info panel: size, date, camera, settings and location, read on your computer (moved from v1.0)
- [ ] Ultra HDR photos, in HDR on screens that can
- [ ] HDR gain maps in PNG and iPhone HEIC
- [x] Android motion photos: play the short clip (tested with made-up files; not yet with a real phone photo)
- [x] iPhone Live Photos: pair the picture with its clip (tested with made-up files; an HEVC clip needs the computer's decoder)
- [ ] Bursts shown as one stack
- [x] Help centre (issue #23)
- [x] Close Picture, recent pictures, Theme and Look in the menus (issue #26)

## v1.2 | Camera and artist files
Status: released in 1.2.0 (24 December); the unticked items follow in a later version
Goal: See inside the big files without the big programs.

- [~] Camera RAW preview (CR2, CR3, NEF, NRW, ARW, DNG, RAF, ORF, RW2, PEF, SRW): the largest JPEG the camera stored in the file, the right way up (tried on 26 December with free sample files from a Canon CR2 and CR3, Nikon, Sony, Fujifilm and Pentax DNG camera; the other kinds and a sideways photo not yet)
- [x] Photoshop PSD and PSB, flattened picture (8 and 16 bits; RGB, grey, palette, CMYK; checked against files ImageMagick wrote, not yet one from Photoshop. Not yet: Lab, 1-bit, 32-bit)
- [~] Krita and OpenRaster preview (tested with made-up packages; not yet with files from Krita or GIMP)
- [x] ICNS, EXR, Radiance HDR and DDS (ICNS: its PNG sizes. EXR: scanline files, unpacked, RLE or ZIP; not yet PIZ, tiled or the lossy kinds. DDS: DXT1 to DXT5, BC4, BC5 and plain; not yet BC6H or BC7. ICNS is tested with a made-up file, the others against ImageMagick's)
- [~] View other editors' files by their flattened picture or built-in preview (issue #25): Sketch and Procreate done (made-up packages). Not yet: GIMP (.xcf), Paint.NET (.pdn), Affinity, Clip Studio Paint, Illustrator; these need sample files from the programs

## v1.3 | The grid and the new look
Status: released in 1.3.0 (24 December)
Goal: See a whole folder at once, in the colours and looks every Recon Towers app has.

- [x] All the pictures in the folder as a grid, sorted by name, date changed, size or type and found by part of a name (the first part of folder view)
- [x] recon-theme v0.12.0: 14 colour families, Light, Dark or Auto, the shared Theme button and the redrawn looks

## Full RAW (a release of its own, numbered when it ships)
Status: developing shipped in 1.5.0; the two below are planned
Goal: Develop the RAW data, not just the preview.

- [~] Full RAW decoding (1.5.0): LibRaw, only where the stored picture is smaller than the photo; tried on real Sony and Fujifilm sample files, on Linux; not yet with a sideways photo or a real file over 26 megapixels
- [ ] Exposure and white balance for viewing
- [ ] Histogram and clipped-highlight marks

## v1.4 | Folder view and tidying
Status: released in 1.4.0 (24 December), except sorting by camera
Goal: Sort a folder of pictures without leaving the app.

- [x] Grid view (in 1.3.0)
- [~] Sort and filter by name, date, size, type and camera (in 1.3.0 except camera)
- [x] Rename, move, copy, and delete to the Recycle Bin or Trash
- [x] Compare two pictures side by side

## v1.5 | Simple fixes
Status: built as 1.6.0 except the metadata editor, which waits for the shared module (full RAW took the number 1.5.0)
Goal: Small changes that never touch the original.

- [~] Rotate, crop and resize, saved as a copy (1.6.0; the open picture is never written over)
- [?] Enlarge a picture with a good classic method (Lanczos), no AI: smooth and sharp, but it cannot invent detail that was never there
- [~] Convert to JPEG, PNG, WebP or AVIF (issue #27: JPEG, PNG and WebP through Save a Copy As. AVIF needs an encoder the app does not have)
- [ ] Metadata viewer and editor: see a picture's metadata and change creator, title, copyright and the like, so whoever opens it knows whose file it is (shared recon-core module; Press builds it first, Photos adds the image fields)
- [~] Metadata scrubber (1.6.0: JPEG, PNG and WebP, without re-saving; other kinds through Save a Copy As, which carries no notes; not yet tried with photos straight from a phone)
- [~] Do any of these to many pictures at once (1.6.0: the whole folder, cleaned or re-saved and resized; not crop)

## v1.6 | Show and share
Status: built as 1.7.0, not yet released
Goal: Get pictures onto a screen or paper.

- [x] Slideshow (S; 3, 5 or 10 seconds; Esc ends it)
- [~] Print (1.7.0; one picture to a page; tried on Linux with a pretend printer)
- [x] Copy picture to the clipboard (Ctrl+C)
- [~] Set as wallpaper (1.7.0; tried on Linux GNOME; not yet on Windows or Mac)

## v1.7 | Cut out a background (no AI)
Status: proposed
Goal: Take the background off a picture with colour and contrast alone: no AI, no model, nothing leaves the computer. Idea from the owner's friend Rahat, who tests on a Mac. Plans only; it comes after the alpha work (v0.2, v0.3) and recon-theme v0.5.0, and uses the save-as-copy of v1.5. See [the design note](docs/design-note.md#cutting-out-a-background-without-ai).

- [?] Click to sample the background colour, as many samples as needed, with a tolerance slider
- [?] Fill outward from the edges, or key out the colour across the whole picture, measured in a perceptual colour space (OKLab), not plain RGB
- [?] Contrast guard: the cut stops at strong edges
- [?] Clean-up: feather, grow or shrink, remove specks, fill holes
- [?] Remove the old background's colour from edge pixels, so no halo
- [?] A simple erase and restore brush for touch-up where colour alone fails
- [?] Live preview on a checkerboard, with undo
- [?] Save as a PNG with transparency; the original is never changed
- [?] Works the same on Mac, tested there by Rahat

## v2.0 | Library
Status: planned
Goal: Your whole collection, kept on your own computer. Needs the owner's yes.

- [ ] Albums, tags and star ratings
- [ ] Search by date, camera and tag
- [ ] Find duplicates
- [ ] Import from a phone or camera card

## v2.1 | Adjust
Status: proposed
Goal: Make a photo look right, with the original left alone.

- [?] Brightness, contrast, colour and white balance
- [?] One-press auto fix and straighten
- [?] Undo history, with edits kept apart from the original

## v2.2 | Mark up
Status: proposed
Goal: Point things out without another app.

- [?] Arrows, boxes, text and highlighter
- [?] Blur or black out private parts
- [?] Take a screenshot and mark it up

## v2.3 | Pages and scans
Status: proposed
Goal: Handle photographed paper.

- [?] Straighten and clean a photographed page
- [?] Copy the text out of a picture
- [?] Save pictures together as a PDF
- [?] Show what differs between two pictures

## v2.4 | Make things
Status: proposed
Goal: Build new pictures from old ones.

- [?] Collage and contact sheet
- [?] Make an animation from pictures, or split one into frames
- [?] Stitch a panorama
- [?] Size presets for book covers and social posts

## v2.5 | Smart tools on your computer
Status: on hold by the owner, 26 December 2026 (no local AI model support for now)
Goal: Local models only; nothing is uploaded.

- [?] Find similar pictures
- [?] Remove the background with a model, as a second way for hard pictures (the no-AI cut-out comes first, in v1.7)
- [?] Remove small unwanted objects
- [?] Enlarge a small picture with a model that adds believable detail (the classic enlarge in v1.5 comes first; the model and its licence go to the owner before use)

## v3.0 | Full editor
Status: proposed
Goal: A big build: everything in one app.

- [?] Layers, selections and brushes
- [?] Open and save layered Photoshop files
- [?] Text and shapes on their own layers

## Later ideas
- [ ] Our own optional HEIC add-on, only after a legal check
- [ ] HEIC support in ReconOS for its Photos app
- [ ] Read the text in a picture (ReconOS Photos already does this)
- [ ] A phone version
- [ ] Share the decoders with ReconOS Photos and other Recon apps
- [ ] Use the shared spelling and language module for tags
- [ ] Open pictures inside ZIP and comic archives
- [ ] "Open in RT Photos" from the other Recon apps, shown only when Photos is installed (after Photos is at 1.0; a plan only, nothing is built until the owner says)
- [ ] Link all the installed Recon apps on first launch, asking once (after 1.0; shared code in recon-core; a plan only)
- [ ] Leave the small "installed" file the other Recon apps look for (comes with the two items above)
- [ ] Phase the old `Recon Photos` install folder out through an update. A later release, tested on its own, and not part of 1.0: until then an old install keeps its folder, its app id and its shortcuts, and updates in place (decided by the owner, 19 December). Proposed design:
  - The old-id build, once it is running the update, works out the new place (the RT Photos folder and app id) and only offers the move when nothing is open (the person says yes; nothing happens silently).
  - Move while closed: a small helper copies the app files to the new folder, writes the new install's registry entries and uninstaller, and only when every file is checked (size and hash) does it switch the shortcuts (Start menu, desktop, and a pinned taskbar shortcut where Windows lets us) and the "Open with" entries to the new place.
  - The old folder is renamed, not deleted, until the new copy has started once and said it is well; then the old entry is removed from Apps and the old folder deleted. If anything fails at any step, the old install is put back exactly as it was (the rename is undone, the shortcuts are re-pointed at the old exe) and the person is told in one line.
  - Settings are copied, never moved, as they already are on first start of RT Photos (`src/main/migrate.js`).
  - Tests, each on a clean Windows machine: a real old install (the published 0.1.0 installers) updated; an update interrupted at every step (kill the helper after each stage); a locked file; no disk space; shortcuts and Open-with checked before and after; and the side-by-side case where both are installed. macOS and Linux follow the same plan with the app folder and the package name.

## Not planned
- Cloud storage, accounts, ads or telemetry
- Face recognition
- Running scripts or macros found inside any file

## Formats

| Format | Version | Who decodes it | Note |
|---|---|---|---|
| JPEG, PNG, APNG, GIF, WebP, BMP, ICO, CUR | v0.2 | App engine (Chromium) | |
| AVIF | v0.2 | App engine (Chromium) | |
| SVG | v0.2 | App engine, as a picture only | Scripts and outside links never run |
| HEIC, HEIF | v0.3 | Our reader plus the computer's HEVC decoder | May not open on every computer |
| JPEG XL | v0.2 | App engine (Chromium) | Confirmed on Windows; macOS and Linux to test |
| TIFF, QOI, TGA, PNM | v0.3 | Add-on decoders | |
| Ultra HDR, motion photos, Live Photos | v1.1 | App engine plus our reader | |
| Camera RAW preview | v1.2 | Our reader of the built-in JPEG | |
| PSD, PSB, KRA, ORA, Sketch, Procreate | v1.2 | Our readers | Flattened picture or preview only |
| ICNS, EXR, HDR, DDS | v1.2 | Our readers | |
| Camera RAW, full | v1.5 | LibRaw | New cameras need a newer version |

## Changes to this roadmap
- 2026-12-07: First version of the plan.
- 2026-12-07: Owner accepted the recommended choices. Added proposed versions 2.1 to 3.0 toward one app for all picture work.
- 2026-12-07: Step zero on Windows: JPEG XL works in the engine, so it moved to v0.2.
- 2026-12-07: Owner picked icon D, the gallery frame under a picture lamp.
- 2026-12-07: The Windows installer and portable file moved from v1.0 into the alpha (v0.2), so it can be tried.
- 2026-12-07: Added a menu bar and a list of supported file types to the alpha, after the owner tried it.
- 2026-12-08: Owner has many HEIC photos, so HEIC was started ahead of the rest of v0.3. Our own small reader replaced libheif (see the design note).
- 2026-12-08: Added recon-theme v0.5.0 to v0.3 (the next release must carry it), and the two owner ideas "Open in Recon Photos" and link-all to Later ideas. Plans only.
- 2026-12-09: Added v1.7, cut out a background without AI (idea from Rahat, via the owner). Proposed; plans only.
- 2026-12-23: 1.0.1 fixes the menu bar after full screen (#22), adds the Fedora .rpm and the shared system check, and takes libfuse2 out of what the AppImage needs. Theme picker (#24) waits for recon-theme 0.7.2; Help centre (#23) and menu entries (#26) are planned for 1.1.
- 2026-12-23: 1.0.2 takes recon-theme 0.7.2, which fixes the Theme picker layout (#24) and makes the looks visible.
- 2026-12-09: Upscaling made explicit: classic enlarge in v1.5, model-based enlarge stays in v2.5.
- 2026-12-09: Owner moved the default-viewer offer, thumbnail strip and info panel from v1.0 to v1.1, so the first official release comes sooner.
- 2026-12-16: Owner asked for a metadata editor and scrubber in the apps that edit files; added to v1.5 (recorded only, bugs come first).
- 2026-12-18: Renamed the app to RT Photos, joining RT Calculator and RT Media Player in the RT Essentials family (owner's decision). New product name, install folder, app id and settings folder, so it installs fresh and an old Recon Photos 0.1.0 alpha has to be uninstalled by hand (said on the installer's first page and in the release notes). Repository is now `neogentrics/rt-photos`. recon-core and recon-theme keep their names. Goes out as 0.2.0-alpha.1. On 19 December the owner changed the plan (and a second build, keeping the old id and names, updates an old install in place; each release carries both): nobody is asked to uninstall; an existing Recon Photos install keeps its folder, app id and shortcuts and updates in place, a fresh install uses the RT Photos folder and app id, and both work side by side. Settings are copied to the new folder on first start, never moved. Phasing the old folder out is a separate later item.
- 2026-12-22: Owner rule: every app updates like RT Markdown Reader. 0.2.0-alpha.2 takes recon-core's shared updater: after the yes, installed copies download in the background and offer Restart to update. Old installs keep their folder (their own update file); phasing the old folder out is a later release: move while the app is closed, roll back on failure, shortcuts re-pointed (not in 1.0).
- 2026-12-22: 0.2.0-alpha.2 also takes recon-theme v0.7.0 (owner: every app in its very next update): the shared picker replaces our theme menu (colours, look and typeface separate), six bundled open typefaces, add-your-own font, backdrop and picker style sheets. The full-window screens need no class=screen here: the window is one viewer. Not in this release: the Customize Theme panel.
- 2026-12-22: Owner tried the alpha 2 installer over an old alpha on a real Windows computer: it updated in place and kept his settings, and a real HEIC phone photo opened. Code signing is not a release blocker for any app until the certificate is bought in January. The owner will use the Linux, macOS and screen-reader checks and real TIFF/QOI/TGA/PNM files after release. 1.0.0 goes out with the update files for Mac and the old-install Linux package added to the release.
- 2026-12-24: 1.1 and 1.2 released together as 1.2.0 (owner: finish the features and move on; hand tests do not hold releases). Saving a copy (from 1.5), the slideshow and copy to the clipboard (from 1.6) came with it.
- 2026-12-24: Takes recon-theme v0.12.0 (owner: fix the theme in all the apps): colour families with Light, Dark or Auto apart, the shared Theme button and the redrawn looks. The shared Preferences and Help buttons are not added yet.
- 2026-12-24: The grid and the new theme ship together as 1.3.0, ahead of full RAW (hub session's call under the owner's standing yes). Full RAW follows as its own release.
- 2026-12-24: 1.4.0: rename, move, copy, Trash and compare; the Support button; recon-theme v0.13.0 window sizes.
- 2026-12-26: 1.4.1: camera details for Canon CR3, found by trying real sample files; takes recon-theme v0.13.1 and recon-core v0.11.1.
- 2026-12-26: 1.5.0: full-size camera RAW with LibRaw (CDDL 1.0), built to WebAssembly; takes recon-theme v0.14.1 and recon-core v0.11.2.
- 2026-12-26: 1.6.0: the simple fixes (crop, clean copy, whole folder). The metadata editor waits for the shared recon-core module.
- 2026-12-28: 1.7.0: print and set as wallpaper; Linux icon fixed. Builds on GitHub are stopped until the owner says so, so 1.5.0 to 1.7.0 wait and may go out together.
