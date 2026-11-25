const test = require('node:test');
const assert = require('node:assert');
const { toPg } = require('../src/sql');

test('numbers placeholders in order', () => {
  assert.equal(
    toPg('SELECT * FROM reports WHERE id = ? AND status = ?'),
    'SELECT * FROM reports WHERE id = $1 AND status = $2'
  );
});

test('leaves question marks inside string literals alone', () => {
  assert.equal(
    toPg("SELECT * FROM reports WHERE subject LIKE '%?%' AND id = ?"),
    "SELECT * FROM reports WHERE subject LIKE '%?%' AND id = $1"
  );
});

test('handles escaped quotes', () => {
  assert.equal(
    toPg("UPDATE reports SET note = 'it''s ok' WHERE id = ?"),
    "UPDATE reports SET note = 'it''s ok' WHERE id = $1"
  );
});
