'use strict';
// The readers as the tests use them: one `decode(bytes, options)` for each kind.
const Qoi = require('../src/renderer/qoi.js');
const Tga = require('../src/renderer/tga.js');
const Pnm = require('../src/renderer/pnm.js');
const Tiff = require('../src/renderer/tiff.js');
const Raster = require('../src/renderer/raster.js');
const Psd = require('../src/renderer/psd.js');
const Dds = require('../src/renderer/dds.js');
const Hdr = require('../src/renderer/hdr.js');
const Embedded = require('../src/renderer/embedded.js');

const decoders = { qoi: async (b, o) => Qoi.decode(b, o), tga: async (b, o) => Tga.decode(b, o), pnm: async (b, o) => Pnm.decode(b, o), tiff: (b, o) => Tiff.decode(b, o),
  psd: async (b, o) => Psd.decode(b, o), dds: async (b, o) => Dds.decode(b, o), hdr: async (b, o) => Hdr.hdr(b, o), exr: (b, o) => Hdr.exr(b, o) };
module.exports = { Qoi, Tga, Pnm, Tiff, Raster, Psd, Dds, Hdr, Embedded, decoders };
