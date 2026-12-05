from pathlib import Path
import struct
import zlib

OUT = Path(__file__).resolve().parents[1] / "src-tauri" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

BG = (23, 23, 28, 255)
ACCENT = (122, 92, 255, 255)


def make_png(size: int, path: Path) -> bytes:
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            row.extend(ACCENT if abs(x - y) < size * 0.12 else BG)
        rows.append(bytes(row))
    raw = b"".join(b"\x00" + row for row in rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(png)
    return png


def make_ico(png: bytes, path: Path) -> None:
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 22)
    path.write_bytes(header + entry + png)


for size, name in [
    (32, "32x32.png"),
    (128, "128x128.png"),
    (256, "128x128@2x.png"),
    (512, "icon.png"),
]:
    make_png(size, OUT / name)

ico_png = make_png(256, OUT / "_tmp256.png")
make_ico(ico_png, OUT / "icon.ico")
(OUT / "_tmp256.png").unlink()

print("icons generated in", OUT)
