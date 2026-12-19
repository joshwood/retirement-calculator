import test from 'node:test'
import assert from 'node:assert/strict'
import {examples, blank} from '../src/examples.js'
import {accountTypes, modes, strategies, month} from '../src/model.js'
import {project} from '../src/engine.js'
import {validate} from '../src/validate.js'

const example = title => examples.find(item => item.title === title).plan
const deepCopy = obj => JSON.parse(JSON.stringify(obj))

test('examples are independent, projectable plans that survive a file round trip', () => {
  assert.ok(examples.length >= 36)
  assert.equal(new Set(examples.map(item => item.title)).size, examples.length)
  const identities = new Set()
  for (const p of [...examples.map(item => item.plan), blank]) {
    const restored = validate(deepCopy(p))
    assert.deepEqual(restored, p)
    for (const list of [p.accounts, p.incomes, p.expenses]) {
      for (const value of [list, ...list]) {
        assert.ok(!identities.has(value), p.name + ' has a shared reference')
        identities.add(value)
      }
    }
    const result = project(restored)
    assert.equal(result.months.length, month(p.birth) + 12*p.endAge - month(p.start))
    assert.equal(result.months[0].date, p.start)
    assert.ok(result.months.every(row => Number.isFinite(row.balance) && Number.isFinite(row.gap) && row.balance >= 0), p.name)
    assert.ok(result.years.every(row => Number.isFinite(row.tax.total) && Number.isFinite(row.spending)), p.name)
    assert.deepEqual(restored, p)
  }
})

test('library includes all account types, spending modes and strategies', () => {
  for (const [key, options] of [['mode', modes], ['strategy', strategies]]) {
    assert.deepEqual(new Set(examples.map(item => item.plan[key])), new Set(Object.keys(options)))
  }
  const p = example('Everything plan')
  assert.deepEqual(new Set(p.accounts.map(a => a.type)), new Set(Object.keys(accountTypes)))
  assert.ok(p.accounts.some(a => a.type === 'work' && a.rule55))
  assert.ok(p.accounts.some(a => a.type === 'cash' && !a.payout))
  assert.ok(p.accounts.some(a => a.type === 'cash' && a.payout))
  assert.ok(p.incomes.filter(i => i.type === 'pension').length > 1)
  assert.ok(p.expenses.some(e => e.start === e.end))
  const r = project(p)
  assert.ok(r.cuts > 0 && r.raises > 0)
  assert.ok(r.years.some(y => y.rmd > 0))
  assert.ok(r.years.some(y => y.sepp > 0))
})

test('interest pair retains principal, reports taxable interest and demonstrates different withdrawals', () => {
  const spent = project(example('Spend the interest')).years[0]
  const held = project(example('Hold the interest')).years[0]
  assert.equal(Math.round(spent.paidInterest), 4000)
  assert.equal(held.paidInterest, 0)
  assert.equal(Math.round(held.interest), 4000)
  assert.equal(Math.round(spent.accounts[0].balance), 100000)
  assert.equal(Math.round(held.accounts[0].balance), 104000)
  assert.ok(held.withdrawals > spent.withdrawals)
  assert.ok(held.taxes > 0 && spent.taxes > 0)
})

test('early access examples deliver seven SEPP years and identify an inaccessible balance', () => {
  const bridge = project(example('SEPP bridge at 52½'))
  assert.equal(bridge.months.filter(m => m.sepp > 0).length, 84)
  assert.equal(Math.round(bridge.months.reduce((n,m) => n+m.sepp, 0)), 252000)
  const gap = project(example('Locked account gap')).firstGap
  assert.ok(gap.gap > 0 && gap.balance > 0 && gap.age < 59.5)
})

test('validation rejects missing, extra, ambiguous and malformed fields in untrusted files', () => {
  const valid = example('Everything plan')
  for (const contaminate of [
    p => { delete p.spend },
    p => { p.strategy = '__proto__' },
    p => { p.accounts[0].payout = 'false' },
    p => { p.accounts[0].yield = '4' },
    p => { p.accounts[0].balance = NaN },
    p => { p.accounts[1].name = ' ' + p.accounts[0].name.toUpperCase() },
    p => { p.incomes[0].name = ' \t=1' },
    p => { p.expenses[0].amount = -1 },
    p => { p.expenses[0].end = '2035-01\n' },
    p => { p.expenses[0].extra = true },
    p => { p.incomes[0].taxable = 105 },
    p => { p.accounts = null },
    p => { p.accounts[0] = null },
    p => { p.incomes[0] = [] },
    p => { p.incomes = Array(21).fill(p.incomes[0]) },
    p => { p.endAge = 85.5 },
    p => { p.name = 'x'.repeat(61) },
    p => { p.start = '2027-00' },
  ]) {
    const p = deepCopy(valid)
    contaminate(p)
    assert.throws(() => validate(p), undefined, contaminate.toString())
  }
  const extraKey = JSON.parse('{"__proto__": {"extra": true},' + JSON.stringify(valid).slice(1))
  assert.throws(() => validate(extraKey))
  assert.equal({}.extra, undefined)
})
