// iching.html 的檢查:資料完整性、起卦→本卦/變卦推算、斷卦取爻規則、速查表。
// 用法:node check-iching.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = __dirname;
const GUA = new Function(fs.readFileSync(path.join(ROOT, 'iching-data.js'), 'utf8') + '\nreturn GUA;')();
const PLAIN = new Function(fs.readFileSync(path.join(ROOT, 'iching-plain.js'), 'utf8') + '\nreturn PLAIN;')();
const js = fs.readFileSync(path.join(ROOT, 'iching.html'), 'utf8')
             .split('<script src="iching-plain.js"></script>')[1]
             .split('<script>')[1].split('</script>')[0];

// ---- 假 DOM,讓頁面 script 能在 node 裡初始化 ----
const el = () => ({
  innerHTML: '', textContent: '', value: '', disabled: false, className: '',
  dataset: {}, classList: { add() {}, remove() {}, contains: () => false },
  addEventListener(t, f) { (this._h = this._h || {})[t] = f; },
  appendChild() {}, querySelectorAll: () => [], scrollIntoView() {}, closest: () => null
});
const nodes = {};
global.document = {
  getElementById: id => nodes[id] || (nodes[id] = el()),
  createElement: () => el()
};

const F = new Function('GUA', 'PLAIN', js +
  '\nreturn {byLines,byUpLow,coinToss,isYang,isMoving,readingRule,guaBlock,yaoBlock,summaryBlock,theme,fullName,splitYao,deriveBlock,triOf,TRI_BITS,TRI,NAT,SYM,YAO_NO};')(GUA, PLAIN);

// 1. 六十四卦資料完整
assert.strictEqual(GUA.length, 64, '不是 64 卦');
GUA.forEach((g, i) => {
  assert.strictEqual(g.n, i + 1, '卦序不連續於 ' + g.name);
  assert(g.name && g.sym && g.gua, g.name + ' 欄位缺漏');
  assert.strictEqual(g.lines.length, 6, g.name + ' 爻數不是 6');
  assert.strictEqual(g.yao.length, 6, g.name + ' 爻辭不是 6 條');
  assert(g.note && g.note.length > 10, g.name + ' 缺白話');
  assert(g.xiang && g.xiang.length > 5, g.name + ' 缺象曰');
  // 引用自易學網的論斷:至少諸事/愛情/事業/建議四欄
  // 內容可以很短(否卦事業欄原文就只有「不順。」),只要求非空
  ['諸事', '愛情', '事業', '建議'].forEach(k =>
    assert(g.ref[k] && g.ref[k].trim(), g.name + ' 缺論斷欄「' + k + '」'));
  // 拆欄要拆乾淨:值裡不該再殘留另一個欄名
  Object.entries(g.ref).forEach(([k, v]) =>
    assert(!/(諸事|愛情|事業|財運|建議)：/.test(v), g.name + ' 的「' + k + '」欄還夾著別的欄位'));
});
// 乾坤才有用九/用六
GUA.forEach(g => assert.strictEqual(g.extra.length, (g.n === 1 || g.n === 2) ? 1 : 0, g.name + ' 用九用六異常'));

// 2. 上下卦 → 六爻(由下而上 = 下卦三爻 + 上卦三爻),且 64 種排列不重複
const BITS = { 乾:'111', 兌:'110', 離:'101', 震:'100', 巽:'011', 坎:'010', 艮:'001', 坤:'000' };
const seenLines = new Set(), seenUL = new Set();
GUA.forEach(g => {
  assert.strictEqual(g.lines.join(''), BITS[g.low] + BITS[g.up], g.name + ' 上下卦與六爻不符');
  assert(!seenLines.has(g.lines.join('')), '六爻重複:' + g.name);
  assert(!seenUL.has(g.up + g.low), '上下卦重複:' + g.name);
  seenLines.add(g.lines.join('')); seenUL.add(g.up + g.low);
});
assert.strictEqual(seenLines.size, 64, '六爻組合沒有蓋滿 64 種');

// 3. 爻題與陰陽相符(初九必為陽爻、六二必為陰爻…)
GUA.forEach(g => g.yao.forEach((y, i) => {
  const t = y.split('：')[0];
  assert.strictEqual(t.includes('九'), g.lines[i] === 1, g.name + ' 第' + (i + 1) + '爻「' + t + '」與陰陽不符');
  const pos = ['初', '二', '三', '四', '五', '上'][i];
  assert(t.includes(pos), g.name + ' 第' + (i + 1) + '爻「' + t + '」位置不符');
}));

