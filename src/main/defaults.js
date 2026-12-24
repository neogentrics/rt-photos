'use strict';
// Making RT Photos the default viewer, only when the person asks. Each system keeps that choice its own way:
// Windows lets only the person make it, on its own Default apps page; Linux takes it from xdg-mime; macOS from Finder.
const path = require('node:path');

// The kinds the installers register, in the groups a person thinks in. SVG is left out of the first tick: browsers and
// drawing programs are usually what people want for it.
const KINDS = [
  ['jpeg', 'JPEG', ['image/jpeg']], ['png', 'PNG', ['image/png']], ['gif', 'GIF', ['image/gif']], ['webp', 'WebP', ['image/webp']],
  ['avif', 'AVIF', ['image/avif']], ['jxl', 'JPEG XL', ['image/jxl']], ['heic', 'HEIC', ['image/heic', 'image/heif']],
  ['tiff', 'TIFF', ['image/tiff']], ['bmp', 'BMP', ['image/bmp']], ['ico', 'Icon', ['image/vnd.microsoft.icon']], ['svg', 'SVG', ['image/svg+xml']],
  ['other', 'QOI, TGA and PNM', ['image/qoi', 'image/x-tga', 'image/x-portable-pixmap', 'image/x-portable-graymap', 'image/x-portable-bitmap', 'image/x-portable-anymap', 'image/x-portable-arbitrarymap']],
  ['raw', 'Camera RAW', ['image/x-canon-cr2', 'image/x-canon-cr3', 'image/x-nikon-nef', 'image/x-nikon-nrw', 'image/x-sony-arw', 'image/x-adobe-dng', 'image/x-fuji-raf', 'image/x-olympus-orf', 'image/x-panasonic-rw2', 'image/x-pentax-pef', 'image/x-samsung-srw']],
  ['art', 'Photoshop, Krita and OpenRaster', ['image/vnd.adobe.photoshop', 'image/openraster', 'application/x-krita']],
  ['games', 'Mac icons, HDR, EXR and DDS', ['image/x-icns', 'image/vnd.radiance', 'image/x-exr', 'image/vnd-ms.dds']],
];
const TICKED = ['jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'tiff', 'bmp'];

/** How this copy can be made the default: { way, kinds? }. */
function offer({ platform, packaged, env, execPath }) {
  if (platform === 'darwin') return { way: 'finder' };
  if (platform === 'win32') return { way: packaged && !env.PORTABLE_EXECUTABLE_FILE ? 'windows' : 'windows-portable' };
  // An AppImage, or a run from the source, has no entry in the desktop's list of programs for xdg-mime to name.
  if (!packaged || env.APPIMAGE || !execPath.startsWith('/opt/')) return { way: 'linux-none' };
  return { way: 'linux', kinds: KINDS.map(([id, label]) => ({ id, label, ticked: TICKED.includes(id) })) };
}

/** The Windows page where the choice is made, opened on this app when the installer registered it. */
const windowsPage = (way, name) => (way === 'windows' ? `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(name)}` : 'ms-settings:defaultapps');

/** What xdg-mime is run with, from the ids ticked; only kinds from our own list get through. Null when none do. */
function xdgArgs(ids, execPath) {
  const types = KINDS.filter(([id]) => ids.includes(id)).flatMap(([, , mimes]) => mimes);
  return types.length ? ['default', `${path.posix.basename(execPath)}.desktop`, ...types] : null;
}

module.exports = { KINDS, offer, windowsPage, xdgArgs };
