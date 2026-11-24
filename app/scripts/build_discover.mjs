// 生成「发现」用的影视片库：data/discover/screen.json
//   Wikidata（地区、年份、类型、中文片名、英文维基条目）
// + IMDb 官方公开数据 title.ratings（评分与人数；仅供个人非商业使用）
// + 英文维基百科海报
// GitHub Actions 每周运行一次（.github/workflows/build-discover.yml），也可以本地：node app/scripts/build_discover.mjs
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toSimp } from '../public/js/catalog-core.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'data', 'discover', 'screen.json');
const UA = 'ZLibraryPersonalApp/1.1 (self-hosted personal reading log; weekly discovery build)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const REGIONS = {
  // langs：原始语言也必须对得上，避免把「无间道风云」这类有香港出资的美国片算成华语
  cn: { label: '华语', qids: ['Q148', 'Q8646', 'Q865', 'Q14773'], langs: ['Q7850', 'Q9192', 'Q9186', 'Q36495', 'Q33041'], minLinks: 6, minVotes: 3000 },
  us: { label: '美国', qids: ['Q30'], minLinks: 25, minVotes: 60000 },
  jp: { label: '日本', qids: ['Q17'], langs: ['Q5287'], minLinks: 10, minVotes: 8000 },
  kr: { label: '韩国', qids: ['Q884'], langs: ['Q9176'], minLinks: 8, minVotes: 5000 },
  uk: { label: '英国', qids: ['Q145'], minLinks: 18, minVotes: 30000 },
  eu: { label: '欧洲', qids: ['Q142', 'Q183', 'Q38', 'Q29', 'Q34', 'Q35', 'Q20', 'Q55', 'Q36', 'Q159', 'Q15180'], minLinks: 18, minVotes: 20000 },
};

export const GENRES = {
  action: { label: '动作', qids: ['Q188473', 'Q319221'] },
  war: { label: '战争', qids: ['Q369747'] },
  crime: { label: '犯罪', qids: ['Q959790', 'Q1342372'] },
  scifi: { label: '科幻', qids: ['Q471839', 'Q336059'] },
  romance: { label: '爱情', qids: ['Q1054574', 'Q859369'] },
  drama: { label: '剧情', qids: ['Q130232', 'Q1366112'] },
  comedy: { label: '喜剧', qids: ['Q157443', 'Q170238'] },
  thriller: { label: '惊悚', qids: ['Q2484376', 'Q182015'] },
  horror: { label: '恐怖', qids: ['Q200092'] },
  animation: { label: '动画', qids: ['Q202866', 'Q581714', 'Q1107', 'Q11086742'] },
  history: { label: '历史', qids: ['Q17013749', 'Q645928', 'Q1146335'] },
  fantasy: { label: '奇幻', qids: ['Q157394', 'Q1135802'] },
  mystery: { label: '悬疑', qids: ['Q1200678', 'Q2297927', 'Q5895'] },
  documentary: { label: '纪录', qids: ['Q93204'] },
};
const GENRE_OF = new Map(Object.entries(GENRES).flatMap(([k, g]) => g.qids.map((q) => [q, k])));

// 动画片在 Wikidata 里多半直接是「animated film」类，不在「film」下面；剧集同理
const TYPES = {
  film: ['Q11424', 'Q202866', 'Q229390', 'Q29168811'],
  tv: ['Q5398426', 'Q1259759', 'Q581714', 'Q63952888', 'Q526877', 'Q117467246'],
};
const ANIMATION_TYPES = new Set(['Q202866', 'Q581714', 'Q63952888', 'Q29168811']);

async function sparql(query, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }),
    });
    if (res.ok) return (await res.json()).results.bindings;
    console.warn(`  sparql ${res.status}, retry ${i + 1}`);
    await sleep(5000 * (i + 1));
  }
  throw new Error('Wikidata query kept failing');
}

const DECADES = [[1900, 1969], [1970, 1979], [1980, 1989], [1990, 1999], [2000, 2009], [2010, 2019], [2020, 2099]];

function query(type, region, [from, to]) {
  const r = REGIONS[region];
  const types = TYPES[type].map((q) => `wd:${q}`).join(' ');
  const lang = r.langs ? `?item wdt:P364 ?lang. VALUES ?lang { ${r.langs.map((q) => `wd:${q}`).join(' ')} }` : '';
  // 剧集门槛放低一些：条目普遍比电影少
  const minLinks = type === 'tv' ? Math.max(4, Math.round(r.minLinks / 2)) : r.minLinks;
  return `SELECT ?item ?imdb ?year ?genres ?types ?zh ?en ?enwiki WHERE {
  { SELECT ?item (SAMPLE(?id) AS ?imdb) (MIN(YEAR(?d)) AS ?year)
      (GROUP_CONCAT(DISTINCT STRAFTER(STR(?g), "entity/"); separator=",") AS ?genres)
      (GROUP_CONCAT(DISTINCT STRAFTER(STR(?t), "entity/"); separator=",") AS ?types)
    WHERE {
      VALUES ?c { ${r.qids.map((q) => `wd:${q}`).join(' ')} }
      VALUES ?t { ${types} }
      ?item wdt:P31 ?t; wdt:P495 ?c; wdt:P345 ?id; wikibase:sitelinks ?sl.
      ${lang}
      FILTER(?sl >= ${minLinks})
      OPTIONAL { ?item wdt:P577 ?d1 }
      OPTIONAL { ?item wdt:P580 ?d2 }
      BIND(COALESCE(?d1, ?d2) AS ?d)
      FILTER(BOUND(?d) && YEAR(?d) >= ${from} && YEAR(?d) <= ${to})
      OPTIONAL { ?item wdt:P136 ?g }
    } GROUP BY ?item }
  OPTIONAL { ?item rdfs:label ?zhcn FILTER(LANG(?zhcn) = "zh-cn") }
  OPTIONAL { ?item rdfs:label ?zhhans FILTER(LANG(?zhhans) = "zh-hans") }
  OPTIONAL { ?item rdfs:label ?zhplain FILTER(LANG(?zhplain) = "zh") }
  OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?enwiki schema:about ?item; schema:isPartOf <https://en.wikipedia.org/> }
  BIND(COALESCE(?zhcn, ?zhhans, ?zhplain) AS ?zh)
}`;
}

