'use strict';
// Runs in the hidden thumbnail window. A file's bytes come in; a small PNG goes back, or nothing.
const SIDE = 160;

async function shrink(source, width, height) {
  const scale = Math.min(1, SIDE / Math.max(width, height));
  const small = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  small.getContext('2d').drawImage(source, 0, 0, small.width, small.height);
  return new Uint8Array(await (await small.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

async function make({ bytes, format, mime, maxPixels, platform }) {
  if (window.Embedded.KINDS.has(format)) ({ bytes, mime } = await window.Embedded.open(bytes, format));
  if (window.READERS[format]) {
    const got = await window.READERS[format](bytes, { maxPixels, page: 0 });
    const canvas = window.canvasOf(got);
    const { width, height } = canvas;
    const made = await window.Profile.shown(canvas, got);
    try { return await shrink(made.element, width, height); } finally { if (made.url) URL.revokeObjectURL(made.url); }
  }
  if (format === 'heic') {
    const made = await window.Heic.open(bytes, { maxPixels, platform, stale: () => false });
    try {
      if (made.url) await made.element.decode();
      return await shrink(made.element, made.width, made.height);
    } finally { if (made.url) URL.revokeObjectURL(made.url); }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const img = new Image();
    await new Promise((done, failed) => { img.onload = done; img.onerror = failed; img.src = url; });
    if (img.naturalWidth * img.naturalHeight > maxPixels) return null;
    await img.decode();
    return await shrink(img, img.naturalWidth || 800, img.naturalHeight || 600);
  } finally { URL.revokeObjectURL(url); }
}

window.maker.onJob(async (job) => {
  let small = null;
  try { small = await make(job); } catch { /* the strip shows the kind of file instead */ }
  window.maker.done(job.id, small);
});
