'use strict';
// Adapted from the shared SMA2 report renderer in algoquant-examples.
window.PerformanceReport = (() => {
 const $=id=>document.getElementById(id),decimal=n=>n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const pct=n=>(n*100).toFixed(2)+'%',usd=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
 const colors=['#188663','#cf9647','#426db4','#9a5ca8','#d16b57','#608864','#796f4f','#4e97a2','#8b5964','#646aaf','#9a7b35'];
 const key=m=>[m.group,m.label,m.sourceClass,m.unit].join('|');
 function element(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
 function value(n,unit){return !Number.isFinite(n)?'N/A':unit==='fraction'?pct(n):unit==='USD'?usd(n):decimal(n);}
 function readable(m){return m.status!=='ok'||!Number.isFinite(m.value)?m.display||'N/A':value(m.value,m.unit);}
 function saveFile(name,content,type){const u=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 function renderLibrary(accounts, source, allOpen, root = document, query = '') {
  const byId = id => root.querySelector('#' + id);
  byId('measure-benchmark').textContent = source;
  const groups=new Map(),maps=accounts.map(a=>new Map((a.measures||[]).map(m=>[key(m),m])));
  const metrics=accounts[0]?.measures||[];
  for(const m of metrics){if(query&&!((m.group+' '+m.label+' '+m.sourceClass+' '+m.unit).toLowerCase().includes(query)))continue;if(!groups.has(m.group))groups.set(m.group,[]);groups.get(m.group).push(m);}
  byId('measure-count').textContent=metrics.length+' scalar results per account. Long period tables are omitted; unsupported statistics retain their status.';
  const content=[];
  for(const [group,rows]of groups){
   const details=element('details',null,'measure-group');details.append(element('summary',group+' ('+rows.length+')'));details.open=!!query||allOpen===true;
   const wrap=element('div',null,'table-wrap'),table=element('table',null,'measure-table comparison-table'),thead=element('thead'),tr=element('tr');
   for(const label of ['Measure',...accounts.map(a=>a.name),...accounts.slice(1).map(a=>accounts[0].name+' − '+a.name),'Unit / parameters'])tr.append(element('th',label));
   thead.append(tr);table.append(thead);const body=element('tbody');
   for(const m of rows){
    const row=element('tr');row.append(element('td',m.label));
    const peers=maps.map(map=>map.get(key(m)));
    for(const peer of peers)row.append(element('td',peer?readable(peer):'Not saved'));
    for(const peer of peers.slice(1)){
     const difference=m.status==='ok'&&peer?.status==='ok'&&Number.isFinite(m.value)&&Number.isFinite(peer.value)?(m.unit==='fraction'?decimal((m.value-peer.value)*100)+' pp':value(m.value-peer.value,m.unit)):'—';
     row.append(element('td',difference));
    }
    const note=element('td');note.append(element('code',m.sourceClass+' · '+m.unit),element('p',m.detail||'','hint'));
    peers.forEach((p,i)=>{if(p&&p.status!=='ok')note.append(element('p',accounts[i].name+': '+p.status.replaceAll('_',' ')+'. '+(i?p.detail||'':''),'hint'));});
    row.append(note);body.append(row);
   }
   table.append(body);wrap.append(table);details.append(wrap);content.push(details);
  }
  byId('library-measures').replaceChildren(...content);
 }
 function renderComparison(accounts, note, periodsPerYear, root = document) {
  const byId = id => root.querySelector('#' + id);
  byId('comparison-panel').hidden=false;byId('comparison-note').textContent=note;
  const unit=accounts[0].valueUnit||'USD';
  const cards=[['Total return','totalReturn','fraction'],['Annualized growth (CAGR)','cagr','fraction'],['Maximum drawdown','maxDrawdown','fraction'],['Annualized volatility','annualizedVolatility','fraction'],['Sharpe ratio','sharpe','ratio'],['Final portfolio value','finalNav',unit],['Net profit / loss','pnl',unit]];
  byId('metrics').replaceChildren(...cards.map(([label,field,u])=>{
   const card=element('div',null,'metric paired-metric');card.append(element('p',label));
   accounts.forEach((a,i)=>{const row=element('div',null,'paired-line'),name=element('span',a.name);name.classList.add('series-'+i);row.append(name,element('strong',value(a.stats[field],u)));card.append(row);});return card;
  }));
  const metric=(a,c)=>a.measures.find(m=>m.sourceClass===c&&m.status==='ok')?.value;
  const stat=(label,field)=>[label,...accounts.map(a=>a.stats[field])],measure=(label,c)=>[label,...accounts.map(a=>metric(a,c))];
  const charts=[
   ['Growth and return','fraction',[stat('Total return','totalReturn'),stat('CAGR','cagr')]],
   ['Risk','fraction',[stat('Maximum drawdown','maxDrawdown'),stat('Annualized volatility','annualizedVolatility')]],
   ['Risk-adjusted ratios','ratio',[stat('Sharpe · daily × √' + periodsPerYear,'sharpe'),measure('Sortino · monthly, annualized','SortinoRatioMonthlyAnnualized'),measure('Calmar · library annual return','CalmarRatio')]],
   ['Portfolio and profit',unit,[stat('Final value','finalNav'),stat('Profit / loss','pnl')]]
  ];
  byId('comparison-charts').replaceChildren(...charts.map(([title,u,rows])=>comparisonChart(title,u,rows,accounts.map(a=>a.name))));
 }
 function comparisonChart(title,unit,rows,names){
  const panel=element('section',null,'comparison-chart'),heading=element('h3',title),legend=element('div',null,'comparison-legend'),hidden=new Set();
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),output=element('output','Hover or focus a bar for its value.','comparison-hover'),height=42+names.length*29;
  svg.setAttribute('viewBox','0 0 520 '+(rows.length*height+25));svg.setAttribute('role','img');svg.setAttribute('aria-label',title+' comparison: '+names.join(', '));
  names.forEach((name,k)=>{const button=element('button',name);button.classList.add('series-'+k);button.type='button';button.setAttribute('aria-pressed','true');button.onclick=()=>{hidden.has(k)?hidden.delete(k):hidden.add(k);button.setAttribute('aria-pressed',String(!hidden.has(k)));draw();};legend.append(button);});
  panel.append(heading,legend,svg,output);
  function draw(){
   svg.replaceChildren();const finite=rows.flatMap(row=>row.slice(1).filter((v,k)=>!hidden.has(k)&&Number.isFinite(v)));
   let low=Math.min(0,...finite),high=Math.max(0,...finite);if(high===low)high=low+1;const x=v=>28+(v-low)/(high-low)*310;
   const add=(tag,attrs,text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);if(text!=null)n.textContent=text;svg.append(n);return n;};
   rows.forEach(([label,...values],i)=>{
    const top=i*height;add('text',{x:28,y:top+18,class:'bar-label'},label+' · '+(unit==='fraction'?'%':unit));add('line',{x1:x(0),x2:x(0),y1:top+28,y2:top+height-10,stroke:'#b6c8c0'});
    values.forEach((v,k)=>{if(hidden.has(k))return;const y=top+32+k*29;if(!Number.isFinite(v)){add('text',{x:28,y:y+16,fill:colors[k%colors.length]},names[k]+': N/A');return;}
     const tip=names[k]+' · '+label+': '+value(v,unit),bar=add('rect',{x:Math.min(x(0),x(v)),y,width:Math.max(1,Math.abs(x(v)-x(0))),height:20,rx:3,fill:colors[k%colors.length],tabindex:0,role:'img','aria-label':tip});
     bar.onpointerenter=()=>output.textContent=tip;bar.onfocus=()=>output.textContent=tip;add('text',{x:500,y:y+15,'text-anchor':'end',class:'bar-number'},value(v,unit));
    });
   });
  }draw();return panel;
 }
 let current, analysis, drawdown = false, allOpen = false;
 let request, windowStart = 0, windowSize = 0;
 const reportTimestamp = new Intl.DateTimeFormat(undefined, {
  year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit',
  second:'2-digit', fractionalSecondDigits:3, timeZoneName:'short'
 });
 const svgNode = (tag, attrs, label) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (label !== undefined) node.textContent = label;
  return node;
 };

 function renderTimeline() {
  const points = current.points.slice(windowStart, windowStart + windowSize);
  drawTimeline($('chart'), points, current.names, drawdown ? 'drawdown' : 'nav');
  $('chart-values').textContent = points[0].date + ' to ' + points.at(-1).date;
 }

 function drawTimeline(chart, points, names, field) {
  const values = points.flatMap(point => point[field]);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high - low) * .08, .001);
  const min = low - pad, max = high + pad;
  const y = value => 220 - 200 * (value - min) / (max - min);
  const x = index => 67 + 592 * index / (points.length - 1);
  chart.replaceChildren();
  for (let i = 0; i <= 4; i++) {
   const tick = min + (max - min) * i / 4, height = y(tick);
   chart.append(svgNode('line', {x1:67,x2:659,y1:height,y2:height,class:'grid-lines'}),
    svgNode('text', {x:56,y:height+4,'text-anchor':'end',class:'axis'}, field === 'drawdown' ? pct(tick) : decimal(tick)));
  }
  names.forEach((_, i) => {
   const path = points.map((point, k) => x(k) + ',' + y(point[field][i])).join(' ');
   chart.append(svgNode('polyline', {points:path,fill:'none',stroke:colors[i % colors.length],
    'stroke-width':2.4,'stroke-dasharray':i ? '5 4' : 'none'}));
  });
  chart.append(svgNode('text', {x:67,y:246,class:'axis'}, points[0].date),
   svgNode('text', {x:659,y:246,'text-anchor':'end',class:'axis'}, points.at(-1).date));
 }

 function changeWindow(action) {
  const total = current.points.length;
  const previousSize = windowSize;
  if (action === 'in') windowSize = Math.max(Math.min(10, total), Math.round(windowSize / 1.5));
  if (action === 'out') windowSize = Math.min(total, Math.round(windowSize * 1.5));
  if (action === 'left') windowStart -= Math.max(1, Math.floor(windowSize / 3));
  if (action === 'right') windowStart += Math.max(1, Math.floor(windowSize / 3));
  if (action === 'reset') windowSize = total;
  windowStart = Math.max(0, Math.min(total - windowSize,
   windowStart + Math.round((previousSize - windowSize) / 2)));
  renderTimeline();
 }

 function benchmarkNote(result) {
  return 'Benchmark-relative measures use ' + result.benchmarkName + '. Execution and position measures require records beyond portfolio values.';
 }

 function refreshMeasures() {
  if (!analysis) return;
  const query = $('measure-filter').value.trim().toLowerCase();
  $('clear-search').disabled = !query;
  renderLibrary(analysis.accounts, benchmarkNote(analysis), allOpen, document, query);
 }

 function showFallback(stats, names) {
  $('fallback-strategy').textContent = names[0];
  $('fallback-benchmark').textContent = names[1];
  const fields = [['Total return','totalReturn','fraction'],['Annualized return','annualReturn','fraction'],
   ['Annualized volatility','volatility','fraction'],['Sharpe ratio','sharpe','ratio'],['Max drawdown','maxDrawdown','fraction']];
  $('stats').replaceChildren(...fields.map(([label,key,unit]) => {
   const row = element('tr'), heading = element('th',label);
   heading.scope = 'row';
   row.append(heading,...stats.map(account => element('td',value(account[key],unit))));
   return row;
  }));
 }

 async function show(report) {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  current = report;
  analysis = null;
  allOpen = false;
  drawdown = false;
  windowStart = 0;
  windowSize = report.points.length;
  $('toggle').setAttribute('aria-pressed','false');
  $('toggle').textContent = 'Show drawdown';
  $('chart-title').textContent = 'Test equity';
  $('report-title').textContent = report.title;
  $('details').textContent = report.description;
  $('report-created').dateTime = report.created;
  $('report-created').textContent = reportTimestamp.format(new Date(report.created));
  $('run-id').textContent = report.id;
  $('new-backtest').href = report.route;
  $('download-workbook').href = report.analysisUrl + '.xlsx';
  $('pdf-report-url').textContent = 'Saved report: ' + report.url;
  $('measure-filter').value = '';
  $('clear-search').disabled = true;
  $('download-measures').disabled = true;
  $('download-html').disabled = true;
  $('measure-count').textContent = '';
  $('measure-benchmark').textContent = '';
  $('library-measures').replaceChildren();
  $('metrics').replaceChildren();
  $('comparison-panel').hidden = true;
  $('fallback-measures').hidden = true;
  $('equity-legend').replaceChildren(...report.names.map((name, i) => element('span',name,'series-'+i)));
  renderTimeline();
  $('analysis-status').textContent = 'Loading performance analysis…';
  try {
   const response = await fetch(report.analysisUrl, {signal: controller.signal});
   if (!response.ok) throw new Error('Unable to load performance analysis.');
   const result = await response.json();
   if (controller.signal.aborted) return;
   analysis = result;
   renderComparison(analysis.accounts,
    'Maximum drawdown is shown as a signed loss. Volatility is shown as a positive value. CAGR uses elapsed calendar time. Hover or focus a bar for its value.', analysis.periodsPerYear);
   refreshMeasures();
   $('download-measures').disabled = false;
   $('analysis-status').textContent = '';
  } catch {
   if (controller.signal.aborted) return;
   analysis = null;
   $('analysis-status').textContent = 'Detailed analysis is unavailable. The saved statistics are shown below.';
   showFallback(report.stats, report.names);
   $('fallback-measures').hidden = false;
  } finally {
   if (!controller.signal.aborted) $('download-html').disabled = false;
  }
 }

 async function downloadHtml() {
  const report = current;
  const result = $('result').cloneNode(true);
  if (analysis) {
   renderLibrary(analysis.accounts, benchmarkNote(analysis), true, result);
   renderComparison(analysis.accounts,
    'Maximum drawdown is shown as a signed loss. Volatility is shown as a positive value. CAGR uses elapsed calendar time.',
    analysis.periodsPerYear, result);
   result.querySelector('#analysis-status').remove();
  } else {
   result.querySelector('#analysis-status').textContent =
    'Detailed analysis was unavailable when this report was exported. This file contains the saved statistics and portfolio history.';
  }
  const chart = result.querySelector('#chart');
  result.querySelector('#chart-title').textContent = 'Test equity';
  drawTimeline(chart, report.points, report.names, 'nav');
  const drawdownChart = chart.cloneNode(false);
  drawdownChart.id = 'export-drawdown';
  drawdownChart.removeAttribute('aria-labelledby');
  drawdownChart.setAttribute('aria-label', 'Test drawdown');
  drawTimeline(drawdownChart, report.points, report.names, 'drawdown');
  const drawdownHeading = element('h3', 'Test drawdown');
  chart.after(drawdownHeading, drawdownChart);

  // A static snapshot includes all data and styles without depending on the live app.
  result.querySelectorAll('.measure-tools, .comparison-hover, #history-help, #chart-values, button')
   .forEach(node => node.remove());
  result.querySelectorAll('.comparison-legend').forEach(legend => {
   const labels = report.names.map((name, i) => element('span', name, 'series-' + i));
   legend.replaceChildren(...labels);
   legend.classList.add('chart-series-key');
  });
  result.querySelectorAll('details').forEach(group => {group.open = true;});
  result.querySelectorAll('[tabindex], [aria-describedby]').forEach(node => {
   node.removeAttribute('tabindex');
   node.removeAttribute('aria-describedby');
  });
  const source = result.querySelector('#pdf-report-url');
  source.classList.remove('pdf-only');
  source.classList.add('hint');
  source.textContent = '';
  const link = element('a', 'Open the original online report');
  link.href = report.url;
  source.append(link);

  const response = await fetch('/style.css');
  if (!response.ok) throw new Error('Report styles could not be loaded.');
  const doc = document.implementation.createHTMLDocument(report.title);
  doc.documentElement.lang = document.documentElement.lang || 'en';
  const viewport = doc.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width,initial-scale=1';
  const styles = doc.createElement('style');
  styles.textContent = await response.text() + '\n#export-drawdown{display:block;width:100%;margin-top:8px}.chart-series-key{margin:0;color:var(--muted);font-size:.82rem}';
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset);
  doc.head.append(viewport, styles);
  const main = doc.createElement('main');
  main.append(result);
  doc.body.append(main);
  saveFile('portoptim-' + report.id + '.html', '<!doctype html>\n' + doc.documentElement.outerHTML, 'text/html;charset=utf-8');
 }

 function install({status, exportCsv}) {
  const optimizerSection = $('optimizer-report-section');
  if (optimizerSection) $('comparison-panel').before(optimizerSection);
  $('toggle').addEventListener('click', () => {
   drawdown = !drawdown;
   $('toggle').setAttribute('aria-pressed', String(drawdown));
   $('toggle').textContent = drawdown ? 'Show equity' : 'Show drawdown';
   $('chart-title').textContent = drawdown ? 'Test drawdown' : 'Test equity';
   renderTimeline();
  });
  const chart = $('chart');
  const chartKeys = {'+':'in','=':'in','-':'out',ArrowLeft:'left',ArrowRight:'right',Home:'reset'};
  chart.addEventListener('keydown', event => {
   const action = chartKeys[event.key];
   if (!action) return;
   event.preventDefault();
   changeWindow(action);
  });
  chart.addEventListener('pointermove', event => {
   const transform = chart.getScreenCTM();
   if (!transform) return;
   const x = new DOMPoint(event.clientX,event.clientY).matrixTransform(transform.inverse()).x;
   const offset = Math.max(0, Math.min(windowSize - 1, Math.round((x - 67) / 592 * (windowSize - 1))));
   const point = current.points[windowStart + offset];
   const values = drawdown ? point.drawdown.map(pct) : point.nav.map(decimal);
   $('chart-values').textContent = [point.date,...current.names.map((name,i) => name + ': ' + values[i])].join(' · ');
  });
  chart.addEventListener('dblclick', () => changeWindow('reset'));
  document.querySelectorAll('[data-history-action]').forEach(button =>
   button.addEventListener('click', () => changeWindow(button.dataset.historyAction)));
  $('measure-filter').addEventListener('input', refreshMeasures);
  $('clear-search').addEventListener('click', () => {
   $('measure-filter').value = '';
   refreshMeasures();
   $('measure-filter').focus();
  });
  for (const [id, open] of [['expand-all',true],['collapse-all',false]]) {
   $(id).addEventListener('click', () => {
    allOpen = open;
    $('library-measures').querySelectorAll('details').forEach(group => {group.open = open;});
   });
  }
  for (const [button, field, label] of [['copy','id','Run ID'],['copy-report-link','url','Report URL']]) {
   $(button).addEventListener('click', async () => {
    try {
     await navigator.clipboard.writeText(current[field]);
     status(label + ' copied.');
    } catch {
     if (field === 'id') {
      $('code').select();
      status('Copy the run ID from the field.');
     } else {
      status('Copy the report URL from your browser’s address bar.');
     }
    }
   });
  }
  $('download').addEventListener('click', exportCsv);
  $('download-measures').addEventListener('click', () => {
   const escape = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
   const rows = [['Account','Group','Measure','Value','Unit','Status','Parameters']];
   for (const account of analysis.accounts) {
    for (const m of account.measures)
     rows.push([account.name,m.group,m.label,m.value ?? m.display,m.unit,m.status,m.detail]);
   }
   saveFile('portoptim-' + current.id + '-measures.csv', rows.map(row => row.map(escape).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  });
  $('download-report').addEventListener('click', () => {
   const snapshot = {...current.snapshot, performanceAnalysis:analysis};
   saveFile('portoptim-' + current.id + '.json', JSON.stringify(snapshot, null, 2), 'application/json');
  });
  $('download-html').addEventListener('click', async () => {
   try {
    await downloadHtml();
   } catch {
    status('Could not download the HTML report. Try again.', true);
   }
  });
  $('export-pdf').addEventListener('click', () => window.print());
  let printState;
  window.addEventListener('beforeprint', () => {
   if (!current || printState) return;
   const groups = [...document.querySelectorAll('#result details')];
   printState = {title:document.title, groups:groups.map(group => [group,group.open])};
   document.title = current.title;
   groups.forEach(group => {group.open = true;});
  });
  window.addEventListener('afterprint', () => {
   if (!printState) return;
   document.title = printState.title;
   printState.groups.forEach(([group, open]) => {group.open = open;});
   printState = null;
  });
 }
 return {show,install};
})();
