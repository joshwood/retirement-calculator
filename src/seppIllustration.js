import {account,month,plan} from './model.js'
import {project} from './engine.js'
import {seriesDates} from './sepp/schedule.js'
import {seriesQuote,validateSeries} from './validate.js'

// The worksheet can quote a new series independently of the household plan,
// including years before its tax tables. Only use the account ledger here.
// Portfolio totals also contain surplus cash after the engine's tax estimate.
export function illustrateSeries(series, returnPercent) {
  if (!Number.isFinite(returnPercent) || returnPercent < -50 || returnPercent > 50) {
    throw new RangeError('Enter an estimated annual return from −50% to 50%.')
  }
  const sepp = Math.round(seriesQuote(series).payment * 100) / 100
  if (!(sepp > 0)) throw new RangeError('The annual payment must be at least one cent.')
  const ira = {...account, name:'Dedicated SEPP IRA', type:'sepp', balance:series.valuation,
    basis:0, contribution:0, growth:returnPercent, yield:0, sepp, series}
  const {birthMonth:birth, firstPaymentMonth, valuationDate} = series
  const year = Number(firstPaymentMonth.slice(0,4))
  const start = valuationDate === (year - 1) + '-12-31'
    ? year + '-01' : typeof valuationDate === 'string' ? valuationDate.slice(0,7) : ''
  const {unlock} = seriesDates(plan,ira)
  const scenario = {...plan, start, retire:start, birth, jan1:birth.endsWith('-01') && series.birthDay === 1,
    endAge:Math.floor((unlock - month(birth)) / 12) + 1, salary:0, spend:0, laterSpend:0,
    health:0, medicare:0, accounts:[ira]}
  validateSeries(ira,'the illustration',scenario)
  return project(scenario)
}
