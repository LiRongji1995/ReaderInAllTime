// 搜索结果的解析与排序 —— 浏览器和 Worker 共用（不依赖任何运行环境）

/** Apple（iTunes Search API）。这类请求必须从手机/浏览器直接发：
 *  Cloudflare 的出口 IP 被 Apple 限流（429），服务器上查不到。 */
export function itunesUrls(kind, q) {
  const t = encodeURIComponent(q);
  // 香港、台湾商店中文歌最全；美国商店的英文歌排序最准。三家合并，按「几家都有、排得靠前」排序
  // 华语歌主要靠服务器上的 QQ 音乐；Apple 只查香港（粤语/港台）和美国（英文）两家，少发请求免得被限流
  const stores = ['hk', 'us'];
  if (kind === 'song') return stores.map((c) => `https://itunes.apple.com/search?media=music&entity=song&limit=15&country=${c}&term=${t}`);
  if (kind === 'album') return stores.map((c) => `https://itunes.apple.com/search?media=music&entity=album&limit=10&country=${c}&term=${t}`);
  if (kind === 'tv') return ['us', 'hk'].map((c) => `https://itunes.apple.com/search?media=tvShow&entity=tvSeason&limit=10&country=${c}&term=${t}`);
  if (kind === 'book') return [`https://itunes.apple.com/search?media=ebook&entity=ebook&limit=8&country=hk&term=${t}`];
  return [];
}

export function parseItunes(json, kind, store = '') {
  const list = json?.results || [];
  return list
    .filter((x) => (kind === 'album' ? x.collectionType === 'Album' || x.wrapperType === 'collection' : kind === 'song' ? x.kind === 'song' : true))
    .map((x, pos) => ({
      _pos: pos,
      _store: store,
      source: 'Apple',
      title: kind === 'album' ? x.collectionName : kind === 'tv' ? String(x.collectionName || '').replace(/,? (Season|第).*$/, '') : x.trackName || x.collectionName,
      creator: kind === 'tv' ? '' : x.artistName || '',
      year: (x.releaseDate || '').slice(0, 4),
      cover: (x.artworkUrl100 || '').replace(/\/\d+x\d+bb\./, '/600x600bb.'),
      link: x.trackViewUrl || x.collectionViewUrl || '',
      extra: kind === 'song' ? (x.collectionName || '').replace(/ - (Single|EP)$/, '') : x.primaryGenreName || '',
      category: x.primaryGenreName || '',
    }))
    .filter((x) => x.title && x.cover);
}

