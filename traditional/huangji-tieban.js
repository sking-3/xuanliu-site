'use strict';
(() => {
  const branches = '子丑寅卯辰巳午未申酉戌亥';
  const stems = '甲乙丙丁戊己庚辛';
  const quarterNames = ['初刻', '一刻', '二刻', '三刻', '四刻', '五刻', '六刻', '正刻'];

  function huangji({era, year}) {
    const result = BooksHuangji.calculateMaZeng2020Allocation({era, year: Number(year)});
    const {chronology, hexagrams, positions, adjustments} = result;
    return {
      fields: [
        ['历史纪年', chronology.displayYear],
        ['岁干支', chronology.sexagenaryYear.name],
        ['元', '第' + chronology.yuan.number + '元 · 元内第' + chronology.yuan.year + '年'],
        ['会', chronology.hui.branch + '会 · 会内第' + chronology.hui.year + '年'],
        ['运', '元内第' + chronology.yun.number + '运 · 会内第' + chronology.yun.numberWithinHui + '运'],
        ['世', '元内第' + chronology.shi.number + '世 · 运内第' + chronology.shi.numberWithinYun + '世'],
      ],
      hexagrams: [['会卦', hexagrams.hui], ['运卦（360年）', hexagrams.yun360], ['值年卦', hexagrams.annual]].map(([role, hex]) =>
        ({role, name: hex.name, lines: hex.linesBottomToTop.map(line => line === 'yang')})),
      trace: [
        ['2160年值卦', '第' + positions.onDutyBlock + '段 · ' + hexagrams.onDuty2160.name],
        ['360年运卦', '第' + positions.yunSegment + '段 · ' + hexagrams.yun360.name],
        ['60年世卦', '第' + positions.jiaziSegment + '段 · ' + hexagrams.rawJiazi60.name],
        ['年度起卦', hexagrams.jiazi60.name + (adjustments.jiaziStartSkippedPrincipal ? '（顺移跳过四正卦）' : '')],
        ['60年段内年序', '第' + positions.yearWithinJiaziSegment + '年'],
      ],
    };
  }

  function minutesOf(time) {
    const match = /^(\d\d):(\d\d)$/.exec(time);
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) throw new Error('请填写有效的北京时间。');
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function timeOf(minutes) {
    const dayMinute = (minutes + 1440) % 1440;
    return String(Math.floor(dayMinute / 60)).padStart(2, '0') + ':' + String(dayMinute % 60).padStart(2, '0');
  }

  function articlesFrom(text) {
    const articles = new Map();
    for (const [index, line] of text.replace(/^\uFEFF/, '').trim().split(/\r?\n/).entries()) {
      if (!line.trim() || (index === 0 && /^(条号|编号|id|number)[,，\t]/i.test(line.trim()))) continue;
      const match = /^\s*"?([1-9]\d{0,7})"?\s*[,，\t]\s*(\S.*?)\s*$/.exec(line);
      if (!match) throw new Error('导入表第 ' + (index + 1) + ' 行无法读取。请使用两列“条号,条文”的 CSV 或 TSV。');
      const number = Number(match[1]), raw = match[2];
      if (articles.has(number)) throw new Error('导入表包含重复条号 ' + number + '。');
      articles.set(number, raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : raw);
    }
    if (text && !articles.size) throw new Error('导入表没有可查询的条文。');
    return articles;
  }

  function tieban({time, base = '', text = ''}) {
    const clock = minutesOf(time);
    const branch = Math.floor(((clock + 60) % 1440) / 120);
    const branchStart = branch * 120 - 60;
    const offset = (clock - branchStart + 1440) % 1440;
    if (base !== '' && !/^[1-9]\d{0,7}$/.test(String(base))) throw new Error('本命基数须为 1 至 99,999,999 的整数。');
    const articles = articlesFrom(text);
    const quarters = quarterNames.map((label, index) => {
      const first = branchStart + index * 15;
      const number = base === '' ? null : Number(base) + (index + 1) * 48;
      return {label, stem: stems[index], start: timeOf(first), end: timeOf(first + 15), number,
        article: articles.get(number) ?? null, clockMatch: index === Math.floor(offset / 15)};
    });
    return {branch: branches[branch], clock, quarters, articleCount: articles.size};
  }

  globalThis.BooksTraditionalExtras = {huangji, tieban};
})();
