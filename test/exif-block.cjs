'use strict';
// A made-up camera's Exif block, built byte by byte, for the tests. Nothing in it comes from a real photo.

/** The TIFF block: a maker and a model, when, how and where. `little` picks the byte order. */
function tiff(little = true) {
  const out = Buffer.alloc(600);
  const u16 = (v, at) => (little ? out.writeUInt16LE(v, at) : out.writeUInt16BE(v, at));
  const u32 = (v, at) => (little ? out.writeUInt32LE(v, at) : out.writeUInt32BE(v, at));
  out.write(little ? 'II' : 'MM', 0);
  u16(42, 2);
  u32(8, 4);
  let data = 300;
  const ascii = (text) => ({ type: 2, count: text.length + 1, bytes: Buffer.from(`${text}\0`) });
  const rationals = (...pairs) => ({ type: 5, count: pairs.length, pairs });
  const short = (v) => ({ type: 3, count: 1, value: v });
  const long = (v) => ({ type: 4, count: 1, value: v });
  const directory = (at, entries) => {
    u16(entries.length, at);
    entries.forEach(([tag, field], i) => {
      const e = at + 2 + i * 12;
      u16(tag, e);
      u16(field.type, e + 2);
      u32(field.count, e + 4);
      if (field.type === 3) u16(field.value, e + 8);
      else if (field.type === 4) u32(field.value, e + 8);
      else if (field.type === 2 && field.count <= 4) field.bytes.copy(out, e + 8);
      else {
        u32(data, e + 8);
        if (field.type === 2) { field.bytes.copy(out, data); data += field.count + (field.count % 2); }
        else for (const [n, d] of field.pairs) { u32(n, data); u32(d, data + 4); data += 8; }
      }
    });
  };
  directory(8, [[0x010f, ascii('Testcam')], [0x0110, ascii('Testcam One')], [0x8769, long(80)], [0x8825, long(180)]]);
  directory(80, [[0x829a, rationals([1, 125])], [0x829d, rationals([28, 10])], [0x8827, short(200)], [0x9003, ascii('2025:06:01 12:34:56')], [0x920a, rationals([35, 1])]]);
  directory(180, [[1, ascii('N')], [2, rationals([29, 1], [25, 1], [2676, 100])], [3, ascii('W')], [4, rationals([98, 1], [29, 1], [3696, 100])]]);
  return out.subarray(0, data);
}

/** The same picture with the block added, as a camera would write it. */
function intoJpeg(jpeg, block = tiff()) {
  const body = Buffer.concat([Buffer.from('Exif\0\0'), block]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

module.exports = { tiff, intoJpeg };
