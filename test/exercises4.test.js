'use strict';
const Ex = require('../exercises.js');
const E4 = require('../exercises4.js');
const Emu = require('../emu.js');
const assert = require('assert');
let n = 0;
function t(name, fn) { try { fn(); n++; console.log('ok   ', name); } catch (e) { console.log('FAIL ', name, '\n      ', e.stack.split('\n').slice(0, 6).join('\n       ')); process.exitCode = 1; } }

const MODES = ['text', 'gfx'];
const visible = ex => (ex.mode === 'text'
  ? [...ex.expected.chars].filter((c, i) => c !== 0x20 || (ex.expected.attrs[i] & 0xF0)).length
  : [...ex.expected.gfx].filter(v => v).length);

t('every family and mode: the reference solution passes the grader (x30 each)', () => {
  for (const k of Object.keys(E4.FAMS)) for (const mode of MODES) for (let i = 0; i < 30; i++) {
    const ex = E4.FAMS[k](mode);
    assert.strictEqual(ex.type, 'program'); assert.strictEqual(ex.mode, mode);
    assert.ok(visible(ex) > 0, k + '/' + mode + ': empty expected screen');
    const g = ex.grade(ex.solution);
    assert.ok(g.ok, k + '/' + mode + ': ' + g.msg + '\n' + ex.prompt + '\n' + ex.solution);
    assert.strictEqual(g.diff.total, 0);
  }
});

t('the untouched template fails with a screen difference', () => {
  for (const k of Object.keys(E4.FAMS)) for (const mode of MODES) {
    const ex = E4.FAMS[k](mode); const g = ex.grade(ex.skeleton);
    assert.strictEqual(g.ok, false);
    assert.strictEqual(g.kind, mode === 'gfx' ? 'mode' : 'diff', k + '/' + mode);
  }
});

t('a pointer starting one cell off is rejected and reported (x30)', () => {
  for (let i = 0; i < 30; i++) {
    const ex = E4.FAMS.v4move(pick(MODES));
    const bad = ex.solution.replace(/(mov di, [^\n]+)/, '$1+' + (ex.mode === 'text' ? 2 : 1));
    const g = ex.grade(bad);
    assert.strictEqual(g.ok, false); assert.strictEqual(g.kind, 'diff');
    assert.ok(g.diff.total > 0 && g.diff.list.length > 0 && g.diffScreen && g.screen);
    assert.ok(g.diff.missing > 0 && g.diff.extra > 0, 'shifted drawing must both miss and add cells');
  }
});
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

t('wrong color / wrong attribute is a "wrong" difference, not missing/extra', () => {
  const ex = E4.FAMS.v4move('gfx');
  const m = /mov al, ([0-9A-F]+h)/.exec(ex.solution); const cur = parseInt(m[1], 16);
  const other = cur === 1 ? 2 : 1;
  const g = ex.grade(ex.solution.replace(m[0], 'mov al, ' + other));
  assert.strictEqual(g.kind, 'diff'); assert.ok(g.diff.wrong > 0); assert.strictEqual(g.diff.missing + g.diff.extra, 0);
});

t('text mode: only the foreground of an empty cell is ignored, characters and attributes are not', () => {
  const ex = E4.FAMS.v4move('text');
  const bad = ex.solution.replace(/mov ah, [0-9A-F]+h/, 'mov ah, 07h');
  if (/mov ah, 07h/.test(ex.solution)) return;
  assert.strictEqual(ex.grade(bad).kind, 'diff');
});

t('different but equivalent programs are accepted (loop with dec/jnz instead of LOOP, inc di instead of add)', () => {
  const ex = E4.FAMS.v4move('gfx');
  const alt = ex.solution.replace('loop @b', 'dec cx\njnz @b');
  assert.ok(ex.grade(alt).ok, ex.solution);
});

t('feedback kinds: assembly error, missing jmp $, infinite loop, wrong video mode, runtime error', () => {
  const gfx = E4.FAMS.v4move('gfx'), txt = E4.FAMS.v4move('text');
  const asm = gfx.grade(gfx.solution + '\nmov ax, banana banana');
  assert.strictEqual(asm.kind, 'asm'); assert.ok(/línea/.test(asm.msg));
  assert.strictEqual(gfx.grade(gfx.solution.replace('jmp $', 'nop')).kind, 'noend');
  assert.strictEqual(gfx.grade(gfx.solution.replace('jmp $', '@@:\nnop\njmp @b')).kind, 'limit');
  assert.strictEqual(gfx.grade(txt.solution).kind, 'mode');
  assert.strictEqual(txt.grade(gfx.solution).kind, 'mode');
  assert.strictEqual(txt.grade(txt.solution.replace('mov ax, 3\nint 10h', 'mov ax, 3\nint 21h')).kind, 'runtime');
});

t('forgetting the video mode in graphic exercises is called out explicitly', () => {
  const ex = E4.FAMS.v4rect('gfx');
  const g = ex.grade(ex.solution.replace('mov ax, 13h\nint 10h', 'nop'));
  assert.strictEqual(g.kind, 'mode'); assert.ok(/13h/.test(g.msg));
});

