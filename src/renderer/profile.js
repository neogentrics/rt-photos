'use strict';
// Applies a picture's own colour profile. We convert nothing ourselves: the numbers are written into a PNG that carries
// the profile, and the window's engine, which already does this for PNG and JPEG files, does the rest. For HEIC and TIFF.
(function () {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });

  function chunk(type, data) {
    const out = new Uint8Array(data.length + 12);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    let c = 0xffffffff;
    for (let i = 4; i < data.length + 8; i += 1) c = crcTable[(c ^ out[i]) & 255] ^ (c >>> 8);
    view.setUint32(data.length + 8, (c ^ 0xffffffff) >>> 0);
    return out;
  }

  async function deflate(pieces) {
    const stream = new CompressionStream('deflate');
    const result = new Response(stream.readable).arrayBuffer();
    const writer = stream.writable.getWriter();
    for await (const piece of pieces) await writer.write(piece);
    await writer.close();
    return new Uint8Array(await result);
  }

  /** Whether the profile calls itself sRGB, which is what the screen is told anyway: nothing to do then. */
  function isSrgb(icc) {
    const view = new DataView(icc.buffer, icc.byteOffset, icc.byteLength);
    const count = icc.length >= 132 ? view.getUint32(128) : 0;
    for (let i = 0; i < count && 144 + 12 * i <= icc.length; i += 1) {
      const at = 132 + 12 * i;
      if (view.getUint32(at) !== 0x64657363) continue;       // 'desc'
      const start = view.getUint32(at + 4);
      const text = new TextDecoder('latin1').decode(icc.subarray(start, start + Math.min(512, view.getUint32(at + 8))));
      return text.replaceAll('\0', '').includes('sRGB');
    }
    return false;
  }

  /**
   * The canvas's picture as an <img> the engine shows in the profile's colours. `grey`: the profile is for one channel of
   * grey. The canvas is emptied once the <img> is ready; when the engine won't take the file, it is left as it was.
   */
  async function apply(source, icc, { grey = false } = {}) {
    const { width, height } = source;
    const g = source.getContext('2d');
    const band = (top) => g.getImageData(0, top, width, Math.min(256, height - top)).data;
    let alpha = false;                                        // see-through parts are kept, where there are any
    for (let top = 0; top < height && !alpha; top += 256) {
      const data = band(top);
      for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { alpha = true; break; }
    }
    const channels = (grey ? 1 : 3) + (alpha ? 1 : 0);
    function* rows() {
      for (let top = 0; top < height; top += 256) {
        const data = band(top);
        const lines = data.length / 4 / width;
        const out = new Uint8Array(lines * (width * channels + 1));
        let o = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (i % (width * 4) === 0) o += 1;                  // the filter byte: none
          out[o++] = data[i];
          if (!grey) { out[o++] = data[i + 1]; out[o++] = data[i + 2]; }
          if (alpha) out[o++] = data[i + 3];
        }
        yield out;
      }
    }
    const head = new Uint8Array(13);
    new DataView(head.buffer).setUint32(0, width);
    new DataView(head.buffer).setUint32(4, height);
    head.set([8, (grey ? 0 : 2) + (alpha ? 4 : 0)], 8);
    const profile = await deflate([icc]);
    const iccp = new Uint8Array(profile.length + 5);
    iccp.set([105, 99, 99, 0, 0]);                            // the name "icc", then zlib
    iccp.set(profile, 5);
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('iCCP', iccp),
      chunk('IDAT', await deflate(rows())), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
    const img = new Image();
    img.src = URL.createObjectURL(png);
    try { await img.decode(); } catch (err) { URL.revokeObjectURL(img.src); throw err; }
    source.width = 0;                                         // give its memory back now
    return img;
  }

  /** What to show for a decoded picture: { element, url }. A profile that can't be applied leaves the picture as read. */
  async function shown(canvas, { icc, grey }) {
    if (!icc || isSrgb(icc)) return { element: canvas, url: null };
    try {
      const img = await apply(canvas, icc, { grey });
      return { element: img, url: img.src };
    } catch { return { element: canvas, url: null }; }
  }

  window.Profile = { apply, shown };
}());
