'use strict';
// What the readers of the plain picture formats (QOI, TGA, PNM, TIFF) share. Each reader is plain JavaScript that runs in the
// sandboxed viewing window, takes the file's bytes and gives back red, green, blue and alpha numbers. Every number in a file
// is untrusted: sizes are claimed before any memory is taken, every read is bounds-checked, every loop moves forward, and
// anything wrong throws a PictureError whose message is fit to show.
(function (root) {
  const SIDE = 65535;

  class PictureError extends Error {}
  const need = (ok, what) => { if (!ok) throw new PictureError(what); };

  /** The picture says it is this big: is that a size, and one we allow? Done before any memory is taken. */
  function claim(width, height, maxPixels, label) {
    need(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0, `This ${label} file is damaged: its size is not a real size.`);
    need(width <= SIDE && height <= SIDE && width * height <= maxPixels, `This picture is ${width} × ${height} pixels, which is over the safety limit.`);
  }

  /** Memory for the finished picture. */
  function pixels(width, height) {
    try { return new Uint8ClampedArray(width * height * 4); } catch { throw new PictureError('There isn’t enough memory to show this picture.'); }
  }

  /** Unpacks deflate ('deflate-raw') or zlib ('deflate') data, never past `most` bytes. */
  async function inflate(bytes, most, form) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(form)).getReader();
    const parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > most) { await reader.cancel(); throw new PictureError('This file unpacks to more than it says it holds.'); }
      parts.push(value);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }

  /** Linear light (as HDR and EXR keep it) to a screen's 0 to 255: true up to 0.8, brighter values eased in under white. */
  function shade(v) {
    if (!(v > 0)) return 0;
    const x = v <= 0.8 ? v : 0.8 + 0.2 * (1 - Math.exp(-(v - 0.8) / 0.2));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  }

  const api = { PictureError, need, claim, pixels, inflate, shade, SIDE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Raster = api;
}(this));
