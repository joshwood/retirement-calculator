import {estimateSepp} from './calculator.js'

// January opening is the planner's proxy for the immediately preceding
// December 31 close. This keeps the three methods on one valuation date.
export function projectedValuation(projection, index, start) {
  if (index < 0 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) return NaN
  const january = start.slice(0,4) + '-01'
  const opening = projection.months.find(m => m.date === january)?.accounts[index]?.opening
  return Number.isFinite(opening) ? Math.round(opening * 100) / 100 : NaN
}

// Copy only the values needed by the worksheet. The projection is an estimate,
// not a statement balance or proof of a valid valuation date.
export function initialSeppInputs(plan, projection) {
  const dedicated = plan.accounts.findIndex(a => a.type === 'sepp')
  const index = dedicated < 0 ? plan.accounts.findIndex(a => a.type === 'ira') : dedicated
  return {
    solveFor: 'balance',
    balance: index < 0 ? 400000 : projectedValuation(projection, index, plan.retire),
    payment: dedicated < 0 ? 20000 : plan.accounts[dedicated].sepp,
    frequency: 'annual',
    birthMonth: plan.birth,
    firstPaymentMonth: plan.retire,
    table: 'single',
    beneficiaryBirthMonth: '',
    rate: 5,
    suppliedRates: [],
    allowAssumption: false
  }
}

// Endpoints use the same evidence and assumptions as the rate solver.
// An invalid date, amount or table should retain its own validation message.
function paymentRange({payment, ...inputs}) {
  try {
    const low = estimateSepp({...inputs, solveFor:'payment', rate:0})
    const high = estimateSepp({...inputs, solveFor:'payment', rate:low.window.maximum})
    if (payment < low.payment || payment > high.payment) return [low.payment, high.payment]
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

function compareMethod(method, inputs) {
  const {solveFor, birthMonth, firstPaymentMonth, table, frequency = 'annual'} = inputs
  if (method === 'rmd' && solveFor === 'rate') {
    return {method, error:'The RMD method does not use an interest rate.'}
  }
  if (method === 'annuitization' && table === 'uniform') {
    return {method, error:'Choose single or joint life to compare fixed annuitization.'}
  }

  // Omit hidden inputs. Each method validates independently so a bad rate
  // cannot hide the RMD result or be mistaken for a zero rate.
  const options = {method, solveFor, birthMonth, firstPaymentMonth, table}
  if (table === 'joint') options.beneficiaryBirthMonth = inputs.beneficiaryBirthMonth
  if (solveFor !== 'balance') options.balance = inputs.balance
  if (solveFor !== 'payment') {
    if (frequency !== 'monthly' && frequency !== 'annual') {
      return {method, error:'Choose a monthly or annual payment goal.'}
    }
    if (frequency === 'monthly' && (!Number.isFinite(inputs.payment) || inputs.payment < 0.01)) {
      return {method, error:'Enter a monthly payment of at least $0.01.'}
    }
    options.payment = frequency === 'monthly' ? inputs.payment * 12 : inputs.payment
  }
  if (method !== 'rmd') {
    if (solveFor !== 'rate') options.rate = inputs.rate
    options.suppliedRates = inputs.suppliedRates
    options.allowAssumption = inputs.allowAssumption
  }

  try {
    return {method, quote:estimateSepp(options)}
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    const result = {method, error:error.message}
    if (solveFor === 'rate' && Number.isFinite(options.payment) && options.payment >= 0.01 && options.payment <= 1e12) {
      const range = paymentRange(options)
      if (range) result.range = range
    }
    return result
  }
}

export function compareSepp(inputs) {
  return ['amortization', 'annuitization', 'rmd'].map(method => compareMethod(method, inputs))
}