async function loadRatings() {
  const res = await fetch('https://datasets.imdbws.com/title.ratings.tsv.gz', { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`IMDb ratings ${res.status}`);
  const lines = createInterface({ input: Readable.fromWeb(res.body).pipe(createGunzip()) });
  const map = new Map();
  for await (const line of lines) {
    const [id, avg, votes] = line.split('\t');
    if (id === 'tconst') continue;
    const v = Number(votes);
    if (v >= 300) map.set(id, [Number(avg), v]);
  }
  return map;
}

async function posters(enTitles) {
  const out = new Map();
  for (let i = 0; i < enTitles.length; i += 50) {
    const batch = enTitles.slice(i, i + 50);
    const url = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', titles: batch.join('|'), prop: 'pageimages',
      piprop: 'thumbnail', pithumbsize: '400', pilicense: 'any', redirects: '1',
    })}`;
    for (let t = 0; t < 4; t++) {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.ok) {
        const j = await res.json();
        const back = new Map((j.query?.redirects || []).map((r) => [r.to, r.from]));
        const norm = new Map((j.query?.normalized || []).map((r) => [r.to, r.from]));
        for (const p of j.query?.pages || []) {
          let k = back.get(p.title) || p.title;
          k = norm.get(k) || k;
          if (p.thumbnail?.source) out.set(k, p.thumbnail.source);
        }
        break;
      }
      await sleep(3000 * (t + 1));
    }
    await sleep(400);
  }
  return out;
}

async function main() {
  console.log('IMDb ratings…');
  const ratings = await loadRatings();
  console.log(`  ${ratings.size} titles with ≥300 votes`);
  const items = [];
  for (const type of Object.keys(TYPES)) {
    for (const region of Object.keys(REGIONS)) {
      const rows = [];
      for (const dec of DECADES) {
        try { rows.push(...await sparql(query(type, region, dec))); }
        catch (e) { console.warn(`  skip ${type} ${region} ${dec.join('-')}: ${e.message}`); }
        await sleep(800);
      }
      const r = REGIONS[region];
      // 剧集（尤其华语、韩剧）在 IMDb 上的评分人数普遍少很多，门槛按地区放低
      const minVotes = type === 'tv' ? Math.max(300, Math.round(r.minVotes / 10)) : r.minVotes;
      let kept = 0;
      for (const b of rows) {
        const imdb = b.imdb?.value;
        const rt = ratings.get(imdb);
        if (!rt || rt[1] < minVotes) continue;
        const genres = [...new Set((b.genres?.value || '').split(',').map((q) => GENRE_OF.get(q)).filter(Boolean))];
        if ((b.types?.value || '').split(',').some((q) => ANIMATION_TYPES.has(q)) && !genres.includes('animation')) genres.push('animation');
        items.push({
          k: type, c: region, imdb,
          t: toSimp(b.zh?.value || b.en?.value || ''), e: b.en?.value || '',
          y: Number(b.year?.value) || 0, r: rt[0], v: rt[1], g: genres,
          w: b.enwiki ? decodeURIComponent(b.enwiki.value.split('/wiki/')[1]).replace(/_/g, ' ') : '',
        });
        kept++;
      }
      console.log(`${type} ${region}: ${rows.length} from Wikidata, ${kept} kept`);
    }
  }
  // 同一部作品可能在多个地区出现（合拍片）：保留第一次
  const seen = new Set();
  const deduped = items.filter((x) => (seen.has(x.imdb) ? false : (seen.add(x.imdb), true)) && x.t && x.y);
  // 每个「类型 × 地区」只留评分最高的 PER_BUCKET 部，控制文件大小（手机上一次下载几百 KB）
  const PER_BUCKET = 500;
  const buckets = {};
  for (const x of deduped.sort((a, b) => b.r - a.r || b.v - a.v)) (buckets[`${x.k}|${x.c}`] ||= []).push(x);
  const unique = Object.values(buckets).flatMap((b) => b.slice(0, PER_BUCKET));
  console.log(`posters for ${unique.length} titles…`);
  const img = await posters([...new Set(unique.map((x) => x.w).filter(Boolean))]);
  const list = unique.map(({ w, ...x }) => ({ ...x, p: img.get(w) || '' })).filter((x) => x.p);
  list.sort((a, b) => b.r - a.r || b.v - a.v);
  await mkdir(path.dirname(OUT), { recursive: true });
  const meta = {
    updated: new Date().toISOString().slice(0, 10),
    regions: Object.fromEntries(Object.entries(REGIONS).map(([k, v]) => [k, v.label])),
    genres: Object.fromEntries(Object.entries(GENRES).map(([k, v]) => [k, v.label])),
  };
  await writeFile(OUT, JSON.stringify({ ...meta, items: list }) + '\n');
  console.log(`wrote ${list.length} titles to ${path.relative(ROOT, OUT)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
