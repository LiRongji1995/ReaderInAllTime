#!/usr/bin/env python3
"""Build the homepage from data/library.csv.

Edit data/library.csv (one row per book, film, song or album) and data/intro.md --
directly, or through the web app in app/ -- then run:

    python3 scripts/build_page.py

It regenerates:
  * assets/walls/*-{light,dark}.svg  - 3x3 gallery walls (9 items per page)
  * assets/walls/<year>-stats-*.svg  - per-year category charts
  * README.md                        - the whole page

GitHub Actions runs this automatically whenever library.csv changes.
Requires Pillow (pip install Pillow==11.0.0).

library.csv columns
  id        stable id (8 hex chars), used by the app
  list      year finished (2026 / 2025 / ...), "reading" (in progress) or "watchlist" (want)
  kind      book | film | tv | game | song | album
  title     display title
  creator   author (book), director (film) or artist (song / album)
  year      release year (optional)
  category  free text, used for the statistics chart
  rating    1-5 (blank = not rated; halves like 4.5 allowed)
  date      date finished, YYYY-MM-DD (optional)
  review    one-line review (optional)
  image     path to the cached cover / poster
  note      optional path to a markdown note
"""
import base64
import csv
import io
from collections import Counter, OrderedDict
from pathlib import Path
from xml.sax.saxutils import escape

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "library.csv"
INTRO = ROOT / "data" / "intro.md"
OUT = ROOT / "assets" / "walls"
README = ROOT / "README.md"

THEMES = {
    "light": dict(bg="#F5F1EA", ink="#2F2B27", sub="#8A8178", num="#8A9A86", mat="#FFFFFF", shadow="0.20",
                  star="#D08C5B", track="#E7E0D5", book="#8A9A86", film="#D9A27C", tv="#B7A48C", game="#A79BB8", song="#8FA3B5", album="#8FA3B5"),
    "dark": dict(bg="#191817", ink="#EDE6DC", sub="#9C948A", num="#9DAE98", mat="#24221F", shadow="0.55",
                 star="#D9A27C", track="#2C2926", book="#8FA08B", film="#C9865A", tv="#8C7B66", game="#7E7392", song="#62778A", album="#62778A"),
}
SERIF = "'Songti SC','STSong','Noto Serif CJK SC','Source Han Serif SC',Georgia,serif"
SANS = "-apple-system,'PingFang SC','Helvetica Neue','Segoe UI','Noto Sans CJK SC','Microsoft YaHei',sans-serif"

W, COLS, PER_PAGE = 1000, 3, 9
COL_W = W / COLS
TOP, BOTTOM = 60, 30
KINDS = ("book", "film", "tv", "game", "song", "album")
FRAME = {"book": (190, 272), "film": (190, 285), "tv": (190, 285), "game": (190, 285), "song": (230, 230), "album": (230, 230)}
UNIT = {"book": "本", "film": "部", "tv": "部", "game": "款", "song": "首", "album": "张"}
LABEL = {"book": ("Read", "读过的书", "READ"), "film": ("Watched", "看过的电影", "WATCHED"),
         "tv": ("Series", "追过的剧", "SERIES"), "game": ("Played", "玩过的游戏", "PLAYED"),
         "song": ("Listened", "听过的歌", "SONGS"), "album": ("Albums", "听过的专辑", "ALBUMS")}
NOW = {"book": ("Reading", "在读"), "film": ("Watching", "在看"), "tv": ("Watching", "在追"), "game": ("Playing", "在玩"), "song": ("Listening", "在听"), "album": ("Listening", "在听")}
WANT = {"book": ("To read", "想读"), "film": ("To watch", "想看"), "tv": ("To watch", "想追"), "game": ("To play", "想玩"), "song": ("To listen", "想听"), "album": ("To listen", "想听")}
SPECIAL = ("reading", "watchlist")


