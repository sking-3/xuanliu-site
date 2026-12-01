import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';
import {collectEpisodicCatalysts, episodicPriceMatch} from '../server/us-episodic-pivot.mjs';

const accession = '0001261333-26-000088';
const afterOpen = '0001261333-26-000089';
const listing = {
  fields:['cik', 'name', 'ticker', 'exchange'],
  data:[[1261333, 'DocuSign', 'DOCU', 'Nasdaq'], [1, 'Other', 'OTH', 'NYSE']]
};
const previousClose = '2026-09-03T20:00:00Z';
const sessionOpen = '2026-09-04T13:30:00Z';
const now = () => Date.parse('2026-09-04T21:00:00Z');

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'books-us-ep-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  return directory;
}

function submissions(overrides={}) {
  return {
    cik:'0001261333', tickers:['DOCU'],
    filings:{recent:{
      accessionNumber:[accession, afterOpen],
      filingDate:['2026-09-03', '2026-09-04'],
      form:['8-K', '8-K'],
      items:['2.02,9.01', '2.02'],
      acceptanceDateTime:['2026-09-04T07:00:00Z', '2026-09-04T09:00:00Z']
    }},
    ...overrides
  };
}

function filingHtml(id, accepted, item='2.02') {
  return `<h2>SEC Accession No. ${id}</h2>
  <div class="infoHead">Accepted</div>
  <div class="info">${accepted}</div>
  <div class="info">Item ${item}: Results of Operations and Financial Condition</div>`;
}

test('price filter requires an 8% opening gap and double daily volume', () => {
  const history = [{close:100}, {open:108, close:109}];
  const result = episodicPriceMatch(history, {rvol:2});
  assert.ok(Math.abs(result.gapPercent - 8) < 1e-10);
  assert.equal(result.relativeVolume, 2);
  assert.equal(episodicPriceMatch(history, {rvol:1.99}), null);
  assert.equal(episodicPriceMatch([{close:100}, {open:107.99, close:115}], {rvol:3}), null);
});

test('empty price list and unverified calendar use no SEC calls', async t => {
  const options = {directory:await workspace(t), now, fetch:() => assert.fail('unexpected SEC call')};
  assert.equal((await collectEpisodicCatalysts({...options, candidates:[]})).status, 'empty');
  const result = await collectEpisodicCatalysts({...options, candidates:[{symbol:'DOCU'}], sessionOpen});
  assert.equal(result.status, 'unavailable');
  assert.equal(result.checkedCount, 0);
});

test('confirms Item 2.02 in the official Eastern-time index and reports unknown listing coverage', async t => {
  const events = await collectEpisodicCatalysts({
    directory:await workspace(t),
    candidates:[{symbol:'DOCU'}, {symbol:'NOPE'}],
    previousClose, sessionOpen, now,
    fetch:async url => {
      if (url.endsWith('company_tickers_exchange.json')) return Response.json(listing);
      if (url.endsWith('CIK0001261333.json')) return Response.json(submissions());
      if (url.endsWith(accession + '-index.html')) return new Response(filingHtml(accession, '2026-09-03 16:09:53'));
      if (url.endsWith(afterOpen + '-index.html')) return new Response(filingHtml(afterOpen, '2026-09-04 09:31:00'));
      assert.fail(url);
    }
  });
  assert.equal(events.status, 'partial');
  assert.equal(events.eligibleCount, 2);
  assert.equal(events.checkedCount, 1);
  assert.equal(events.hitCount, 1);
  assert.deepEqual(events.bySymbol.get('DOCU'), {
    source:'SEC 8-K Item 2.02',
    url:'https://www.sec.gov/Archives/edgar/data/1261333/000126133326000088/0001261333-26-000088-index.html',
    accession,
    acceptedAt:'2026-09-03T20:09:53.000Z',
    readAt:'2026-09-04T21:00:00.000Z'
  });
});

test('persisted upstream refusal prevents another request to the same host', async t => {
  const directory = await workspace(t);
  const options = {directory, previousClose, sessionOpen, now, candidates:[{symbol:'DOCU'}]};
  let requested = 0;
  const first = await collectEpisodicCatalysts({...options, fetch:async () => {
    requested++;
    return new Response('', {status:429});
  }});
  const second = await collectEpisodicCatalysts({...options, fetch:() => assert.fail('host already held')});
  const holds = JSON.parse(gunzipSync(await readFile(join(directory, 'fundamentals/private/source-holds.json.gz'))));
  assert.equal(requested, 1);
  assert.equal(first.status, 'unavailable');
  assert.equal(second.status, 'unavailable');
  assert.equal(holds['www.sec.gov'].reason, 'HTTP 429');
});
