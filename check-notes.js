// analyze.html 的檢查:直接把頁面的 script 拿來跑,驗證 notes 解析與實際輸出。
// 用法:node check-notes.js
// 改了 notes 標題格式(## 甲木… / ## 子月… / ## 比肩 / ### 甲己合化土…)、
// 動到「### 四柱位置的六親對待」或「十神與六親之關係」表格時,這支會先爆,
// 而不是分析頁默默少一段。
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = __dirname;
const js = fs.readFileSync(path.join(ROOT, 'analyze.html'), 'utf8')
             .split('<script>')[1].split('</script>')[0];

// ---- 假 DOM / fetch / marked,讓頁面的 script 能在 node 裡跑 ----
const CHART = { s0:'庚', b0:'申', s1:'乙', b1:'亥', s2:'甲', b2:'子', s3:'己', b3:'卯', sex:'女' };
const els = {}, result = { innerHTML: '' }, runBtn = { disabled: false, addEventListener() {} };
for (const k in CHART) els[k] = { value: CHART[k], add() {} };
global.document = { getElementById: id => id === 'result' ? result : id === 'run' ? runBtn : els[id] };
global.Option = function () {};
global.marked = { parse: t => '<MD>' + t + '</MD>' };
global.fetch = async url => {
  const f = path.join(ROOT, url);
  return fs.existsSync(f) ? { ok: true, text: async () => fs.readFileSync(f, 'utf8') } : { ok: false };
};

const EXPORTS = ['analyze', 'loadNotes', 'keyed', 'pillarRow', 'sixkinTable',
                 'STEMS', 'BRANCHES', 'TEN_GODS', 'COMBO_KEYS',
                 'DM_TIPS', 'MONTH_TIPS', 'TG_TIPS', 'PALACE_SIXKIN'];
const F = new Function(js + '\nreturn {' + EXPORTS.join(',') + '};')();

