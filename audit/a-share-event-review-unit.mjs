import assert from 'node:assert/strict';
import test from 'node:test';
import { eventReview } from '../server/a-share-event-review.mjs';

const dates = [];
for (let value = Date.parse('2026-10-19'); dates.length < 26; value += 86400000) {
  const date = new Date(value);
  if (date.getUTCDay() > 0 && date.getUTCDay() < 6) dates.push(date.toISOString().slice(0, 10));
}
const day = dates.at(-1), checkedAt = day + 'T16:30:00+08:00';
const reference = dates.map(date => ({ date, close: 100 }));
const bars = dates.map((date, index) => ({ date, close: 100 + index, volume: 1000 }));

function disclosure(id, sourceDate, clock = null, extra = {}) {
  return {
    id, code: '600000.SH', kind: 'repurchase', title: '关于回购的公告', summary: '已核验公告',
    url: 'https://static.cninfo.com.cn/finalpage/' + sourceDate + '/' + id + '.PDF',
    sourceDate, precision: clock ? 'minute' : 'day',
    publishedAt: clock ? sourceDate + 'T' + clock + '+08:00' : null,
    firstSeenAt: sourceDate + 'T16:00:00+08:00', ...extra
  };
}

test('anchors timed releases and date-only events on exact sessions, with one sample per kind and session', () => {
  const events = [disclosure('1', dates[0], '15:00:00'), disclosure('2', dates[0]), disclosure('3', dates[1], '11:00:00'), disclosure('4', day)];
  const report = eventReview({ events, bars, reference: { bars: reference }, day, checkedAt });
  assert.equal(report.events.length, 4);
  assert.deepEqual(report.basis, { from: dates[0], to: day });
  const byId = Object.fromEntries(report.events.map(event => [event.id, event]));
  assert.equal(byId[1].anchorDay, dates[1]);
  assert.equal(byId[2].anchorDay, dates[1]);
  assert.equal(byId[3].anchorDay, dates[1]);
  assert.equal(byId[4].anchorDay, null);
  assert.equal(byId[4].returns[1], null);
  for (const count of report.groups[0].counts) {
    assert.equal(count.sampleCount, 1);
    assert.equal(count.pendingCount, 1);
    assert.equal(count.missingCount, 0);
    assert.equal(count.upPercent, 100);
    assert.ok(Math.abs(count.meanExcessPercent - count.horizon / 101 * 100) < 1e-10);
    assert.equal(count.medianExcessPercent, count.meanExcessPercent);
  }
});

test('rejects out-of-batch events and unsafe sources and leaves interrupted price windows blank', () => {
  const trusted = disclosure('1', dates[0], '10:00:00');
  const events = [trusted, trusted,
    disclosure('2', dates[0], null, { url: 'https://example.com/2.PDF' }),
    disclosure('3', dates[0], null, { firstSeenAt: '2026-12-01T00:00:00Z' }),
    disclosure('4', '2026-11-25'),
    disclosure('5', dates[0], null, { kind: 'other' }),
    disclosure('6', dates[0], '18:00:00')];
  const report = eventReview({ events, bars: bars.map((bar, index) => index === 2 ? { ...bar, volume: 0 } : bar), reference, day, checkedAt });
  assert.deepEqual(report.events.map(event => event.id), ['1']);
  assert.equal(report.groups[0].counts[0].sampleCount, 1);
  assert.equal(report.groups[0].counts[1].missingCount, 1);
  assert.equal(report.groups[0].counts[2].missingCount, 1);
  assert.equal(report.events[0].returns[5], null);
  assert.equal(report.events[0].returns[20], null);
  assert.equal(eventReview({ events: [events[2]], bars, reference, day, checkedAt }), null);
});
