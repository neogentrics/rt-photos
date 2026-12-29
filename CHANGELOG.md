# Changelog

What changed in each release of RT Photos. The app shows these after an update (Help, What's New).

## [Unreleased]

## [1.7.0] - 2026-12-28
### In short
- **Print.** File, Print (Ctrl+P) puts the picture on one page through your system's print box.
- **Set as wallpaper.** Put the picture on your desktop from the File menu.
- **Linux shows the app's icon** in menus and the dock, instead of a plain gear.

### Added
- File, Print: turned as you see it, or the part you chose while cropping. A wide picture starts on a sideways page. On Linux with no printer set up, the app says so (the system's box cannot open).
- File, Set as Wallpaper: Windows, macOS, and on Linux GNOME, KDE, Cinnamon and MATE; the item is left out on other desktops. The app keeps a copy of the picture in its own folder for this.

### Fixed
- Linux: the app had no icon in menus and the dock (issue #46).

## [1.6.0] - 2026-12-26
### In short
- **Share a picture without its hidden information.** Save a Copy As can copy a JPEG, PNG or WebP without camera, date, location and other notes, and without re-saving the picture.
- **Crop.** Keep just the part you want, saved as a copy.
- **A whole folder at once.** Save copies of every picture, cleaned or in another format or size.

Your originals are never changed.

### Added
- File, Save a Copy As: "The same file, without hidden information". The colour profile and which way up stay. A second picture or short clip tucked into the file (such as a phone's HDR layer or motion clip) is left out too.
- File, Crop and Save a Copy (X). Drag the handles or draw a new rectangle; arrows move it and Shift+arrows size it.
- File, Save Copies of the Folder: every picture into a folder you choose, with a Stop button. A name that is already there gets a number; nothing is written over.

## [1.5.0] - 2026-12-26
### In short
- **Camera RAW photos open at full size.** Where the camera stored only a small picture in the file, RT Photos shows it at once, then develops the photo itself and swaps it in.
- **The newest look**, shared with the other Recon Towers apps.

### Added
- Full-size camera RAW, using LibRaw 0.22.3. It runs on your computer, in its own process, and your file is not changed. It takes a few seconds, and longer for Fujifilm files. The developed photo uses the camera's colour balance, and can look a little darker or flatter than the camera's own picture.
- Photos over 62 megapixels, and files LibRaw can't develop (including DNG files with lossy or Deflate compression), still show the picture stored in the file. In Compare, a photo that takes too long to develop does the same.

### Changed
- Takes recon-theme v0.14.1 and recon-core v0.11.2.

## [1.4.1] - 2026-12-26
### In short
- **Canon CR3 photos now show their camera details.** Date taken, camera, lens and settings appear under Information.
- **The Theme window matches the others**, and the update check says so when GitHub is too busy to answer.

### Fixed
- A Canon CR3 file showed only its size under Information, with no date, camera, lens or settings.
- When GitHub was busy, checking for updates did not say so.

### Changed
- The Theme window now opens in the middle of the app with its own Close button, sized like About and Help (recon-theme v0.13.1), and What's New wears the chosen theme (recon-core v0.11.1).

## [1.4.0] - 2026-12-24

### In short
- **Tidy a folder without leaving the app.** Rename, Move to Folder, Copy to Folder and Move to Recycle Bin (Trash on Mac and Linux), under File. Nothing is ever written over, and nothing is deleted for good.
- **Compare two pictures side by side.** Press C. Zoom and drag move both.
- **Bigger windows.** About and Help now use the app's window, like Theme.
- **Support us on Patreon.** A button in About opens our Patreon page in your web browser. Nothing in the app is locked behind it.

### Added
- Rename (F2), Move to Folder, Copy to Folder, and Move to Recycle Bin or Trash (Delete; Command+Delete on Mac). Trash asks first. A phone photo's clip beside it goes along. A file that is already there is never replaced.
- Compare: two pictures of the folder side by side, stepped through on their own and zoomed and dragged together (C).
- About has a “Support us on Patreon” button. It opens patreon.com/ReconTowersSoftware in your normal browser.

### Changed
- About, Help and the Theme window are one size, taken from the app's window, using the shared theme (recon-theme v0.13.0).

## [1.3.0] - 2026-12-24

### In short
- **All your pictures at once.** Press G to see the whole folder as a grid, sort it and find by name. Nothing in the folder is changed.
- **New colours.** 14 colour families, with Light, Dark or Auto chosen on its own.
- **The looks are drawn again**, so the bars look quite different in several of them.

### Changed

- The colours are now 14 families, each with a light and a dark version, and Light, Dark or Auto is chosen apart from them (recon-theme 0.12.0). A theme that was taken out is replaced by its family, and you are told once.
- The looks are drawn again, with rounded corners; bars look quite different in Metallic, Neon Glow, Retro CRT, Holographic and Carbon.
- The Theme button is the one every Recon Towers app has.

### Added

- All the pictures in the folder at once (G, or View, All Pictures in Folder): sort by name, date changed, size or type, and find by part of a name. Nothing in the folder is changed.

### Fixed

- In a narrow window the theme menu no longer covers the Theme button.

## [1.2.2] - 2026-12-24

### In short

Help, Theme and About are now one size and grow with the window.

### Fixed

- Help, Theme and About take their size from the window, so they use a large or full screen, and match each other.
- About opens inside the window, in the theme you chose.

## [1.2.1] - 2026-12-24

### In short
- The Open box now starts in the folder of the picture you are looking at.
- A click outside the Save a Copy box or the default viewer box closes it, as Help already did.
- About names Recon Towers Software.

### Fixed
- The Open box started in the home or Downloads folder instead of beside the picture on screen.
- Save a Copy and “Make RT Photos the default” stayed open when clicking outside them.
- About said “Recon Towers Dev Department”; the public name is Recon Towers Software.

## [1.2.0] - 2026-12-24

### In short
- **More file kinds.** Camera RAW previews, Photoshop, Krita and other artist files.
- **Save a copy** as JPEG, PNG or WebP (Ctrl+S), copy a picture, and a slideshow (S).
- **Know your picture.** Information panel (I), thumbnail strip (T), recent pictures.
- **Help** with topics (F1), and RT Photos is in your system’s “Open with” list.

### Added
- Camera RAW files (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2 and others), showing the preview the camera stored.
- Photoshop PSD and PSB, Krita, OpenRaster, Sketch and Procreate files, showing their flattened picture.
- Mac icons (ICNS), Radiance HDR, OpenEXR and DDS.
- File, Save a Copy As: JPEG, PNG or WebP, turned as shown, full size or smaller. The original is never changed.
- Copy Picture, and a slideshow of the folder.
- A thumbnail strip for the folder (T), off until asked for.
- An information panel: size, date, camera, settings and location from the picture’s own notes.
- A help centre with topics: getting started, keys, file types, looks, privacy and troubleshooting.
- Recent pictures, Close Picture, and Theme and Look in the menus. The recent list can be cleared or turned off.
- A Play clip button for motion photos and Live Photos. Nothing plays by itself.
- Colour profiles in TIFF files are applied.
- RT Photos in the “Open with” list of Windows, Linux and macOS, and File, Make Default Viewer.
- This window.

## [1.0.2] - 2026-12-23

### In short
- **Theme picker fixed.** Even colour cards, and looks and typefaces in a grid.
- **Looks you can see.** Most looks could hardly be told apart from Solid.

### Fixed
- The Theme picker’s layout.
- Looks that could hardly be seen, and High Contrast buttons without an outline.

## [1.0.1] - 2026-12-23

### In short
- **The menu bar stays.** It no longer disappears after full screen.
- **Fedora.** There is now an .rpm package.

### Fixed
- The menu bar disappearing after leaving full screen (Windows).
- The AppImage no longer needs libfuse2.

## [1.0.0] - 2026-12-22

### In short
- **The first release.** One safe picture viewer for Windows, Linux and macOS.
