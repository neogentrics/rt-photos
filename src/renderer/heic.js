'use strict';
// Puts a HEIC picture together using the computer's own HEVC decoder (WebCodecs). RT Photos carries no decoder: where
// the computer offers none, the picture is not opened and the message says so. The result is a canvas, or an <img> when
// the file has its own colour profile that the engine must apply.
(function () {
  const HOW = {
    win32: 'Windows does this with the graphics chip. Updating the graphics driver from its maker (Intel, AMD or NVIDIA) may add it. A codec from the Microsoft Store is not known to help this app.',
    darwin: 'macOS 11 and later include one. Updating macOS may add it.',
    linux: 'It needs a graphics chip and driver that offer HEVC decoding through VA-API.',
  };

  const noDecoder = (platform, codec) => new Heif.HeifError(`This is a HEIC picture. Opening it needs an HEVC decoder, and this computer offers RT Photos none. RT Photos doesn’t include one. ${HOW[platform] || HOW.linux} (Kind needed: ${codec})`);

  const config = (tile) => ({ codec: tile.codec, description: tile.description });

  /** Decodes every tile, handing each frame to `draw` as it arrives and closing it at once. */
  async function decode(picture, platform, stale, draw) {
    const setups = [];
    for (const tile of picture.tiles) {
      const key = `${tile.codec} ${tile.description.join(',')}`;
      let setup = setups.find((s) => s.key === key);
      if (!setup) {
        let supported = false;
        if ('VideoDecoder' in window) supported = (await VideoDecoder.isConfigSupported(config(tile))).supported;
        if (!supported) throw noDecoder(platform, tile.codec);
        setup = { key, tile };
        setups.push(setup);
      }
      tile.setup = setup;
    }
    let drawn = 0;
    let failure = null;
    const decoder = new VideoDecoder({
      output: (frame) => {
        try { draw(frame, frame.timestamp); drawn += 1; } catch (err) { failure = err; } finally { frame.close(); }
      },
      error: (err) => { failure = err; },
    });
    try {
      let current = null;
      for (const [i, tile] of picture.tiles.entries()) {
        if (stale()) return false;
        if (tile.setup !== current) {
          if (current) await decoder.flush();
          current = tile.setup;
          decoder.configure(config(tile));
        }
        // The timestamp is only the tile's number, so a frame can be put in its place.
        decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: i, data: tile.data }));
      }
      await decoder.flush();
    } finally {
      if (decoder.state !== 'closed') decoder.close();
    }
    if (failure) throw failure;
    if (drawn !== picture.tiles.length) throw new Heif.HeifError('This HEIC file is damaged: part of the picture is missing.');
    return true;
  }

  function canvas(width, height, colorSpace) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const context = c.getContext('2d', { colorSpace });
    if (!context) throw new Heif.HeifError('There isn’t enough memory to show this picture.');
    return [c, context];
  }

  /** The file's turning, mirroring and cropping, in the order the file gives them. */
  function transform(source, t, colorSpace) {
    let { width, height } = source;
    if (t.type === 'irot' && t.turns % 2) [width, height] = [height, width];
    if (t.type === 'clap') {
      width = Math.max(1, Math.min(source.width, Math.round(t.width)));
      height = Math.max(1, Math.min(source.height, Math.round(t.height)));
    }
    const [out, g] = canvas(width, height, colorSpace);
    g.translate(width / 2, height / 2);
    if (t.type === 'irot') g.rotate((-t.turns * Math.PI) / 2);          // anticlockwise quarter turns
    if (t.type === 'imir') g.scale(t.axis ? -1 : 1, t.axis ? 1 : -1);   // 1: left and right; 0: top and bottom
    const x = t.type === 'clap' ? Math.round(t.x) : 0;
    const y = t.type === 'clap' ? Math.round(t.y) : 0;
    g.drawImage(source, -source.width / 2 - x, -source.height / 2 - y);
    source.width = 0;      // give its memory back now
    return out;
  }

  const isDisplayP3 = (icc) => {
    const text = new TextDecoder('latin1').decode(icc).replaceAll('\0', '');
    return text.includes('Display P3');
  };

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

  /** A PNG of the canvas's numbers carrying the file's own colour profile, so the engine does the colour conversion. */
  async function withProfile(source, icc) {
    const { width, height } = source;
    const g = source.getContext('2d');
    function* rows() {
      for (let top = 0; top < height; top += 256) {
        const { data } = g.getImageData(0, top, width, Math.min(256, height - top));
        const lines = data.length / 4 / width;
        const out = new Uint8Array(lines * (width * 3 + 1));
        let o = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (i % (width * 4) === 0) o += 1;      // the filter byte: none
          out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2];
          o += 3;
        }
        yield out;
      }
    }
    const head = new Uint8Array(13);
    new DataView(head.buffer).setUint32(0, width);
    new DataView(head.buffer).setUint32(4, height);
    head.set([8, 2], 8);
    const profile = await deflate([icc]);
    const iccp = new Uint8Array(profile.length + 5);
    iccp.set([105, 99, 99, 0, 0]);                 // the name "icc", then zlib
    iccp.set(profile, 5);
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('iCCP', iccp),
      chunk('IDAT', await deflate(rows())), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
    source.width = 0;
    const img = new Image();
    img.src = URL.createObjectURL(png);
    try { await img.decode(); } catch (err) { URL.revokeObjectURL(img.src); throw err; }
    return img;
  }

  /** The finished picture as { element, width, height, url }, or null if another picture was asked for meanwhile. */
  async function open(bytes, { maxPixels, platform, stale }) {
    const picture = Heif.parse(bytes, maxPixels);
    let target = null;
    let g = null;
    let colorSpace = 'srgb';
    const finished = await decode(picture, platform, stale, (frame, i) => {
      if (!target) {
        // Draw in the colours the frame says it is in, so its numbers are kept as they are.
        if (frame.colorSpace?.primaries === 'smpte432') colorSpace = 'display-p3';
        [target, g] = canvas(picture.width, picture.height, colorSpace);
      }
      g.drawImage(frame, (i % picture.columns) * picture.tileWidth, Math.floor(i / picture.columns) * picture.tileHeight, picture.tileWidth, picture.tileHeight);
    });
    if (!finished) return null;
    for (const t of picture.transforms) target = transform(target, t, colorSpace);

    let element = target;
    const p3 = picture.icc ? isDisplayP3(picture.icc) : picture.nclx?.primaries === 12;
    if (p3 && colorSpace === 'srgb') {
      // The numbers are Display P3 ones (what phones save): say so, without changing them.
      const { data } = target.getContext('2d').getImageData(0, 0, target.width, target.height);
      const [wide, w] = canvas(target.width, target.height, 'display-p3');
      w.putImageData(new ImageData(data, wide.width, wide.height, { colorSpace: 'display-p3' }), 0, 0);
      target.width = 0;
      element = wide;
    } else if (picture.icc && !p3) {
      element = await withProfile(target, picture.icc);
    }
    if (element.tagName === 'IMG') return { element, width: element.naturalWidth, height: element.naturalHeight, url: element.src };
    return { element, width: element.width, height: element.height, url: null };
  }

  window.Heic = { open };
}());
