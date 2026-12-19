import {esc,money,icon,dateLabel} from './ui.js'
import {month} from './model.js'
export const colors=['#09867c','#4979d5','#8a6bc5','#e69b38','#4eacc4','#d56b5c','#8292a6']
export const dot=c=>'<i class="dot" style="background:'+c+'"></i>'
export function donut(parts,label,total){
  const sum=parts.reduce((s,x)=>s+x[1],0)
  let start=0
  const arcs=parts.map(([,v,color])=>{
    const len=sum>0?v/sum*100:0
    const arc='<circle cx="72" cy="72" r="61" pathLength="100" stroke="'+color+'" stroke-dasharray="'+Math.max(0,len-(len===100?0:Math.min(.48,len/4)))+' 100" stroke-dashoffset="'+(-start)+'"/>'
    start+=len
    return v>0?arc:''
  })
  return '<div class="donut"><svg aria-hidden="true" viewBox="0 0 144 144" fill="none" stroke-width="18" style="transform:rotate(-90deg)"><circle cx="72" cy="72" r="61" stroke="#f1f4f6"/>'+arcs.join('')+'</svg><div><strong>'+total+'</strong><span>'+label+'</span></div></div>'
}
const axisValue=n=>n===0?'$0':n>=1e9?'$'+ +(n/1e9).toFixed(2)+'B':n>=1e6?'$'+ +(n/1e6).toFixed(2)+'M':n>=1000?'$'+ +(n/1000).toFixed(1)+'k':money(n)
function scale(n){
  const unit=10**Math.floor(Math.log10(n/4))
  return [1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].map(v=>v*unit).find(v=>v*4>=n)
}
export function events(p,x){
  const dates=[[p.retire,'Retire'],[x.months.find(r=>r.stage==='later'&&r.date>p.retire&&r.age===p.transition/12)?.date,'Budget'],[p.incomes.find(i=>i.type==='pension')?.start,'Pension'],[p.incomes.find(i=>i.type==='ss')?.start,'Soc. Sec.'],[x.months.find(m=>m.rmd>0)?.date,'RMDs']]
  return dates.filter(([d])=>d&&d>=p.start&&d<=x.months.at(-1).date).map(([d,name])=>[+d.slice(0,4),name,dateLabel(d)])
}
// Each series is [label, values, color, dashed]. Points refer to calendar year closes.
export function graph(el,rows,series,marks=[],format=money,axis=axisValue){
  const n=rows.length
  const max=Math.max(1,...series.flatMap(s=>s[1]))
  const step=scale(max), ceiling=step*4
  function draw(){
    const W=Math.max(240,el.clientWidth),H=el.clientHeight||245
    const left=Math.max(36,...[1,2,3,4].map(i=>axis(step*i).length*7+13)),right=W-19
    const top=marks.length?40:15,bottom=H-30
    const X=i=>left+(right-left)*i/Math.max(1,n-1)
    const Y=v=>bottom-(bottom-top)*v/ceiling
    const id='fill'+(++graph.id)
    let html='<svg width="100%" height="'+H+'" role="img" aria-label="'+esc(series.map(s=>s[0]).join(' and '))+' by year"><defs><linearGradient id="'+id+'" x1="0" x2="0" y1="0" y2="1"><stop stop-color="'+series[0][2]+'" stop-opacity=".24"/><stop offset="100%" stop-color="'+series[0][2]+'" stop-opacity=".025"/></linearGradient></defs>'
    for(let j=0;j<=4;j++){
      const y=Y(j*step)
      html+='<path d="M'+left+' '+y+'H'+right+'" stroke="#dfe6ed" '+(j?'stroke-dasharray="3 3"':'')+'/><text x="'+(left-11)+'" y="'+(y+4)+'" text-anchor="end">'+axis(j*step)+'</text>'
    }
    let ticks=Math.min(n-1,Math.floor((right-left)/62))||1
    for(let j=0;j<=ticks;j++){
      if(n===1&&j)break
      const i=Math.round(j*(n-1)/ticks)
      html+='<text text-anchor="middle" x="'+X(i)+'" y="'+(H-5)+'">'+rows[i].year+'</text>'
    }
    series.forEach(([name,values,color,dashed],idx)=>{
      const path=values.map((v,i)=>(i?'L':'M')+X(i)+' '+Y(v)).join(' ')
      if(!idx)html+='<path d="'+path+'V'+bottom+'H'+left+'Z" fill="url(#'+id+')"/>'
      html+='<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="'+(dashed?2:2.6)+'" stroke-linejoin="round" stroke-linecap="round" '+(dashed?'stroke-dasharray="5 5"':'')+'/>'
      if(n===1)html+='<circle cx="'+left+'" cy="'+Y(values[0])+'" r="4" fill="'+color+'"/>'
    })
    let last=left-25
    for(const [year,name,date] of marks.toSorted((a,b)=>a[0]-b[0])){
      const i=rows.findIndex(r=>r.year===year)
      if(i<0)continue
      const x=X(i),w=name.length*6+12,l=Math.min(Math.max(left-6,x-w/2),W-w)
      if(l<last+4) continue
      last=l+w
      html+='<g><title>'+esc(name+' · '+date)+'</title><path d="M'+x+' 27V'+bottom+'" stroke="#899bac" stroke-dasharray="4 4"/><rect x="'+l+'" y="4" width="'+w+'" height="22" rx="4" fill="#eef2f6"/><text x="'+(l+w/2)+'" y="19" text-anchor="middle" style="fill:#42596f;font-size:12px;font-weight:600">'+esc(name)+'</text><circle cx="'+x+'" cy="'+Y(series[0][1][i])+'" r="4.5" fill="'+series[0][2]+'" stroke="white" stroke-width="1.8"/></g>'
    }
    el.innerHTML=html+'<g class="hair"></g></svg><div class="tip" hidden></div>'
    const tip=el.querySelector('.tip'),hair=el.querySelector('.hair')
    let idx=0
    const show=i=>{
      idx=Math.max(0,Math.min(n-1,i))
      const r=rows[idx],x=X(idx)
      hair.innerHTML='<path d="M'+x+' '+top+'V'+bottom+'" stroke="#72879a"/>'+series.map(([,v,c])=>'<circle r="4" cx="'+x+'" cy="'+Y(v[idx])+'" fill="'+c+'" stroke="white" stroke-width="1.5"/>').join('')
      tip.innerHTML='<b>'+r.year+' · Age '+Math.floor(r.age)+'</b>'+series.map(([label,v,c])=>'<div>'+dot(c)+esc(label)+' <strong>'+format(v[idx])+'</strong></div>').join('')+marks.filter(m=>m[0]===r.year).map(m=>'<div>'+esc(m[1]+' · '+m[2])+'</div>').join('')
      tip.hidden=false
      tip.style.left=Math.max(0,Math.min(W-tip.offsetWidth,x>W/2?x-tip.offsetWidth-12:x+12))+'px'
      tip.style.top=top+'px'
    }
    el.onpointermove=e=>show(Math.round((e.clientX-el.getBoundingClientRect().left-left)/(right-left)*(n-1)))
    el.onfocus=()=>show(idx)
    el.onblur=el.onpointerleave=()=>{tip.hidden=true;hair.innerHTML=''}
    el.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(idx+(e.key==='ArrowLeft'?-1:1))}}
  }
  el.tabIndex=0
  el.setAttribute('aria-label','Projection by year. Use left and right keys to inspect values.')
  el._observer?.disconnect()
  el._observer=new ResizeObserver(()=>draw())
  el._observer.observe(el)
  draw()
}
graph.id=0
export const legend=series=>series.map(([label,,c,d])=>'<span><i style="border-top:3px '+(d?'dashed':'solid')+' '+c+'"></i>'+esc(label)+'</span>').join('')