# ------------------------------------------------------------------ data
def load():
    with DATA.open(encoding="utf-8-sig", newline="") as f:
        rows = [{k: (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]
    for r in rows:
        if r["kind"] not in UNIT:
            raise SystemExit(f"library.csv: unknown kind {r['kind']!r} for {r['title']}")
        if r["rating"]:
            v = float(r["rating"])
            if not 0 < v <= 5:
                raise SystemExit(f"library.csv: rating must be 1-5, got {r['rating']} for {r['title']}")
            r["rating"] = v
        else:
            r["rating"] = None
    return rows


def meta_line(r):
    return f"{r['year']} · {r['creator']}" if r["kind"] in ("film", "tv", "game", "song", "album") and r["year"] else r["creator"]


def stars(v):
    full = int(v)
    s = "★" * full + "☆" * (5 - full)
    return s if v == full else f"{s}  {v:g}"


# ------------------------------------------------------------------ images
_cache = {}


def art(path):
    """(data URI, aspect) for an image, shrunk to ~2x display size."""
    if path not in _cache:
        with Image.open(ROOT / path) as im:
            im = im.convert("RGB")
            aspect = im.width / im.height
            im.thumbnail((560, 560), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=82)
        _cache[path] = ("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode(), aspect)
    return _cache[path]


# ------------------------------------------------------------------ svg
def svg_open(h, t, extra=""):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{h}" viewBox="0 0 {W} {h}" role="img">
  <defs>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#000" flood-opacity="{t["shadow"]}"/>
    </filter>
    <filter id="grey"><feColorMatrix type="saturate" values="0.08"/></filter>{extra}
  </defs>
  <rect width="{W}" height="{h}" rx="16" fill="{t["bg"]}"/>'''


def wall(items, kind, theme, start_no, grey, rated):
    fw, fh = FRAME[kind]
    t = THEMES[theme]
    cap_h = 128 if rated else 104
    rows = (len(items) + COLS - 1) // COLS
    row_h = fh + cap_h
    out = [svg_open(TOP + rows * row_h + BOTTOM, t)]
    for i, r in enumerate(items):
        row, c = divmod(i, COLS)
        n = len(items) - row * COLS if row == rows - 1 else COLS
        cx = W / 2 + (c - (n - 1) / 2) * COL_W
        x, y = cx - fw / 2, TOP + row * row_h
        uri, aspect = art(r["image"])
        fit = "slice" if aspect < 0.85 else "meet"
        flt = ' filter="url(#grey)"' if grey else ""
        out.append(f'''  <clipPath id="c{i}"><rect x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" rx="3"/></clipPath>
  <rect x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" rx="3" fill="{t["mat"]}" filter="url(#sh)"/>
  <image x="{x:.1f}" y="{y}" width="{fw}" height="{fh}" preserveAspectRatio="xMidYMid {fit}" clip-path="url(#c{i})"{flt} href="{uri}"/>
  <text x="{cx:.1f}" y="{y + fh + 32}" text-anchor="middle" font-family="{SANS}" font-size="11" font-weight="600" letter-spacing="3" fill="{t["num"]}">NO. {start_no + i:02d}</text>
  <text x="{cx:.1f}" y="{y + fh + 60}" text-anchor="middle" font-family="{SERIF}" font-size="19" fill="{t["ink"]}">{escape(r["title"])}</text>
  <text x="{cx:.1f}" y="{y + fh + 84}" text-anchor="middle" font-family="{SANS}" font-size="13" letter-spacing=".5" fill="{t["sub"]}">{escape(meta_line(r))}</text>''')
        if r["rating"]:
            out.append(f'''  <text x="{cx:.1f}" y="{y + fh + 110}" text-anchor="middle" font-family="{SANS}" font-size="15" letter-spacing="2" fill="{t["star"]}">{stars(r["rating"])}</text>''')
    out.append("</svg>\n")
    return "\n".join(out)


def stats(groups, theme):
    """groups: OrderedDict kind -> list of rows. Horizontal bars per category."""
    t = THEMES[theme]
    panels = list(groups.items())
    counts = {k: Counter(r["category"] or "未分类" for r in v).most_common() for k, v in panels}
    max_rows = max(len(c) for c in counts.values())
    row_h, head = 34, 128
    h = head + max_rows * row_h + 40
    out = [svg_open(h, t)]
    pw = W / len(panels)
    for p, (kind, items) in enumerate(panels):
        x0 = p * pw + (56 if len(panels) > 1 else W / 2 - 260)
        bar_x, bar_w = x0 + 110, (pw - 56 * 2 - 110 - 40) if len(panels) > 1 else 330
        color = t[kind]
        rated = [r["rating"] for r in items if r["rating"]]
        out.append(f'''  <text x="{x0}" y="62" font-family="{SANS}" font-size="12" font-weight="600" letter-spacing="4" fill="{t["num"]}">{LABEL[kind][2]}</text>
  <text x="{x0}" y="104" font-family="{SERIF}" font-size="40" fill="{t["ink"]}">{len(items)}<tspan font-size="16" fill="{t["sub"]}" dx="8">{UNIT[kind]}</tspan></text>''')
        if rated:
            avg = sum(rated) / len(rated)
            out.append(f'''  <text x="{x0 + (bar_w + 150 if len(panels) > 1 else 520)}" y="104" text-anchor="end" font-family="{SANS}" font-size="13" fill="{t["sub"]}">平均 <tspan fill="{t["star"]}">★ {avg:.1f}</tspan> · {len(rated)} 个评分</text>''')
        top = max(n for _, n in counts[kind])
        for i, (cat, n) in enumerate(counts[kind]):
            y = head + i * row_h
            w = max(6, bar_w * n / top)
            out.append(f'''  <text x="{x0}" y="{y + 5}" font-family="{SANS}" font-size="14" fill="{t["ink"]}">{escape(cat)}</text>
  <rect x="{bar_x}" y="{y - 7}" width="{bar_w}" height="10" rx="5" fill="{t["track"]}"/>
  <rect x="{bar_x}" y="{y - 7}" width="{w:.1f}" height="10" rx="5" fill="{color}"/>
  <text x="{bar_x + bar_w + 14}" y="{y + 5}" font-family="{SANS}" font-size="13" fill="{t["sub"]}">{n}</text>''')
    out.append("</svg>\n")
    return "\n".join(out)


# ------------------------------------------------------------------ readme
def picture(stem, alt, width="100%"):
    return f'''<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./{stem}-dark.svg">
  <img src="./{stem}-light.svg" width="{width}" alt="{escape(alt, {'"': '&quot;'})}">
</picture>'''


DIVIDER = '''<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/decor/divider-dark.svg">
    <img src="./assets/decor/divider-light.svg" width="300" alt="">
  </picture>
</p>'''


def gallery(stem, items, kind, label, grey=False):
    rated = any(r["rating"] for r in items)
    parts = []
    for k, p in enumerate(range(0, len(items), PER_PAGE), start=1):
        page = items[p:p + PER_PAGE]
        name = f"{stem}-{k}"
        for theme in THEMES:
            (OUT / f"{name}-{theme}.svg").write_text(wall(page, kind, theme, p + 1, grey, rated), encoding="utf-8")
        a, b = p + 1, p + len(page)
        alt = f"{label}（No. {a:02d}–{b:02d}）：" + "、".join(f"《{r['title']}》" for r in page)
        img = picture(f"assets/walls/{name}", alt)
        if k == 1:
            parts.append(img)
        else:
            parts.append(f'''<details>
<summary><sub>&nbsp;展开另外 {len(page)} {UNIT[kind]} &nbsp;·&nbsp; No. {a:02d} – {b:02d}</sub></summary>
<br>

{img}

</details>''')
    return "\n\n".join(parts)


def main():
    rows = load()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.svg"):
        old.unlink()

    years = sorted({r["list"] for r in rows if r["list"] not in SPECIAL}, reverse=True)
    watch = [r for r in rows if r["list"] == "watchlist"]
    now = [r for r in rows if r["list"] == "reading"]
    intro = "<br>\n".join(l.strip() for l in INTRO.read_text(encoding="utf-8").splitlines() if l.strip())

    nav = ['<a href="#now">Now</a>'] if now else []
    nav += [f'<a href="#{y}">{y}</a>' for y in years[:1]]
    if watch:
        nav.append('<a href="#watchlist">Watchlist</a>')
    nav += [f'<a href="#{y}">{y}</a>' for y in years[1:]]
    nav.append('<a href="./data/library.csv">书单与评分</a>')

    sections = []
    if now:
        body = ["## Now", "<sub>正在进行中的。</sub>"]
        for k in KINDS:
            items = [r for r in now if r["kind"] == k]
            if items:
                body += [f"#### {NOW[k][0]} · {NOW[k][1]}", gallery(f"now-{k}s", items, k, NOW[k][1])]
        sections.append("\n\n".join(body + ["<br>"]))
    for y in years:
        groups = OrderedDict((k, [r for r in rows if r["list"] == y and r["kind"] == k]) for k in KINDS)
        groups = OrderedDict((k, v) for k, v in groups.items() if v)
        for theme in THEMES:
            (OUT / f"{y}-stats-{theme}.svg").write_text(stats(groups, theme), encoding="utf-8")
        summary = " &nbsp;&nbsp;·&nbsp;&nbsp; ".join(f"{LABEL[k][2]}&nbsp; {len(v)}" for k, v in groups.items())
        cats = "；".join(
            f"{LABEL[k][1]}：" + "、".join(f"{c} {n}" for c, n in Counter(r["category"] or "未分类" for r in v).most_common())
            for k, v in groups.items())
        body = [f"## {y}", f"<sub>{summary}</sub>", picture(f"assets/walls/{y}-stats", f"{y} 分类统计 —— {cats}")]
        for k, items in groups.items():
            en, zh, _ = LABEL[k]
            body.append(f"#### {en} · {zh}")
            body.append(gallery(f"{y}-{k}s", items, k, f"{y} {zh}"))
            notes = [r for r in items if r["note"]]
            if notes:
                body.append("<sub>读书笔记 → " + " · ".join(
                    f'<a href="./{r["note"]}">《{escape(r["title"])}》</a>' for r in notes) + "</sub>")
            body.append("<br>")
        sections.append("\n\n".join(body))
        if y == years[0] and watch:
            kinds = [k for k in KINDS if any(r["kind"] == k for r in watch)]
            line = ("还没看过的，先褪成黑白；看完了，再把颜色还给它。" if kinds == ["film"]
                    else "还没读、没看、没听的，先褪成黑白；完成了，再把颜色还给它。")
            body = ["## Watchlist", f"<sub>{line}</sub>"]
            for k in kinds:
                if len(kinds) > 1:
                    body.append(f"#### {WANT[k][0]} · {WANT[k][1]}")
                body.append(gallery(f"watchlist-{k}s", [r for r in watch if r["kind"] == k], k,
                                    f"{WANT[k][1]}的{ {'book': '书', 'film': '电影', 'tv': '剧', 'game': '游戏', 'song': '歌', 'album': '专辑'}[k] }", grey=True))
            sections.append("\n\n".join(body + ["<br>"]))

    readme = f'''<!-- 本页由 scripts/build_page.py 根据 data/library.csv 与 data/intro.md 自动生成。
     想改书单、分类或评分，请编辑 data/library.csv；直接改这个文件会在下次生成时被覆盖。 -->

<a id="top"></a>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/decor/banner-dark.svg">
  <img src="./assets/decor/banner-light.svg" width="100%" alt="Reader in All Time —— 读过的书，看过的电影，和陪着它们的那些年。">
</picture>

<br>
<br>

<p align="center">
{intro}
</p>

<p align="center">
<sub>
{" &nbsp;&nbsp;/&nbsp;&nbsp; ".join(nav)}
</sub>
</p>

<br>

{DIVIDER}

''' + f"\n\n{DIVIDER}\n\n".join(sections) + f'''

{DIVIDER}

<p align="center">
<i>Keep reading. Keep watching. Keep wondering.</i>
<br>
<sub>since 2025 &nbsp;·&nbsp; <a href="#top">back to top ↑</a></sub>
</p>
'''
    README.write_text(readme, encoding="utf-8")
    print(f"built {len(rows)} entries across {len(years)} years, {len(watch)} on watchlist")


if __name__ == "__main__":
    main()
