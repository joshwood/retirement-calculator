import {tax, rmdAge, divisor} from './tax.js'
import {month, iso} from './model.js'
import {seriesDates, seriesYear} from './sepp/schedule.js'
const sum=(arr,fn)=>arr.reduce((n,item,i)=>n+fn(item,i),0)
const deferred=t=>['work','ira','sepp'].includes(t)
const total=a=>a.principal+a.held
const clamp=(n,l,h)=>Math.max(l,Math.min(n,h))
const yearOf=m=>Math.floor(m/12)
// A value equal to a guardrail must hold, even after decimal inflation math.
const rateEpsilon=1e-10
const flowKeys='salary contributions growth pension ss other interest dividends ordinaryYield qualifiedYield returnedBasis excessROC paidInterest paidDividends withdrawals rmd sepp bufferDraw saved base health extras spending taxes gap seppGap rmdGap'.split(' ')
const accountKeys='draw rmd sepp seppDue seppGap interest dividends ordinaryYield qualifiedYield returnedBasis excessROC contribution growth'.split(' ')
const zeros=keys=>Object.fromEntries(keys.map(k=>[k,0]))
const blankFlow=zeros(flowKeys), blankAccount=zeros(accountKeys)
const stream=s=>({...s,from:month(s.start),to:s.end?month(s.end):Infinity})
const payment=(s,m)=>m<s.from||m>s.to?0:s.amount*(1+s.cola/100)**Math.floor((m-s.from)/12)
const orders={standard:['cash','brokerage','ira','roth'],deferred:['ira','cash','brokerage','roth'],roth:['roth','cash','brokerage','ira'],magi:['cash','brokerage','roth','ira']}
function accessible(a,m,birth,retire){
  const normal=m>=birth+714
  switch(a.type){
    case 'cash':return Math.max(0,total(a)-a.floor)
    case 'brokerage':return total(a)
    case 'work':return m>=retire&&(normal||(a.rule55&&yearOf(retire)>=yearOf(birth)+55))?total(a):0
    case 'sepp':return m>=a.dates.unlock?total(a):0
    case 'roth':return normal&&yearOf(m)>=a.firstYear+5?total(a):Math.min(total(a),a.basis)
    default:return normal?total(a):0
  }
}
function annualize(rows,ytd){
  const last=rows.at(-1)
  const r={...last,opening:rows[0].opening,count:rows.length,retired:sum(rows,m=>m.retired),
    guard:rows.find(m=>m.guard)?.guard||null,magiExceeded:rows.some(m=>m.magiExceeded),
    expenses:last.expenses.map((_,i)=>sum(rows,m=>m.expenses[i])),
    incomes:last.incomes.map((_,i)=>sum(rows,m=>m.incomes[i])),
    accounts:last.accounts.map((a,i)=>{
      const detail={...a,opening:rows[0].accounts[i].opening,openingAccess:rows[0].accounts[i].openingAccess}
      for(const k of accountKeys)detail[k]=sum(rows,m=>m.accounts[i][k])
      // Keep the quote in a partial release year even if December is unlocked.
      if('seppMethod' in a){
        const active=rows.find(m=>m.accounts[i].seppMethod)?.accounts[i]
        if(active)for(const k of ['seppMethod','seppAnnual','seppFactor','seppValuation'])detail[k]=active[k]
        detail.seppDepleted=rows.some(m=>m.accounts[i].seppDepleted)
      }
      return detail
    }),tax:ytd.tax,wageTax:ytd.wageTax,ordinary:ytd.ordinary,gains:ytd.gains}
  for(const k of flowKeys)r[k]=sum(rows,m=>m[k])
  r.interestTax=r.interest>0?r.tax.total-tax({...ytd,ordinary:Math.max(0,ytd.ordinary-r.interest),investmentOrdinary:r.ordinaryYield}).total:0
  return r
}
// Feasibility uses exactly the same cash-flow path as the ledger. A spending
// search can stop at the first missed payment without keeping monthly history.
export function project(p,{shock=0,returnShift=0,inflationShift=0,spendingShift=0,sequence=[],feasibility=false,goal=0}={}){
  const start=month(p.start), birth=month(p.birth), retire=month(p.retire), end=birth+p.endAge*12
  const rmdStart=rmdAge(yearOf(birth))
  const laterStart=p.split?Math.max(retire,birth+p.transition):Infinity
  let assets=p.accounts.map(a=>({...a,principal:a.balance,held:0,dates:a.type==='sepp'?seriesDates(p,a):null}))
  const incomes=p.incomes.map(stream), expenses=p.expenses.map(stream)
  const orderFor=strategy=>{
    const rank=a=>orders[strategy]?.indexOf(deferred(a.type)?'ira':a.type)??0
    return assets.map((_,i)=>i).sort((i,j)=>rank(assets[i])-rank(assets[j]))
  }
  const order=orderFor(p.strategy)
  const uncapped=orderFor(p.strategy==='magi'?'standard':p.strategy).map(i=>[i,false])
  const limited=[...order.filter(i=>deferred(assets[i].type)).map(i=>[i,true]),
    ...order.filter(i=>!deferred(assets[i].type)).map(i=>[i,true]),
    ...order.filter(i=>assets[i].type==='brokerage'||deferred(assets[i].type)).map(i=>[i,false])]
  const lowIncome=orderFor('roth').map(i=>[i,false])
  const years=[],months=[],inflation=p.inflation+inflationShift
  let buffer=0,factor=1,base=0,atRetirement=0,ytd,group,prevTax,scheduled
  const value=()=>sum(assets,total)+buffer
  // A retry is confined to one tax year. Keep the two cash-flow paths
  // independent, including the spending review clock and remaining basis.
  let covered,openingYear,primary
  const capture=()=>({assets:assets.map(a=>({...a})),buffer,factor,base,atRetirement})
  const restore=s=>{ ({assets,buffer,factor,base,atRetirement}=s) }
  const marketRate=(a,j)=>a.growth+returnShift+(sequence[Math.floor((j-retire)/12)]||0)+(a.type==='brokerage'?0:a.yield)
  const growthFactor=(a,j)=>Math.max(0,1+marketRate(a,j)/100)**(1/12)
  function remainingYield(m,until){
    // Forecast each remaining payout using the selected return path.
    // Sales can reduce the forecast, so refresh it each month.
    return sum(assets,a=>{
      if(a.type==='cash')return (until-m-1)*a.principal*a.yield/1200
      if(a.type!=='brokerage'||!a.yield)return 0
      let principal=a.principal,payments=0
      for(let j=m+1;j<until;j++){
        payments+=principal*a.yield/1200
        principal*=growthFactor(a,j)
      }
      return payments-Math.min(a.basis,payments*a.rocPct/100)
    })
  }
  for(let m=start;m<end;m++){
    const year=yearOf(m), age=(m-birth)/12, retired=Number(m>=retire)
    const newYear=m===start||m%12===0
    if(newYear){
      group=[]
      covered=Math.max(m,retire)<Math.min(end,year*12+12,birth+780)
      if(!primary)openingYear=covered&&p.strategy==='magi'?{...capture(),m}:null
      const wages=clamp(Math.min(retire,year*12+12,end)-m,0,12)*p.salary/12
      // The day-before-birthday rule affects senior deductions only.
      const attained=year-yearOf(birth)
      ytd={year,age:attained+Number(p.jan1&&attained===64),spouseAge:attained+Number(p.spouseJan1&&attained===64),filing:p.filing,state:p.state,inflation,ordinary:wages,investmentOrdinary:0,gains:0,ss:0}
      prevTax=ytd.wageTax=tax(ytd).total
      // Rebuild from this path's opening balances on every pass, including
      // MAGI retries. RMD-method series change with prior-year market results.
      for(const a of assets)if(a.dates)a.schedule=seriesYear(p,a,year,total(a))
      // Reserve annual headroom for known later taxable payments and gross SS.
      scheduled=0
      for(let j=m;j<Math.min(end,year*12+12);j++){
        scheduled+=sum(incomes,s=>payment(s,j)*(s.type==='ss'?1:s.taxable/100))
        scheduled+=sum(assets,a=>a.schedule?.due[j%12]??0)
      }
    }
    const stage=!retired?'working':!p.split?'single':m<laterStart?'early':'later'
    const r={year,age,date:feasibility?null:iso(m),count:1,retired,stage,opening:value(),guard:null,...blankFlow,
      accounts:assets.map(a=>({opening:total(a),openingAccess:feasibility?0:accessible(a,m,birth,retire),...blankAccount})),
      expenses:expenses.map(s=>retired?payment(s,m):0),
      incomes:incomes.map(s=>payment(s,m))}
    r.salary=retired?0:p.salary/12
    r.incomes.forEach((v,i)=>{
      const s=incomes[i]
      r[s.type]+=v
      scheduled-=v*(s.type==='ss'?1:s.taxable/100)
      if(s.type==='ss') ytd.ss+=v
      else ytd.ordinary+=v*s.taxable/100
    })
    const t=m-retire,ry=Math.floor(t/12)
    if(t===0)atRetirement=r.opening
    if(retired){
      const cpi=(1+inflation/100)**ry
      r.health=(age<65?p.health:p.medicare)*cpi
      r.extras=sum(r.expenses,v=>v)
      // Use one inflation clock for all dollar amounts. Switching stages
      // resets the guardrail factor and the annual review schedule only.
      const later=stage==='later', phaseMonth=later?m-laterStart:t
      if(phaseMonth===0)factor=1
      if(p.mode==='percent'){
        if(phaseMonth%12===0)base=r.opening*(later?p.laterPercent:p.percent)/1200
      }else{
        const target=(later?p.laterSpend:p.spend)*(1+spendingShift/100)*cpi
        base=target*factor
        if(p.mode==='guardrails'&&phaseMonth>0&&phaseMonth%12===0&&base>0){
          const need=12*Math.max(0,base+r.health-r.pension-r.ss-r.other)
          const rate=r.opening>0?100*need/r.opening:need?Infinity:0
          const direction=rate>p.upper+rateEpsilon?-1:rate<p.lower-rateEpsilon&&r.opening>0?1:0
          const before=base
          factor=clamp(factor*(1+direction*p.step/100),p.min/100,p.max/100)
          base=target*factor
          r.guard={rate:Number.isFinite(rate)?rate:null,before,after:base,change:base-before}
        }
      }
      r.base=base
      r.spending=base+r.health+r.extras
    }
    function draw(i,amount){
      const a=assets[i],d=r.accounts[i],v=Math.min(total(a),Math.max(0,amount))
      if(!v)return 0
      if(deferred(a.type))ytd.ordinary+=v
      if(a.type==='brokerage'){
        const sold=a.basis*(v/total(a))
        ytd.gains+=Math.max(0,v-sold)
        a.basis=Math.max(0,a.basis-sold)
      }
      if(a.type==='roth')a.basis=Math.max(0,a.basis-v)
      const retained=Math.min(v,a.held)
      a.held-=retained
      a.principal=Math.max(0,a.principal-(v-retained))
      d.draw+=v
      r.withdrawals+=v
      return v
    }
    assets.forEach((a,i)=>{
      const d=r.accounts[i]
      if(newYear&&deferred(a.type)&&ytd.age>=rmdStart){
        const due=d.opening/divisor(ytd.age)
        d.rmd=draw(i,due)
        r.rmd+=d.rmd
        r.rmdGap+=due-d.rmd
      }
      if(a.dates){
        const active=m>=a.dates.start&&m<a.dates.release
        d.seppMethod=active?a.schedule.method:null
        d.seppAnnual=active?a.schedule.annual:0
        d.seppFactor=active?a.schedule.factor:null
        d.seppValuation=active?a.schedule.valuation:null
        d.seppDue=a.schedule.due[m%12]
        scheduled-=d.seppDue
        d.sepp=draw(i,d.seppDue)
        d.seppGap=d.seppDue-d.sepp
        r.sepp+=d.sepp
        r.seppGap+=d.seppGap
      }
      if(a.type==='cash'){
        d.interest=a.principal*a.yield/1200
        r.interest+=d.interest
        ytd.ordinary+=d.interest
        ytd.investmentOrdinary+=d.interest
        if(a.payout) r.paidInterest+=d.interest
        else a.held+=d.interest
      }else{
        const initial=a.principal
        if(t===0)a.principal*=Math.max(0,1+shock/100)
        const dividend=a.type==='brokerage'?a.principal*a.yield/1200:0
        a.principal*=growthFactor(a,m)
        d.growth=a.principal-initial
        r.growth+=d.growth
        if(dividend){
          d.dividends=dividend
          r.dividends+=dividend
          // Apply nondividend distributions against basis before a sale
          // or reinvestment. Only the amount above basis is taxable.
          const roc=dividend*a.rocPct/100
          d.returnedBasis=Math.min(roc,a.basis)
          a.basis-=d.returnedBasis
          d.excessROC=roc-d.returnedBasis
          d.ordinaryYield=dividend*a.ordinaryPct/100
          d.qualifiedYield=Math.max(0,dividend-roc-d.ordinaryYield)
          for(const k of ['ordinaryYield','qualifiedYield','returnedBasis','excessROC'])r[k]+=d[k]
          ytd.ordinary+=d.ordinaryYield
          ytd.investmentOrdinary+=d.ordinaryYield
          ytd.gains+=d.qualifiedYield+d.excessROC
          if(retired)r.paidDividends+=dividend
          else{a.principal+=dividend;a.basis+=dividend}
        }
      }
    })
    const external=r.pension+r.ss+r.other+r.paidInterest+r.paidDividends
    // Solve the incremental tax on distributions together with the required
    // gross draw. Avoid selling inaccessible assets or silently funding gaps.
    const need=()=>{
      ytd.tax=tax(ytd)
      r.taxes=ytd.tax.total-prevTax
      return r.spending+r.taxes-external-r.withdrawals
    }
    let left=need()
    if(left>0&&buffer>0){
      r.bufferDraw=Math.min(buffer,left)
      buffer-=r.bufferDraw
      r.withdrawals+=r.bufferDraw
      left-=r.bufferDraw
    }
    const magiActive=openingYear&&retired
    const projectedIncome=magiActive&&!primary?
      Math.max(0,scheduled)+remainingYield(m,Math.min(end,year*12+12)):0
    const passes=magiActive?(primary?lowIncome:limited):uncapped
    for(const [i,capped] of passes){
      if(left<1e-6)break
      const a=assets[i]
      for(let k=0;left>1e-6;k++){
        const available=accessible(a,m,birth,retire)
        const taxableShare=deferred(a.type)?1:a.type==='brokerage'&&total(a)>0?Math.max(0,1-a.basis/total(a)):0
        const cap=capped&&taxableShare>0?Math.max(0,p.magi-ytd.tax.magi-projectedIncome)/taxableShare:Infinity
        const maximum=Math.min(available,cap)
        if(maximum<1e-8)break
        let take=Math.min(maximum,left)
        if(k>=64){
          // Very high marginal rates can make repeated small draws converge
          // slowly. Bracket the remaining net need before committing a sale.
          const net=gross=>{
            const increment=tax({...ytd,
              ordinary:ytd.ordinary+(deferred(a.type)?gross:0),
              gains:ytd.gains+(a.type==='brokerage'?gross*taxableShare:0)
            }).total-ytd.tax.total
            return gross-increment
          }
          let lo=0,hi=maximum
          if(net(hi)>=left){
            for(let step=0;step<80&&hi-lo>1e-7;step++){
              const mid=(lo+hi)/2
              if(net(mid)>=left)hi=mid
              else lo=mid
            }
          }
          take=hi
        }
        draw(i,take)
        left=need()
        if(k>=64)break
      }
    }
    prevTax=ytd.tax.total
    r.gap=left>1e-5?left:0
    if(feasibility&&!openingYear&&(r.gap>.005||r.rmdGap>.005))return false
    r.saved=Math.max(0,-left)
    r.buffer=buffer+=r.saved
    r.magiExceeded=Boolean(p.magi&&covered&&retired&&ytd.tax.magi>p.magi+.005)
    assets.forEach((a,i)=>{
      const d=r.accounts[i]
      if(!retired&&a.contribution){
        a.principal+=a.contribution
        a.basis+=a.contribution
        d.contribution=a.contribution
        r.contributions+=a.contribution
      }
      if(feasibility)return
      if(a.type==='brokerage')d.endingBasis=a.basis
      d.balance=total(a)
      d.accessible=accessible(a,m,birth,retire)
      // A depleted RMD-method account can reprice to zero next January
      // without any later unpaid installment. Surface depletion separately.
      if(a.dates)d.seppDepleted=Boolean(a.series&&d.seppMethod&&d.balance<.005)
    })
    if(feasibility&&!openingYear)continue
    if(!feasibility){
      r.balance=value()
      r.accessible=buffer+sum(r.accounts,a=>a.accessible)
    }
    group.push(r)
    if(m%12===11||m===end-1){
      // If reserving room for pretax withdrawals overshoots the annual
      // target, try Roth/cash first. Never trade a funded month for lower MAGI.
      if(openingYear&&!primary&&r.magiExceeded){
        primary={...capture(),group,ytd}
        restore(openingYear)
        m=openingYear.m-1
        continue
      }
      if(primary){
        if(ytd.tax.magi>=primary.ytd.tax.magi-.005||
           group.some((row,i)=>row.gap>primary.group[i].gap+.005)){
          restore(primary)
          group=primary.group
          ytd=primary.ytd
        }
        primary=null
      }
      if(feasibility){
        if(group.some(row=>row.gap>.005||row.rmdGap>.005))return false
      }else{
        months.push(...group)
        years.push(annualize(group,ytd))
      }
    }
  }
  if(feasibility)return value()>=goal
  const first=months.slice(retire-start,retire-start+12)
  return {months,years,atRetirement,ending:value(),firstSeppShortfall:months.find(r=>r.seppGap>.005)||null,
    firstSeppDepletion:months.find(r=>r.accounts.some(a=>a.seppDepleted))||null,firstGap:months.find(r=>r.gap>.005)||null,
    gap:sum(months,r=>r.gap),taxes:sum(months,r=>r.taxes),
    firstRate:atRetirement>0?Math.max(0,sum(first,r=>r.withdrawals-r.saved+r.paidInterest+r.paidDividends))*100/atRetirement:0,
    cuts:months.filter(r=>r.guard?.change<-.005).length,raises:months.filter(r=>r.guard?.change>.005).length}
}
