const test = require('node:test');
const assert = require('node:assert/strict');
const { htmlFromText } = require('../src/lib/mailer');

test('htmlFromText: the code is shown big, text is escaped, paragraphs and line breaks survive', () => {
  const html = htmlFromText('Hello <b>Ayşe</b> & co,\n\nEnter this code:\n\n    123456\n\nValid 60 minutes.\nOrthena');
  assert.match(html, /^<!doctype html><html>/);
  assert.match(html, /Hello &lt;b&gt;Ayşe&lt;\/b&gt; &amp; co,/); // never raw user text as markup
  assert.ok(!html.includes('<b>Ayşe</b>'));
  assert.match(html, /font-size:28px[^>]*>123456<\/p>/); // the indented paragraph is the big code
  assert.match(html, /Valid 60 minutes\.<br>Orthena/);
  assert.equal((html.match(/<p /g) || []).length, 4);
});
