// Plan dates YYYY-MM, end dates inclusive, all rates in percentage points.
// Age clock assumes birth on day one of the specified birth month.
// "retire" is the first month of spending and the last month is before endAge birthday.
// salary is gross annual, used for taxes only before retirement, contributions are external.
// spend, laterSpend and health amounts are monthly in retirement dollars.
// split enables a separate target at transition (account owner's age in months).
// cash floor in nominal dollars, interest paid monthly to spending or held separately without earning.
// brokerage yield paid to spending from retirement, reinvested before; growth is price only.
// Type 'work' is employer pretax plan separation assumed on retirement.
// A dedicated 'sepp' IRA without series pays sepp / 12 starting at retirement.
// With an optional series, sepp is the initial gross annual quote in dollars.
// The series sets its own first month, frequency and valuation date (YYYY-MM-DD).
// Day 0 means unknown. The schedule may recalculate the annual payment.
// SS, pensions and others = face monthly gross at start date.
// extra costs in nominal start dollars, annual increases, active in retirement only.
// Cash surpluses go to separate non-interest buffer before other withdrawals.
export const account = {name:'Brokerage',type:'brokerage',balance:100000,growth:5,yield:1.5,contribution:0,basis:80000,firstYear:2020,rule55:false,floor:0,payout:true,sepp:0,ordinaryPct:0,rocPct:0}
export const income = {name:'Pension',type:'pension',amount:1500,start:'2039-01',end:'',cola:0,taxable:100}
export const expense = {name:'Travel',amount:500,start:'2030-01',end:'2034-12',cola:0}
export const plan = {
 name:'Early retirement',start:'2027-01',birth:'1975-01',jan1:false,spouseJan1:false,retire:'2030-01',endAge:95,
 salary:115000,filing:'joint',state:0,inflation:2.5,spend:6200,health:700,medicare:400,
 strategy:'standard',magi:0,mode:'fixed',percent:4,lower:3,upper:5,step:10,min:80,max:125,
 split:false,transition:714,laterSpend:6200,laterPercent:4,
 accounts:[],incomes:[],expenses:[]
}
export const accountTypes={cash:'Cash reserve',brokerage:'Taxable brokerage',ira:'Traditional IRA',work:'401(k) / 403(b)',roth:'Roth IRA',sepp:'72(t) SEPP IRA'}
export const incomeTypes={pension:'Pension',ss:'Social Security',other:'Other income'}
export const strategies={standard:'Cash, taxable, pretax, Roth',deferred:'Pretax first',roth:'Roth first',custom:'Account list order',magi:'MAGI target'}
export const modes={fixed:'Inflation adjusted',guardrails:'Spending guardrails',percent:'Percent of portfolio'}
export const month=s=>Number(s.slice(0,4))*12+Number(s.slice(5,7))-1
export const iso=m=>Math.floor(m/12)+'-'+String(m%12+1).padStart(2,'0')
