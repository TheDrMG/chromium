const test = require('node:test');
const assert = require('node:assert');
const MB = require('../web/shared.js');

const at = s => new Date(s); // Local time.
const board = when => MB.normalize({ boards: [{ title: 'x', when }] }).boards[0];
const active = (when, time, dayStart = '04:00') => MB.isActive(board(when), at(time), dayStart);

test('a one-day special stays up until closing, not midnight', () => {
  const w = { type: 'dates', from: '2027-01-01', to: '2027-01-01' }; // A Friday.
  assert.equal(active(w, '2027-01-01T03:59'), false);
  assert.equal(active(w, '2027-01-01T04:00'), true);
  assert.equal(active(w, '2027-01-02T01:30'), true);
  assert.equal(active(w, '2027-01-02T04:00'), false);
});

test('happy hour only runs on its days and times', () => {
  const w = { type: 'days', days: [1, 2, 3, 4, 5], start: '15:00', end: '18:00' };
  assert.equal(active(w, '2027-01-01T14:59'), false);
  assert.equal(active(w, '2027-01-01T15:00'), true);
  assert.equal(active(w, '2027-01-01T18:00'), false);
  assert.equal(active(w, '2027-01-02T16:00'), false);
});

test('late-night hours cross midnight and belong to the day they began', () => {
  const w = { type: 'days', days: [5], start: '22:00', end: '02:00' };
  assert.equal(active(w, '2027-01-01T23:00'), true);
  assert.equal(active(w, '2027-01-02T01:59'), true);
  assert.equal(active(w, '2027-01-02T02:00'), false);
  assert.equal(active(w, '2027-01-01T01:00'), false);
});

test('hours that cross the start of the business day', () => {
  const w = { type: 'days', days: [5], start: '22:00', end: '06:00' };
  assert.equal(active(w, '2027-01-02T05:00'), true);
  assert.equal(active(w, '2027-01-02T06:00'), false);
  assert.equal(active(w, '2027-01-01T05:00'), false);
});

test('only a start or only an end', () => {
  assert.equal(active({ start: '17:00' }, '2027-01-01T16:00'), false);
  assert.equal(active({ start: '17:00' }, '2027-01-02T03:00'), true);
  assert.equal(active({ end: '11:00' }, '2027-01-01T10:00'), true);
  assert.equal(active({ end: '11:00' }, '2027-01-01T12:00'), false);
  assert.equal(active({ end: '04:00' }, '2027-01-01T12:00'), true);
});

test('turned off boards never show, and an open-ended date range works', () => {
  const b = board({ type: 'dates', from: '2027-01-01', to: '' });
  assert.equal(MB.isActive(b, at('2027-06-01T12:00'), '04:00'), true);
  b.on = false;
  assert.equal(MB.isActive(b, at('2027-06-01T12:00'), '04:00'), false);
});
