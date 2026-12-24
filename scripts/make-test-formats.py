#!/usr/bin/env python3
"""Makes the TIFF, QOI, TGA and PNM test pictures in test/formats/ from pictures drawn here (nobody's photos).

Needs ffmpeg and ImageMagick on the developer's computer; neither ships with the app. Run: python3 scripts/make-test-formats.py
Most files come from those two programs (which use libtiff and their own writers), so the app's readers are checked against
code that did not come from us. The odd ones (flipped TGA, text PNM, white-is-zero TIFF, and so on) are written here.
test/formats.test.cjs draws the same pictures with the same formulas and compares every number.
"""
import importlib.util
import struct
import subprocess
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "test" / "formats"
W, H = 64, 48


def pic(x, y):
    """Four colour blocks, a gradient band, a white dot at the top left and a black pair at the bottom right."""
    r, g, b = [(220, 30, 30), (30, 180, 30)][x >= 32] if y < 24 else [(30, 30, 220), (240, 220, 30)][x >= 32]
    if 20 <= y < 28:
        r, g, b = x * 4, 255 - x * 4, 128
    if (x, y) == (0, 0):
        r, g, b = 255, 255, 255
    if y == 47 and x >= 62:
        r, g, b = 0, 0, 0
    return r, g, b


def alpha(x, y):
    return 255 if x < 32 else 40 + y * 4


def grey(x, y):
    return 255 if (x, y) == (0, 0) else (x * 4 + y * 3) & 255


PALETTE = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0)]


def flat(x, y):
    return PALETTE[((x >> 3) + (y >> 3)) % 4]


def bilevel(x, y):
    return 0 if (((x >> 3) + (y >> 3)) & 1) or (x, y) == (0, 0) else 1      # 0 is black


def ppm(f, w=W, h=H):
    return b"P6\n%d %d\n255\n" % (w, h) + bytes(v for y in range(h) for x in range(w) for v in f(x, y))


def run(*cmd, data=None):
    subprocess.run([str(c) for c in cmd], input=data, check=True, capture_output=True)


