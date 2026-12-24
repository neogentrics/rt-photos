'use strict';
// Finds the short video a phone keeps inside a still photo (Android "motion photos"). Nothing is decoded here: it only says
// where in the file the video is, and the window's own player is given those bytes when the person asks. Every number in
// the file is untrusted: the place found has to be inside the file and has to start like an MP4.
(function (root) {
  const latin1 = new TextDecoder('latin1');

  function indexOf(b, text, from = 0) {
    const want = Array.from(text, (c) => c.charCodeAt(0));
    for (let at = b.indexOf(want[0], from); at >= 0 && at + want.length <= b.length; at = b.indexOf(want[0], at + 1)) {
      let i = 1;
      while (i < want.length && b[at + i] === want[i]) i += 1;
      if (i === want.length) return at;
    }
    return -1;
  }

  const isMp4 = (b, at) => at > 0 && at + 12 <= b.length && latin1.decode(b.subarray(at + 4, at + 8)) === 'ftyp';

  /** How far from the end of the file the photo's own notes (XMP) say the video starts, or 0. */
  function fromNotes(b) {
    const start = indexOf(b, '<x:xmpmeta');
    if (start < 0) return 0;
    const end = indexOf(b, '</x:xmpmeta>', start);
    if (end < 0 || end - start > 1 << 20) return 0;
    const xmp = latin1.decode(b.subarray(start, end));
    // Motion Photo: a list of what follows the picture, the video last.
    for (const [item] of xmp.matchAll(/<[^<>]*Item:Semantic\s*=\s*"MotionPhoto"[^<>]*>/g)) {
      const length = item.match(/Item:Length\s*=\s*"(\d+)"/);
      if (length) return Number(length[1]);
    }
    // MicroVideo, the older form.
    const offset = xmp.match(/MicroVideoOffset\s*=\s*"(\d+)"/);
    return offset ? Number(offset[1]) : 0;
  }

  /** The video inside a JPEG or HEIC photo, as { start, end }, or null. */
  function find(b) {
    const back = fromNotes(b);
    if (back && isMp4(b, b.length - back)) return { start: b.length - back, end: b.length };
    // Samsung marks the place with a name instead.
    const mark = 'MotionPhoto_Data';
    const at = indexOf(b, mark);
    if (at >= 0 && isMp4(b, at + mark.length)) return { start: at + mark.length, end: b.length };
    return null;
  }

  const api = { find };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Motion = api;
}(this));
