'use strict';
(function(root){
  const normalized=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ');
  function identity(value){
    const text=normalized(value).toUpperCase();
    const cn=/^(?:(SSE|SZSE|BSE|SH|SZ|BJ):?)?(\d{6})(?:\.(SH|SZ|BJ))?$/.exec(text);
    if(cn){
      const [,prefix,code,suffix]=cn;
      const venue=/^(60|68)/.test(code)?'SH':/^(00|30)/.test(code)?'SZ':/^(4|8|92)/.test(code)?'BJ':'';
      const indicated={SSE:'SH',SZSE:'SZ',BSE:'BJ'}[prefix]||prefix;
      return venue&&(!indicated||indicated===venue)&&(!suffix||suffix===venue)?
        {id:code+'.'+venue,code,venue,market:'CN'}:null;
    }
    const us=/^(?:(NASDAQ|NYSE|AMEX):)?([A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,5})?)$/.exec(text);
    return us&&!us[2].endsWith('.HK')?{id:us[2],code:us[2],venue:us[1]||'US',market:'US'}:null;
  }
  const tickerKey=id=>id.replace(/[.-]/g,'');
  const usAliases=new Map([['英伟达','NVDA'],['苹果','AAPL']]);
  function dossier(stock){
    return 'company-dossier.html?'+new URLSearchParams({symbol:stock.id});
  }
  function mount(host){
    const doc=host.ownerDocument,form=host.querySelector('[data-company-search-form]'),input=form.querySelector('input');
    const list=host.querySelector('[data-company-search-results]'),status=host.querySelector('[data-company-search-status]');
    let timer,active;
    function note(text){
      status.hidden=!text;status.textContent=text;
    }
    async function query(submitted){
      const term=normalized(input.value),match=identity(term);
      if(!term)return;
      if(!match&&/^(?:(?:SSE|SZSE|BSE|SH|SZ|BJ|NASDAQ|NYSE|AMEX):|\d{6}\.\w+)/i.test(term)){
        note('证券代码与交易所不匹配，请检查前缀或后缀。');
        return;
      }
      const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),6000);
      active=controller;note('正在查询证券名册…');
      const requests=[];
      function lookup(market,route,q){
        const params=new URLSearchParams({q});
        return root.fetch(route+'?'+params,{signal:controller.signal,credentials:'omit',redirect:'error'}).then(async response=>{
          if(!response.ok)throw Error('directory_unavailable');
          const data=await response.json();
          const rows=data.rows;
          if(!Array.isArray(rows))throw Error('directory_invalid');
          return rows.slice(0,8).flatMap(row=>{
            const stock=identity(row?.code||row?.symbol);
            return stock?.market===market?[{...stock,name:row.name||stock.id,exchange:market==='CN'?stock.venue:row.exchange||'美股',source:market==='CN'?null:'SEC 名册'}]:[];
          });
        });
      }
      if(term.length>=2&&(!match||match.market==='CN'||!/^[A-Z]{1,5}$/i.test(term)))requests.push(lookup('CN','/api/a-share-daily/symbol-search',match?.market==='CN'?match.id:term));
      if(match?.market!=='CN')requests.push(lookup('US','/api/us-selection/symbol-search',usAliases.get(term)||(match?.market==='US'&&term.includes(':')?match.id:term)));
      const settled=await Promise.allSettled(requests);
      clearTimeout(deadline);
      if(active!==controller)return;
      active=null;
      const rows=[...new Map(settled.flatMap(result=>result.status==='fulfilled'?result.value:[]).map(row=>[row.id,row])).values()];
      const exact=match&&rows.find(row=>row.market===match.market&&(match.market==='CN'?row.id===match.id:tickerKey(row.id)===tickerKey(match.id)));
      if(submitted&&(exact||rows.length===1)){root.location.assign(dossier(exact||rows[0]));return;}
      if(submitted&&match?.market==='CN'&&!rows.length){root.location.assign(dossier(match));return;}
      const incomplete=settled.some(result=>result.status==='rejected');
      list.replaceChildren(...rows.map(row=>{
        const item=doc.createElement('li'),link=doc.createElement('a'),name=doc.createElement('strong'),info=doc.createElement('span');
        name.textContent=row.name;info.textContent=[row.id,row.exchange,row.source].filter(Boolean).join(' · ');
        link.href=dossier(row);link.append(name,info);item.append(link);return item;
      }));
      list.hidden=!rows.length;
      note(rows.length?(incomplete?'已显示可读取的结果。部分名册暂不可用。':''):(incomplete?'证券名册暂不可用，可稍后再试。':'没有匹配的公司。试试交易所代码或完整公司名。'));
      if(submitted&&rows.length)list.querySelector('a').focus();
    }
    function reset(){
      clearTimeout(timer);active?.abort();active=null;
      list.replaceChildren();list.hidden=true;note('');
    }
    input.addEventListener('input',()=>{
      reset();
      if(normalized(input.value).length>=2)timer=setTimeout(()=>query(false),280);
    });
    form.addEventListener('submit',event=>{event.preventDefault();reset();query(true);});
    input.addEventListener('keydown',event=>{if(event.key==='Escape')reset();});
  }
  const api={identity};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else{
    root.BooksCompanySearch=api;
    for(const host of root.document.querySelectorAll('[data-company-search]'))mount(host);
  }
})(globalThis);
