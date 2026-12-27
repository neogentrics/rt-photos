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

  /** The picture a camera file or a package carries, or the file itself where it is an ordinary picture. */
  async function still(p, inside) {
    let { bytes, mime } = p;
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

  /** LibRaw in a worker of its own, so it can be stopped, and its memory goes with it. */
  function developer(job, { stale, starting, seconds }) {
    return new Promise((done) => {
      const worker = new Worker('raw-worker.js');
      let watch = 0;
      let limit = 0;
      const finish = (got) => { clearInterval(watch); clearTimeout(limit); worker.terminate(); done(got); };
      limit = setTimeout(() => finish({ failed: 'slow' }), seconds * 1000);
      watch = setInterval(() => { if (stale()) finish({ failed: 'stale' }); }, 100);
      worker.onmessage = ({ data }) => { if (data.starting) starting?.(); else finish(data); };
      worker.onerror = () => finish({ failed: 'unreadable' });
      // The file's bytes are handed over, not copied: nothing here reads them again, and they go when the worker does.
      worker.postMessage(job, [job.bytes.buffer]);
    });
  }

  const UNDEVELOPED = {
    unsupported: 'RT Photos can’t develop this camera’s files, and this one carries no picture it can show.',
    big: 'This photo is too large to develop, and the file carries no picture RT Photos can show.',
    slow: 'This photo took too long to develop, and the file carries no picture RT Photos can show.',
  };

  /**
   * A camera file: the picture the camera stored in it, or, where that is smaller than the photo, the photo itself developed
   * by LibRaw. `first` is given the stored picture to show meanwhile; `developing` is told when the slow part starts.
   */
  async function camera(p, { stale, inside, first, developing }) {
    let stored = null;
    let none = null;
    try { stored = await still(p, inside); } catch (err) { none = err; }
    if (stale()) return stored;
    first?.(stored);
    // With nothing to look at meanwhile, or beside another picture, the window's own time limit is running.
    const seconds = !stored ? 18 : first ? 90 : 14;
    const job = { bytes: p.bytes, maxPixels: p.maxPixels, preview: stored && { width: stored.width, height: stored.height } };
    const got = await developer(job, { stale, seconds, starting: developing });
    if (got.pixels) {
      const canvas = canvasOf({ rgba: got.pixels, width: got.width, height: got.height });
      // Hundreds of megabytes, given back now: left to the collector, they would still be there beside the next photo's.
      got.pixels.buffer.transfer(0);
      return { element: canvas, url: null, width: got.width, height: got.height, developed: true };
    }
    if (stored) return stored;
    if (got.failed === 'stale') throw none;
    throw new Unreadable(UNDEVELOPED[got.failed] || 'This camera file is damaged, or uses something RT Photos can’t read.');
  }

  /**
   * `{ element, url, width, height, pages }` for the picture `p` as the main process handed it over. `inside` is told of a
   * picture found inside a camera file or package. Throws Unreadable.
   */
  async function open(p, options = {}) {
    const { platform, page = 0, stale = () => false, inside } = options;
    if (p.format === 'heic') return heic(p, platform, stale);
    if (READERS[p.format]) return raster(p, page);
    if (p.format === 'raw') return camera(p, { ...options, stale });
    return still(p, inside);
  }

  return { open, release, Unreadable };
})();
