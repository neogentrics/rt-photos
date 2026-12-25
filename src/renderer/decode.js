'use strict';
// A picture's bytes made into something that can be put on screen, for the viewer and for each side of a comparison alike.
window.Decode = (() => {
  /** Why it can't be shown, in words for the person. `pages` is kept when a many-page file failed on one page. */
  class Unreadable extends Error {
    constructor(message, pages) { super(message); this.pages = pages; }
  }

  /** Gives back what a picture that is not going to be shown holds. */
  function release(made) {
    if (made?.url) URL.revokeObjectURL(made.url);
    else if (made) made.element.width = 0;
  }

  /** The pictures the app reads itself (TIFF, QOI and the like), drawn on a canvas. */
  async function raster(p, page) {
    let pages;
    try {
      const got = await READERS[p.format](p.bytes, { maxPixels: p.maxPixels, page });
      pages = got.pages || 0;
      const canvas = canvasOf(got);
      const size = { width: canvas.width, height: canvas.height };
      const made = await window.Profile.shown(canvas, got);
      return { element: made.element, url: made.url, ...size, pages };
    } catch (err) {
      throw new Unreadable(err instanceof window.Raster.PictureError ? err.message : `This ${p.label} file is damaged, or uses something RT Photos can’t read.`, pages);
    }
  }

  async function heic(p, platform, stale) {
    try { return await window.Heic.open(p.bytes, { maxPixels: p.maxPixels, platform, stale }); } catch (err) {
      throw new Unreadable(err instanceof window.Heif.HeifError ? err.message : 'This HEIC file is damaged, or uses something this computer’s decoder can’t read.');
    }
  }

  /**
   * `{ element, url, width, height, pages }` for the picture `p` as the main process handed it over. `inside` is told of a
   * picture found inside a camera file or package. Throws Unreadable.
   */
  async function open(p, { platform, page = 0, stale = () => false, inside } = {}) {
    if (p.format === 'heic') return heic(p, platform, stale);
    if (READERS[p.format]) return raster(p, page);
    let { bytes, mime } = p;
    // A camera file or a package: the picture it carries is what is shown.
    if (window.Embedded.KINDS.has(p.format)) {
      try { ({ bytes, mime } = await window.Embedded.open(p.bytes, p.format)); } catch (err) {
        throw new Unreadable(err instanceof window.Raster.PictureError ? err.message : `This ${p.label} file is damaged.`);
      }
      inside?.(bytes, mime);
    }
    const img = new Image();
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    let wrong = null;
    try {
      await new Promise((done, failed) => { img.onload = done; img.onerror = failed; img.src = url; });
      // Checked again with the size the engine found, before the whole picture is decoded.
      if (img.naturalWidth * img.naturalHeight > p.maxPixels) wrong = `This picture is ${img.naturalWidth} × ${img.naturalHeight} pixels, which is over the safety limit.`;
      else await img.decode();
    } catch {
      wrong = `This ${p.label} file is damaged, or uses something this computer can’t decode.`;
    }
    if (wrong) { URL.revokeObjectURL(url); throw new Unreadable(wrong); }
    // An SVG may give no size of its own.
    return { element: img, url, width: img.naturalWidth || 800, height: img.naturalHeight || 600 };
  }

  return { open, release, Unreadable };
})();
