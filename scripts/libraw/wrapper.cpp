// RT Photos' only door into LibRaw: one camera file goes in, one 8-bit sRGB picture comes out. Built with LibRaw into
// src/renderer/vendor/libraw/libraw.js by build.sh. One file is held at a time.
#include <libraw/libraw.h>
#include <new>
#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define KEEP EMSCRIPTEN_KEEPALIVE
#else
#define KEEP
#endif

static LibRaw *raw = nullptr;
static libraw_processed_image_t *made = nullptr;

extern "C" {

KEEP void rt_close() {
  if (made) { LibRaw::dcraw_clear_mem(made); made = nullptr; }
  delete raw;
  raw = nullptr;
}

// Reads the file's description only, not the picture. 0, or LibRaw's error number. `data` must stay until rt_close.
KEEP int rt_open(const unsigned char *data, unsigned length) {
  rt_close();
  raw = new (std::nothrow) LibRaw();
  if (!raw) return LIBRAW_UNSUFFICIENT_MEMORY;
  return raw->open_buffer((void *)data, length);
}

// The size the developed picture will have, the right way up.
KEEP int rt_width() { return !raw ? 0 : (raw->imgdata.sizes.flip & 4) ? raw->imgdata.sizes.height : raw->imgdata.sizes.width; }
KEEP int rt_height() { return !raw ? 0 : (raw->imgdata.sizes.flip & 4) ? raw->imgdata.sizes.width : raw->imgdata.sizes.height; }

KEEP int rt_develop() {
  if (!raw) return LIBRAW_OUT_OF_ORDER_CALL;
  raw->imgdata.params.use_camera_wb = 1;    // the colour balance the camera chose
  raw->imgdata.params.output_bps = 8;
  raw->imgdata.params.output_color = 1;     // sRGB
  raw->imgdata.params.gamm[0] = 1 / 2.4;    // and sRGB's brightness curve: LibRaw's own default is the video one, which
  raw->imgdata.params.gamm[1] = 12.92;      // shows darker on a screen
  // Fuji's X-Trans sensors: one pass of LibRaw's method instead of its default three, which is several times slower and
  // looks the same on screen.
  if (raw->imgdata.idata.filters == LIBRAW_XTRANS) raw->imgdata.params.user_qual = 2;
  int err = raw->unpack();
  if (!err) err = raw->dcraw_process();
  if (!err) made = raw->dcraw_make_mem_image(&err);
  return made ? 0 : err ? err : LIBRAW_UNSPECIFIED_ERROR;
}

KEEP int rt_image_width() { return made ? made->width : 0; }
KEEP int rt_image_height() { return made ? made->height : 0; }
KEEP int rt_image_colours() { return made && made->type == LIBRAW_IMAGE_BITMAP && made->bits == 8 ? made->colors : 0; }
KEEP const unsigned char *rt_image() { return made ? made->data : nullptr; }

}
