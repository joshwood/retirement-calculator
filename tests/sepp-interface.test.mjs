import test from 'node:test'
import assert from 'node:assert/strict'
import {methodResults, seppMarkup} from '../src/sepp.js'
import {compareSepp} from '../src/sepp/compare.js'

const sample = {birthMonth:'1980-07',firstPaymentMonth:'2033-01',solveFor:'balance',
  payment:20000,frequency:'annual',table:'single',rate:5,balance:700000}
const markup = state => methodResults(state, compareSepp(state), 'amortization')

test('SEPP help buttons describe their topic independently of form labels and method selection', () => {
  const form = seppMarkup(sample, [])
  assert.match(form, /<label for="sp-basis">Life expectancy basis<\/label>/)
  assert.match(form, /<label for="sp-rate">Interest rate for fixed methods<\/label>/)
  const html = form + markup(sample)
  for (const key of ['basis','rate','amortization','annuitization','rmd']) {
    const id = 'sp-tip-' + key
    assert.ok(html.includes('aria-describedby="' + id + '"'))
    assert.ok(html.includes('role="tooltip" id="' + id + '" hidden'))
  }
  assert.equal(html.match(/<button type="button" aria-label="About /g).length,5)
  assert.doesNotMatch(html, /<button\b(?:(?!<\/button>)[\s\S])*<button\b/)
})

test('help stays available when a method cannot be selected', () => {
  for (const state of [{...sample,table:'uniform'}, {...sample,solveFor:'rate'}, {...sample,payment:NaN}]) {
    const html = markup(state)
    assert.equal(html.match(/role="tooltip"/g).length,3)
    assert.match(html,/About RMD method/)
    assert.match(html,/About Fixed annuitization/)
  }
})

test('planner compares balances and labels variable payments without changing the active IRA', () => {
  const html = markup(sample)
  for (const value of ['$321,596.15', '$306,132.95', '$668,000.00', 'First year only']) assert.ok(html.includes(value))
  assert.equal(html.match(/aria-pressed="true"/g).length,1)
  assert.ok(!html.includes('700,000'))
  const fields = seppMarkup(sample,[{name:'<img src=x> & reserve',index:0}])
  assert.ok(fields.includes('&lt;img src=x&gt; &amp; reserve'))
  assert.doesNotMatch(fields, /<img|data-do="apply"/)
})

test('ineligible or invalid estimates do not present an apparently valid amount', () => {
  const uniform = markup({...sample,table:'uniform'})
  assert.doesNotMatch(uniform,/data-method="annuitization"/)
  assert.match(uniform,/Choose single or joint/)
  const rate = markup({...sample,solveFor:'rate'})
  assert.match(rate,/Available annual income ranges/)
  assert.match(rate,/RMD method does not use an interest rate/)
  assert.doesNotMatch(rate,/data-method=/)
  assert.doesNotMatch(markup({...sample,payment:NaN}),/sp-track|NaN|Infinity/)
  assert.match(markup({...sample,rate:7,allowAssumption:true}),/Hypothetical rate/)
})
