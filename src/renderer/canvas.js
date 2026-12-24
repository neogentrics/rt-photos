'use strict';
// Our own kinds of picture, read and put on a canvas: for the viewing window and the thumbnail window.
// The kinds the window reads itself, plain picture formats, each giving { width, height, rgba, orientation }.
const READERS = { qoi: (b, o) => window.Qoi.decode(b, o), tga: (b, o) => window.Tga.decode(b, o), pnm: (b, o) => window.Pnm.decode(b, o), tiff: (b, o) => window.Tiff.decode(b, o),
  psd: (b, o) => window.Psd.decode(b, o), dds: (b, o) => window.Dds.decode(b, o), hdr: (b, o) => window.Hdr.hdr(b, o), exr: (b, o) => window.Hdr.exr(b, o) };

/** How each way-up number (as a camera or a TIFF gives it) draws the picture: the matrix for the canvas, given the size read. */
const WAY_UP = {
  2: (w) => [-1, 0, 0, 1, w, 0], 3: (w, h) => [-1, 0, 0, -1, w, h], 4: (w, h) => [1, 0, 0, -1, 0, h], 5: () => [0, 1, 1, 0, 0, 0],
  6: (w, h) => [0, 1, -1, 0, h, 0], 7: (w, h) => [0, -1, -1, 0, h, w], 8: (w) => [0, -1, 1, 0, 0, w],
};

/** A canvas holding the numbers, turned the right way up. */
function canvasOf({ width, height, rgba, orientation }) {
  const make = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new window.Raster.PictureError('There isn’t enough memory to show this picture.');
    return [c, g];
  };
  const [flat, g] = make(width, height);
  g.putImageData(new ImageData(rgba, width, height), 0, 0);
  if (!WAY_UP[orientation]) return flat;
  const [turned, t] = make(orientation >= 5 ? height : width, orientation >= 5 ? width : height);
  t.transform(...WAY_UP[orientation](width, height));
  t.drawImage(flat, 0, 0);
  flat.width = 0;                     // give its memory back now
  return turned;
}

window.READERS = READERS;
window.canvasOf = canvasOf;
