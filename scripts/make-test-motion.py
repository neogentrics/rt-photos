#!/usr/bin/env python3
"""Makes the motion-photo and Live Photo test files in test/motion/ (a red picture and a one-second blue clip; nobody's photos).

Needs ffmpeg with x264 on the developer's computer; neither ships with the app. Run: python3 scripts/make-test-motion.py
"""
import struct
import subprocess
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "test" / "motion"


def made(*args, name):
    path = Path(tempfile.mkdtemp()) / name
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", *args, str(path)], check=True)
    return path.read_bytes()


def with_notes(jpeg, notes):
    """The JPEG with an XMP block put right after its first marker."""
    body = b"http://ns.adobe.com/xap/1.0/\0" + (
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        + notes + "</rdf:RDF></x:xmpmeta>").encode()
    return jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(body) + 2) + body + jpeg[2:]


def main():
    OUT.mkdir(exist_ok=True)
    jpeg = made("color=c=0xdc1e1e:s=64x48", "-frames:v", "1", name="still.jpg")
    clip = made("color=c=0x1e1edc:s=64x48:d=1:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", name="clip.mp4")
    v1 = ('<rdf:Description Camera:MotionPhoto="1"><Container:Directory><rdf:Seq>'
          '<rdf:li><Container:Item Item:Mime="image/jpeg" Item:Semantic="Primary"/></rdf:li>'
          f'<rdf:li><Container:Item Item:Mime="video/mp4" Item:Semantic="MotionPhoto" Item:Length="{len(clip)}"/></rdf:li>'
          "</rdf:Seq></Container:Directory></rdf:Description>")
    (OUT / "motion.jpg").write_bytes(with_notes(jpeg, v1) + clip)
    (OUT / "microvideo.jpg").write_bytes(with_notes(jpeg, f'<rdf:Description GCamera:MicroVideo="1" GCamera:MicroVideoOffset="{len(clip)}"/>') + clip)
    (OUT / "samsung.jpg").write_bytes(jpeg + b"MotionPhoto_Data" + clip)
    (OUT / "lying.jpg").write_bytes(with_notes(jpeg, '<rdf:Description GCamera:MicroVideoOffset="999999999"/>'))
    (OUT / "still.jpg").write_bytes(jpeg)
    (OUT / "IMG_0001.JPG").write_bytes(jpeg)
    (OUT / "IMG_0001.MOV").write_bytes(made("color=c=0x1e1edc:s=64x48:d=1:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", name="live.mov"))


if __name__ == "__main__":
    main()
