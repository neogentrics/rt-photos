'use strict';
// What leaves the viewer at the person's asking: a copy saved in another format or size, and the picture on the clipboard.
// Both are drawn from what is on screen, turned as it is shown. The original file is never touched.
(function (root) {
  const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

  /**
   * A canvas of the picture: turned by `turn` degrees, cut to `crop` ({ x, y, width, height } of the turned picture) if
   * given, no longer than `longest` on a side (0: as it is), on white if asked.
   */
  function draw({ element, width, height, turn }, longest = 0, white = false, crop = null) {
    const [W, H] = turn % 180 ? [height, width] : [width, height];
    const part = crop || { x: 0, y: 0, width: W, height: H };
    const scale = longest ? Math.min(1, longest / Math.max(part.width, part.height)) : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(part.width * scale));
    canvas.height = Math.max(1, Math.round(part.height * scale));
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    if (white) { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
    g.imageSmoothingQuality = 'high';
    g.scale(canvas.width / part.width, canvas.height / part.height);
    g.translate(W / 2 - part.x, H / 2 - part.y);
    g.rotate((turn * Math.PI) / 180);
    g.drawImage(element, -width / 2, -height / 2, width, height);
    return canvas;
  }

  /** The file's bytes for a copy of `shown` as kind 'jpg', 'png' or 'webp'. */
  async function encode(shown, kind, { longest = 0, quality = 0.85, crop = null } = {}) {
    // JPEG has no see-through: white goes behind it.
    const canvas = draw(shown, longest, kind === 'jpg', crop);
    try {
      const blob = await new Promise((done) => canvas.toBlob(done, MIME[kind], quality));
      if (!blob || blob.type !== MIME[kind]) throw new Error('not encoded');
      return new Uint8Array(await blob.arrayBuffer());
    } finally { canvas.width = 0; }
  }

  root.Output = { encode };
}(this));
