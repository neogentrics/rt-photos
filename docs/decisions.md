# The owner's decisions

Asked and answered 7 December 2026; all eight are answered. Each has six choices: A to D are real, **E** is "something else, and I'll say what", **F** is "none of these / leave it for now". The recommended choice is marked. Reasons are in the [design note](design-note.md).

## 1. What is it built with?
**Answer: A.**
- **A. Electron and plain JavaScript, like your other apps. (Recommended)** Shared looks and installers work as they are, and the most-tested picture decoders come free. Cost: a big download.
- **B. Tauri (small, written in Rust).** Smaller, but it uses each system's web engine, so formats differ between computers.
- **C. A fully native Rust app.** Fastest and tightest. Cost: much more work, and your shared looks don't carry over.
- **D. C# and Avalonia, like Media Player.** Cost: we'd have to bring every decoder ourselves.
- **E. Something else.**
- **F. None.**

## 2. iPhone photos (HEIC), which are patented
**Answer: A. He also said a decoder can be added for computers without one. Plan: point to the system's own first; one of ours only after a legal check.**
- **A. Use the computer's own decoder; ship none. (Recommended)** Lowest patent risk. Cost: on some computers, mostly Linux and older PCs, HEIC won't open, and the app says so.
- **B. Ship our own decoder.** Opens everywhere. Cost: real patent exposure; ask a lawyer first.
- **C. Offer it as a separate download the person chooses.** Opens everywhere after one step. Likely does not remove the patent question.
- **D. Leave HEIC out.** No risk, but the most common new phone format won't open.
- **E. Something else.**
- **F. None: decide after step zero's test.**

## 3. Viewer or photo library?
**Answer: A.**
- **A. A viewer first; a library later as 2.0. (Recommended)** Useful soon, and no database of your pictures until you want one.
- **B. A viewer only, for good.**
- **C. A library from the first release.** Much longer to 1.0.
- **D. A viewer here and a separate library app later.**
- **E. Something else.**
- **F. None.**

## 4. How much editing?
**Answer: A.**
- **A. Rotate, crop, resize, convert and remove location, always saved as a copy. (Recommended)**
- **B. None: view only.** Safest and smallest.
- **C. A, plus brightness and colour.**
- **D. A full editor.** A different and far bigger app.
- **E. Something else.**
- **F. None.**

## 5. Camera RAW files
**Answer: A.**
- **A. Show the built-in preview in 1.2, full decoding in 1.3. (Recommended)**
- **B. Full decoding in 1.0.** Delays the first release.
- **C. Preview only, for good.**
- **D. No RAW.**
- **E. Something else.**
- **F. None.**

## 6. Checking for updates
**Answer: A.** (19 December: the owner asked that every app update the way RT Markdown Reader does. After the yes, an installed Windows copy and the Linux AppImage download the update in the background and offer Restart to update; the portable file, the .deb and the Mac app are told and sent to the releases page. The question is still asked first, and nothing goes online before the yes.)
- **A. Ask once on first start, and recommend yes. (Recommended)** Nothing goes online without your yes, and you hear why security updates matter here.
- **B. On from the start, with a switch to turn it off.**
- **C. Only when you press Check for Updates.**
- **D. Never: you download new versions yourself.**
- **E. Something else.**
- **F. None.**

## 7. The icon
**Answer: D, 7 December 2026.** Saved as `build/icon.svg` and `build/icon.png`.
Drawings are in [brand/icon-options](brand/icon-options/), side by side in `sheet.png`.
- **A. One photo print: mountains under a gold moon.** Reads clearly even when tiny.
- **B. A fan of three prints.** Says "many kinds of picture".
- **C. A window onto a night view.** Says "opens anything".
- **D. A gallery frame under a picture lamp. (Recommended)**
- **E. Something else.**
- **F. None: draw new ones.**

## 8. The GitHub repository
**Answer: A.**
Created 7 December 2026.
- **A. Create `neogentrics/ReconPhotos` now: public to read, proprietary, invitation-only, like the siblings. (Recommended)** Your work is backed up.
- **B. Private until the first release.**
- **C. Private for good.**
- **D. Keep it only on this computer for now.**
- **E. Something else.**
- **F. None.**