// 4. 擲錢:只會出現 6/7/8/9,且四種都擲得出來
const hist = {};
for (let i = 0; i < 20000; i++) {
  const c = F.coinToss();
  assert([6, 7, 8, 9].includes(c.sum), '擲出非法值 ' + c.sum);
  assert.strictEqual(c.faces.length, 3, '不是三枚銅錢');
  hist[c.sum] = (hist[c.sum] || 0) + 1;
}
[6, 7, 8, 9].forEach(v => assert(hist[v] > 0, '擲不出 ' + v));
// 三枚銅錢的理論分布 1:3:3:1,給寬鬆區間避免偶發失敗
assert(hist[7] > hist[6] * 1.8 && hist[8] > hist[9] * 1.8, '擲錢分布不像 1:3:3:1 → ' + JSON.stringify(hist));

// 5. 本卦/變卦:窮舉 64 種卦象 × 64 種動爻組合,都要查得到且變卦正確
let combos = 0;
for (const g of GUA) {
  for (let mask = 0; mask < 64; mask++) {
    const moving = [0,1,2,3,4,5].filter(i => mask & (1 << i));
    const bianLines = g.lines.map((v, i) => moving.includes(i) ? (v ? 0 : 1) : v);
    const bian = F.byLines[bianLines.join('')];
    assert(bian, g.name + ' 動爻 ' + moving + ' 找不到變卦');
    // 動爻翻轉、不動爻不變
    g.lines.forEach((v, i) => assert.strictEqual(bian.lines[i], moving.includes(i) ? 1 - v : v,
      g.name + ' 變卦第' + (i + 1) + '爻不對'));
    // 全動的變卦必為錯卦,再全動一次要變回自己
    if (moving.length === 6) assert.strictEqual(F.byLines[bian.lines.map(v => 1 - v).join('')].n, g.n, g.name + ' 全動不可逆');
    combos++;
  }
}
assert.strictEqual(combos, 64 * 64, '窮舉數不對');

// 6. 斷卦取爻規則:0~6 動爻都要有結論,且指到的爻在範圍內、與規則相符
for (let m = 0; m <= 6; m++) {
  const moving = [0,1,2,3,4,5].slice(0, m);
  for (const ben of [GUA[0], GUA[1], GUA[10]]) {          // 乾、坤、泰
    const bianLines = ben.lines.map((v, i) => moving.includes(i) ? (v ? 0 : 1) : v);
    const r = F.readingRule(moving, ben, F.byLines[bianLines.join('')]);
    assert(r && r.text && r.text.length > 4, m + ' 動爻沒有斷卦結論');
    assert(['ben', 'bian', 'both'].includes(r.use), m + ' 動爻 use 值不合法');
    r.focus.forEach(i => assert(i >= 0 && i < 6, m + ' 動爻 focus 超出範圍'));
    if (m === 1 || m === 2) assert.deepStrictEqual(r.focus, moving, m + ' 動爻應指向動爻本身');
    if (m === 4) assert.strictEqual(r.focus.length, 2, '四爻動應指向兩個不動爻');
    if (m === 5) assert.strictEqual(r.focus.length, 1, '五爻動應指向唯一不動爻');
    if (m === 6 && ben.n === 1) assert(r.text.includes('用九'), '乾六爻皆動應看用九');
    if (m === 6 && ben.n === 2) assert(r.text.includes('用六'), '坤六爻皆動應看用六');
  }
}

// 7. 速查表:8×8 全部對得到卦,且自然象名稱與卦名相符(乾為天、地天泰…)
let cells = 0;
for (const up of F.TRI) for (const low of F.TRI) {
  const g = F.byUpLow[up + low];
  assert(g, '速查表缺 上' + up + '下' + low);
  cells++;
}
assert.strictEqual(cells, 64, '速查表不是 64 格');
assert.strictEqual(F.byUpLow['坤乾'].name, '泰', '地天泰對應錯誤(上下卦可能顛倒)');
assert.strictEqual(F.byUpLow['乾坤'].name, '否', '天地否對應錯誤');
assert.strictEqual(F.byUpLow['坎離'].name, '既濟', '水火既濟對應錯誤');
assert.strictEqual(F.byUpLow['離坎'].name, '未濟', '火水未濟對應錯誤');

