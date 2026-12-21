import test from 'node:test'
import assert from 'node:assert/strict'
import {rateLimit} from '../src/sepp/data/federal-rates.js'

test('SEPP rate ceiling uses either prior month, independent of the current month', () => {
  assert.deepEqual(rateLimit('2023-01'), {
    maximum: 5.14, complete: true,
    months: [
      {month:'2022-11', rate:4.78, ruling:'2022-20'},
      {month:'2022-12', rate:5.14, ruling:'2022-22'}
    ]
  })
  assert.equal(rateLimit('2023-04').months[0].rate, 4.59)
  assert.equal(rateLimit('2024-06').maximum, 5.31) // June's 5.61 is ineligible.
  assert.equal(rateLimit('2024-08').maximum, 5.61)
  assert.equal(rateLimit('2025-04').maximum, 5.43)
  assert.deepEqual(rateLimit('2027-01'), {
    maximum: 6.11, complete: true,
    months: [
      {month:'2026-11', rate:6.11, ruling:'2026-21'},
      {month:'2026-12', rate:5.91, ruling:'2026-24'}
    ]
  })
  assert.equal(rateLimit('2027-02').maximum, 5.91)
})

test('both published rates below 5% still allow 5%', () => {
  // IRS Internal Revenue Bulletin 2026-19 and Rev. Rul. 2026-11.
  assert.deepEqual(rateLimit('2026-07'), {
    maximum: 5, complete: true,
    months: [
      {month:'2026-05', rate:4.91, ruling:'2026-09'},
      {month:'2026-06', rate:4.97, ruling:'2026-11'}
    ]
  })
})

test('every bundled rate window is consecutive, complete and traceable through Feb 2027 starts', () => {
  let previous
  for (let index = 0; index < 50; index++) {
    const start = new Date(Date.UTC(2023, index, 1)).toISOString().slice(0, 7)
    const {complete, months} = rateLimit(start)
    assert.ok(complete, start)
    if (previous) assert.deepEqual(months[0], previous)
    for (const {month, rate, ruling} of months) {
      assert.ok(Number.isFinite(rate) && rate > 0 && rate < 10, month)
      assert.match(ruling, /^\d{4}-\d{2}$/)
    }
    previous = months[1]
  }
})

test('missing rates remain explicit and older published months do not carry forward', () => {
  assert.deepEqual(rateLimit('2027-03'), {
    maximum: 5.90, complete: false,
    months: [
      {month:'2027-01', rate:5.90, ruling:'2027-02'},
      {month:'2027-02', rate:null, ruling:null}
    ]
  })
  assert.deepEqual(rateLimit('2040-02'), {
    maximum: 5, complete: false,
    months: [
      {month:'2039-12', rate:null, ruling:null},
      {month:'2040-01', rate:null, ruling:null}
    ]
  })
})

test('unsupported and malformed months fail before lookup', () => {
  for (const value of ['2022-12', '2023-00', '2023-13', '2023-4', '2023-01-01',
    ' 2023-01', '2023-01\n', '', null, undefined, 202401, ['2023-01']]) {
    assert.throws(() => rateLimit(value), RangeError)
  }
})