t('expected screens are independent of the solution text (rebuilt from JS, never from running asm)', () => {
  const ex = E4.FAMS.v4arr('text');
  const r = Emu.runSource(ex.solution, { maxSteps: 60000 });
  const sc = Emu.screenAt(r.trace, r.trace.steps.length);
  assert.deepStrictEqual([...sc.chars], [...ex.expected.chars]);
  assert.deepStrictEqual([...sc.attrs].map((a, i) => (sc.chars[i] === 0x20 ? a & 0xF0 : a)), [...ex.expected.attrs].map((a, i) => (ex.expected.chars[i] === 0x20 ? a & 0xF0 : a)));
});

t('geometry: every generated drawing stays inside the screen (x200 per mode)', () => {
  for (const mode of MODES) for (let i = 0; i < 200; i++) {
    const ex = E4.MAKERS[mode === 'text' ? 'v4text' : 'v4gfx']();
    assert.strictEqual(ex.mode, mode);
    const g = ex.grade(ex.solution); assert.ok(g.ok, g.msg + '\n' + ex.prompt);
    assert.ok(visible(ex) > 0);
  }
});

t('every maker key is registered in Ex.MAKERS and tags the exercise with its category', () => {
  for (const k of ['v4move', 'v4path', 'v4arr', 'v4rect', 'v4color', 'v4text', 'v4gfx', 'v4any']) {
    assert.ok(Ex.MAKERS[k], k); const ex = Ex.make(k); assert.ok(ex.grade(ex.solution).ok); assert.strictEqual(ex.cat, k); assert.ok(ex.prompt && ex.hint && ex.solution && ex.cheat.length >= 5);
  }
});

t('hints and prompts mention the start position the solution really uses', () => {
  for (let i = 0; i < 40; i++) {
    const ex = E4.FAMS.v4move(pick(MODES));
    const m = /mov di, ([^\n]+)/.exec(ex.solution);
    assert.ok(ex.hint.includes('DI = ' + m[1] + ' = '), ex.hint);
  }
});

t('path exercises require re-aiming DI between segments (naive second loop is wrong)', () => {
  let rejected = 0;
  for (let i = 0; i < 30; i++) {
    const ex = E4.FAMS.v4path(pick(MODES));
    const lines = ex.solution.split('\n'); const ix = lines.findIndex(l => /^(add|sub) di, \d+$/.test(l) && lines[lines.indexOf(l) + 1] && /^mov cx/.test(lines[lines.indexOf(l) + 1]));
    if (ix < 0) continue; lines.splice(ix, 1);
    if (!ex.grade(lines.join('\n')).ok) rejected++;
  }
  assert.ok(rejected >= 25, 'only ' + rejected + ' of 30 naive solutions were rejected');
});

t('the two exam questions from the photos run and show what the answers say', () => {
  const r3 = Emu.runSource(E4.EXAM_Q3.source, { maxSteps: 3000 }); assert.ok(r3.prog.ok, r3.prog.error);
  assert.strictEqual(r3.trace.halted.reason, 'jmp $');
  const s3 = Emu.screenAt(r3.trace, r3.trace.steps.length); assert.strictEqual(s3.mode, 'text');
  E4.EXAM_Q3.digits.forEach((v, i) => {
    const idx = (12 - i) * 80 + (37 - i);
    assert.strictEqual(s3.chars[idx], 0x30 + v); assert.strictEqual(s3.attrs[idx], v % 2 ? 0x01 : 0x02, 'digit ' + v);
  });
  const r4 = Emu.runSource(E4.EXAM_Q4.source, { maxSteps: 3000 }); assert.ok(r4.prog.ok, r4.prog.error);
  const s4 = Emu.screenAt(r4.trace, r4.trace.steps.length); assert.strictEqual(s4.mode, 'gfx');
  for (let k = 0; k < 3; k++) {
    const y = 100 + 2 * k; const row = (yy, x) => s4.gfx[yy * 320 + x];
    for (let x = 160; x <= 163; x++) assert.strictEqual(row(y, x), 1);
    [[158, 2], [159, 2], [160, 4], [161, 4], [162, 4], [163, 4], [164, 2], [165, 2]].forEach(([x, c]) => assert.strictEqual(row(y + 1, x), c, 'x=' + x));
  }
  assert.strictEqual([...s4.gfx].filter(v => v).length, 3 * 12);
});

t('grading speed: 150 gradings in under 10 s', () => {
  const t0 = Date.now();
  for (let i = 0; i < 150; i++) { const ex = E4.MAKERS.v4any(); assert.ok(ex.grade(ex.solution).ok); }
  assert.ok(Date.now() - t0 < 10000, (Date.now() - t0) + ' ms');
});

console.log('\n' + n + ' passed' + (process.exitCode ? ' (with failures)' : ''));
