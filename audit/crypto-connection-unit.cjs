const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../crypto-market.js'),'utf8');

function harness(){
  let now=Date.parse('2026-11-30T10:00:00Z'),sequence=0,rest=0;
  const timers=new Map(),sockets=[],handlers={};
  const quoteRows={querySelector(){return null;}};
  const mount={dataset:{scope:'full'},querySelector(selector){return selector==='.crypto-quote-list'?quoteRows:{textContent:''};}};
  const document={hidden:false,querySelectorAll(){return [mount];},dispatchEvent(){},addEventListener(type,handler){handlers[type]=handler;}};
  class Clock extends Date{static now(){return now;}}
  class Socket {
    constructor(){this.readyState=0;this.sent=[];sockets.push(this);}
    send(text){this.sent.push(text);}
    close(){this.readyState=3;this.onclose?.();}
    open(){this.readyState=1;this.onopen();}
    emit(data){this.onmessage({data});}
    push(limit=20){
      const symbols=JSON.parse(this.sent[0]).args.slice(0,limit);
      this.emit(JSON.stringify({data:symbols.map(({instId})=>({instId,lastPr:'100',open24h:'90',ts:String(now)}))}));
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
    CustomEvent:class{},setTimeout:schedule,clearTimeout:clear,setInterval:(callback,delay)=>schedule(callback,delay,true),clearInterval:clear,
    fetch:()=>{rest++;return Promise.resolve({ok:false,status:503});}});
  const visibility=hidden=>{document.hidden=hidden;handlers.visibilitychange();};
  return {sockets,advance,visibility,retries:()=>rest};
}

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
  run.visibility(true);run.advance(60_000);
  assert.equal(socket.readyState,3);assert.equal(run.retries(),1);
  run.visibility(false);
  assert.equal(run.sockets.length,2);
});
