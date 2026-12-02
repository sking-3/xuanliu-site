(function (root) {
  'use strict';

  const fourPillarSource = Object.freeze({
    label: '6tail lunar-javascript 1.7.7',
    url: 'https://github.com/6tail/lunar-javascript/tree/v1.7.7'
  });
  const natalSource = Object.freeze({
    label: '紫微研习社 iztro 2.6.1',
    url: 'https://github.com/SylarLong/iztro/tree/v2.6.1'
  });
  const minute = 60000;
  const day = 1440 * minute;
  const hour = 60 * minute;
  const radians = Math.PI / 180;
  const stemOrder = '甲乙丙丁戊己庚辛壬癸';
  const branchOrder = '子丑寅卯辰巳午未申酉戌亥';
  const transformations = ['禄', '权', '科', '忌'];
  const field = (label, value) => ({label, value: String(value)});
  const dateText = time => time.toISOString().slice(0, 10);
  const timeText = time => time.toISOString().slice(11, 19);
  const fullText = time => dateText(time) + ' ' + timeText(time);

  function solarAt(time) {
    if (!root.Solar) throw new Error('历法组件未载入，请刷新页面再试。');
    return root.Solar.fromYmdHms(time.getUTCFullYear(), time.getUTCMonth() + 1,
      time.getUTCDate(), time.getUTCHours(), time.getUTCMinutes(), time.getUTCSeconds());
  }

  // Apparent-minus-mean solar time in minutes. UTC timestamp supplies the physical instant.
  function equationOfTime(utc) {
    const centuries = (utc - Date.UTC(2000, 0, 1, 12)) / (36525 * day);
    const longitude = (280.46646 + centuries * (36000.76983 + .0003032 * centuries)) * radians;
    const anomaly = (357.52911 + centuries * (35999.05029 - .0001537 * centuries)) * radians;
    const eccentricity = .016708634 - centuries * (.000042037 + .0000001267 * centuries);
    const obliquity = (23.439291 - .0130042 * centuries) * radians;
    const y = Math.tan(obliquity / 2) ** 2;
    return 4 / radians * (y * Math.sin(2 * longitude) - 2 * eccentricity * Math.sin(anomaly)
      + 4 * eccentricity * y * Math.sin(anomaly) * Math.cos(2 * longitude)
      - .5 * y ** 2 * Math.sin(4 * longitude) - 1.25 * eccentricity ** 2 * Math.sin(2 * anomaly));
  }

  function normalizeInput({date, time, gender, longitude, dayBoundary = 'midnight'} = {}) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || +date.slice(0, 4) < 1901 || +date.slice(0, 4) > 2099) {
      throw new RangeError('请选择 1901 至 2099 年之间的公历日期。');
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time ?? '')) {
      throw new RangeError('请输入有效的出生时间。');
    }
    if (gender !== 'male' && gender !== 'female') throw new RangeError('请选择用于排运的性别。');
    if (dayBoundary !== 'midnight' && dayBoundary !== 'zi') throw new RangeError('请选择换日规则。');

    // Z encodes the supplied wall-clock fields without depending on the device timezone.
    const civil = new Date(date + 'T' + time + 'Z');
    if (!Number.isFinite(+civil) || dateText(civil) !== date) throw new RangeError('请输入存在的公历日期。');
    const east = longitude == null || String(longitude).trim() === '' ? null : Number(longitude);
    if (east !== null && (!Number.isFinite(east) || Math.abs(east) > 180)) {
      throw new RangeError('经度应为 −180 至 180 之间的数值，东经输入正数。');
    }
    const correction = east === null ? 0 : (east - 120) * 4 + equationOfTime(+civil - 8 * hour);
    const effective = new Date(+civil + Math.round(correction * 60) * 1000);
    const change = dayBoundary === 'zi' ? '23:00 换日' : '00:00 换日';
    const clock = {zone: 'UTC+8', input: fullText(civil), applied: fullText(effective),
      longitude: east, correctionMinutes: Math.round(correction * 10) / 10, dayBoundary};
    const warnings = [];
    if (dateText(effective) !== date) warnings.push('真太阳时校正跨过公历日期，请核对经度和出生时间。');
    const minutes = effective.getUTCHours() * 60 + effective.getUTCMinutes() + effective.getUTCSeconds() / 60;
    const edge = (minutes + 60) % 120;
    if (Math.min(edge, 120 - edge) < 10 || Math.min(minutes, 1440 - minutes) < 10) {
      warnings.push('出生时间距时辰或日期交界不足 10 分钟。建议用出生记录核对。');
    }
    return {civil, effective, change, clock, warnings, input: {date, time, gender},
      fields: [
        field('出生时间 · 北京时间', clock.input),
        ...(east === null ? [] : [field('排盘时间 · 真太阳时', clock.applied)]),
        field('换日', change)
      ]};
  }

  function pillar(name, ganzhi, dayStem) {
    const [stem, branch] = ganzhi;
    const calendar = root.LunarUtil;
    return {name, ganzhi, stem, branch, wuxing: calendar.WU_XING_GAN[stem] + calendar.WU_XING_ZHI[branch],
      nayin: calendar.NAYIN[ganzhi], tenGod: name === '日柱' ? '日主' : calendar.SHI_SHEN[dayStem + stem],
      hidden: calendar.ZHI_HIDE_GAN[branch].map(value => ({stem: value, tenGod: calendar.SHI_SHEN[dayStem + value]}))};
  }

  function bazi(input) {
    const {civil, effective, change, clock, warnings, fields, input: normalized} = normalizeInput(input);
    const civilLunar = solarAt(civil).getLunar();
    const atClock = civilLunar.getEightChar();
    const atBirth = solarAt(effective).getLunar().getEightChar();
    atBirth.setSect(clock.dayBoundary === 'zi' ? 1 : 2);
    const dayStem = atBirth.getDayGan();
    const hourBranch = atBirth.getTimeZhi();
    const hourStem = stemOrder[((stemOrder.indexOf(dayStem) % 5) * 2 + branchOrder.indexOf(hourBranch)) % 10];
    const pillars = [pillar('年柱', atClock.getYear(), dayStem), pillar('月柱', atClock.getMonth(), dayStem),
      pillar('日柱', atBirth.getDay(), dayStem), pillar('时柱', hourStem + hourBranch, dayStem)];
    const previous = civilLunar.getPrevJie();
    const next = civilLunar.getNextJie();
    for (const term of [previous, next]) {
      const instant = Date.parse(term.getSolar().toYmdHms().replace(' ', 'T') + 'Z');
      if (Math.abs(instant - civil) < hour) warnings.push('出生时间距' + term.getName() + '不足一小时。建议核对交节时刻。');
    }
    const yun = atClock.getYun(normalized.gender === 'male' ? 1 : 0, 2);
    const cycles = yun.getDaYun(11).filter(cycle => cycle.getGanZhi()).map(cycle => ({
      ganzhi: cycle.getGanZhi(), startAge: cycle.getStartAge(), endAge: cycle.getEndAge(),
      startYear: cycle.getStartYear(), endYear: cycle.getEndYear()
    }));
    const elements = {木: 0, 火: 0, 土: 0, 金: 0, 水: 0};
    for (const {wuxing} of pillars) for (const element of wuxing) elements[element]++;
    return {title: '四柱八字', input: normalized, clock, source: fourPillarSource, warnings, pillars, cycles, elements,
      convention: '年柱按立春，月柱按十二节的交节时刻。' + change + '，时干按所选日干起五鼠遁。大运按节气时差，三日折一年。',
      fields: [...fields, field('农历 · 北京日期', civilLunar.toString()), field('日主', dayStem),
        field('上次交节 · 北京时间', previous.getName() + ' ' + previous.getSolar().toYmdHms()),
        field('下次交节 · 北京时间', next.getName() + ' ' + next.getSolar().toYmdHms()),
        field('起运', (yun.isForward() ? '顺行' : '逆行') + ' · 出生后 ' + yun.getStartYear() + ' 年 '
          + yun.getStartMonth() + ' 月 ' + yun.getStartDay() + ' 日 ' + yun.getStartHour() + ' 小时'),
        field('起运日 · 北京时间', yun.getStartSolar().toYmdHms())]};
  }

  function normalizedStar(star) {
    return {name: star.name, brightness: star.brightness || '', transformation: star.mutagen || ''};
  }

  function ziwei(input) {
    const {effective, change, clock, warnings, fields, input: normalized} = normalizeInput(input);
    const astro = root.iztro?.astro;
    if (!astro) throw new Error('紫微排盘组件未载入，请刷新页面再试。');

    const hourIndex = Math.floor((effective.getUTCHours() + 1) / 2);
    const shifted = hourIndex === 12 && clock.dayBoundary === 'zi';
    const date = dateText(new Date(+effective + (shifted ? day : 0)));
    const chart = astro.withOptions({
      dateStr: date, timeIndex: shifted ? 0 : hourIndex, gender: normalized.gender === 'male' ? '男' : '女',
      fixLeap: true, language: 'zh-CN',
      config: {yearDivide: 'normal', dayDivide: 'current', horoscopeDivide: 'normal', algorithm: 'default'}
    });
    const palaces = chart.palaces.map(palace => ({
      name: palace.name, stem: palace.heavenlyStem, branch: palace.earthlyBranch,
      isBody: palace.isBodyPalace, isSelf: palace.earthlyBranch === chart.earthlyBranchOfSoulPalace,
      major: palace.majorStars.map(normalizedStar), minor: palace.minorStars.map(normalizedStar),
      adjective: palace.adjectiveStars.map(normalizedStar),
      decadal: {from: palace.decadal.range[0], to: palace.decadal.range[1]},
      changsheng: palace.changsheng12, boshi: palace.boshi12, jiangqian: palace.jiangqian12,
      suiqian: palace.suiqian12, minorAges: Array.from(palace.ages)
    }));
    const birthChanges = [];
    for (const palace of palaces) {
      for (const star of [...palace.major, ...palace.minor]) {
        if (star.transformation) birthChanges.push({label: '化' + star.transformation, star: star.name,
          palace: palace.name, order: transformations.indexOf(star.transformation)});
      }
    }
    birthChanges.sort((a, b) => a.order - b.order);
    return {title: '紫微斗数', input: normalized, clock: {...clock, chartDate: date}, source: natalSource,
      warnings, palaces, transformations: birthChanges.map(({label, star, palace}) => ({label, star, palace})),
      convention: '农历正月初一换年。' + change + '。闰月初一至十五按同名月，十六起按下月。采用 iztro 通用本命盘及四化表。',
      fields: [...fields, field('排盘日期', date), field('农历及时辰', chart.lunarDate + ' · ' + (shifted ? '晚子时' : chart.time)),
        field('命宫 / 身宫', chart.earthlyBranchOfSoulPalace + ' / ' + chart.earthlyBranchOfBodyPalace),
        field('命主 / 身主', chart.soul + ' / ' + chart.body), field('五行局', chart.fiveElementsClass)]};
  }

  root.BooksBirthCharts = Object.freeze({bazi, ziwei});
})(typeof globalThis === 'object' ? globalThis : this);
