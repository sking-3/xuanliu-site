const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../crypto-market.js'),'utf8');

function harness({scope='full',response=()=>({ok:false,status:503})}={}){
  let now=Date.parse('2026-11-30T10:00:00Z'),sequence=0;
  const timers=new Map(),sockets=[],handlers={},requests=[],events=[];
  let markup='',retry;
  const status={textContent:'',focus(){document.activeElement=this;}};
  const quoteRows={
    get innerHTML(){return markup;},
    set innerHTML(value){
      if(retry&&document.activeElement===retry)document.activeElement=null;
      markup=value;
      retry=value.includes('data-crypto-retry')?{
        addEventListener(_type,listener){this.click=listener;},
        focus(){document.activeElement=this;},
      }:null;
    },
    querySelector(selector){return selector==='[data-crypto-retry]'?retry:null;},
  };
  const mount={dataset:{scope},querySelector(selector){return selector==='.crypto-quote-list'?quoteRows:status;}};
  const document={hidden:false,activeElement:null,querySelectorAll(){return [mount];},dispatchEvent(event){events.push(event.detail);},addEventListener(type,handler){handlers[type]=handler;}};
  class Clock extends Date{static now(){return now;}}
  class Socket {
    constructor(){this.readyState=0;this.sent=[];sockets.push(this);}
    send(text){this.sent.push(text);}
    close(){this.readyState=3;this.onclose?.();}
    open(){this.readyState=1;this.onopen();}
    emit(data){this.onmessage({data});}
    push(limit=20){
      this.pushSymbols(JSON.parse(this.sent[0]).args.slice(0,limit).map(pair=>pair.instId));
    }
    pushSymbols(symbols){
      this.emit(JSON.stringify({data:symbols.map(instId=>({instId,lastPr:'100',open24h:'90',ts:String(now)}))}));
    }
  }
  function schedule(callback,delay,repeating=false){const id=++sequence;timers.set(id,{callback,delay,repeating,at:now+delay});return id;}
  const clear=id=>timers.delete(id);
  const advance=ms=>{
    const end=now+ms;
    while(timers.size){
      const [id,first]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(first.at>end)break;
      now=first.at;
      if(first.repeating)first.at+=first.delay;else timers.delete(id);
      first.callback();
    }
    now=end;
  };
  vm.runInNewContext(source,{document,Date:Clock,AbortController,WebSocket:Socket,
    CustomEvent:class { constructor(_type,{detail}){this.detail=detail;} },
    setTimeout:schedule,clearTimeout:clear,setInterval:(callback,delay)=>schedule(callback,delay,true),clearInterval:clear,
    fetch:async url=>{requests.push(url);return response(url,now);}});
  const visibility=hidden=>{document.hidden=hidden;handlers.visibilitychange();};
  return {sockets,advance,visibility,requests,events,mount,status,quoteRows,retries:()=>requests.length,focused:()=>document.activeElement};
}

const settle=()=>new Promise(setImmediate);
const ticker=(symbol,ts,lastPr='100')=>({symbol,ts:String(ts),lastPr,open:'90'});
const tickerResponse=data=>({ok:true,json:async()=>({code:'00000',data})});

test('fresh push sends Bitget heartbeat and avoids redundant REST polling',()=>{
  const run=harness(),socket=run.sockets[0];
  socket.open();socket.push();
  run.advance(29_000);assert.equal(run.retries(),0);
  run.advance(1_000);assert.equal(socket.sent.at(-1),'ping');
  socket.emit('pong');socket.push();
  run.advance(30_000);assert.deepEqual(socket.sent.slice(1),['ping','ping']);
  socket.emit('pong');socket.push();run.advance(5_000);
  assert.equal(run.retries(),0);
});

test('missing pong falls back to REST and reconnects with a new subscription',async()=>{
  const run=harness(),first=run.sockets[0];
  first.open();first.push();run.advance(42_000);
  assert.equal(first.readyState,3);assert.equal(run.retries(),1);
  await Promise.resolve();await Promise.resolve();
  run.advance(15_000);
  const second=run.sockets[1];assert.ok(second);
  second.open();second.push();
  const sinceReconnect=run.retries();
  run.advance(20_000);assert.equal(run.retries(),sinceReconnect);
});

test('incomplete push falls back after grace, and hidden tabs disconnect and stop requests',()=>{
  const run=harness(),socket=run.sockets[0];
  socket.open();socket.push(2);
  run.advance(3_000);assert.equal(run.retries(),0);
  run.advance(3_000);assert.equal(run.retries(),1);
  assert.equal(new URL(run.requests[0]).search,'','a broad gap uses one request');
  run.visibility(true);run.advance(60_000);
  assert.equal(socket.readyState,3);assert.equal(run.retries(),1);
  run.visibility(false);
  assert.equal(run.sockets.length,2);
});