// 繁→简（常用字），只用于比对，不改动显示的标题
const TRAD = '說祕這個們來時會對愛讓從沒還過開關長東見學話頭間問聽覺發樣點給經現實裡裏後夢戀憶淚傷歲風雲雙聲歡傳魚鳥龍鳳華國葉萬與為無馬書車門飛業樂語錯親隻邊達遠進運遲選憂懷戰擊據斷歷殺氣漢灣燈爭爾牆獨獻異畫當盡監礎禮種穩筆節範簡糧純紅紀納線練組細終結絕統絲綠網緣總編繼續羅習聖聯職腦臉興舊莊蘇蘭處號蝦衛補裝製複規視觀計記許論設試詩誰調談請諾證識護讀變豐貝負財貨質購賽贏趙跡踐軍輕載輪轉農適遺郵鄉醫釋鐘鋼錢錄鍾鏡鐵閃閱闆陽陰陸隊際隨險難雞電霧靈靜響頁順須預領題顏願類顧顯飯飲餘館驗驚體髮鬥鬧魯鮮麗麥黃齊齡嗎媽孫寶寫將屆層帶師帳幫廣張彈徵戲揮換擁擇數敵曆曉條楊樹橋機檔權滿漁潔濃灑熱爺牽狀獎瑪環產畢癒療皚盤硃確禪稱窮競簽籃紙紛級綜緊縣罷聞肅脫蓋蔣蕭藍藝蟲衝襯覽訊訓誌課謝講譜讚豬貓賦賭趕躍輯辦辭違遙鄧鄰醜釣鈴銀鎖鑽閉閒闊隱雜雖韓韻頌頓頻顆颱飄餅騎驅鬱鴨鵝鷹黨臺檯遊週迴傢嚮鍋劍劇劉勁勞勢勝區協卻參嘆噸嚴囉圓圖團壓壞壯夠奪奮婦嬰寧審尋導屬島嶺巖幣幹幾廳彥徑復恆惡惱態慣慶憑戶撲擔擬攝攤敗敘斃晝暫曬朧棄構槍樓標樞歐殘毀準溫滅漸潛澤濱瀟災烏煙爛犧獄獵獸瑣瓊甦癡盜睏矯碼礙稅積穀窩籤糾紋絡綁維緒緩緻縫縮繩繪罰羨聰膽臨艦艱芻莖蒼蓮蔥薦藥蘋蘿虛蠟衆術襲覓觸訂詞詳誇誤誘諸謎謠譯議豎貢貪貴貼費賀賓賞賢賬贈贊蹤軟較輩輸辯遞遷鄭醬釀針鈕鉛銘鋒錦鍵鎮鏈鐳閣闖陣陳隸雛離靂韋頒頸顛颳飢飽餓駕騙騰驕驢骯髒鬆鬍鯨鳴鴿鶴鹽麼黴鼕齒龜鑰匯嘩擺曠歎殼灘癢盪矇籠糰纏罈聶蘊讒豔鑑靄韁驟鬢鷗涼淺淨減測湯滄滾漲潑澀濕瀏瀰倫傑綸瑋濤鴻瑩穎誼嶼紘瀾颯緯';
const SIMP = '说秘这个们来时会对爱让从没还过开关长东见学话头间问听觉发样点给经现实里里后梦恋忆泪伤岁风云双声欢传鱼鸟龙凤华国叶万与为无马书车门飞业乐语错亲只边达远进运迟选忧怀战击据断历杀气汉湾灯争尔墙独献异画当尽监础礼种稳笔节范简粮纯红纪纳线练组细终结绝统丝绿网缘总编继续罗习圣联职脑脸兴旧庄苏兰处号虾卫补装制复规视观计记许论设试诗谁调谈请诺证识护读变丰贝负财货质购赛赢赵迹践军轻载轮转农适遗邮乡医释钟钢钱录钟镜铁闪阅板阳阴陆队际随险难鸡电雾灵静响页顺须预领题颜愿类顾显饭饮余馆验惊体发斗闹鲁鲜丽麦黄齐龄吗妈孙宝写将届层带师帐帮广张弹征戏挥换拥择数敌历晓条杨树桥机档权满渔洁浓洒热爷牵状奖玛环产毕愈疗皑盘朱确禅称穷竞签篮纸纷级综紧县罢闻肃脱盖蒋萧蓝艺虫冲衬览讯训志课谢讲谱赞猪猫赋赌赶跃辑办辞违遥邓邻丑钓铃银锁钻闭闲阔隐杂虽韩韵颂顿频颗台飘饼骑驱郁鸭鹅鹰党台台游周回家向锅剑剧刘劲劳势胜区协却参叹吨严啰圆图团压坏壮够夺奋妇婴宁审寻导属岛岭岩币干几厅彦径复恒恶恼态惯庆凭户扑担拟摄摊败叙毙昼暂晒胧弃构枪楼标枢欧残毁准温灭渐潜泽滨潇灾乌烟烂牺狱猎兽琐琼苏痴盗困矫码碍税积谷窝签纠纹络绑维绪缓致缝缩绳绘罚羡聪胆临舰艰刍茎苍莲葱荐药苹萝虚蜡众术袭觅触订词详夸误诱诸谜谣译议竖贡贪贵贴费贺宾赏贤账赠赞踪软较辈输辩递迁郑酱酿针钮铅铭锋锦键镇链镭阁闯阵陈隶雏离雳韦颁颈颠刮饥饱饿驾骗腾骄驴肮脏松胡鲸鸣鸽鹤盐么霉冬齿龟钥汇哗摆旷叹壳滩痒荡蒙笼团缠坛聂蕴谗艳鉴霭缰骤鬓鸥凉浅净减测汤沧滚涨泼涩湿浏弥伦杰纶玮涛鸿莹颖谊屿纮澜飒纬';
const T2S = new Map([...TRAD].map((c, i) => [c, SIMP[i]]));
export const toSimp = (s) => [...String(s || '')].map((c) => T2S.get(c) || c).join('');

