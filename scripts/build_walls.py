#!/usr/bin/env python3
"""Compose 3x3 "gallery wall" SVGs (light + dark) from cached covers/posters.

GitHub READMEs cannot style tables, so each page of nine items is drawn as
one SVG with the artwork embedded, framed uniformly and captioned.
The README references assets/walls/<section>-<page>-<theme>.svg.

Requires macOS `sips` for shrinking artwork before embedding (falls back to
the original file elsewhere). Run from the repository root:

    python3 scripts/build_walls.py
"""
import base64
import shutil
import subprocess
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path("assets/walls")

THEMES = {
    "light": dict(bg="#F5F1EA", ink="#2F2B27", sub="#8A8178", num="#8A9A86", mat="#FFFFFF", shadow="0.20"),
    "dark": dict(bg="#191817", ink="#EDE6DC", sub="#9C948A", num="#9DAE98", mat="#24221F", shadow="0.55"),
}

SERIF = "'Songti SC','STSong','Noto Serif CJK SC','Source Han Serif SC',Georgia,serif"
SANS = "-apple-system,'PingFang SC','Helvetica Neue','Segoe UI','Microsoft YaHei',sans-serif"

W, COLS = 1000, 3
COL_W = W / COLS
TOP, CAP_H, BOTTOM = 60, 104, 30
PER_PAGE = 9

# ---------------------------------------------------------------- data
BOOKS_2026 = [
    ("失去的胜利", "埃里希·冯·曼施坦因"), ("我甚至相信你拥有整个宇宙", "巴勃罗·聂鲁达"), ("道德情操论", "亚当·斯密"),
    ("人妻约会指南", "李新野"), ("被讨厌的勇气", "岸见一郎 / 古贺史健"), ("猎豹", "尤·奈斯博"),
    ("铁血残明", "柯山梦"), ("经济学的思维方式", "保罗·海恩 等"), ("绍宋", "榴弹怕水"),
    ("百年孤独", "加西亚·马尔克斯"), ("原则", "瑞·达利欧"), ("X的悲剧", "埃勒里·奎因"),
]
FILMS_2026 = [
    ("天国王朝", "2005 · 雷德利·斯科特"), ("珍珠港", "2001 · 迈克尔·贝"), ("虎！虎！虎！", "1970 · 理查德·弗莱彻 等"),
    ("至暗时刻", "2017 · 乔·赖特"), ("机动部队", "2003 · 杜琪峰"), ("黑鹰坠落", "2001 · 雷德利·斯科特"),
    ("挽救计划", "2026 · 菲尔·罗德 / 克里斯·米勒"), ("大只佬", "2003 · 杜琪峰 / 韦家辉"), ("黑社会", "2005 · 杜琪峰"),
    ("黑社会2：以和为贵", "2006 · 杜琪峰"), ("阿甘正传", "1994 · 罗伯特·泽米吉斯"), ("灰猎犬号", "2020 · 亚伦·施耐德"),
    ("洛城机密", "1997 · 柯蒂斯·汉森"), ("七宗罪", "1995 · 大卫·芬奇"), ("指环王1：护戒使者", "2001 · 彼得·杰克逊"),
    ("指环王2：双塔奇兵", "2002 · 彼得·杰克逊"), ("指环王3：王者无敌", "2003 · 彼得·杰克逊"), ("共同警备区", "2000 · 朴赞郁"),
]
WATCHLIST = [
    ("阿拉伯的劳伦斯", "1962 · 大卫·里恩"), ("宾虚", "1959 · 威廉·惠勒"),
    ("天与地", "1990 · 角川春树"), ("天城山奇案", "1983 · 三村晴彦"),
]
BOOKS_2025 = [
    ("玻璃之锤", "贵志祐介"), ("雅思词汇真经", "刘洪波"), ("如首无作祟之物", "三津田信三"),
    ("浪潮之巅", "吴军"), ("福尔摩斯探案集", "阿瑟·柯南·道尔"), ("100个Go语言典型错误", "泰瓦·哈尔萨尼"),
    ("软件设计的哲学", "约翰·奥斯特豪特"), ("双月城的惨剧", "加贺美雅之"), ("情书", "岩井俊二"),
    ("Go专家编程", "任洪彩"), ("Dubliners", "James Joyce"), ("JavaScript高级程序设计", "马特·弗里斯比"),
    ("了凡四训", "袁了凡"), ("万历十五年", "黄仁宇"), ("理解人性", "阿尔弗雷德·阿德勒"),
    ("雪人", "尤·奈斯博"), ("以日为鉴", "衰退时代生存指南"), ("失去的三十年", "野口悠纪雄"),
]