(async () => {
  const N = await F.loadNotes();

  // 1. 每個天干/地支/十神/五合都查得到,內容不是空的
  for (const s of F.STEMS)      { assert(N.day[s],   '日主缺 ' + s); assert(N.day[s].body.length   > 100, '日主 ' + s + ' 內容過短'); }
  for (const b of F.BRANCHES)   { assert(N.month[b], '月支缺 ' + b); assert(N.month[b].body.length > 100, '月支 ' + b + ' 內容過短'); }
  for (const g of F.TEN_GODS)   { assert(N.god[g],   '十神缺 ' + g); assert(N.god[g].body.length   > 100, '十神 ' + g + ' 內容過短'); }
  for (const c of F.COMBO_KEYS) { assert(N.combo[c], '五合缺 ' + c); assert(N.combo[c].body.length >  50, '五合 ' + c + ' 內容過短'); }

  // 2. 十神的四柱位置表格,年/月/日/時四列都取得出來
  for (const g of F.TEN_GODS) {
    const parts = N.god[g].body.split(/###\s*四柱位置的六親對待/);
    assert(parts.length === 2, g + ' 找不到「四柱位置的六親對待」');
    for (const p of ['年柱', '月柱', '日柱', '時柱'])
      assert((F.pillarRow(parts[1], p) || '').length > 10, g + ' 的 ' + p + ' 那列取不到');
  }

  // 3. 相處之道疊加層的 key 要跟筆記對齊(這層筆記沒有,是另行整理的)
  for (const s of F.STEMS)    assert(F.DM_TIPS[s],    '相處要領缺 ' + s);
  for (const b of F.BRANCHES) assert(F.MONTH_TIPS[b], '相處之道缺 ' + b);
  for (const g of F.TEN_GODS) assert(F.TG_TIPS[g],    '十神相處缺 ' + g);

  // 4. 宮位六親:四類 × 六組柱位都要齊(key = PILLAR_NAME[i][0] + PILLAR_NAME[j][0])
  const PAIRS = ['年月', '年日', '年時', '月日', '月時', '日時'];
  for (const kind of ['合', '沖', '害', '刑'])
    for (const pk of PAIRS)
      assert(F.PALACE_SIXKIN[kind][pk], '宮位六親缺 ' + pk + kind);

  // 5. 男女命六親對照:十神都在,且兩欄沒對調
  for (const g of F.TEN_GODS) {
    assert(N.sixkin[g], '男女命六親缺 ' + g);
    assert(N.sixkin[g]['男'].length > 1 && N.sixkin[g]['女'].length > 1, g + ' 男/女欄有空值');
  }
  assert(N.sixkin['正官']['男'].includes('女兒') && N.sixkin['正官']['女'].includes('丈夫'),
         '正官男女命欄位可能對調了');

  // 6. 實際跑一次 analyze():庚申／乙亥／甲子／己卯,女命
  await F.analyze();
  const h = result.innerHTML;
  [
    '日主:<b>甲木</b>・<b>女命</b>',   // 命盤帶性別
    '甲木(陽木)——參天大樹',            // notes/01 原文
    '亥月(豬為代表)',                   // notes/03 原文
    '乙庚合化金——仁義之合',            // notes/02 原文
    '<b>身強</b>',                      // 木生亥月
    '▸ 女命六親',                       // notes/09 男女命對照
    '宮位六親', '相處要領', '相處之道', '▸ 落在',
    '總評・如何與他相處'                // 尾段相處表
  ].forEach(s => assert(h.includes(s), '輸出缺少:' + s));
  assert(!/▸ 女命六親:<\/span>[^<]*女兒/.test(h), '女命卻用到男命那一欄');
  // 年干庚→七殺、月干乙→劫財、時干己→正財(甲木日主)
  ['七殺', '劫財', '正財'].forEach(g => assert(h.includes('<b>' + g + '</b>'), '十神推算漏了 ' + g));

  // 7. 各段評語與相處表:換幾組命盤(含全同柱、多刑、無刑沖等極端)都要成立
  const CASES = [
    ['庚申乙亥甲子己卯', '女'], ['庚申乙亥甲子己卯', '男'],
    ['甲子甲子甲子甲子', '男'],   // 天干四同、無刑沖合害
    ['戊辰戊辰戊辰戊辰', '女'],   // 辰辰自刑滿盤
    ['丙寅辛巳壬申丁亥', '男'],   // 寅巳申三刑 + 六沖 + 天干合
    ['癸酉丁巳庚辰乙丑', '女']    // 身弱 + 三合金局
  ];
  for (const [chart, sex] of CASES) {
    const c = [...chart];
    ['s0','b0','s1','b1','s2','b2','s3','b3'].forEach((k, i) => els[k].value = c[i]);
    els.sex.value = sex;
    result.innerHTML = '';
    await F.analyze();
    const o = result.innerHTML;
    const label = chart + '(' + sex + '命)';
    assert(o.includes('總評・如何與他相處'), label + ' 沒有尾段相處表');
    assert((o.match(/class="remark"/g) || []).length >= 6, label + ' 評語段數不足');
    assert((o.match(/<tr><td class="src">/g) || []).length >= 3, label + ' 相處表列數不足');
    assert(!/undefined|NaN|\[object/.test(o), label + ' 輸出有 undefined/NaN');
    assert(!/<ul><\/ul>/.test(o), label + ' 相處表有空清單');
  }

  console.log('OK  日主', Object.keys(N.day).length, '/ 月支', Object.keys(N.month).length,
              '/ 十神', Object.keys(N.god).length, '/ 五合', Object.keys(N.combo).length,
              '/ 男女命六親', Object.keys(N.sixkin).length, '/ 宮位六親', 4 * PAIRS.length, '條');
  console.log('    實跑輸出', h.length, '字元、', (h.match(/result-card/g) || []).length, '張卡;',
              CASES.length, '組命盤(含全同柱、滿盤自刑、三刑、身弱)評語與相處表皆成立');
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
