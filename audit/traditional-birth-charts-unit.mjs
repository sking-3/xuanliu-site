import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import vm from 'node:vm';

const context = vm.createContext(Object.create(null));
vm.runInContext('self = globalThis', context);
for (const file of ['vendor/lunar-1.7.7.js', 'vendor/iztro-2.6.1.min.js', 'birth-charts.js']) {
  const source = await readFile(new URL('../traditional/' + file, import.meta.url), 'utf8');
  vm.runInContext(source, context, {filename: file});
}
const {bazi, ziwei} = context.BooksBirthCharts;
const sample = Object.freeze({date: '2000-07-01', time: '12:00', gender: 'male'});
const field = (chart, label) => chart.fields.find(item => item.label === label)?.value;
const pillarsOf = chart => Array.from(chart.pillars, row => row.ganzhi);

test('BaZi produces four pillars, hidden stems, and the first decade', () => {
  const chart = bazi(sample);
  assert.deepEqual(pillarsOf(chart), ['庚辰', '壬午', '庚申', '壬午']);
  assert.equal(chart.pillars[2].tenGod, '日主');
  assert.equal(chart.pillars[1].wuxing, '水火');
  assert.deepEqual(Array.from(chart.pillars[2].hidden, item => item.stem), ['庚', '壬', '戊']);
  assert.equal(Object.values(chart.elements).reduce((a, b) => a + b, 0), 8);
  assert.equal(chart.cycles.length, 10);
  assert.deepEqual(JSON.parse(JSON.stringify(chart.cycles[0])),
    {ganzhi: '癸未', startAge: 3, endAge: 12, startYear: 2002, endYear: 2011});
  assert.equal(field(chart, '农历 · 北京日期'), '二〇〇〇年五月三十');
});

test('the 2024 Li Chun moment changes year and month even with solar-time correction', () => {
  // Purple Mountain Observatory calendar, 2024-02-04 16:27 UTC+8:
  // https://www.pmo.cas.cn/xwdt2019/kpdt2019/202203/P020240201504888053250.pdf#page=2
  const before = bazi({...sample, date: '2024-02-04', time: '16:26'});
  const after = bazi({...sample, date: '2024-02-04', time: '16:28', longitude: 87.62});
  assert.deepEqual(pillarsOf(before), ['癸卯', '乙丑', '戊戌', '庚申']);
  assert.deepEqual(pillarsOf(after).slice(0, 3), ['甲辰', '丙寅', '戊戌']);
  assert.ok(before.warnings.some(message => message.includes('立春')));
  assert.ok(after.warnings.some(message => message.includes('立春')));
});

test('BaZi day and hour stems follow the chosen late-Zi boundary', () => {
  const birth = {...sample, date: '2023-04-05', time: '23:20'};
  const midnight = bazi(birth);
  const zi = bazi({...birth, dayBoundary: 'zi'});
  const early = bazi({...sample, date: '2023-04-06', time: '00:20'});
  assert.deepEqual(pillarsOf(midnight).slice(2), ['癸巳', '壬子']);
  assert.deepEqual(pillarsOf(zi).slice(2), pillarsOf(early).slice(2));
  assert.equal(zi.clock.applied, '2023-04-05 23:20:00');
});

test('Zi Wei builds named palaces with 14 major stars, four transformations, and 12 decade ranges', () => {
  const chart = ziwei(sample);
  assert.equal(chart.palaces.length, 12);
  assert.equal(new Set(chart.palaces.map(palace => palace.name)).size, 12);
  assert.equal(chart.palaces.filter(palace => palace.isSelf).length, 1);
  const ming = chart.palaces.find(palace => palace.isSelf);
  assert.equal(ming.branch, '子');
  assert.equal(ming.isBody, true);
  assert.equal(field(chart, '五行局'), '火六局');
  assert.equal(chart.palaces.reduce((count, palace) => count + palace.major.length, 0), 14);
  assert.deepEqual(Array.from(chart.transformations, entry => entry.label), ['化禄', '化权', '化科', '化忌']);
  assert.equal(chart.transformations[0].star, '太阳');
  assert.equal(ming.decadal.from, 6);
  assert.equal(ming.decadal.to, 15);
  assert.equal(new Set(chart.palaces.map(palace => palace.decadal.from)).size, 12);
});

test('explicit Zi day rollover crosses the documented leap month split and is deterministic across calls', () => {
  // HKO 2023 calendar resolves these dates to leap month 2, days 15/16:
  // https://www.hko.gov.hk/en/gts/time/calendar/pdf/files/2023e.pdf
  const birth = {...sample, date: '2023-04-05', time: '23:20', gender: 'female'};
  const midnight = ziwei(birth);
  const nextDay = ziwei({...birth, dayBoundary: 'zi'});
  assert.match(field(midnight, '农历及时辰'), /闰二月十五/);
  assert.match(field(nextDay, '农历及时辰'), /闰二月十六/);
  assert.equal(nextDay.clock.chartDate, '2023-04-06');
  assert.equal(midnight.palaces.find(palace => palace.isSelf).branch, '卯');
  assert.equal(nextDay.palaces.find(palace => palace.isSelf).branch, '辰');
  assert.equal(JSON.stringify(ziwei(birth)), JSON.stringify(midnight));
});

test('validates actual dates and applies optional longitude without depending on machine timezone', () => {
  for (const input of [
    {...sample, date: '2023-02-29'}, {...sample, date: '2100-01-01'}, {...sample, time: '24:00'},
    {...sample, longitude: 181}, {...sample, gender: 'x'}, {...sample, dayBoundary: 'neither'}
  ]) {
    assert.throws(() => bazi(input), {name: 'RangeError'});
    assert.throws(() => ziwei(input), {name: 'RangeError'});
  }
  const birth = {...sample, time: '01:30', longitude: 87.62};
  const chart = bazi(birth);
  assert.match(chart.clock.applied, /^2000-06-30 23:16:/);
  assert.ok(chart.warnings.some(message => message.includes('跨过公历日期')));
  assert.equal(ziwei(birth).clock.chartDate, '2000-06-30');
});
