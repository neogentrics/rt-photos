'use strict';
// A camera RAW file developed at full size by LibRaw (vendor/libraw), for files whose stored preview is smaller than the
// photo. Runs in its own worker (raw-worker.js); the unit tests run it in Node.
(function (root) {
  const WHOLE = 0.97;                  // a preview this near to the photo's long side is the whole photo: shown as it is
  const MOST = 62e6;                   // takes in 61-megapixel cameras; developing 62 stays under the window's 2 GB

  const covers = (preview, width, height) => Boolean(preview) && Math.max(preview.width, preview.height) >= WHOLE * Math.max(width, height);

  /**
   * `module` is LibRaw as built by scripts/libraw/build.sh. Gives { pixels, width, height }, or { keep } when the preview is
   * already the whole photo, or { failed: 'unsupported' | 'big' | 'unreadable', width, height }.
   */
  function develop(module, bytes, { maxPixels, preview, starting }) {
    const at = module._malloc(bytes.length) >>> 0;
    if (!at) return { failed: 'big' };
    try {
      module.HEAPU8.set(bytes, at);
      if (module._rt_open(at, bytes.length)) return { failed: 'unsupported' };
      const size = { width: module._rt_width(), height: module._rt_height() };
      if (!size.width || !size.height) return { failed: 'unsupported' };
      if (covers(preview, size.width, size.height)) return { keep: true, ...size };
      if (size.width * size.height > Math.min(maxPixels, MOST)) return { failed: 'big', ...size };
      starting?.();
      if (module._rt_develop()) return { failed: 'unreadable', ...size };
      const width = module._rt_image_width();
      const height = module._rt_image_height();
      const colours = module._rt_image_colours();
      if (!width || !height || (colours !== 1 && colours !== 3)) return { failed: 'unreadable', ...size };
      const from = module._rt_image() >>> 0;
      const source = module.HEAPU8.subarray(from, from + width * height * colours);
      const pixels = new Uint8ClampedArray(width * height * 4);
      const green = colours === 3 ? 1 : 0;
      const blue = colours === 3 ? 2 : 0;
      for (let i = 0, j = 0; i < pixels.length; i += 4, j += colours) {
        pixels[i] = source[j];
        pixels[i + 1] = source[j + green];
        pixels[i + 2] = source[j + blue];
        pixels[i + 3] = 255;
      }
      return { pixels, width, height };
    } finally {
      module._rt_close();
      module._free(at);
    }
  }

  const api = { develop, covers, MOST };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Raw = api;
}(this));