def grey_linear():
    """A grey colour profile whose numbers are light itself (gamma 1), so 128 has to come out as about 188."""
    text = b"Grey, linear"
    desc = b"desc" + bytes(4) + struct.pack(">I", len(text) + 1) + text + b"\0" + bytes(4 + 4 + 2 + 1 + 67)
    white = b"XYZ " + bytes(4) + struct.pack(">3i", 63190, 65536, 54061)
    curve = b"curv" + bytes(4) + struct.pack(">IH", 1, 256)
    tags = [(b"desc", desc), (b"cprt", b"text" + bytes(4) + b"Ours\0"), (b"wtpt", white), (b"kTRC", curve)]
    table, data = struct.pack(">I", len(tags)), b""
    start = 128 + 4 + 12 * len(tags)
    for signature, body in tags:
        table += signature + struct.pack(">II", start + len(data), len(body))
        data += body + bytes(-len(body) % 4)
    header = struct.pack(">I4sI4s4s4s", start + len(data), bytes(4), 0x02400000, b"mntr", b"GRAY", b"XYZ ") + bytes(12) + b"acsp"
    header += bytes(28) + struct.pack(">3i", 63190, 65536, 54061)
    return header + bytes(128 - len(header)) + table + data


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.iterdir():
        old.unlink()
    tmp = Path(tempfile.mkdtemp())
    (tmp / "pic.ppm").write_bytes(ppm(pic))
    (tmp / "flat.ppm").write_bytes(ppm(flat))
    (tmp / "grey.pgm").write_bytes(b"P5\n%d %d\n255\n" % (W, H) + bytes(grey(x, y) for y in range(H) for x in range(W)))
    (tmp / "bi.pbm").write_bytes(b"P4\n%d %d\n" % (W, H) + bytes(
        sum((1 - bilevel(x, y)) << (7 - x % 8) for x in range(x0, min(x0 + 8, W))) for y in range(H) for x0 in range(0, W, 8)))
    pam = b"P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n" % (W, H)
    (tmp / "alpha.pam").write_bytes(pam + bytes(v for y in range(H) for x in range(W) for v in (*pic(x, y), alpha(x, y))))
    wide = b"P6\n%d %d\n65535\n" % (W, H) + b"".join(struct.pack(">3H", *[v * 257 for v in pic(x, y)]) for y in range(H) for x in range(W))
    (tmp / "wide.ppm").write_bytes(wide)
    t = lambda n: tmp / n
    im = lambda src, name, *opts: run("convert", t(src), *opts, OUT / name)
    ff = lambda src, name, *opts: run("ffmpeg", "-v", "error", "-y", "-i", t(src), *opts, OUT / name)

    # ---- TIFF, from ImageMagick (libtiff) ----
    im("pic.ppm", "rgb-plain.tif", "-compress", "None")
    # libtiff turns the horizontal predictor on by itself for LZW and Deflate; predictor=1 turns it off
    im("pic.ppm", "rgb-lzw.tif", "-define", "tiff:predictor=1", "-compress", "LZW")
    im("pic.ppm", "rgb-lzw-predictor.tif", "-compress", "LZW")
    im("pic.ppm", "rgb-deflate.tif", "-define", "tiff:predictor=1", "-compress", "Zip")
    im("pic.ppm", "rgb-deflate-predictor.tif", "-compress", "Zip")
    im("pic.ppm", "rgb-packbits.tif", "-compress", "RLE")
    im("pic.ppm", "rgb-bigendian.tif", "-define", "tiff:endian=msb", "-compress", "LZW")
    im("pic.ppm", "rgb-strips.tif", "-define", "tiff:rows-per-strip=5", "-define", "tiff:predictor=1", "-compress", "LZW")
    im("pic.ppm", "rgb-tiles.tif", "-define", "tiff:tile-geometry=48x32", "-define", "tiff:predictor=1", "-compress", "LZW")
    im("pic.ppm", "rgb-tiles-deflate-predictor.tif", "-define", "tiff:tile-geometry=48x32", "-compress", "Zip")
    im("pic.ppm", "rgb-planar.tif", "-interlace", "Plane", "-compress", "None")
    im("wide.ppm", "rgb16-plain.tif", "-depth", "16", "-compress", "None")
    im("wide.ppm", "rgb16-predictor.tif", "-depth", "16", "-compress", "LZW")
    im("wide.ppm", "rgb16-bigendian.tif", "-depth", "16", "-define", "tiff:endian=msb", "-define", "tiff:predictor=1", "-compress", "Zip")
    im("alpha.pam", "rgba.tif", "-compress", "LZW")
    im("alpha.pam", "rgba-associated.tif", "-define", "tiff:alpha=associated", "-compress", "LZW")
    im("grey.pgm", "grey8.tif", "-compress", "LZW")
    im("grey.pgm", "grey8-packbits.tif", "-compress", "RLE")
    im("flat.ppm", "palette.tif", "-colors", "4", "-type", "Palette", "-compress", "LZW")
    im("bi.pbm", "bilevel.tif", "-compress", "None")
    im("bi.pbm", "bilevel-packbits.tif", "-compress", "RLE")
    im("pic.ppm", "rgb-jpeg.tif", "-compress", "JPEG", "-quality", "95")
    im("pic.ppm", "rgb-jpeg-tiles.tif", "-define", "tiff:tile-geometry=48x32", "-compress", "JPEG", "-quality", "95")
    im("pic.ppm", "orientation-6.tif", "-orient", "right-top", "-compress", "LZW")
    # three pages of different sizes: the colour blocks, the flat squares and the grey ramp
    run("convert", t("pic.ppm"), t("flat.ppm"), "(", t("grey.pgm"), "-resize", "32x24!", ")", "-compress", "LZW", OUT / "pages-3.tif")
    # kinds that are said not to open yet
    im("pic.ppm", "cmyk.tif", "-colorspace", "CMYK", "-compress", "LZW")
    im("bi.pbm", "fax-group4.tif", "-compress", "Group4")
    run("convert", t("pic.ppm"), "tiff64:" + str(OUT / "bigtiff.tif"))

    # ---- QOI and TGA, from ffmpeg ----
    ff("pic.ppm", "rgb.qoi", "-c:v", "qoi", "-pix_fmt", "rgb24")
    ff("alpha.pam", "rgba.qoi", "-c:v", "qoi", "-pix_fmt", "rgba")
    ff("pic.ppm", "rgb-plain.tga", "-c:v", "targa", "-pix_fmt", "bgr24", "-rle", "0")
    ff("pic.ppm", "rgb-rle.tga", "-c:v", "targa", "-pix_fmt", "bgr24", "-rle", "1")
    ff("alpha.pam", "rgba-plain.tga", "-c:v", "targa", "-pix_fmt", "bgra", "-rle", "0")
    ff("alpha.pam", "rgba-rle.tga", "-c:v", "targa", "-pix_fmt", "bgra", "-rle", "1")
    ff("grey.pgm", "grey.tga", "-c:v", "targa", "-pix_fmt", "gray", "-rle", "0")
    ff("flat.ppm", "palette.tga", "-c:v", "targa", "-pix_fmt", "pal8", "-rle", "0")
    ff("flat.ppm", "palette-rle.tga", "-c:v", "targa", "-pix_fmt", "pal8", "-rle", "1")

    # ---- PNM, from ffmpeg and ImageMagick ----
    ff("pic.ppm", "rgb.ppm", "-c:v", "ppm", "-pix_fmt", "rgb24")
    ff("wide.ppm", "rgb16.ppm", "-c:v", "ppm", "-pix_fmt", "rgb48be")
    ff("grey.pgm", "grey.pgm", "-c:v", "pgm", "-pix_fmt", "gray")
    ff("alpha.pam", "rgba.pam", "-c:v", "pam", "-pix_fmt", "rgba")
    im("pic.ppm", "rgb-ascii.ppm", "-compress", "None")
    im("grey.pgm", "grey-ascii.pgm", "-compress", "None")
    im("bi.pbm", "bilevel-ascii.pbm", "-compress", "None")
    (OUT / "bilevel.pbm").write_bytes((tmp / "bi.pbm").read_bytes())
    (OUT / "comments.ppm").write_bytes(b"P6 # a comment\n# another\n%d\n# between\n%d 255\n" % (W, H) + ppm(pic)[len(b"P6\n64 48\n255\n"):])

    # ---- written here: the cases the programs above don't make ----
    def tga(name, *, kind, depth, w, h, data, flags=0, mapdata=b"", mapdepth=0, maplen=0, mapstart=0, ident=b""):
        head = struct.pack("<BBBHHBHHHHBB", len(ident), 1 if mapdata else 0, kind, mapstart, maplen, mapdepth, 0, 0, w, h, depth, flags)
        (OUT / name).write_bytes(head + ident + mapdata + data)

    def bgr(x, y):
        r, g, b = pic(x, y)
        return bytes((b, g, r))

    rows = [b"".join(bgr(x, y) for x in range(W)) for y in range(H)]
    tga("rgb-topdown.tga", kind=2, depth=24, w=W, h=H, data=b"".join(rows), flags=0x20)
    tga("rgb-rightleft.tga", kind=2, depth=24, w=W, h=H, data=b"".join(b"".join(bgr(x, y) for x in range(W - 1, -1, -1)) for y in range(H)), flags=0x30)
    five = lambda v: v >> 3
    bits16 = lambda x, y: struct.pack("<H", 0x8000 | five(pic(x, y)[0]) << 10 | five(pic(x, y)[1]) << 5 | five(pic(x, y)[2]))
    tga("rgb16.tga", kind=2, depth=16, w=W, h=H, data=b"".join(bits16(x, y) for y in range(H - 1, -1, -1) for x in range(W)), flags=1)
    # run-length packets that cross from one row into the next, and a colour map that starts at 5
    stream = b"".join(bgr(x, y) for y in range(H - 1, -1, -1) for x in range(W))
    packed = b""
    for i in range(0, W * H, 100):
        chunk = stream[i * 3:(i + 100) * 3]
        packed += bytes([len(chunk) // 3 - 1]) + chunk
    tga("rgb-rle-across-rows.tga", kind=10, depth=24, w=W, h=H, data=packed)
    cmap = b"".join(bytes((b, g, r)) for r, g, b in PALETTE)
    idx = bytes(PALETTE.index(flat(x, y)) + 5 for y in range(H - 1, -1, -1) for x in range(W))
    tga("palette-start-5.tga", kind=1, depth=8, w=W, h=H, data=idx, mapdata=cmap, mapdepth=24, maplen=4, mapstart=5)
    tga("with-id.tga", kind=2, depth=24, w=W, h=H, data=b"".join(rows[::-1]), ident=b"made here, for tests")

    def pnm(name, data):
        (OUT / name).write_bytes(data)

    pnm("pam-grey-alpha.pam", b"P7\nWIDTH 2\nHEIGHT 1\nDEPTH 2\nMAXVAL 255\nTUPLTYPE GRAYSCALE_ALPHA\nENDHDR\n" + bytes([10, 255, 200, 128]))
    pnm("pam-bw.pam", b"P7\nWIDTH 2\nHEIGHT 1\nDEPTH 1\nMAXVAL 1\nTUPLTYPE BLACKANDWHITE\nENDHDR\n" + bytes([1, 0]))
    pnm("rgb-maxval-100.ppm", b"P6\n2 1\n100\n" + bytes([100, 50, 0, 0, 100, 25]))
    pnm("bilevel-nospaces.pbm", b"P1\n4 2\n10100101\n")

    # ---- TIFF written here: byte orders and layouts the programs above did not make ----
    def tiff(name, fields, *, little=True, pages=None):
        """fields: list of (tag, type, values); one page, strip data given as ('data', bytes). pages: list of such lists."""
        e = "<" if little else ">"
        body = bytearray(b"II*\0" if little else b"MM\0*")
        body += struct.pack(e + "I", 0)
        spots = []
        for fields_ in (pages or [fields]):
            entries = []
            data = [f for f in fields_ if f[0] == "data"][0][1]
            at = len(body)
            body += data + (b"\0" if len(data) % 2 else b"")
            real = [f for f in fields_ if f[0] != "data"]
            real.append((273, 4, [at]))
            real.append((279, 4, [len(data)]))
            real.sort()
            extra = bytearray()
            ifd_at = len(body)
            size = 2 + 12 * len(real) + 4
            for tag, typ, vals in real:
                code = {1: "B", 3: "H", 4: "I", 7: "B"}[typ]
                raw = struct.pack(e + code * len(vals), *vals)
                if len(raw) <= 4:
                    entries.append(struct.pack(e + "HHI", tag, typ, len(vals)) + raw.ljust(4, b"\0"))
                else:
                    entries.append(struct.pack(e + "HHII", tag, typ, len(vals), ifd_at + size + len(extra)))
                    extra += raw + (b"\0" if len(raw) % 2 else b"")
            body += struct.pack(e + "H", len(entries)) + b"".join(entries) + struct.pack(e + "I", 0) + extra
            spots.append(ifd_at)
        struct.pack_into(e + "I", body, 4, spots[0])
        for a, nxt in zip(spots, spots[1:]):
            n = struct.unpack_from(e + "H", body, a)[0]
            struct.pack_into(e + "I", body, a + 2 + 12 * n, nxt)
        (OUT / name).write_bytes(bytes(body))

    gv = lambda x, y: grey(x, y)
    base = lambda w, h, bits, photo, spp=1: [(256, 4, [w]), (257, 4, [h]), (258, 3, [bits] * spp), (259, 3, [1]), (262, 3, [photo]), (277, 3, [spp]), (278, 3, [h])]
    tiff("grey8-white-is-zero.tif", base(W, H, 8, 0) + [("data", bytes(255 - gv(x, y) for y in range(H) for x in range(W)))])
    nib = bytes((((gv(x, y) >> 4) << 4) | (gv(x + 1, y) >> 4)) for y in range(H) for x in range(0, W, 2))
    tiff("grey4.tif", base(W, H, 4, 1) + [("data", nib)])
    two = bytes(sum((gv(x0 + i, y) >> 6) << (6 - 2 * i) for i in range(4)) for y in range(H) for x0 in range(0, W, 4))
    tiff("grey2.tif", base(W, H, 2, 1) + [("data", two)])
    tiff("palette4.tif", base(8, 2, 4, 3) + [(320, 3, [v * 257 for ch in range(3) for v in [PALETTE[i % 4][ch] for i in range(16)]]),
                                              ("data", bytes([0x01, 0x23, 0x45, 0x67] * 2))])
    tiff("rgb-bigendian-plain.tif", base(W, H, 8, 2, 3) + [("data", b"".join(bytes(pic(x, y)) for y in range(H) for x in range(W)))], little=False)
    tiff("rgb-orientation-3.tif", base(W, H, 8, 2, 3) + [(274, 3, [3]), ("data", b"".join(bytes(pic(x, y)) for y in range(H) for x in range(W)))])
    tiff("rgb-extra-unspecified.tif", base(2, 1, 8, 2, 4) + [(338, 3, [0]), ("data", bytes([10, 20, 30, 0, 40, 50, 60, 0]))])
    # colour profiles (tag 34675): our own small ones, so that whether one was applied can't be mistaken
    spec = importlib.util.spec_from_file_location("heic", Path(__file__).with_name("make-test-heic.py"))
    heic = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(heic)
    icc = lambda p: [(34675, 7, list(p))]
    rgb = [("data", b"".join(bytes(pic(x, y)) for y in range(H) for x in range(W)))]
    swapped = heic.profile("Red and green exchanged", True)
    tiff("profile-swapped.tif", base(W, H, 8, 2, 3) + icc(swapped) + rgb)
    tiff("profile-srgb.tif", base(W, H, 8, 2, 3) + icc(heic.profile("sRGB", False)) + rgb)
    tiff("profile-damaged.tif", base(W, H, 8, 2, 3) + icc(swapped[:20] + bytes(200)) + rgb)
    tiff("profile-alpha.tif", base(W, H, 8, 2, 4) + [(338, 3, [2])] + icc(swapped)
         + [("data", b"".join(bytes((*pic(x, y), 128)) for y in range(H) for x in range(W)))])
    tiff("profile-grey-linear.tif", base(W, H, 8, 1) + icc(grey_linear()) + [("data", bytes([128]) * (W * H))])

    page = lambda v: base(2, 2, 8, 1) + [("data", bytes([v] * 4))]
    tiff("pages-plain.tif", None, pages=[page(10), page(120), page(240)])


main()
