import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createContext, runInContext} from 'node:vm';

const browser = createContext({});
for (const path of ['vendor/huangji-0.1.0.js','huangji-tieban.js']) {
  runInContext(readFileSync(new URL('../traditional/' + path, import.meta.url),'utf8'),browser);
}
const {huangji, tieban} = browser.BooksTraditionalExtras;

test('皇极经世复核现代配表的 2026 值年卦和本元首年', () => {
  const current = huangji({era:'CE',year:2026});
  assert.equal(current.hexagrams.at(-1).name,'同人');
  assert.equal(current.fields[1][1],'丙午');
  const first = huangji({era:'BCE',year:67017});
  assert.equal(first.fields[2][1],'第1元 · 元内第1年');
  assert.equal(first.fields[1][1],'甲子');
  assert.throws(() => huangji({era:'BCE',year:0}), /正的安全整数/);
});

test('铁板神数保留跨零点的子时八刻，并对照导入行', () => {
  const result = tieban({time:'00:14',base:'1000',text:'条号,条文\n1240,测试条文\n'});
  assert.equal(result.branch,'子');
  assert.equal(result.quarters[0].start,'23:00');
  assert.equal(result.quarters.at(-1).end,'01:00');
  const item = result.quarters.find(row => row.clockMatch);
  assert.equal(item.label,'四刻');
  assert.equal(item.number,1240);
  assert.equal(item.article,'测试条文');
  assert.equal(tieban({time:'23:59'}).quarters.find(row => row.clockMatch).number,null);
});

test('铁板神数拒绝重复条号和非法时刻', () => {
  assert.throws(() => tieban({time:'12:00',text:'1240,甲\n1240,乙'}), /重复条号/);
  assert.throws(() => tieban({time:'24:00'}), /有效的北京时间/);
});
