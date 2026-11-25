// Queries are written with SQLite's `?` placeholders. Number them for Postgres.
// The scanner skips `?` inside string literals.
function toPg(sql) {
  let text = '';
  let index = 0;
  let inLiteral = false;
  for (const char of sql) {
    if (char === "'") inLiteral = !inLiteral;
    if (char === '?' && !inLiteral) {
      index += 1;
      text += `$${index}`;
      continue;
    }
    text += char;
  }
  return text;
}

module.exports = { toPg };
