'use strict';
(() => {
  const branchNames = '子丑寅卯辰巳午未申酉戌亥';
  const stemNames = '甲乙丙丁戊己庚辛壬癸';
  const meihuaSource = {
    title:'《梅花易数》卷一',
    url:'https://zh.wikisource.org/wiki/梅花易數/卷一'
  };
  const qimenSource = {
    title:'qimen_dunjia v3.1.0 · 节气拆补',
    url:'https://github.com/arc119226/qimen_dunjia/blob/b70d9a25c0ab3037448a40392cf71a1d00c1b971/README.md#拆補法原理'
  };
  const mod = (value, range) => (value % range + range) % range;
  const oneTo = (value, range) => mod(value - 1, range) + 1;
  const field = (label, value) => ({label, value:String(value)});

  function readSolar(date, time) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(date + 'T' + time);
    if (!parts) throw new Error('请输入有效的公历日期和北京时间。');
    const [year, month, day, hour, minute] = parts.slice(1).map(Number);
    if (year < 1900 || year > 2099) throw new Error('可排日期为 1900 至 2099 年。');
    const dateCheck = new Date(Date.UTC(year, month - 1, day));
    if (dateCheck.getUTCFullYear() !== year || dateCheck.getUTCMonth() + 1 !== month ||
        dateCheck.getUTCDate() !== day || hour > 23 || minute > 59) {
      throw new Error('请输入有效的公历日期和北京时间。');
    }
    if (!globalThis.Solar?.fromYmdHms) throw new Error('历法文件尚未载入，请刷新后重试。');
    return globalThis.Solar.fromYmdHms(year, month, day, hour, minute, 0);
  }

  // 先天卦数顺序。位序均从下到上，1 为阳爻。
  const trigrams = [
    {name:'乾', image:'天', element:'金', lines:'111'},
    {name:'兑', image:'泽', element:'金', lines:'110'},
    {name:'离', image:'火', element:'火', lines:'101'},
    {name:'震', image:'雷', element:'木', lines:'100'},
    {name:'巽', image:'风', element:'木', lines:'011'},
    {name:'坎', image:'水', element:'水', lines:'010'},
    {name:'艮', image:'山', element:'土', lines:'001'},
    {name:'坤', image:'地', element:'土', lines:'000'}
  ];
  const hexagramNames = [
    '乾 履 同人 无妄 姤 讼 遁 否',
    '夬 兑 革 随 大过 困 咸 萃',
    '大有 睽 离 噬嗑 鼎 未济 旅 晋',
    '大壮 归妹 丰 震 恒 解 小过 豫',
    '小畜 中孚 家人 益 巽 涣 渐 观',
    '需 节 既济 屯 井 坎 蹇 比',
    '大畜 损 贲 颐 蛊 蒙 艮 剥',
    '泰 临 明夷 复 升 师 谦 坤'
  ].map(row => row.split(' '));

  function hexagram(role, lines) {
    const upperIndex = trigrams.findIndex(trigram => trigram.lines === lines.slice(3));
    const lowerIndex = trigrams.findIndex(trigram => trigram.lines === lines.slice(0, 3));
    const upper = trigrams[upperIndex];
    const lower = trigrams[lowerIndex];
    const name = upperIndex === lowerIndex
      ? upper.name + '为' + upper.image
      : upper.image + lower.image + hexagramNames[upperIndex][lowerIndex];
    return {role, name, upper:upper.name, lower:lower.name, lines:Array.from(lines, line => line === '1')};
  }

  function positiveNumber(input) {
    if (!/^[1-9]\d{0,8}$/.test(String(input).trim())) throw new Error('请输入两个 1 至 999999999 之间的整数。');
    return Number(input);
  }

  function meihua({date, time, firstNumber, secondNumber} = {}) {
    let method, upperSum, lowerSum, movingSum, basis;
    if (firstNumber !== undefined || secondNumber !== undefined) {
      method = '双数起卦';
      upperSum = positiveNumber(firstNumber);
      lowerSum = positiveNumber(secondNumber);
      movingSum = upperSum + lowerSum;
      basis = [
        field('第一数', upperSum), field('第二数', lowerSum), field('总数', movingSum),
        field('取数约定', '沿用〈丈尺占〉的双数结构，首数取上卦，次数取下卦，总数取动爻')
      ];
    } else {
      method = '农历年月日时起卦';
      const lunar = readSolar(date, time).getLunar();
      const yearBranch = lunar.getYearZhi();
      const hourBranch = lunar.getTimeZhi();
      const month = lunar.getMonth();
      const day = lunar.getDay();
      const yearNumber = branchNames.indexOf(yearBranch) + 1;
      const hourNumber = branchNames.indexOf(hourBranch) + 1;
      upperSum = yearNumber + Math.abs(month) + day;
      lowerSum = upperSum + hourNumber;
      movingSum = lowerSum;
      basis = [
        field('输入时刻', date + ' ' + time + ' 北京时间'),
        field('农历', yearBranch + '年' + lunar.getMonthInChinese() + '月' + lunar.getDayInChinese() + ' ' + hourBranch + '时'),
        field('起卦数', '年 ' + yearNumber + ' · 月 ' + Math.abs(month) + ' · 日 ' + day + ' · 时 ' + hourNumber),
        field('历法约定', '农历日按民用日期，闰月按同月月数')
      ];
    }
    const upper = trigrams[oneTo(upperSum, 8) - 1];
    const lower = trigrams[oneTo(lowerSum, 8) - 1];
    const movingLine = oneTo(movingSum, 6);
    const original = lower.lines + upper.lines;
    const movingIndex = movingLine - 1;
    const changed = original.slice(0, movingIndex) + (original[movingIndex] === '1' ? '0' : '1') + original.slice(movingLine);
    const pure = original === '111111' || original === '000000';
    const nuclear = pure ? changed : original;
    const mutual = nuclear.slice(1, 4) + nuclear.slice(2, 5);
    const movesInLower = movingLine <= 3;
    const describes = (item, position) => item.name + '（' + item.element + '，' + position + '卦）';
    if (pure) basis.push(field('取互', '乾坤纯卦采用变卦取互'));
    return {
      method, source:{...meihuaSource}, basis, movingLine,
      body:movesInLower ? describes(upper, '上') : describes(lower, '下'),
      use:movesInLower ? describes(lower, '下') : describes(upper, '上'),
      hexagrams:[hexagram('本卦', original), hexagram('互卦', mutual), hexagram('变卦', changed)]
    };
  }

  // 核心盘式参考 Arc 的 MIT 实现。节气定气，交节后每满五日换一元。
  const termNumbers = {
    冬至:'174', 小寒:'285', 大寒:'396', 立春:'852', 雨水:'963', 惊蛰:'174', 春分:'396', 清明:'417',
    谷雨:'528', 立夏:'417', 小满:'528', 芒种:'639', 夏至:'936', 小暑:'825', 大暑:'714', 立秋:'258',
    处暑:'147', 白露:'936', 秋分:'714', 寒露:'693', 霜降:'582', 立冬:'693', 小雪:'582', 大雪:'471'
  };
  const palaceNumbers = [4,9,2,3,5,7,8,1,6];
  const palaceNames = ['', '坎', '坤', '震', '巽', '中', '乾', '兑', '艮', '离'];
  const directions = ['','北','西南','东','东南','中央','西北','西','东北','南'];
  const ring = [4,9,2,7,6,1,8,3];
  const instruments = '戊己庚辛壬癸丁丙乙';
  const homeStars = ['','天蓬','天芮','天冲','天辅','天禽','天心','天柱','天任','天英'];
  const homeDoors = ['','休门','死门','伤门','杜门','','开门','惊门','生门','景门'];
  const gods = ['值符','腾蛇','太阴','六合','勾陈','朱雀','九地','九天'];
  const inRing = number => number === 5 ? 2 : number;

  function qimen({date, time} = {}) {
    const solar = readSolar(date, time);
    const lunar = solar.getLunar();
    const previousTerm = lunar.getPrevJieQi();
    const term = previousTerm.getName();
    const termTime = previousTerm.getSolar();
    const termIndex = Object.keys(termNumbers).indexOf(term);
    if (termIndex === -1) throw new Error('当前节气无法核验。');
    const yinYang = termIndex < 12 ? '阳遁' : '阴遁';
    const direction = termIndex < 12 ? 1 : -1;
    const days = solar.getJulianDay() - termTime.getJulianDay();
    const yuan = Math.min(2, Math.floor(days / 5));
    const chartNumber = Number(termNumbers[term][yuan]);
    const pillars = [lunar.getYearInGanZhiExact(), lunar.getMonthInGanZhiExact(), lunar.getDayInGanZhiExact(), lunar.getTimeInGanZhi()];
    const [hourStem, hourBranch] = pillars[3];
    const hourBranchIndex = branchNames.indexOf(hourBranch);
    const steps = stemNames.indexOf(hourStem);
    const headBranchIndex = mod(hourBranchIndex - steps, 12);
    const head = '甲' + branchNames[headBranchIndex];
    const headInstrument = instruments[mod(-headBranchIndex, 12) / 2];
    const earth = Array(10).fill('');
    for (let index = 0; index < 9; index++) earth[oneTo(chartNumber + index * direction, 9)] = instruments[index];
    const headPalace = earth.indexOf(headInstrument);
    const hourPalace = inRing(earth.indexOf(hourStem === '甲' ? headInstrument : hourStem));
    const doorOrigin = inRing(headPalace);
    const doorDestination = inRing(oneTo(headPalace + direction * steps, 9));
    const starShift = ring.indexOf(hourPalace) - ring.indexOf(doorOrigin);
    const doorShift = ring.indexOf(doorDestination) - ring.indexOf(doorOrigin);
    const deityStart = ring.indexOf(hourPalace);
    const palaces = palaceNumbers.map(number => {
      const center = number === 5;
      const i = ring.indexOf(number);
      const starOrigin = center ? 5 : ring[mod(i - starShift, 8)];
      const deityIndex = mod((i - deityStart) * direction, 8);
      let deity = center ? '' : gods[deityIndex];
      if (!center && direction < 0 && deityIndex === 4) deity = '白虎';
      if (!center && direction < 0 && deityIndex === 5) deity = '玄武';
      return {
        number, name:palaceNames[number] + '宫', direction:directions[number],
        earth:earth[number], heaven:earth[starOrigin],
        star:starOrigin === 2 ? '天芮、天禽' : center ? '' : homeStars[starOrigin],
        door:center ? '' : homeDoors[ring[mod(i - doorShift, 8)]], deity
      };
    });
    const basis = [
      field('输入时刻', date + ' ' + time + ' 北京时间'),
      field('四柱', pillars.join(' · ')),
      field('节气', term + ' ' + termTime.toYmdHms()),
      field('局式', yinYang + chartNumber + '局 · ' + ['上元','中元','下元'][yuan]),
      field('旬首', head + '遁' + headInstrument),
      field('时旬空', branchNames[mod(headBranchIndex + 10, 12)] + branchNames[mod(headBranchIndex + 11, 12)]),
      field('值符', homeStars[headPalace] + ' · ' + palaceNames[hourPalace] + '宫'),
      field('值使', homeDoors[doorOrigin] + ' · ' + palaceNames[doorDestination] + '宫'),
      field('排盘口径', '按节气交接时刻分三元，子初 23:00 换日，中五寄坤，天禽随天芮')
    ];
    return {method:'时家转盘 · 节气拆补', source:{...qimenSource}, basis, palaces};
  }

  globalThis.BooksMeiQimen = Object.freeze({meihua, qimen});
})();

/*
MIT License

Copyright (c) 2026 Arc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
