'use strict';
// One camera file is developed and the worker is then ended by whoever started it, so its memory goes with it.
importScripts('vendor/libraw/libraw.js', 'raw.js');

self.onmessage = async ({ data: { bytes, maxPixels, preview } }) => {
  try {
    const got = self.Raw.develop(await self.LibRawModule(), bytes, { maxPixels, preview, starting: () => self.postMessage({ starting: true }) });
    self.postMessage(got, got.pixels ? [got.pixels.buffer] : []);
  } catch {
    self.postMessage({ failed: 'unreadable' });
  }
};
