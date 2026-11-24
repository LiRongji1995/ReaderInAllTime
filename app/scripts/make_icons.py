#!/usr/bin/env python3
"""生成 App 图标（需要 Pillow）：米白底、淡橙色圆、三本书脊 + 一张唱片。"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG, INK, SUN = (245, 241, 234), (47, 43, 39), (227, 163, 116)
SPINES = [(138, 154, 134), (208, 140, 91), (143, 163, 181)]


def draw(size, pad_ratio=0.0):
    s = 1024
    im = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(im)
    inset = s * pad_ratio
    scale = (s - 2 * inset) / s

    def p(x, y):
        return inset + x * scale, inset + y * scale

    def box(x0, y0, x1, y1):
        return (*p(x0, y0), *p(x1, y1))

    im2 = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(im2)
    d2.ellipse(box(232, 190, 792, 750), fill=SUN + (95,))
    im.paste(im2, (0, 0), im2)
    d = ImageDraw.Draw(im)
    # 书架
    d.rounded_rectangle(box(196, 780, 828, 806), radius=10 * scale, fill=INK)
    x = 250
    for (w, h), c in zip([(92, 430), (78, 380), (98, 470)], SPINES):
        d.rounded_rectangle(box(x, 780 - h, x + w, 780), radius=10 * scale, fill=c)
        d.rectangle(box(x, 780 - h + 40, x + w, 780 - h + 52), fill=BG)
        d.rectangle(box(x, 780 - 70, x + w, 780 - 58), fill=BG)
        x += w + 14
    # 唱片
    d.ellipse(box(560, 440, 900, 780), fill=INK)
    d.ellipse(box(690, 570, 770, 650), fill=SUN)
    d.ellipse(box(720, 600, 740, 620), fill=INK)
    return im.resize((size, size), Image.Resampling.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    draw(180).save(OUT / "apple-touch-icon.png")
    draw(192).save(OUT / "icon-192.png")
    draw(512).save(OUT / "icon-512.png")
    draw(512, pad_ratio=0.1).save(OUT / "icon-maskable-512.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
