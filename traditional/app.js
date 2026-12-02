'use strict';
(() => {
  const byId = id => document.getElementById('traditional-' + id);
  const make = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const input = (name, type, options = {}) => Object.assign(make('input'), {name, type}, options);
  const select = (name, choices) => {
    const node = Object.assign(make('select'), {name});
    for (const [value, title] of choices) node.append(Object.assign(make('option', title), {value}));
    return node;
  };
  const field = (title, control, hint) => {
    const node = make('label', title);
    node.append(control);
    if (hint) node.append(make('small', hint));
    return node;
  };
  const details = (title, ...children) => {
    const node = make('details');
    node.append(make('summary', title), ...children);
    return node;
  };
  const dates = (isBirth = false) => field(isBirth ? '公历出生日期' : '公历日期',
    input('date', 'date', {min:'1901-01-01', max:'2099-12-31', required:true}));
  const times = (isBirth = false) => field(isBirth ? '出生时间（北京时间）' : '时间（北京时间）',
    input('time', 'time', {required:true}));
  const genders = () => field('性别（排运）', select('gender', [['female','女'], ['male','男']]));
  const birthFields = (isBazi = false) => {
    const options = [field('出生地经度（选填）', input('longitude', 'number', {min:'-180', max:'180', step:'any', placeholder:'如北京 116.4'}),
      '填写后按经度与均时差校正为真太阳时。')];
    if (isBazi) options.push(field('日柱换日', select('dayBoundary', [['midnight','00:00 换日'], ['zi','23:00 换日']])));
    return [dates(true), times(true), genders(), details('进阶设置', ...options)];
  };

  const birthExample = {date:'2000-07-01', time:'12:00', gender:'female'};
  const config = {
    bazi: {
      title:'四柱八字', description:'填写公历出生资料，查看四柱、藏干、十神和大运。',
      basis:'年柱以立春分界，月柱以节分界。高级设置可切换日柱换日口径。',
      sources:[['lunar-javascript 1.7.7','https://github.com/6tail/lunar-javascript/tree/v1.7.7']],
      fields:() => birthFields(true), example:birthExample,
      run:args => BooksBirthCharts.bazi(birthArgs(args)), render:renderBazi,
    },
    ziwei: {
      title:'紫微斗数', description:'填写公历出生资料，查看命身宫、十二宫星曜、生年四化和大限。',
      basis:'以农历生日与时辰安宫。排盘采用 IzTro 的星曜表，计算采用下方结果所列的闰月口径。',
      sources:[['IzTro 2.6.1','https://github.com/SylarLong/iztro/tree/v2.6.1']],
      fields:birthFields, example:birthExample,
      run:async args => {
        await loadIztro();
        return BooksBirthCharts.ziwei(birthArgs(args));
      }, render:renderZiwei,
    },
    meihua: {
      title:'梅花易数', description:'选时间起卦或两数起卦，查看本卦、互卦、变卦、动爻和体用。',
      basis:'时间起卦取农历年支数、月、日和时支数；两数起卦按输入先后取上下卦。',
      sources:[['《梅花易数》卷一','https://zh.wikisource.org/wiki/梅花易數/卷一'],
        ['梅花易数技能资料','https://github.com/bingchuH/meihuayishu-skill/blob/main/SKILL.md']],
      fields:() => {
        const mode = select('mode', [['time','按日期和时间'], ['numbers','按两个数字']]);
        const timeFields = group(dates(), times());
        const numbers = group(...['firstNumber','secondNumber'].map((name, index) =>
          field(index === 0 ? '第一个数（上卦）' : '第二个数（下卦）', input(name, 'number', {min:'1', max:'999999999', required:true}))));
        mode.addEventListener('change', () => {
          for (const [node, active] of [[timeFields,mode.value==='time'],[numbers,mode.value==='numbers']]) {
            node.hidden = !active;
            node.disabled = !active;
          }
        });
        numbers.hidden = numbers.disabled = true;
        return [field('起卦方式', mode), timeFields, numbers];
      }, example:{mode:'time', date:'2026-12-02', time:'12:00'},
      run:args => BooksMeiQimen.meihua(args), render:renderMeihua,
    },
    qimen: {
      title:'奇门遁甲', description:'输入日期和时间，查看时家转盘的阴阳遁、局数、值符值使与九宫。',
      basis:'采用时家转盘节气拆补口径，按北京时间排局，23:00 换日。',
      sources:[['奇门遁甲算法参考','https://github.com/arc119226/qimen_dunjia/tree/b70d9a25c0ab3037448a40392cf71a1d00c1b971'],
        ['时家转盘技能资料','https://github.com/HeiGeAi/HeiGe-SuanMing/blob/main/SKILL.md']],
      fields:() => [dates(), times()], example:{date:'2026-12-02', time:'12:00'},
      run:args => BooksMeiQimen.qimen(args), render:renderQimen,
    },
    huangji: {
      title:'皇极经世', description:'输入公元或公元前年份，查看元、会、运、世与值年卦。',
      basis:'元会运世纪年采用公元前 67017 年锚点。值年卦采用马振国、曾华才 2020 年配表的现代重构。',
      sources:[['《皇极经世书发明》卷一','https://www.shidianguji.com/book/CADAL02031169/chapter/1l6vehpdf6x42'],
        ['配表算法与审计','https://github.com/Ryanlyly-ai/huangji-jingshi/tree/b2194cb4d70b21cafd8e259fa96059bb5dc8650b']],
      fields:() => [field('纪年', select('era', [['CE','公元'], ['BCE','公元前']])),
        field('年份', input('year','number',{min:'1', max:'999999', required:true}), '历史纪年无公元 0 年。')],
      example:{era:'CE',year:'2026'},
      run:args => BooksTraditionalExtras.huangji(args), render:renderHuangji,
    },
    tieban: {
      title:'铁板神数', description:'列出出生时辰的八个刻位，识别钟表时间所在刻。已有本命基数和条文表时可逐刻对照。',
      basis:'公开先天考刻口径。两小时分八刻，条号为所输本命基数加刻干序数的 48 倍。以六亲事实定刻及求本命基数须按具体传本另行核对。',
      sources:[['《铁板神数（清刻足本）》馆藏','https://ntledu.ebook.hyread.com.tw/bookDetail.jsp?id=85832&webpacLang=zh_CN'],
        ['公开先天考刻公式','https://github.com/Nanphy/TiebanshenshuOS#算法核心']],
      fields:() => [times(true), field('本命基数（选填）', input('base','number',{min:'1', max:'99999999'}), '用于计算各刻的候选条号。'),
        field('导入条文表（选填）', input('corpus','file',{accept:'.csv,.tsv,.txt,text/plain,text/csv,text/tab-separated-values'}),
          'UTF-8，每行两列“条号,条文”或以制表符分隔。请使用有权使用的版本。')],
      example:{time:'23:45'},
      run:async ({time, base, corpus}) => {
        if (corpus?.size > 3_000_000) throw new Error('条文表超过 3 MB，请导入较小的表。');
        return BooksTraditionalExtras.tieban({time, base, text:corpus?.size ? await corpus.text() : ''});
      }, render:renderTieban,
    },
  };

  function group(...children) {
    const node = make('fieldset', null, 'traditional-fields traditional-fieldset');
    node.append(...children);
    return node;
  }

  function birthArgs({longitude, ...rest}) {
    return longitude === '' ? rest : {...rest, longitude:Number(longitude)};
  }

  let iztroLoader;
  function loadIztro() {
    if (globalThis.iztro) return Promise.resolve();
    if (!iztroLoader) {
      iztroLoader = new Promise((resolve, reject) => {
        const script = make('script');
        script.src = 'vendor/iztro-2.6.1.min.js';
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          iztroLoader = undefined;
          reject(new Error('紫微排盘文件加载失败，请重试。'));
        };
        document.head.append(script);
      });
    }
    return iztroLoader;
  }

  function facts(rows) {
    const list = make('dl', null, 'traditional-facts');
    for (const row of rows) {
      const [label, value] = Array.isArray(row) ? row : [row.label, row.value];
      const entry = make('div');
      entry.append(make('dt', label), make('dd', value ?? '—'));
      list.append(entry);
    }
    return list;
  }

  function grid(className) {
    return make('div', null, 'traditional-grid ' + className);
  }

  function section(title, child) {
    const node = make('section', null, 'traditional-section');
    node.append(make('h3', title), child);
    return node;
  }

  function table(columns, rows, active = -1) {
    const target = make('table', null, 'traditional-table');
    const head = target.createTHead().insertRow();
    for (const column of columns) {
      const th = make('th',column);
      th.scope = 'col';
      head.append(th);
    }
    const body = target.createTBody();
    rows.forEach((values,index) => {
      const row = body.insertRow();
      if (index === active) row.setAttribute('aria-current','true');
      values.forEach(value => { row.insertCell().textContent = value ?? '—'; });
    });
    const wrap = make('div',null,'table-scroll');
    wrap.append(target);
    return wrap;
  }

  function birthContext(result) {
    const content = [facts(result.fields)];
    if (result.convention) content.push(make('p',result.convention));
    if (result.warnings?.length) {
      const list = make('ul',null,'traditional-notes');
      list.append(...result.warnings.map(warning => make('li', warning)));
      content.push(list);
    }
    return content;
  }

  function renderBazi(result) {
    const pillars = grid('traditional-pillar-grid');
    for (const pillar of result.pillars) {
      const card = make('div');
      card.append(make('h4',pillar.name),make('p',pillar.ganzhi,'traditional-pillars'),
        make('p',[pillar.tenGod,pillar.wuxing,pillar.nayin].filter(Boolean).join(' · ')));
      if (pillar.hidden.length) card.append(make('p','藏干 ' + pillar.hidden.map(({stem,tenGod}) => stem + (tenGod ? ' ' + tenGod : '')).join('、')));
      pillars.append(card);
    }
    const rows = result.cycles.map(cycle => [cycle.ganzhi, cycle.startAge, cycle.endAge, cycle.startYear, cycle.endYear]);
    return [pillars, ...birthContext(result), section('大运',table(['大运','起运虚岁','止运虚岁','起年','止年'],rows))];
  }

  function starList(stars) {
    return stars.map(({name,brightness,transformation}) => name + (brightness ? ' ' + brightness : '') + (transformation ? ' · 化' + transformation.replace(/^化/,'') : '')).join('、');
  }

  function renderZiwei(result) {
    const palaces = grid('traditional-zodiac-grid');
    for (const palace of result.palaces) {
      const card = make('div');
      card.dataset.branch = palace.branch;
      const markers = [palace.isBody && '身宫', palace.isSelf && palace.name !== '命宫' && '命宫'].filter(Boolean);
      const age = palace.decadal ? palace.decadal.from + '–' + palace.decadal.to + ' 岁' : '';
      card.append(make('h4',palace.name + (markers.length ? ' · ' + markers.join('、') : '')),
        make('p',palace.stem + palace.branch + (age ? ' · ' + age : '')),
        make('p',starList(palace.major) || '无十四主星'));
      if (palace.minor.length) card.append(make('p',starList(palace.minor)));
      if (palace.adjective.length) card.append(details('杂曜',make('p',starList(palace.adjective))));
      palaces.append(card);
    }
    const center = make('div', null, 'traditional-center');
    center.append(make('h4','命盘'),facts(result.transformations.map(({label,star,palace}) => [label,[star,palace].filter(Boolean).join(' · ')])));
    palaces.append(center);
    return [...birthContext(result), section('十二宫与生年四化',palaces)];
  }

  function hexagrams(items, movingLine) {
    const chart = grid('traditional-hex-grid');
    for (const item of items) {
      const cell = make('div');
      const symbol = make('div',null,'traditional-hex');
      symbol.setAttribute('role','img');
      symbol.setAttribute('aria-label',item.lines.map(line => line ? '阳' : '阴').join('、') + '，从初爻至上爻');
      for (const [index, yang] of item.lines.entries()) {
        const line = make('span',null,[yang ? 'yang' : 'yin', item.role==='本卦' && movingLine===index+1 ? 'moving' : ''].join(' '));
        symbol.prepend(line);
      }
      cell.append(make('h4',item.role),symbol,make('strong',item.name));
      chart.append(cell);
    }
    return chart;
  }

  function renderMeihua(result) {
    return [hexagrams(result.hexagrams,result.movingLine), facts([
      ['动爻','第' + result.movingLine + '爻'], ['体卦',result.body], ['用卦',result.use], ...result.basis,
    ])];
  }

  function renderQimen(result) {
    const palaces = grid('traditional-lo-shu');
    for (const palace of result.palaces) {
      const card = make('div',null,palace.number===5 ? 'traditional-center' : '');
      card.append(make('h4',palace.name + ' ' + palace.number),make('p',palace.direction));
      for (const [label, value] of [['八神',palace.deity],['九星',palace.star],['八门',palace.door],['天盘',palace.heaven],['地盘',palace.earth]]) {
        if (value && value.length) card.append(make('p',label + ' ' + (Array.isArray(value) ? value.join('、') : value)));
      }
      palaces.append(card);
    }
    return [facts(result.basis), section('九宫（上南下北）',palaces)];
  }

  function renderHuangji(result) {
    return [facts(result.fields), hexagrams(result.hexagrams), details('查看配卦步骤',facts(result.trace))];
  }

  function renderTieban(result) {
    const index = result.quarters.findIndex(item => item.clockMatch);
    const picked = result.quarters[index];
    const message = result.articleCount ? '本次导入 ' + result.articleCount + ' 条，命中条文按原表展示。'
      : '已有本命基数时可计算候选条号，导入同一传本的条文表后可查询。';
    const rows = result.quarters.map(({label,stem,start,end,number,article}) =>
      [label + ' · ' + stem, start + '–' + end, number, article ?? (number != null && result.articleCount ? '本表无对应条文' : '—')]);
    return [facts([['出生时辰',result.branch+'时'],['钟表对应刻位',picked.label+' · '+picked.start+'–'+picked.end]]),
      make('p',message), section('八刻对照',table(['刻位','北京时间','候选条号','导入条文'],rows,index))];
  }

  const controls = new Map();
  const form = byId('form'), runButton = byId('run'), example = byId('example');
  const methods = [...document.querySelectorAll('[data-method]')];
  const output = byId('output'), status = byId('status'), error = byId('input-error');
  let selected, revision = 0;

  function invalidate(message = '填写条件后排盘，也可先使用示例。') {
    revision++;
    error.hidden = true;
    runButton.disabled = false;
    output.replaceChildren();
    status.textContent = message;
  }

  function activate(method) {
    selected = method;
    const item = config[method];
    for (const button of methods) button.setAttribute('aria-pressed', String(button.dataset.method===method));
    byId('title').textContent = item.title;
    byId('description').textContent = item.description;
    if (!controls.has(method)) controls.set(method,item.fields());
    byId('fields').replaceChildren(...controls.get(method));
    const references = make('ul',null,'traditional-notes');
    for (const [label, url] of item.sources) {
      const li = make('li');
      li.append(Object.assign(make('a',label),{href:url,target:'_blank',rel:'noopener noreferrer'}));
      references.append(li);
    }
    byId('source').replaceChildren(make('p',item.basis),references);
    invalidate();
  }

  for (const button of methods) button.addEventListener('click', () => {
    const method = button.dataset.method;
    if (method === selected) return;
    activate(method);
    const url = new URL(location.href);
    url.searchParams.set('method', method);
    history.replaceState(history.state, '', url);
  });
  form.addEventListener('input', () => invalidate('条件已更新，排盘后查看结果。'));
  example.addEventListener('click', () => {
    form.reset();
    for (const [key, value] of Object.entries(config[selected].example)) {
      const control = form.elements.namedItem(key);
      control.value = value;
      if (control.tagName === 'SELECT') control.dispatchEvent(new Event('change'));
    }
    invalidate('示例已填入，可以排盘。');
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const version = ++revision;
    const item = config[selected];
    const args = Object.fromEntries(new FormData(form));
    error.hidden = true;
    runButton.disabled = true;
    output.replaceChildren();
    status.textContent = '正在排盘…';
    try {
      const result = await item.run(args);
      if (version !== revision) return;
      output.replaceChildren(...item.render(result));
      status.textContent = (result.method || item.title) + ' · 已生成';
      if (matchMedia('(max-width: 690px)').matches) byId('result-title').focus();
    } catch (failure) {
      if (version !== revision) return;
      error.textContent = failure instanceof ReferenceError || failure instanceof TypeError ? '排盘未完成，请核对输入或刷新后再试。' : failure.message;
      error.hidden = false;
      status.textContent = '请核对排盘条件。';
    } finally {
      if (version === revision) runButton.disabled = false;
    }
  });
  const initialMethod = new URLSearchParams(location.search).get('method');
  activate(Object.hasOwn(config, initialMethod) ? initialMethod : 'bazi');
  example.disabled = false;
})();
