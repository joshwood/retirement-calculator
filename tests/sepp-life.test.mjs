import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {lifeExpectancy} from '../src/sepp/data/life.js'

test('SEPP uses the published single, extended uniform and joint divisors', () => {
  assert.equal(lifeExpectancy('single', 0), 84.6)
  assert.equal(lifeExpectancy('single', 50), 36.2)
  assert.equal(lifeExpectancy('single', 51), 35.3)
  assert.equal(lifeExpectancy('single', 53), 33.4)
  assert.equal(lifeExpectancy('single', 120), 1)
  assert.equal(lifeExpectancy('uniform', 10), 88.2)
  assert.equal(lifeExpectancy('uniform', 53), 45.6)
  assert.equal(lifeExpectancy('uniform', 120), 2)
  assert.equal(lifeExpectancy('joint', 0, 0), 91.9)
  assert.equal(lifeExpectancy('joint', 19, 35), 68)
  assert.equal(lifeExpectancy('joint', 50, 50), 42.3)
  assert.equal(lifeExpectancy('joint', 53, 50), 40.9)
  assert.equal(lifeExpectancy('joint', 53, 70), 34.6)
  assert.equal(lifeExpectancy('joint', 120, 120), 1)
})

test('all SEPP divisors reproduce the source data including both orientations', () => {
  // Source checksums computed before folding Table 3. Serialize each table in
  // ascending age order with one decimal place, comma-separated, no newline.
  // Single and Joint from T.D. 9930 (row major), Uniform from Notice 2022-6.
  const digest = numbers => createHash('sha256')
    .update(numbers.map(n => n.toFixed(1)).join(',')).digest('hex')
  const ages = Array.from({length:121}, (_, i) => i)
  const single = ages.map(age => lifeExpectancy('single', age))
  const uniform = ages.slice(10).map(age => lifeExpectancy('uniform', age))
  const joint = ages.flatMap(age => ages.map(other => lifeExpectancy('joint', age, other)))
  assert.equal(digest(single), '1819cd24e2a15e7843598a7fd6d29ad27ffbc0b0c14e92fd705fcb0e8d110abd')
  assert.equal(digest(uniform), '074bad19fd1c0200a30451f90e7bd9681661f76d540e9b9dbe9ce8dab216300a')
  assert.equal(digest(joint), 'a607586b9f3385c32003172742583158dc28b5f15954cf153b408522f474775e')
  for (let age = 10; age <= 120; age++) {
    assert.equal(lifeExpectancy('uniform', age), lifeExpectancy('joint', age, age - 10))
  }
})

test('SEPP tables reject missing, fractional, coerced and out-of-range inputs', () => {
  for (const age of [-1, 52.5, 121, '50', null, undefined, Infinity, NaN]) {
    for (const table of ['single', 'uniform', 'joint']) {
      assert.throws(() => lifeExpectancy(table, age, 30), RangeError)
    }
    assert.throws(() => lifeExpectancy('joint', 53, age), RangeError)
  }
  assert.throws(() => lifeExpectancy('uniform', 9), RangeError)
  assert.throws(() => lifeExpectancy('joint', 53), RangeError)
  assert.throws(() => lifeExpectancy('unrecognized', 53), RangeError)
})