test('home readiness and timestamps cover only the eight visible pairs without narrowing the radar',()=>{
  const run=harness({scope:'home'}),socket=run.sockets[0];
  socket.open();socket.pushSymbols(['PEPEUSDT']);run.advance(400);
  assert.equal(run.mount.dataset.cryptoState,'loading');
  assert.equal((run.quoteRows.innerHTML.match(/等待来源/g)||[]).length,8);
  assert.equal(run.events.at(-1).total,20);
  assert.equal(run.events.at(-1).quotes[0].id,'PEPE-USDT');
  socket.pushSymbols(['BTCUSDT']);run.advance(400);
  assert.equal(run.mount.dataset.cryptoState,'partial');
  assert.match(run.status.textContent,/1\/8 对有近期报价/);
  socket.push(8);run.advance(400);
  assert.equal(run.mount.dataset.cryptoState,'ready');
  assert.match(run.status.textContent,/8\/8 对有近期报价/);
});

test('a small coverage gap requests only the missing symbols and ignores unrelated response rows',async()=>{
  const missing=['SHIBUSDT','SUIUSDT','PEPEUSDT'];
  const run=harness({response:(url,now)=>{
    const symbol=new URL(url).searchParams.get('symbol');
    return tickerResponse([ticker(symbol,now),ticker('BTCUSDT',now,'500')]);
  }}),socket=run.sockets[0];
  socket.open();socket.push(17);run.advance(6_000);await settle();run.advance(400);
  assert.deepEqual(run.requests.map(url=>new URL(url).searchParams.get('symbol')),missing);
  assert.equal(run.events.at(-1).quotes.length,20);
  assert.equal(run.events.at(-1).quotes.find(quote=>quote.id==='BTC-USDT').price,100);
  assert.equal(run.mount.dataset.cryptoState,'ready');
  run.advance(10_000);assert.equal(run.retries(),3);
});

test('HTTP success with only invalid or future ticks fails and transport errors back off',async()=>{
  const run=harness({scope:'home',response:(_url,now)=>tickerResponse([
    null,ticker('BTCUSDT',now+1),ticker('ETHUSDT',now,'bad'),
  ])}),socket=run.sockets[0];
  socket.open();run.advance(6_000);await settle();run.advance(400);
  assert.equal(run.retries(),1);
  assert.equal(run.events.at(-1).quotes.length,0);
  assert.equal(run.events.at(-1).unavailable,true);
  assert.equal(run.mount.dataset.cryptoState,'error');
  assert.match(run.status.textContent,/0\/8 对有近期报价/);
  run.advance(28_000);assert.equal(run.retries(),1);
  run.advance(2_000);assert.equal(run.retries(),2);
});

test('HTTP throttling and access denial remain respected across visibility changes',async()=>{
  for(const status of [429,403]){
    const run=harness({response:()=>({ok:false,status,headers:{get:()=> '180'}})});
    run.sockets[0].open();run.advance(6_000);await settle();run.advance(400);
    assert.match(run.status.textContent,status===429?/限流/:/拒绝访问/);
    assert.doesNotMatch(run.quoteRows.innerHTML,/data-crypto-retry/);
    run.visibility(true);run.advance(60_000);run.visibility(false);
    run.advance(119_000);assert.equal(run.retries(),1);
    run.advance(3_000);assert.equal(run.retries(),status===429?2:1);
  }
});

test('a focused Retry survives repeated failure and moves to the updated quote status on recovery',async()=>{
  const run=harness({scope:'home'}),socket=run.sockets[0];
  socket.open();run.advance(6_000);await settle();run.advance(400);
  const retry=run.quoteRows.querySelector('[data-crypto-retry]');
  retry.focus();retry.click();await settle();run.advance(400);
  assert.equal(run.retries(),2);
  assert.equal(run.quoteRows.querySelector('[data-crypto-retry]'),retry);
  assert.equal(run.focused(),retry);
  socket.push(8);run.advance(400);
  assert.equal(run.quoteRows.querySelector('[data-crypto-retry]'),null);
  assert.equal(run.focused(),run.status);
  assert.match(run.status.textContent,/8\/8 对有近期报价/);
});

test('when the source disables a focused Retry, the status explains the change',async()=>{
  for(const code of [403,429]){
    let responseStatus=503;
    const run=harness({scope:'home',response:()=>({ok:false,status:responseStatus})});
    run.sockets[0].open();run.advance(6_000);await settle();run.advance(400);
    const retry=run.quoteRows.querySelector('[data-crypto-retry]');
    responseStatus=code;
    retry.focus();retry.click();await settle();run.advance(400);
    assert.equal(run.quoteRows.querySelector('[data-crypto-retry]'),null);
    assert.equal(run.focused(),run.status);
    assert.match(run.status.textContent,code===403?/拒绝访问/:/限流/);
  }
});
