'use strict';
// The PNM family: PBM, PGM and PPM (P1 to P6, in text or bytes) and PAM (P7). Samples up to 16 bits are brought to 8.
// PFM (floating point) is not read. Written from the Netpbm format descriptions.
(function (root) {
  const { need, claim, pixels } = typeof module === 'object' && module.exports ? require('./raster.js') : root.Raster;
  const DAMAGED = 'This PNM file is damaged.';
  const SPACE = new Set([9, 10, 11, 12, 13, 32]);

  /** A reading position over the header and, for the text kinds, the numbers. */
  function reader(b) {
    let at = 2;
    const skip = () => {
      for (;;) {
        while (at < b.length && SPACE.has(b[at])) at += 1;
        if (b[at] !== 0x23) return;                                 // # starts a comment that runs to the end of the line
        while (at < b.length && b[at] !== 10 && b[at] !== 13) at += 1;
      }
    };
    const number = () => {
      skip();
      need(at < b.length && b[at] >= 48 && b[at] <= 57, DAMAGED);
      let v = 0;
      while (at < b.length && b[at] >= 48 && b[at] <= 57) { v = v * 10 + b[at] - 48; need(v <= 4294967295, DAMAGED); at += 1; }
      return v;
    };
    return { number, skip, at: () => at, jump: (n) => { at = n; }, b };
  }

  /** The PAM header: lines of "WORD value" up to ENDHDR. */
  function pam(b) {
    const text = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 4096)));
    const end = text.indexOf('ENDHDR');
    need(end > 0 && text[end + 6] === '\n', DAMAGED);
    const fields = {};
    for (const line of text.slice(3, end).split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const [key, ...rest] = line.trim().split(/\s+/);
      fields[key] = rest.join(' ');
    }
    return { fields, data: end + 7 };
  }

  function decode(b, { maxPixels = 120e6 } = {}) {
    need(b.length >= 3 && b[0] === 0x50 && b[1] >= 0x31 && b[1] <= 0x37, DAMAGED);
    const kind = b[1] - 0x30;                                       // 1..7
    let width; let height; let maxval = 1; let channels = 1; let alphaAt = -1; let data;
    let r = null;
    if (kind === 7) {
      const { fields, data: d } = pam(b);
      width = Number(fields.WIDTH); height = Number(fields.HEIGHT); maxval = Number(fields.MAXVAL); channels = Number(fields.DEPTH); data = d;
      const tuple = { BLACKANDWHITE: [1, -1], GRAYSCALE: [1, -1], GRAYSCALE_ALPHA: [2, 1], BLACKANDWHITE_ALPHA: [2, 1], RGB: [3, -1], RGB_ALPHA: [4, 3] }[fields.TUPLTYPE];
      need(tuple, `This PAM file holds “${String(fields.TUPLTYPE).slice(0, 30)}”, which RT Photos can’t show.`);
      need(channels === tuple[0], DAMAGED);
      alphaAt = tuple[1];
    } else {
      r = reader(b);
      width = r.number(); height = r.number();
      if (kind !== 1 && kind !== 4) maxval = r.number();
      channels = kind === 3 || kind === 6 ? 3 : 1;
    }
    need(maxval >= 1 && maxval <= 65535, DAMAGED);
    claim(width, height, maxPixels, 'PNM');
    const total = width * height;
    const wide = maxval > 255;
    const per = wide ? 2 : 1;
    let from;                                                       // where the byte raster starts
    if (kind === 7) from = data;
    else if (kind >= 4) { from = r.at() + 1; need(SPACE.has(b[from - 1]), DAMAGED); }   // one space after the header, then the bytes
    // A picture of bytes must have all of them; text needs at least one character per sample.
    if (kind === 4) need(Math.ceil(width / 8) * height <= b.length - from, 'This PNM file is damaged: it is too short for its size.');
    else if (kind >= 5) need(total * channels * per <= b.length - from, 'This PNM file is damaged: it is too short for its size.');
    else need(total * channels <= b.length, 'This PNM file is damaged: it is too short for its size.');
    const out = pixels(width, height);
    const scale = (v) => (maxval === 255 ? v : Math.round((Math.min(v, maxval) * 255) / maxval));
    const row = Math.ceil(width / 8);

    // One reader of "the next sample", for each way a file can hold them.
    let next;
    if (kind === 1) {
      let i = r.at();
      next = () => {
        while (i < b.length && SPACE.has(b[i])) i += 1;
        need(i < b.length && (b[i] === 0x30 || b[i] === 0x31), DAMAGED);
        return b[i++] === 0x31 ? 0 : 255;                           // 1 is black
      };
    } else if (kind === 2 || kind === 3) next = () => scale(r.number());
    else if (kind === 4) {
      let n = 0;
      next = () => {
        const x = n % width; const y = Math.floor(n / width); n += 1;
        return (b[from + y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
      };
    } else {
      let i = from;
      next = () => {
        const v = wide ? (b[i] << 8) | b[i + 1] : b[i];
        i += per;
        return scale(v);
      };
    }
    let o = 0;
    for (let p = 0; p < total; p += 1, o += 4) {
      if (channels >= 3) {
        out[o] = next(); out[o + 1] = next(); out[o + 2] = next();
        out[o + 3] = alphaAt === 3 ? next() : 255;
      } else {
        const g = next();
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = alphaAt === 1 ? next() : 255;
      }
    }
    return { width, height, rgba: out, orientation: 1 };
  }

  const api = { decode };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Pnm = api;
}(this));
