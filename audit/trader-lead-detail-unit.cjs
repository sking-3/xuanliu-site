'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../trader/plaza.js'),'utf8');
const script=source.slice(0,source.indexOf('for(const id of controls)$(id).addEventListener'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function element(tag){
  return {
    tag, children:[], textContent:'', attrs:{}, listeners:{}, dataset:{}, value:'', isConnected:true, classList:{add(){}},
    append(...children){
      this.children.push(...children);
      if(this.tag==='select'&&this.children.length===children.length&&children[0])this.value=children[0].value;
    },
    replaceChildren(...children){this.children=[];if(this.tag==='select')this.value='';this.append(...children);},
    setAttribute(name,value){this.attrs[name]=value;},
    addEventListener(name,callback){this.listeners[name]=callback;},
    querySelectorAll(){return this.children;},
    focus(){this.focused=true;}
  };
}

function detailHarness(){
  const hosts=new Map(),renders=[],charts=[],requests=[];
  const doc={
    body:{dataset:{publicList:'true'}},
    createElement:element,
    getElementById(id){if(!hosts.has(id))hosts.set(id,element('div'));return hosts.get(id);}
  };
  for(const tab of ['analysis','live','positions','orders','points']){
    const node=element('button');node.dataset.tab=tab;doc.getElementById('tabs').append(node);
  }
  const context={
    document:doc, URL,
    Date:class extends Date{static now(){return Date.parse('2026-12-01T11:00:00Z');}},
    BooksTradeAnalysis:{pause(){},render(_,options){renders.push(options);}},
    BooksLeadPositionCandles:{create(){return {async candles(...request){requests.push(request);return {bars:[{time:1}],source:'已核验来源',fetchedAt:Date.now()};}};}},
    BooksTradeChart:{mount(_root,_playback,options){charts.push(options);return {destroy(){}};}},
    BooksTradeReplayModel:{markerGroups(events){return events;}},
    LightweightCharts:{}
  };
  vm.runInNewContext(script+`
    renderDetailIdentity=()=>{};renderDetailOverview=()=>{};syncDetailWidgets=()=>{};publicPerformance=()=>null;
    globalThis.detailTest={
      openPoints(r,focused){state.detail=r;state.tab='points';leadPointFocus=focused?{accountId:r.accountId,row:focused}:null;renderDetail();},
      renderHistory(r){const host=$('detail-body');host.replaceChildren();renderLeadActivity(r,host,'history');},
      paintDetailTabs
    };
  })();`,context);
  return {doc,get:doc.getElementById,renders,charts,requests,...context.detailTest};
}

const archivedBTC={
  id:'closed-1',symbol:'BTCUSDT',side:'long',unit:'BTC',currency:'USDT',
  openedAt:'2026-11-18T14:31:00.471Z',entryPrice:63407.3833,
  closedAt:'2026-11-18T14:55:03.607Z',exitPrice:63600,quantity:0.02,realizedPnl:3.85
};
const bitget={
  id:'bitget-1471101878518808576',accountId:'1471101878518808576',name:'盗野',
  exchange:'Bitget',sourceKind:'bitget_public_lead',currency:'USDT',
  activity:{history:{status:'ready',rows:[archivedBTC],fetchedAt:'2026-12-01T10:25:00Z'}}
};
const okx={
  id:'okx-7E27C9B14BB5D378',accountId:'7E27C9B14BB5D378',name:'Herzi',
  exchange:'OKX',sourceKind:'okx_public_lead',currency:'USDT',
  activity:{history:{status:'ready',rows:[]},orders:{status:'unsupported',rows:[]}}
};

test('provider history uses its real open and close points instead of the shared market-only route',async()=>{
  const detail=detailHarness();
  detail.openPoints(bitget);
  await settle();
  assert.equal(detail.renders.length,0);
  assert.deepEqual(detail.requests[0].slice(0,3),['Bitget','BTCUSDT','15m']);
  const {events}=detail.charts[0];
  assert.equal(events.length,2);
  assert.equal(events[0].time,Date.parse(archivedBTC.openedAt));
  assert.equal(events[0].price,archivedBTC.entryPrice);
  assert.equal(events[1].time,Date.parse(archivedBTC.closedAt));
  assert.equal(events[1].price,archivedBTC.exitPrice);
});

test('a selected OKX position keeps its own opening point and an account without evidence uses explicitly labeled market data',async()=>{
  const detail=detailHarness();
  detail.openPoints(okx);
  assert.equal(detail.renders[0].marketOnly,true);
  const selected={...archivedBTC,id:'selected',symbol:'ETH-USDT-SWAP',entryPrice:2301.5,closedAt:null,exitPrice:null};
  detail.openPoints(okx,selected);
  await settle();
  assert.deepEqual(detail.requests[0].slice(0,3),['OKX',selected.symbol,'15m']);
  assert.equal(detail.charts[0].events.length,1);
  assert.equal(detail.charts[0].events[0].price,selected.entryPrice);
  assert.equal(detail.charts[0].events[0].time,Date.parse(selected.openedAt));
});

test('unsupported executions have a disabled reason and retain historical and chart views',()=>{
  const detail=detailHarness(),control=tab=>detail.get('tabs').children.find(node=>node.dataset.tab===tab);
  for(const row of [okx,bitget]){
    detail.paintDetailTabs(row);
    assert.equal(control('orders').disabled,true);
    assert.equal(control('orders').title,'来源未公开逐笔成交');
    assert.equal(control('positions').disabled,false);
    assert.equal(control('points').disabled,false);
  }
  detail.paintDetailTabs({...bitget,activity:{...bitget.activity,orders:{status:'unavailable',rows:[]}}});
  assert.equal(control('orders').disabled,false);
});

test('history mounts one page at a time and keeps a usable pagination focus',()=>{
  const detail=detailHarness(),rows=Array.from({length:61},(_,i)=>({...archivedBTC,id:String(i)}));
  detail.renderHistory({...bitget,activity:{history:{...bitget.activity.history,rows}}});
  const [target,nav]=detail.get('detail-body').children;
  const [previous,status,next]=nav.children;
  const tableRows=()=>target.children[0].children.find(node=>node.className==='table-wrap').children[0].children[1].children;
  assert.equal(tableRows().length,30);assert.match(status.textContent,/第 1–30 条/);
  assert.equal(previous.disabled,true);
  next.listeners.click();next.listeners.click();
  assert.equal(tableRows().length,1);assert.match(status.textContent,/第 61–61 条/);
  assert.equal(next.disabled,true);assert.equal(previous.focused,true);
});