/** 去掉括号里的后缀和「 - 副标题」：「My Heart Will Go On (Love Theme from "Titanic")」→「My Heart Will Go On」 */
export const baseTitle = (t) => String(t || '').replace(/\s*[(\[（【][^)\]）】]*[)\]）】]/g, '').replace(/\s+[-–—]\s+.*$/, '').trim() || String(t || '');

/** 去重 + 按相关度排序；记错一两个字也能找到（「不知道的秘密」→「不能说的秘密」），按作者/歌手搜也算相关。
 *  排序：相关度 → 伴奏/翻唱/儿歌版往后 → Live/Remix 等版本排在原版之后 → Apple 等来源自己的先后（原唱通常排第一）→ 收录它的商店多的优先 */
export function rank(results, q) {
  const norm = (s) => toSimp(s).toLowerCase().replace(/[\s·・:：\-—《》()（）'’"“”.,!?！？]/g, '');
  const nq = norm(q);
  const overlap = (t) => { const a = [...nq]; const set = new Set(t); return a.length ? a.filter((c) => set.has(c)).length / a.length : 0; };
  const score = (r) => {
    const full = norm(r.title); const t = norm(baseTitle(r.title)); const alt = norm(r.extra); const c = norm(r.creator);
    if (t === nq || full === nq || alt === nq) return 0;
    if (c && t && nq.includes(c) && nq.includes(t)) return 0.5; // 「adele hello」= 歌手 + 歌名
    if (t.startsWith(nq) || full.startsWith(nq)) return 1;
    if (full.includes(nq) || nq.includes(t) || (alt && (alt.includes(nq) || nq.includes(alt)))) return 2;
    if (c && c.includes(nq)) return 2;
    return overlap(full) >= 0.5 ? 2.5 : 3;
  };
  const NOISE = /karaoke|instrumental|伴奏|翻唱|cover|lullaby|rockabye|music box|8-bit|tribute|made famous|in the style of|workout|bpm|lounge version|dj.?版|女声版|女聲版|\bdemo\b|soundtrack|原声|\bost\b|\bdlc\b|season pass|artbook|设定集/i;
  const VARIANT = /live|remix|acoustic|version|edit|remaster|demo|mix|版/i;
  const tier = (r) => {
    const all = `${r.title} ${r.creator} ${r.extra}`;
    if (NOISE.test(all)) return 2;
    const suffix = String(r.title).slice(baseTitle(r.title).length);
    return VARIANT.test(suffix) ? 1 : 0;
  };
  const merged = new Map();
  results.forEach((r, i) => {
    // 同名同首：「Céline Dion」和「Céline Dion & James Horner」算同一首，保留排在前面的那个
    const key = `${norm(baseTitle(r.title))}|${norm(String(r.creator).split(/\s*(?:&|,|、|feat\.?|和)\s*/i)[0])}|${tier(r)}`;
    const m = merged.get(key);
    if (m) { m._stores.add(r._store ?? i); m._best = Math.min(m._best, r._pos ?? 99); }
    else merged.set(key, { ...r, _stores: new Set([r._store ?? i]), _best: r._pos ?? 99, _i: i });
  });
  return [...merged.values()]
    .map((r) => [Math.floor(score(r) * 2) === 1 ? 0 : score(r), tier(r), r._best, -r._stores.size, r._i, r])
    .filter(([sc]) => sc < 3)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3] || a[4] - b[4])
    .slice(0, 16)
    .map((x) => { const { _stores, _best, _i, _pos, _store, ...r } = x[5]; return r; });
}
