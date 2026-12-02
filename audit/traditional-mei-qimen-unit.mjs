import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
globalThis.Solar = require('../traditional/vendor/lunar-1.7.7.js').Solar;
require('../traditional/mei-qimen.js');
const {meihua, qimen} = globalThis.BooksMeiQimen;
const fields = chart => Object.fromEntries(chart.basis.map(({label, value}) => [label, value]));

test('梅花易数 观梅占对照古籍的本卦、互卦、初爻、体用和变卦', () => {
  // 2025-01-16 申时也是辰年腊月十七申时，对应《梅花易数》卷一〈观梅占〉的四个数。
  const chart = meihua({date:'2025-01-16',time:'16:00'});
  assert.deepEqual(chart.hexagrams.map(figure => figure.name), ['泽火革', '天风姤', '泽山咸']);
  assert.equal(chart.movingLine, 1);
  assert.equal(chart.body, '兑（金，上卦）');
  assert.equal(chart.use, '离（火，下卦）');
  assert.deepEqual(chart.hexagrams[0].lines, [true,false,true,true,true,false]);
  assert.equal(fields(chart).起卦数, '年 5 · 月 12 · 日 17 · 时 9');
});

test('梅花易数 牡丹占与双数整除回归', () => {
  // 《梅花易数》卷一〈牡丹占〉：巳年三月十六日卯时。
  const chart = meihua({date:'2025-04-13',time:'06:00'});
  assert.deepEqual(chart.hexagrams.map(figure => figure.name), ['天风姤', '乾为天', '火风鼎']);
  assert.equal(chart.movingLine, 5);
  const numeric = meihua({firstNumber:8,secondNumber:16});
  assert.equal(numeric.movingLine, 6);
  assert.deepEqual(numeric.hexagrams.map(figure => figure.name), ['坤为地','坤为地','山地剥']);
  assert.match(fields(numeric).取互, /采用变卦取互/);
});

test('梅花易数 64 个上下卦组合及六个动爻均有唯一可绘制的盘面', () => {
  const hexagrams = new Set();
  const movingPositions = new Set();
  for (let upper = 1; upper <= 8; upper++) {
    for (let lower = 1; lower <= 8; lower++) {
      const {hexagrams:[primary, mutual, changed], movingLine} = meihua({firstNumber:upper,secondNumber:lower});
      hexagrams.add(primary.name);
      movingPositions.add(movingLine);
      assert.equal(mutual.lines.length, 6);
      assert.deepEqual(primary.lines.flatMap((line, index) => line === changed.lines[index] ? [] : [index + 1]), [movingLine]);
    }
  }
  assert.equal(hexagrams.size, 64);
  assert.deepEqual([...movingPositions].sort(), [1,2,3,4,5,6]);
});

test('奇门遁甲 阴遁小暑九宫对照固定版上游排盘', () => {
  const chart = qimen({date:'2024-07-08',time:'14:00'});
  assert.equal(fields(chart).局式, '阴遁8局 · 上元');
  assert.equal(fields(chart).旬首, '甲寅遁癸');
  assert.equal(fields(chart).值符, '天冲 · 兑宫');
  assert.equal(fields(chart).值使, '伤门 · 兑宫');
  assert.deepEqual(chart.palaces.map(palace => palace.number), [4,9,2,3,5,7,8,1,6]);
  assert.deepEqual(chart.palaces.map(({earth,heaven,star,door,deity}) => [earth,heaven,star,door,deity].join('/')), [
    '壬/庚/天心/开门/六合', '乙/丙/天蓬/休门/太阴', '丁/戊/天任/生门/腾蛇',
    '癸/己/天柱/惊门/白虎', '辛/辛///', '己/癸/天冲/伤门/值符',
    '戊/丁/天芮、天禽/死门/玄武', '丙/乙/天英/景门/九地', '庚/壬/天辅/杜门/九天'
  ]);
});

test('奇门遁甲 子初换日和交节、交元按精确时刻划分', () => {
  const q = (date, time) => fields(qimen({date,time}));
  assert.equal(q('2024-01-15','22:59').四柱, '癸卯 · 乙丑 · 戊寅 · 癸亥');
  assert.equal(q('2024-01-15','23:00').四柱, '癸卯 · 乙丑 · 己卯 · 甲子');
  assert.equal(q('2024-01-15','23:00').四柱, q('2024-01-16','00:00').四柱);
  assert.equal(q('2024-01-11','04:49').局式, '阳遁2局 · 上元');
  assert.equal(q('2024-01-11','04:50').局式, '阳遁8局 · 中元');
  assert.equal(q('2024-06-21','04:50').局式, '阳遁9局 · 下元');
  assert.equal(q('2024-06-21','04:51').局式, '阴遁9局 · 上元');
});

test('排盘拒绝无效公历日期、时间和双数输入', () => {
  assert.throws(() => meihua({date:'2025-02-29',time:'14:00'}), /有效的公历/);
  assert.throws(() => qimen({date:'2024-01-15',time:'24:00'}), /有效的公历/);
  assert.throws(() => qimen({date:'1899-01-15',time:'12:00'}), /1900 至 2099/);
  assert.throws(() => meihua({firstNumber:7}), /两个/);
  assert.throws(() => meihua({firstNumber:0,secondNumber:1.5}), /两个/);
});