# section name, image dir, entries, frame (w, h), greyscale
SECTIONS = [
    ("2026-books", "assets/covers/2026", BOOKS_2026, (190, 272), False),
    ("2026-films", "assets/posters/2026", FILMS_2026, (190, 285), False),
    ("watchlist", "assets/posters/watchlist", WATCHLIST, (190, 285), True),
    ("2025-books", "assets/covers/2025", BOOKS_2025, (190, 272), False),
]


# ---------------------------------------------------------------- drawing
def shrink(src: Path, tmp: Path) -> Path:
    """Downscale to ~2x display size so the SVGs stay light."""
    if not shutil.which("sips"):
        return src
    dst = tmp / (src.parent.name + "-" + src.name)
    subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82",
                    "--resampleHeightWidthMax", "560", str(src), "--out", str(dst)],
                   check=True, capture_output=True)
    return dst if dst.stat().st_size < src.stat().st_size else src


def aspect(path: Path) -> float:
    """width / height, via sips when available (else assume portrait)."""
    if not shutil.which("sips"):
        return 0.7
    out = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(path)],
                         check=True, capture_output=True, text=True).stdout.split()
    return int(out[out.index("pixelWidth:") + 1]) / int(out[out.index("pixelHeight:") + 1])


def data_uri(path: Path) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode()


def wall(items, frame, theme, start_no, grey):
    fw, fh = frame
    t = THEMES[theme]
    rows = (len(items) + COLS - 1) // COLS
    row_h = fh + CAP_H
    H = TOP + rows * row_h + BOTTOM
    out = [f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img">
  <defs>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#000" flood-opacity="{t["shadow"]}"/>
    </filter>
    <filter id="grey"><feColorMatrix type="saturate" values="0.08"/></filter>
  </defs>
  <rect width="{W}" height="{H}" rx="16" fill="{t["bg"]}"/>''']
    for i, (uri, title, meta, fit) in enumerate(items):
        r, c = divmod(i, COLS)
        n = len(items) - r * COLS if r == rows - 1 else COLS   # items in this row
        cx = W / 2 + (c - (n - 1) / 2) * COL_W                 # centre short rows
        x, y = cx - fw / 2, TOP + r * row_h
        img_filter = ' filter="url(#grey)"' if grey else ""
        out.append(f'''  <clipPath id="c{i}"><rect x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" rx="3"/></clipPath>
  <rect x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" rx="3" fill="{t["mat"]}" filter="url(#sh)"/>
  <image x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" preserveAspectRatio="xMidYMid {fit}" clip-path="url(#c{i})"{img_filter} href="{uri}"/>
  <text x="{cx:.1f}" y="{y + fh + 32}" text-anchor="middle" font-family="{SANS}" font-size="11" font-weight="600" letter-spacing="3" fill="{t["num"]}">NO. {start_no + i:02d}</text>
  <text x="{cx:.1f}" y="{y + fh + 60}" text-anchor="middle" font-family="{SERIF}" font-size="19" fill="{t["ink"]}">{escape(title)}</text>
  <text x="{cx:.1f}" y="{y + fh + 84}" text-anchor="middle" font-family="{SANS}" font-size="13" letter-spacing=".5" fill="{t["sub"]}">{escape(meta)}</text>''')
    out.append("</svg>\n")
    return "\n".join(out)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.svg"):
        old.unlink()
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for name, folder, entries, frame, grey in SECTIONS:
            items = []
            for i, (t, m) in enumerate(entries):
                src = Path(folder) / f"{i + 1:02d}.jpg"
                # crop portrait art to fill the frame; show square/landscape art whole on the mat
                fit = "slice" if aspect(src) < 0.85 else "meet"
                items.append((data_uri(shrink(src, tmp)), t, m, fit))
            for p in range(0, len(items), PER_PAGE):
                page = p // PER_PAGE + 1
                for theme in THEMES:
                    svg = wall(items[p:p + PER_PAGE], frame, theme, p + 1, grey)
                    (OUT / f"{name}-{page}-{theme}.svg").write_text(svg, encoding="utf-8")
                print(f"{name} page {page}: {len(items[p:p + PER_PAGE])} items")


if __name__ == "__main__":
    main()