// 8. 引用出處:每卦都要標作者並附回原文連結(該站版權聲明的條件)
const page = fs.readFileSync(path.join(ROOT, 'iching.html'), 'utf8');
assert(/易學網《簡易易經六十四卦卦義》/.test(page), '頁面未標示引用出處');
assert(/eee-learning\.com\/simple64\//.test(page), '頁面未附原文連結');
assert(/const SRC = n =>/.test(page), '每卦的來源連結函式不見了');
const dataHead = fs.readFileSync(path.join(ROOT, 'iching-data.js'), 'utf8').slice(0, 1200);
assert(/易學網/.test(dataHead) && /ctext\.org/.test(dataHead), '資料檔檔頭缺出處標註');

// 9. 本站白話與四面向分析:64 卦全齊,爻白話對得上爻辭條數
GUA.forEach(g => {
  const p = PLAIN[g.n];
  assert(p, g.name + ' 缺白話資料');
  ['intro', 'gua', '諸事', '愛情', '事業', '建議'].forEach(k =>
    assert(p[k] && p[k].trim(), g.name + ' 白話缺「' + k + '」'));
  assert(p.intro.startsWith(g.name), g.name + ' 的 intro 開頭不是卦名');
  assert(p.yao.length === 6, g.name + ' 爻白話不是 6 條');
  assert(p.extra.length === g.extra.length, g.name + ' 用九用六白話數量不符');
  // 白話不該混進原文的爻題,也不該有非漢字混入
  p.yao.forEach((w, i) => {
    assert(!/^(初|六|九|上|用)[九六二三四五]?：/.test(w), g.name + ' 第' + (i + 1) + '爻白話夾了爻題');
    assert(!/[가-힯぀-ヿ]/.test(w), g.name + ' 第' + (i + 1) + '爻白話混入非漢字');
  });
});

// 10. 版面:本卦/之卦區塊與動爻區塊都要照格式產出,且不出現 undefined
GUA.forEach(g => {
  const html = F.guaBlock(g, '本卦');
  ['本卦：' + g.name, '（' + F.fullName(g) + '）', '卦辭：', '白話：', '象曰：',
   '本站分析', '參考・易學網論斷', 'eee-learning.com/simple64/' + g.n].forEach(s =>
    assert(html.includes(s), g.name + ' 的版面缺少「' + s + '」'));
  assert(!/undefined|\[object/.test(html), g.name + ' 版面出現 undefined');
  // 動爻區塊:全部動爻都要列出,且白話在前、原文在後
  const moving2 = [0, 2, 5];
  const bian2 = F.byLines[g.lines.map((v, i) => moving2.includes(i) ? 1 - v : v).join('')];
  const rule2 = F.readingRule(moving2, g, bian2);
  const yb = F.yaoBlock(g, bian2, moving2, rule2);
  moving2.forEach(i => {
    const [t, w] = F.splitYao(g.yao[i]);
    assert(yb.includes(PLAIN[g.n].yao[i]), g.name + ' 動爻區漏了第' + (i + 1) + '爻的白話');
    assert(yb.includes(w), g.name + ' 動爻區漏了第' + (i + 1) + '爻的原文');
    assert(yb.indexOf(PLAIN[g.n].yao[i]) < yb.indexOf(w), g.name + ' 第' + (i + 1) + '爻應白話在前、原文在後');
  });
  assert(!/undefined/.test(yb), g.name + ' 動爻區塊出現 undefined');
});
assert(F.fullName(GUA[4]) === '水天需', '水天需 的全名組法不對');
assert(F.fullName(GUA[0]) === '乾為天', '乾為天 的全名組法不對');

console.log('OK  64 卦資料完整、爻題與陰陽相符、象曰與論斷齊全、出處標註完整');
console.log('    64 卦白話(卦辭+384 爻)與四面向分析齊全;本卦/之卦/動爻版面全數產出正常');
console.log('    ' + combos + ' 種(卦象×動爻)組合本卦變卦皆正確;斷卦 0~6 動爻規則齊全');
console.log('    速查表 64 格全對;擲錢分布 ' + JSON.stringify(hist));

// 11. 校對表:64 卦全展開,每列都要有原文與白話,且每卦附回易學網連結
const vjs = fs.readFileSync(path.join(ROOT, 'iching-verify.html'), 'utf8')
              .split('<script src="iching-plain.js"></script>')[1].split('<script>')[1].split('</script>')[0];
const vnodes = {};
global.document.getElementById = id => vnodes[id] || (vnodes[id] = { innerHTML: '' });
new Function('GUA', 'PLAIN', vjs)(GUA, PLAIN);
const vh = vnodes.all.innerHTML;
assert.strictEqual((vh.match(/class="gbox"/g) || []).length, 64, '校對表卦數不是 64');
// 每卦 8 列(卦辭+象曰+六爻),乾坤各多一列用九用六
assert.strictEqual((vh.match(/<td class="pos">/g) || []).length, 64 * 8 + 2, '校對表列數不對');
assert.strictEqual((vh.match(/eee-learning\.com\/simple64\//g) || []).length, 64, '校對表缺原文連結');
assert(!/undefined/.test(vh), '校對表出現 undefined');
GUA.forEach(g => assert(vh.includes('id="g' + g.n + '"'), g.name + ' 在校對表沒有錨點'));
console.log('    校對表 64 卦 × ' + ((64 * 8 + 2)) + ' 列原文/白話並列,每卦附原文連結');

// 12. 驗算欄:六個數字→陰陽→上下卦→卦,每一步印出來的都要跟資料一致
GUA.forEach(g => {
  const moving = [1, 4];
  const cast = g.lines.map((v, i) => ({ sum: v ? (moving.includes(i) ? 9 : 7) : (moving.includes(i) ? 6 : 8), faces: '手動' }));
  const bianLines = g.lines.map((v, i) => moving.includes(i) ? 1 - v : v);
  const bian = F.byLines[bianLines.join('')];
  const d = F.deriveBlock(cast, g, bian, moving);
  assert(d.includes(F.SYM[g.low] + g.low), g.name + ' 驗算欄的下卦不是 ' + g.low);
  assert(d.includes(F.SYM[g.up] + g.up), g.name + ' 驗算欄的上卦不是 ' + g.up);
  assert(d.includes('第 ' + g.n + ' 卦 ' + F.fullName(g)), g.name + ' 驗算欄的本卦結論不對');
  assert(d.includes('第 ' + bian.n + ' 卦 ' + F.fullName(bian)), g.name + ' 驗算欄的變卦結論不對');
  assert(!/undefined/.test(d), g.name + ' 驗算欄出現 undefined');
});
// 三畫卡与二進位元的對應要可逆
F.TRI.forEach(t => assert.strictEqual(F.triOf(F.TRI_BITS[t]), t, t + ' 的三畫卡位元對應不可逆'));
// 手動輸入介面存在
const pg = fs.readFileSync(path.join(ROOT, 'iching.html'), 'utf8');
assert(/id="manrun"/.test(pg) && /id="manrow"/.test(pg), '手動輸入六爻的介面不見了');
console.log('    驗算欄 64 卦逐步推導皆與資料一致;手動輸入介面就位');

// 13. 跨工具核對:外部排卦網站的三組結果,本卦/變卦/動爻必須算得一樣
const XCHECK = [
  { nums: [8,7,7,8,6,8], ben: '升', bian: '井', mv: [4] },
  { nums: [8,7,6,7,9,8], ben: '困', bian: '恒', mv: [2,4] },
  { nums: [9,8,6,9,7,8], ben: '隨', bian: '蹇', mv: [0,2,3] }
];
XCHECK.forEach((c, k) => {
  const lines = c.nums.map(v => (v === 7 || v === 9) ? 1 : 0);
  const moving = c.nums.map((v, i) => (v === 6 || v === 9) ? i : -1).filter(i => i >= 0);
  const ben = F.byLines[lines.join('')];
  const bian = F.byLines[lines.map((v, i) => moving.includes(i) ? 1 - v : v).join('')];
  assert.strictEqual(ben.name, c.ben, '外部核對第' + (k+1) + '組本卦不符:得到 ' + ben.name);
  assert.strictEqual(bian.name, c.bian, '外部核對第' + (k+1) + '組變卦不符:得到 ' + bian.name);
  assert.deepStrictEqual(moving, c.mv, '外部核對第' + (k+1) + '組動爻位置不符');
  // 不管動幾爻,每一條動爻爻辭都要列出來
  const yb = F.yaoBlock(ben, bian, moving, F.readingRule(moving, ben, bian));
  moving.forEach(i => assert(yb.includes(F.splitYao(ben.yao[i])[1]),
    '第' + (k+1) + '組漏列了 ' + ben.name + ' 的第' + (i+1) + '爻爻辭'));
});
console.log('    外部排卦工具三組結果核對一致(升→井、困→恒、隨→蹇)');

// 14. 選卦反推:任意本卦×變卦都能反推出唯一的六個數字,且再算一次要回到原點
let pairs = 0;
for (const b of GUA) for (const x of GUA) {
  const cast = b.lines.map((v, i) => {
    const moves = v !== x.lines[i];
    return { sum: v ? (moves ? 9 : 7) : (moves ? 6 : 8) };
  });
  cast.forEach(c => assert([6,7,8,9].includes(c.sum), '反推出非法值'));
  const bl = cast.map(c => F.isYang(c.sum) ? 1 : 0);
  const mv = cast.map((c, i) => F.isMoving(c.sum) ? i : -1).filter(i => i >= 0);
  assert.strictEqual(F.byLines[bl.join('')].n, b.n, b.name + '→' + x.name + ' 反推後本卦變了');
  const back = F.byLines[bl.map((v, i) => mv.includes(i) ? 1 - v : v).join('')];
  assert.strictEqual(back.n, x.n, b.name + '→' + x.name + ' 反推後變卦不對');
  pairs++;
}
assert.strictEqual(pairs, 64 * 64, '選卦反推穮舉數不對');
// 爆題規則:「九」=陽、「六」=陰,這是使用者用來看老少的依據
GUA.forEach(g => g.yao.forEach((y, i) =>
  assert.strictEqual(y.split('：')[0].includes('九'), g.lines[i] === 1,
    g.name + ' 第' + (i+1) + '爻的爻題與陰陽不符,使用者會推錯')));
const pg2 = fs.readFileSync(path.join(ROOT, 'iching.html'), 'utf8');
assert(/id="cmprun"/.test(pg2) && /id="cb"/.test(pg2) && /id="cx"/.test(pg2), '選卦反推的介面不見了');
console.log('    選卦反推 ' + pairs + ' 組(本卦×變卦)都能還原出唯一六爻且可逆');

// 15. 綜合解讀:每一種動爻數都要產出,且編號連續、三段內容都到齊
const NOSEQ = ['①', '②', '③', '④'];
GUA.forEach(g => {
  for (let m = 0; m <= 6; m++) {
    const moving = [0,1,2,3,4,5].slice(0, m);
    const bian = F.byLines[g.lines.map((v, i) => moving.includes(i) ? 1 - v : v).join('')];
    const rule = F.readingRule(moving, g, bian);
    const h = F.summaryBlock(g, bian, moving, rule, '');
    const tag = g.name + '(' + m + '爻動)';
    assert(h.includes('綜合解讀'), tag + ' 缺綜合解讀標題');
    assert(h.includes(PLAIN[g.n].intro), tag + ' 缺本卦卦義');
    assert(h.includes('合起來說'), tag + ' 缺「合起來說」');
    assert(!/undefined|\[object/.test(h), tag + ' 綜合解讀出現 undefined');
    if (m > 0) assert(h.includes(PLAIN[bian.n].intro), tag + ' 缺之卦卦義');
    // 編號必須從 ① 連續不跳號
    const seq = (h.match(/class="no">(.)/g) || []).map(x => x.slice(-1));
    assert.deepStrictEqual(seq, NOSEQ.slice(0, seq.length), tag + ' 綜合解讀編號跳號: ' + seq.join(''));
    assert(seq.length >= 2, tag + ' 綜合解讀段數不足');
  }
});
// 三卦的主題都抽得出來(「X卦講OO。」)
GUA.forEach(g => assert(/卦講(.+?)。/.test(PLAIN[g.n].intro), g.name + ' 的 intro 抽不出主題'));
console.log('    綜合解讀 64 卦 × 0~6 爻動 = ' + (64 * 7) + ' 種情境皆正常且編號連續');
