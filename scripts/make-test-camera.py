#!/usr/bin/env python3
"""Makes the camera and artist test files in test/previews/ from pictures drawn here (nobody's photos).

PSD, PSB, DDS, HDR and EXR are written by ImageMagick, so our readers are checked against files we did not write.
The camera-RAW and package files are put together here from their published layouts: they show the reader finds the
picture, not that any real camera's file opens. test/previews.test.cjs draws the same pictures and compares.
Needs ffmpeg and ImageMagick's convert. Run from the repository: python3 scripts/make-test-camera.py
"""
import io
import os
import struct
import subprocess
import zipfile
import zlib

OUT = os.path.join(os.path.dirname(__file__), '..', 'test', 'previews')
W, H = 64, 48
# Four flat blocks, so lossy packings keep them: top left red, top right green, bottom left blue, bottom right grey.
BLOCKS = [(220, 40, 40), (40, 180, 40), (40, 40, 220), (128, 128, 128)]


def pixel(x, y):
    return BLOCKS[(1 if x >= W // 2 else 0) + (2 if y >= H // 2 else 0)]


def ppm(w, h, colour):
    return b'P6\n%d %d\n255\n' % (w, h) + bytes(v for y in range(h) for x in range(w) for v in colour(x, y))


def pam(colour):
    head = b'P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n' % (W, H)
    return head + bytes(v for y in range(H) for x in range(W) for v in colour(x, y))


def run(args, data):
    return subprocess.run(args, input=data, stdout=subprocess.PIPE, check=True).stdout


def jpeg(w, h, colour):
    return run(['ffmpeg', '-v', 'error', '-f', 'image2pipe', '-c:v', 'ppm', '-i', '-', '-c:v', 'mjpeg', '-q:v', '2',
                '-pix_fmt', 'yuvj444p', '-bitexact', '-f', 'image2pipe', '-'], ppm(w, h, colour))


def png(w, h, colour):
    raw = b''.join(b'\0' + bytes(v for x in range(w) for v in colour(x, y)) for y in range(h))

    def chunk(name, body):
        return struct.pack('>I', len(body)) + name + body + struct.pack('>I', zlib.crc32(name + body))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def write(name, data):
    with open(os.path.join(OUT, name), 'wb') as f:
        f.write(data)


def magick(name, args, source):
    subprocess.run(['convert', *args[0], '-', *args[1], os.path.join(OUT, name)], input=source, check=True)


def tiff_raw(extra_fields, blobs, magic=b'II*\0', orientation=1, beneath=None, gap=b''):
    """A little TIFF-shaped camera file: a first list with a make and a way-up number, then the blobs after it."""
    fields = [(271, 2, b'Test\0'), (274, 3, struct.pack('<H', orientation)), *extra_fields]
    if beneath is not None:
        fields.append((330, 4, struct.pack('<I', 0)))
    fields.sort()
    at = 8 + len(gap)
    size = 2 + len(fields) * 12 + 4
    tail = b''
    entries = b''
    for tag, kind, raw in fields:
        count = len(raw) // {1: 1, 2: 1, 3: 2, 4: 4}[kind]
        if len(raw) <= 4:
            value = raw.ljust(4, b'\0')
        else:
            value = struct.pack('<I', at + size + len(tail))
            tail += raw + b'\0' * (len(raw) % 2)
        entries += struct.pack('<HHI', tag, kind, count) + value
    if beneath is not None:
        # The list beneath, where a NEF or an ARW says what its sensor data is.
        where = at + size + len(tail)
        entries = entries.replace(struct.pack('<HHII', 330, 4, 1, 0), struct.pack('<HHII', 330, 4, 1, where))
        lower = struct.pack('<H', len(beneath)) + b''.join(struct.pack('<HHII', t, 4, 1, v) for t, v in beneath) + struct.pack('<I', 0)
        blobs = [lower, *blobs]
    head = magic + struct.pack('<I', at) + gap + struct.pack('<H', len(fields)) + entries + struct.pack('<I', 0) + tail
    return head + b''.join(blobs)


def developable_dng(orientation):
    """A whole little DNG: real Bayer sensor data (RGGB, 16 bit) with a preview far smaller than the photo, so the
    preview can't stand in for it and LibRaw has to develop it. The four blocks, four times the preview's size."""
    w, h = W * 2, H * 2

    def light(v):
        v /= 255
        return int(round(65535 * (v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)))
    sensor = b''.join(struct.pack('<H', light(pixel(x // 2, y // 2)[(x & 1) + (y & 1)])) for y in range(h) for x in range(w))
    small = jpeg(16, 12, lambda x, y: pixel(x * 4, y * 4))
    xyz_to_srgb = (32406, -15372, -4986, -9689, 18758, 415, 557, -2040, 10570)
    short = lambda *v: struct.pack('<%dH' % len(v), *v)
    long_ = lambda v: struct.pack('<I', v)
    fields = [(254, 4, long_(0)), (256, 4, long_(w)), (257, 4, long_(h)), (258, 3, short(16)), (259, 3, short(1)),
              (262, 3, short(32803)), (271, 2, b'Test\0'), (272, 2, b'Small preview\0'), (273, 4, None), (274, 3, short(orientation)),
              (277, 3, short(1)), (278, 4, long_(h)), (279, 4, long_(len(sensor))), (33421, 3, short(2, 2)), (33422, 1, bytes((0, 1, 1, 2))),
              (50706, 1, bytes((1, 4, 0, 0))), (50708, 2, b'Test Small preview\0'), (50714, 3, short(0)), (50717, 4, long_(65535)),
              (50721, 10, b''.join(struct.pack('<ii', v, 10000) for v in xyz_to_srgb)),
              (50728, 5, struct.pack('<6I', 1, 1, 1, 1, 1, 1)), (50778, 3, short(21))]
    sizes = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8}
    start = 8 + 2 + len(fields) * 12 + 4
    tail = b''
    for tag, kind, raw in fields:
        if raw is not None and len(raw) > 4:
            tail += raw + b'\0' * (len(raw) % 2)
    strip = start + len(tail)
    entries, at = b'', start
    for tag, kind, raw in fields:
        raw = long_(strip) if raw is None else raw
        if len(raw) <= 4:
            value = raw.ljust(4, b'\0')
        else:
            value = long_(at)
            at += len(raw) + len(raw) % 2
        entries += struct.pack('<HHI', tag, kind, len(raw) // sizes[kind]) + value
    return b'II*\0' + long_(8) + struct.pack('<H', len(fields)) + entries + long_(0) + tail + sensor + small


def lossless():
    """The start of a lossless JPEG, as a camera's sensor data begins: larger than the preview, and never to be shown."""
    return b'\xff\xd8\xff\xc3\0\x11\x0c' + struct.pack('>HH', 3000, 4000) + b'\x03' + b'\0' * 9 + b'\xff\xda\0\x02' + b'\x01' * 40 + b'\xff\xd9'


def main():
    os.makedirs(OUT, exist_ok=True)
    big = jpeg(W, H, pixel)
    small = jpeg(16, 12, lambda x, y: (10, 10, 10))
    sensor = lossless()

    write('camera.nef', tiff_raw([(254, 4, struct.pack('<I', 1))], [small, sensor, big], beneath=[(262, 32803)]))
    write('camera.arw', tiff_raw([], [small, big], beneath=[(259, 32767)]))
    write('camera.dng', tiff_raw([(50706, 1, bytes([1, 4, 0, 0]))], [small, big, sensor]))
    write('camera-turned.cr2', tiff_raw([], [big, sensor], orientation=6, gap=b'CR\x02\0\0\0\0\0'))
    write('camera.orf', tiff_raw([], [small, big], magic=b'IIRO'))
    write('camera.rw2', tiff_raw([], [big], magic=b'IIU\0'))
    write('camera.raf', b'FUJIFILMCCD-RAW 0201FF383501'.ljust(148, b'\0') + big + sensor)
    cmt = b'II*\0' + struct.pack('<IH', 8, 1) + struct.pack('<HHIHHI', 274, 3, 1, 8, 0, 0)
    box = lambda name, body: struct.pack('>I', 8 + len(body)) + name + body
    write('camera-turned.cr3', box(b'ftyp', b'crx \0\0\0\x01crx isom') + box(b'moov', box(b'CMT1', cmt)) + box(b'mdat', small + big))
    write('camera-no-preview.dng', tiff_raw([(50706, 1, bytes([1, 4, 0, 0]))], [sensor]))

    merged = png(W, H, pixel)
    little = png(8, 6, lambda x, y: (10, 10, 10))
    for name, members in {
        'drawing.ora': [('mimetype', b'image/openraster', False), ('mergedimage.png', merged, True), ('Thumbnails/thumbnail.png', little, False)],
        'painting.kra': [('mimetype', b'application/x-krita', False), ('preview.png', little, True), ('mergedimage.png', merged, False)],
        'layout.sketch': [('document.json', b'{}', True), ('previews/preview.png', merged, True)],
        'art.procreate': [('Document.archive', b'x', False), ('QuickLook/Thumbnail.png', merged, True)],
        'empty.ora': [('mimetype', b'image/openraster', False), ('stack.xml', b'<image/>', True)],
    }.items():
        out = io.BytesIO()
        with zipfile.ZipFile(out, 'w') as z:
            for member, data, packed in members:
                info = zipfile.ZipInfo(member, (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED if packed else zipfile.ZIP_STORED
                z.writestr(info, data)
        write(name, out.getvalue())

    entry = lambda kind, data: kind + struct.pack('>I', 8 + len(data)) + data
    body = entry(b'icp4', little) + entry(b'ic07', merged)
    write('app.icns', b'icns' + struct.pack('>I', 8 + len(body)) + body)

    solid = ppm(W, H, pixel)
    see = pam(lambda x, y: (*pixel(x, y), 255 if x < W // 2 else 128))
    # Photoshop keeps a see-through picture's colours mixed with white; ImageMagick writes what it is given, so it is given that.
    matted = pam(lambda x, y: (*pixel(x, y), 255) if x < W // 2 else (*[round((v * 128 + 255 * 127) / 255) for v in pixel(x, y)], 128))
    magick('rgb.psd', ([], ['-depth', '8', '-type', 'TrueColor']), solid)
    magick('rgb-raw.psd', ([], ['-depth', '8', '-type', 'TrueColor', '-compress', 'none']), solid)
    magick('rgb16.psd', ([], ['-depth', '16', '-type', 'TrueColor']), solid)
    magick('see-through.psd', ([], ['-depth', '8', '-type', 'TrueColorAlpha']), matted)
    magick('rgb.psb', ([], ['-depth', '8', '-type', 'TrueColor']), solid)
    magick('grey.psd', ([], ['-colorspace', 'Gray', '-depth', '8', '-type', 'Grayscale']), solid)
    magick('cmyk.psd', ([], ['-colorspace', 'CMYK', '-depth', '8']), solid)
    magick('dxt1.dds', ([], ['-define', 'dds:compression=dxt1', '-define', 'dds:mipmaps=0']), solid)
    magick('dxt5.dds', ([], ['-define', 'dds:compression=dxt5', '-define', 'dds:mipmaps=0']), see)
    magick('plain.dds', ([], ['-define', 'dds:compression=none', '-define', 'dds:mipmaps=0']), see)
    magick('light.hdr', ([], ['-colorspace', 'RGB']), solid)
    magick('zip.exr', ([], ['-colorspace', 'RGB', '-compress', 'zip']), solid)
    magick('zips.exr', ([], ['-colorspace', 'RGB', '-compress', 'zips']), solid)
    magick('rle.exr', ([], ['-colorspace', 'RGB', '-compress', 'rle']), solid)
    magick('raw.exr', ([], ['-colorspace', 'RGB', '-compress', 'none']), solid)
    magick('piz.exr', ([], ['-colorspace', 'RGB', '-compress', 'piz']), solid)


if __name__ == '__main__':
    main()
