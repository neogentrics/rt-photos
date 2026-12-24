'use strict';
// What leaves the viewer at the person's asking: a copy saved in another format or size, and the picture on the clipboard.
// Both are drawn from what is on screen, turned as it is shown. The original file is never touched.
(function (root) {
  const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

  /** A canvas of the picture: turned by `turn` degrees, no longer than `longest` on a side (0: as it is), on white if asked. */
  function draw({ element, width, height, turn }, longest = 0, white = false) {
    const scale = longest ? Math.min(1, longest / Math.max(width, height)) : 1;
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = turn % 180 ? h : w;
    canvas.height = turn % 180 ? w : h;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    if (white) { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
    g.imageSmoothingQuality = 'high';
    g.translate(canvas.width / 2, canvas.height / 2);
    g.rotate((turn * Math.PI) / 180);
    g.drawImage(element, -w / 2, -h / 2, w, h);
    return canvas;
  }

  /** The file's bytes for a copy of `shown` as kind 'jpg', 'png' or 'webp'. */
  async function encode(shown, kind, { longest = 0, quality = 0.85 } = {}) {
    // JPEG has no see-through: white goes behind it.
    const canvas = draw(shown, longest, kind === 'jpg');
    try {
      const blob = await new Promise((done) => canvas.toBlob(done, MIME[kind], quality));
      if (!blob || blob.type !== MIME[kind]) throw new Error('not encoded');
      return new Uint8Array(await blob.arrayBuffer());
    } finally { canvas.width = 0; }
  }

  root.Output = { encode };
}(this));
