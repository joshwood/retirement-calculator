import {lifeExpectancy} from './data/life.js'
import {annuityFactor} from './data/mortality.js'
import {startingAges, rateWindow, rateSource} from './rules.js'

// Notice 2022-6 §3.01. An annual factor is the value today of $1 in annual income.
// Keep the fractional term and full precision until the final display/schedule.
export function amortizationFactor(years, rate) {
  if (!Number.isFinite(years) || years <= 0 || !Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new RangeError('Check the amortization term and rate.')
  }
  const r = rate / 100
  return r ? -Math.expm1(-years * Math.log1p(r)) / r : years
}

function amount(value, name) {
  if (!Number.isFinite(value) || value < 0.01 || value > 1e12) {
    throw new RangeError('Enter a ' + name + ' from $0.01 to $1 trillion.')
  }
  return value
}

// Both fixed-method factors decrease as the rate increases. Bound the solve
// to supported rates. Never clamp an infeasible request to an endpoint.
function solveRate(factorAt, balance, payment, window) {
  let low = 0, high = window.maximum
  const targetFactor = balance / payment
  const atZero = factorAt(low), atMax = factorAt(high)
  const epsilon = 8 * Number.EPSILON * Math.max(atZero, targetFactor)
  // Return exact boundaries so floating-point noise never changes the
  // source of a rate. Accept a displayed cent amount at either endpoint.
  for (const boundary of new Set([0, 5, window.publishedMaximum, high])) {
    const factor = factorAt(boundary)
    if (Math.abs(targetFactor - factor) <= epsilon ||
        payment === Math.round(100 * (balance / factor)) / 100) return boundary
  }
  if (targetFactor > atZero + epsilon || targetFactor < atMax - epsilon) {
    throw new RangeError('Payment outside the range supported by the available rates.')
  }
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2
    if (factorAt(mid) > targetFactor) low = mid
    else high = mid
  }
  return (low + high) / 2
}

// Solve one unknown for one account. Dollars are gross annual amounts and
// rates are percentage points. A reverse RMD quote applies to year one only.
export function estimateSepp(options) {
  const {method, table = 'single', solveFor, firstPaymentMonth, suppliedRates, allowAssumption} = options
  if (!['rmd', 'amortization', 'annuitization'].includes(method)) throw new RangeError('Select a SEPP method.')
  if (!['payment', 'balance', 'rate'].includes(solveFor)) throw new RangeError('Choose one result to calculate.')
  if (options[solveFor] !== undefined) throw new RangeError('Omit the value being calculated.')
  const {age, beneficiaryAge} = startingAges({...options, table})
  const balance = solveFor === 'balance' ? undefined : amount(options.balance, 'IRA valuation')
  const payment = solveFor === 'payment' ? undefined : amount(options.payment, 'annual payment')
  const annuity = method === 'annuitization'
  if (annuity && !['single', 'joint'].includes(table)) {
    throw new RangeError('Annuitization requires single or joint mortality.')
  }
  const years = annuity ? null : lifeExpectancy(table, age, beneficiaryAge)
  const common = {method, table, age, beneficiaryAge, years, firstPaymentMonth}
  if (method === 'rmd') {
    if (solveFor === 'rate' || options.rate !== undefined || suppliedRates !== undefined) {
      throw new RangeError('The RMD method does not use an interest rate.')
    }
    return {...common, factor: years, rate: null, rateSource: null, window: null,
      balance: balance ?? payment * years, payment: payment ?? balance / years, annualRecalculation: true}
  }
  const window = rateWindow(firstPaymentMonth, suppliedRates)
  const factorAt = rate => annuity
    ? annuityFactor(age, rate, beneficiaryAge)
    : amortizationFactor(years, rate)
  const rate = solveFor === 'rate' ? solveRate(factorAt, balance, payment, window) : options.rate
  const source = rateSource(rate, window, allowAssumption)
  const factor = factorAt(rate)
  return {...common, factor, rate, rateSource: source, window,
    balance: balance ?? payment * factor, payment: payment ?? balance / factor, annualRecalculation: false}
}
