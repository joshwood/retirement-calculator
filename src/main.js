import {esc,icon,money,dateLabel} from './ui.js'
import {project} from './engine.js'
import {examples,blank} from './examples.js'
import {validate} from './validate.js'
import {renderEditor} from './editor.js'
import {renderGuide,renderTaxes,printGuide} from './guide.js'
import {renderOverview,status} from './overview.js'
import {renderBridge} from './bridge.js'
import {renderSepp} from './sepp.js'
import {renderStress,renderCompare} from './analysis.js'
import {methods,privacy} from './methods.js'
import {download,csv,snapshot,parsePlan} from './files.js'
import {renderBalances} from './balances.js'
import {reviewLegacy} from './review.js'
const el=id=>document.getElementById(id)
const content=el('content'),dialog=el('dialog'),nav=el('nav')
const pages={
  overview:['grid','Overview'],guide:['list','Withdrawal guide'],balances:['chart','Account balances'],bridge:['clock','Early access'],
  sepp:['calculator','72(t) SEPP planner'],taxes:['receipt','Tax analysis'],
  stress:['stress','Stress tests'],compare:['compare','Compare plans'],
  timeline:['calendar','Timeline'],accounts:['wallet','Accounts'],income:['bank','Income'],spending:['pie','Spending'],rules:['sliders','Withdrawal rules'],
  methods:['book','How it works']
}
const planInputs=['timeline','accounts','sepp','income','spending','rules']
const editors=planInputs.filter(k=>k!=='sepp')
const workspace=Object.keys(pages).filter(k=>!planInputs.includes(k)&&k!=='methods')
let plan=examples[0].plan,result=project(plan),page='overview',pin=null,undo=[],redo=[],timer,dirty=false
const btn=(act,symbol,label,cls='btn')=>`<button class="${cls}" data-do="${act}">${icon(symbol,17)}<span>${label}</span></button>`
const menuItem=(act,symbol,label,sub)=>`<button class="menuitem" data-do="${act}">${icon(symbol,22)}<div><b>${label}</b><span>${sub}</span></div></button>`
function toast(msg){clearTimeout(timer);el('toast').textContent=msg;timer=setTimeout(()=>{el('toast').textContent=''},3500)}
function modal(title,body,wide=false){
  if(dialog.open)dialog.close()
  dialog.className=wide?'wide':''
  dialog.innerHTML=`<div class="dialoghead between"><h2 id="dialog-title">${title}</h2><button class="btn ghost icon" data-do="close" aria-label="Close">${icon('close')}</button></div><div class="dialogcontent">${body}</div>`
  dialog.showModal()
  dialog.scrollTop=0
}
dialog.addEventListener('close',()=>{if(!dialog.open)dialog.replaceChildren()})
dialog.addEventListener('click',e=>{
  if(e.target===dialog){
    const b=dialog.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()
  }
})
function confirmAction(title,copy,yes,fn){
  modal(title,`<div class="stack"><div>${copy}</div><div class="row"><button id="confirm" class="btn primary">${yes}</button><button data-do="close" class="btn">Cancel</button></div></div>`)
  el('confirm').onclick=()=>{dialog.close();fn()}
}
function protect(fn){
  if(!content.dataset.dirty)return fn()
  confirmAction('Unapplied edits','Leave this page and discard the edits you have not applied?','Discard edits',()=>{render(page);fn()})
}
function change(next,to=page,swap=false){
  try{validate(next)}catch(e){modal('Check your inputs',`<p>${esc(e.message)}</p>`);return false}
  undo.push(swap?{plan,pin}:{plan})
  if(swap)pin=plan
  if(undo.length>40)undo.shift()
  redo=[];plan=next;result=project(plan);dirty=true
  render(to)
  return true
}
function apply(next){
  const ok=change(next,page==='stress'?'overview':page)
  if(ok)toast('Changes applied. Projection updated.')
  return ok
}
function shell(){
  el('bar').innerHTML=`<div class="barleft">
  <button class="topbtn icon onlymobile" data-do="menu" aria-expanded="false" aria-controls="nav" aria-label="Menu">${icon('menu',22)}</button>
  <button class="brand" data-nav="overview" aria-label="Retirement Planner home"><div class="logo"><i></i><i></i><i></i></div><span>Retirement Planner</span></button>
  <div class="divider"></div>
  <button data-do="plans" class="topbtn planname" title="Plan menu">${icon('file',16)}<span>${esc(plan.name)}</span>${examples.some(e=>e.plan===plan)?'<small>Example</small>':''}${icon('down',16)}</button></div>
  <div class="barright">
  <button class="topbtn privacy" data-do="privacy" title="Session privacy">${icon('shield',17)}<span>Session only</span></button>
  <div class="divider"></div>
  ${['undo','redo'].map((s,i)=>`<button class="topbtn icon undoable" data-do="${s}" title="${i?'Redo':'Undo'}" aria-label="${i?'Redo':'Undo'}" ${(i?redo:undo).length?'':'disabled'}>${icon(s,18)}</button>`).join('')}
  <div class="divider"></div>
  <button class="topbtn outline" data-do="import" aria-label="Open plan file" title="Open plan file">${icon('folder',18)}<span>Open</span></button>
  <button class="topbtn filled" data-do="export" aria-label="Export plan" title="Export plan">${icon('download',17)}<span>Export</span>${icon('down',14)}</button></div>`
  const links=ids=>ids.map(id=>`<button class="navbtn" data-nav="${id}" ${page===id?'aria-current="page"':''}>${icon(pages[id][0],18)}${pages[id][1]}${['accounts','income'].includes(id)?'<span>'+(id==='accounts'?plan.accounts.length:plan.incomes.length)+'</span>':''}</button>`).join('')
  nav.classList.remove('open')
  nav.innerHTML=`<div class="navtitle">Workspace</div>${links(workspace)}
  <div class="navtitle">Plan inputs</div>${links(planInputs)}
  <div class="navbottom"><div><button class="navbtn" data-do="examples">${icon('layers')}Example plans<span>${examples.length}</span></button>${links(['methods'])}</div></div>`
  const heading=el('heading')
  const report=['guide','overview','taxes','balances'].includes(page)
  heading.innerHTML=`<div class="row"><h1>${page==='overview'?'Plan overview':pages[page][1]}</h1>${report?status(plan,result):''}</div>
    <div class="row">${page==='overview'?btn('new','plus','New plan')+btn('examples','layers','Example plans'):page==='guide'||page==='balances'?btn('monthly','download','Monthly CSV'):page==='taxes'?btn('annual','download','Annual CSV'):''}
    ${page==='accounts'?'<button class="btn" data-nav="balances">Account balances</button><button class="btn" data-nav="sepp">'+icon('calculator',16)+' SEPP planner</button>':''}
    ${page==='sepp'?'<button class="btn" id="sepp-reset">'+icon('undo',16)+' Reset inputs</button>':''}
    ${report?btn('print','print','Print plan','btn primary'):editors.includes(page)?'<button class="btn" data-nav="overview">'+icon('chart',16)+' View projection</button>':''}</div>`
}
function render(next,year){
  page=next
  content.querySelectorAll('.plot').forEach(p=>p._observer?.disconnect())
  content.replaceChildren()
  delete content.dataset.dirty
  shell()
  if(editors.includes(page))renderEditor(content,page,plan,apply)
  else if(page==='overview')renderOverview(content,plan,result)
  else if(page==='balances')renderBalances(content,plan,result)
  else if(page==='bridge')renderBridge(content,plan,result,apply)
  else if(page==='sepp')renderSepp(content,plan,result,next=>{
    if(change(next,'accounts'))toast('SEPP applied to the projection. Use Undo to restore your plan.')
  },printEstimate,year)
  else if(page==='guide')renderGuide(content,plan,result,year)
  else if(page==='taxes')renderTaxes(content,plan,result)
  else if(page==='compare')renderCompare(content,plan,result,pin)
  else if(page==='stress')renderStress(content,plan,result,apply)
  else content.innerHTML=methods
  const foot=el('foot')
  foot.innerHTML=`<span>${icon('lock',14)} In memory only · Reloading clears this session</span><button class="textbtn" data-do="privacy">Privacy &amp; session</button>`

  window.scrollTo(0,0)
}
function chooseExample(){
  modal('Example plans · '+examples.length,`<div class="stack"><div class="searchbar"><input id="find" placeholder="Search examples and features" aria-label="Search examples" type="search" autocomplete="off"><select id="group" aria-label="Category"><option value="">All categories</option>${[...new Set(examples.map(e=>e.category))].map(s=>'<option>'+esc(s)+'</option>').join('')}</select></div><p class="small muted">All examples are fictional. Selecting one opens it in this tab. Use Undo to return to your previous plan.</p><div class="example-grid"></div></div>`,true)
  function list(){
    const query=el('find').value.toLowerCase().trim(),group=el('group').value
    dialog.querySelector('.example-grid').innerHTML=examples.map(({category,title,description},i)=>
      (!group||group===category)&&[category,title,description].join(' ').toLowerCase().includes(query)?
      `<button class="example" data-example="${i}"><span class="category">${esc(category)}</span><b>${esc(title)}</b><span>${esc(description)}</span></button>`:'').join('')||'<p>No examples match the filters.</p>'
  }
  el('find').oninput=el('group').onchange=list;list();el('find').focus()
}
function openFile(){
  modal('Open a plan file',`<div class="stack"><p>Choose a planner JSON export from this or an earlier version. The file stays in this tab. CSV reports do not contain all plan settings.</p><input type="file" id="file" accept=".json,application/json" aria-label="Choose plan file"><div id="read" role="status"></div></div>`)
  el('file').onchange=async e=>{
    const f=e.target.files[0],target=el('read')
    target.replaceChildren()
    if(!f)return
    try{
      if(f.size>256*1024)throw new Error('The plan file exceeds 256 KB.')
      const text=await f.text()
      if(!target.isConnected||e.target.files[0]!==f)return
      const preview=({plan:p,notes})=>{
        target.innerHTML=`<div class="stack"><b>${esc(p.name)}</b><div>${p.accounts.length} accounts · Retirement ${dateLabel(p.retire)} · ${money(p.accounts.reduce((n,a)=>n+a.balance,0))} starting balance</div>${notes.map(t=>'<p class="warn">'+esc(t)+'</p>').join('')}<button class="btn primary">Open this plan</button></div>`
        target.querySelector('button').onclick=()=>{dialog.close();change(p,'overview')}
      }
      try{preview(parsePlan(text))}
      catch(err){
        target.textContent=err.message
        if(text.includes('"version"')){
          let input
          try{input=JSON.parse(text)}catch{return}
          if(input?.format==='retirement-calculator'&&input.version===1){
            const review=document.createElement('div')
            try{if(reviewLegacy(review,text,preview))target.replaceChildren(review)}catch{}
          }
        }
      }
    }catch(err){target.textContent=err.message}
  }
}
function reset(){
  plan=examples[0].plan;result=project(plan);pin=null;undo=[];redo=[];dirty=false
  el('printout').replaceChildren()
  render('overview');toast('Session cleared')
}
function act(a){
  if(dialog.open)dialog.close()
  switch(a){
    case 'menu':el('bar').querySelector('[data-do=menu]').setAttribute('aria-expanded',nav.classList.toggle('open'));break
    case 'plans':modal('Plan menu',
      menuItem('new','plus','New plan','Start with an empty plan')+
      menuItem('examples','layers','Example plans',examples.length+' fictional plans to explore')+
      menuItem('import','folder','Open a plan file','Read an exported JSON file locally')+
      menuItem('export','download','Export or print','Get a copy of this plan or its schedules')+
      (undo.length?menuItem('undo','undo','Undo','Return to the previous plan'):'')+(redo.length?menuItem('redo','redo','Redo','Reapply the last change'):'')+
      menuItem('privacy','shield','Privacy and session','Review privacy controls or clear this session'));break
    case 'privacy':modal('Session only',`<div class="stack small">${privacy}<button class="btn" data-do="clear">Clear session</button></div>`);break
    case 'clear':confirmAction('Clear session?','Your plan, edits, comparison and undo history will be cleared. The fictional starting plan will reopen.','Clear session',reset);break
    case 'new':change(structuredClone(blank),'timeline');break
    case 'examples':chooseExample();break
    case 'import':openFile();break
    case 'export':modal('Export plan','<p class="muted small">These actions create unencrypted copies on your device. Keep them private. Only the plan file can be reopened here.</p>'+
      menuItem('json','file','Plan file · JSON','Save current inputs for a future session')+
      menuItem('print','print','Print plan or save PDF','Full plan, withdrawals and tax guide')+
      menuItem('annual','calendar','Annual results · CSV','Cash flow, accounts and taxes for every year')+
      menuItem('monthly','list','Monthly guide · CSV','Every month and every account')+
      (typeof offlineDocument==='string'?menuItem('offline','shield','Offline app · HTML','Includes fictional examples only. Open in a browser without a connection.'):'') );break
    case 'offline':if(typeof offlineDocument==='string')download(offlineDocument,'Retirement-Planner.html','text/html;charset=utf-8');break
    case 'print':window.print();break
    case 'monthly':case 'annual':download(csv(plan,result,a==='annual'),'retirement-'+a+'.csv','text/csv;charset=utf-8');break
    case 'json':download(snapshot(plan),'retirement-plan.json','application/json');break
    case 'undo':case 'redo':{
      const history=a==='undo'?undo:redo
      if(history.length){
        const entry=history.pop()
        ;(a==='undo'?redo:undo).push(entry.pin?{plan,pin}:{plan})
        if(entry.pin)pin=entry.pin
        plan=entry.plan;result=project(plan);render(page);toast(a==='undo'?'Change undone':'Change restored')
      }
      break
    }
    case 'pin':pin=plan;render('compare');toast('Plan pinned in memory');break
    case 'unpin':pin=null;render('compare');break
    case 'swap':if(pin)change(pin,'compare',true);break
  }
}
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-nav],[data-do],[data-guide],[data-example]')
  if(nav.classList.contains('open')&&!nav.contains(e.target)&&!e.target.closest('[data-do=menu]')){nav.classList.remove('open');el('bar').querySelector('[data-do=menu]').setAttribute('aria-expanded','false')}
  if(!target)return
  const d=target.dataset
  if(d.do==='menu'||d.do==='close'||d.do==='privacy'||d.do==='plans'||d.do==='clear')return act(d.do)
  if(content.dataset.dirty&&['export','json','print','annual','monthly'].includes(d.do)){
    modal('Apply your edits first','<p>Apply changes to include pending edits in the export, or discard them to keep the previous values.</p>')
    return
  }
  protect(()=>{
    if(d.nav)return render(d.nav,d.seppIndex===undefined?undefined:Number(d.seppIndex))
    if(d.guide)return render('guide',d.guide.includes('-')?d.guide:+d.guide)
    if(d.example!==undefined){dialog.close();change(examples[+d.example].plan,'overview');return}
    if(d.do)act(d.do)
  })
})
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&nav.classList.contains('open'))act('menu')})
let estimateReport=''
function printEstimate(markup){
  estimateReport='<div class="guide-print sp-report">'+markup+'</div>'
  window.print()
}
window.addEventListener('beforeprint',()=>{
  el('printout').innerHTML=estimateReport||((content.dataset.dirty?'<p><strong>Pending edits excluded. This guide uses the last applied settings.</strong></p>':'')+printGuide(plan,result))
  estimateReport=''
})
window.addEventListener('afterprint',()=>{estimateReport='';el('printout').replaceChildren()})
window.addEventListener('beforeunload',e=>{if(dirty||content.dataset.dirty){e.preventDefault();e.returnValue=true}})
window.addEventListener('pagehide',e=>{if(e.persisted){dialog.close();reset()}})
window.addEventListener('pageshow',e=>{if(e.persisted){dialog.close();reset()}})
render('overview')
