import {month} from './model.js'
import {seriesQuote,validate} from './validate.js'

const cents = dollars => Math.round(dollars * 100) / 100

// Preserve any extra precision in an imported plan. For ordinary cent inputs
// avoid leaving a floating point residue in the account editor.
function remaining(total, part) {
  return total === cents(total) ? cents(total - part) : total - part
}

function accountName(accounts, base) {
  const names = new Set(accounts.map(a => a.name.trim().toLowerCase()))
  let name = base
  for (let i = 2; names.has(name.toLowerCase()); i++) name = base + ' ' + i
  return name
}

// The dedicated portion grows independently from projection start. Contributions
// are external cash flows to the regular IRA and cannot fund the opening split.
function openingAllocation(plan, source, series) {
  const {valuation, valuationDate, firstPaymentMonth} = series
  const january = month(firstPaymentMonth.slice(0, 4) + '-01')
  const priorClose = valuationDate === (+firstPaymentMonth.slice(0, 4) - 1) + '-12-31'
  const start = month(plan.start)
  const asOf = priorClose ? january : month(valuationDate)
  if (!Number.isInteger(asOf) || asOf > month(firstPaymentMonth) ||
      (asOf < start && !(priorClose && start < january + 12))) {
    throw new RangeError('Select a valuation within the projection or the prior December 31.')
  }
  const monthly = Math.max(0, 1 + (source.growth + source.yield) / 100) ** (1/12)
  const factor = monthly ** Math.max(0, asOf - start)
  // A displayed valuation rounded to cents can represent the entire account,
  // especially when discounting a projection with negative growth.
  // Multiply in the same order as the engine to match half-cent boundaries.
  let available = source.balance
  for (let m = start; m < asOf; m++) available *= monthly
  if (cents(valuation) > cents(available)) {
    throw new RangeError('The selected IRA has insufficient opening funds. Reduce the valuation or choose a larger IRA. Future contributions stay in the regular IRA.')
  }
  const needed = cents(valuation) === cents(available) ? source.balance : cents(valuation / factor)
  if (!(needed >= 0.01 && needed <= source.balance)) {
    throw new RangeError('Choose a valuation that can be funded from the opening IRA balance in cents.')
  }
  return needed
}

// Return the entire validated candidate for both preview and explicit apply.
// Keep the source row in place so other accounts retain their withdrawal order.
export function allocateSeries(plan, sourceIndex, series) {
  const next = structuredClone(validate(plan))
  const source = next.accounts[sourceIndex]
  if (!Number.isInteger(sourceIndex) || !['ira','sepp'].includes(source?.type)) {
    throw new RangeError('Select a traditional IRA or dedicated SEPP IRA.')
  }
  const payment = cents(seriesQuote(series).payment)
  if (!(payment > 0)) throw new RangeError('The annual payment must be at least one cent.')
  const allocated = openingAllocation(next, source, series)
  const remainder = remaining(source.balance, allocated)
  const basis = allocated === source.balance ? source.basis : Math.min(source.basis, cents(source.basis * allocated / source.balance))
  const dedicated = {...source, type:'sepp', balance:allocated, basis, contribution:0,
    sepp:payment, series:structuredClone(series)}
  let index = sourceIndex
  if (remainder > 0 || source.contribution > 0) {
    const regular = {...source, type:'ira', balance:remainder, basis:remaining(source.basis, basis), sepp:0}
    delete regular.series
    if (source.type === 'ira') {
      dedicated.name = accountName(next.accounts, 'Dedicated SEPP IRA')
      next.accounts.splice(index, 1, regular, dedicated)
      index++
    } else {
      regular.name = accountName(next.accounts, 'Traditional IRA')
      next.accounts.splice(index, 1, dedicated, regular)
    }
  } else {
    next.accounts[index] = dedicated
  }
  return {plan:validate(next), index, allocated, remainder}
}
