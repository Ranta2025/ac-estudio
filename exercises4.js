/* Exercises for the 3rd partial exam: text mode (B800h) and graphic mode 13h (A000h).
 * The student types a COMPLETE boot-sector program. It is graded by RUNNING it in the emulator and comparing the final
 * screen with an expected screen computed independently in JS (not by running the reference solution), so any correct
 * program is accepted. The skill drilled: moving the DI pointer across the screen (rows, columns, diagonals, jumps).
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const Emu = isNode ? require('./emu.js') : root.Emu;
  const Ex = isNode ? require('./exercises.js') : root.Ex;
  const { pick, shuffle, ri } = Ex;
  let uid = 20000;
  const LIMIT = 60000;

  /* ---------- geometry of both modes ---------- */
  const M = {
    text: { W: 80, H: 25, row: 160, cell: 2, expr: (c, r) => '160*' + r + '+' + c + '*2', unit: 'columna' },
    gfx: { W: 320, H: 200, row: 320, cell: 1, expr: (x, y) => '320*' + y + '+' + x, unit: 'píxel' }
  };
  const DIRS = {
    r: [1, 0, 'hacia la derecha'], l: [-1, 0, 'hacia la izquierda'], d: [0, 1, 'hacia abajo'], u: [0, -1, 'hacia arriba'],
    dr: [1, 1, 'en diagonal hacia abajo y a la derecha'], dl: [-1, 1, 'en diagonal hacia abajo y a la izquierda'],
    ur: [1, -1, 'en diagonal hacia arriba y a la derecha'], ul: [-1, -1, 'en diagonal hacia arriba y a la izquierda']
  };
  const KEYS = Object.keys(DIRS);
  const stepOf = (mode, dx, dy) => M[mode].row * dy + M[mode].cell * dx;
  const opposite = (a, b) => DIRS[a][0] === -DIRS[b][0] && DIRS[a][1] === -DIRS[b][1];

  /* ---------- colors ---------- */
  const CNAME = { 0: 'negro', 1: 'azul', 2: 'verde', 3: 'cian', 4: 'rojo', 5: 'magenta', 6: 'marrón', 7: 'gris claro', 8: 'gris oscuro', 9: 'azul claro', 10: 'verde claro', 11: 'cian claro', 12: 'rojo claro', 13: 'magenta claro', 14: 'amarillo', 15: 'blanco' };
  const FG = [1, 2, 3, 4, 5, 6, 9, 10, 12, 14, 15];
  const cname = v => CNAME[v] || 'color ' + v;
  const hx = v => { let s = v.toString(16).toUpperCase(); if (s.length < 2) s = '0' + s; if (/^[A-F]/.test(s)) s = '0' + s; return s + 'h'; };
  const pick2 = () => { const a = pick(FG); let b = pick(FG); while (b === a) b = pick(FG); return [a, b]; };
  const attrOf = (fg, bg) => (bg << 4) | fg;
  function randAttr() { const fg = pick(FG); if (Math.random() < 0.25) { const bg = ri(1, 7); if (bg !== fg) return attrOf(fg, bg); } return fg; }
  const attrDesc = a => ((a >> 4) ? 'texto ' + cname(a & 15) + ' sobre fondo ' + cname(a >> 4) : cname(a & 15) + ' sobre fondo negro');
  const CHARS = ['*', '#', 'A', 'X', '+', 'o', '=', 'Z', 'H', 'O'];
  const WORDS = ['HOLA', 'ARQUI', 'CODIGO', 'PANTALLA', 'VIDEO', 'MODO', 'TEXTO', 'INTEL', 'BOOT', 'REGISTRO'];

  /* ---------- screens ---------- */
  const newScreen = mode => ({ mode, chars: new Uint8Array(2000).fill(0x20), attrs: new Uint8Array(2000).fill(0x07), gfx: new Uint8Array(64000) });
  function put(sc, mode, c, r, ch, at) { if (mode === 'text') { sc.chars[r * 80 + c] = ch; sc.attrs[r * 80 + c] = at; } else sc.gfx[r * 320 + c] = at; }

  /* ---------- program text ---------- */
  const SKELETON = ["format binary as 'img'", 'org 7C00h', 'mov ax, cs', 'mov ds, ax', '', '; --- tu código aquí ---', '', '', '', 'jmp $', '; --- tus datos (db) aquí, si los necesitas ---', '', 'times 510-($-$$) db 0', 'dw 0AA55h'].join('\n');
  function prog(mode, body, data) {
    const init = mode === 'text' ? ['mov ax, 3', 'int 10h', 'mov ax, 0b800h', 'mov es, ax'] : ['mov ax, 13h', 'int 10h', 'mov ax, 0a000h', 'mov es, ax'];
    return ["format binary as 'img'", 'org 7C00h', 'mov ax, cs', 'mov ds, ax', '', ...init, '', ...body, '', 'jmp $', ...(data || []), 'times 510-($-$$) db 0', 'dw 0AA55h'].join('\n');
  }
  const stepAsm = s => (s === 1 ? 'inc di' : s === -1 ? 'dec di' : s > 0 ? 'add di, ' + s : 'sub di, ' + (-s));
  const store = mode => (mode === 'text' ? 'mov [es:di], ax' : 'mov [es:di], al');
  const loopLines = (mode, n, step) => ['mov cx, ' + n, '@@:', store(mode), stepAsm(step), 'loop @b'];

  const CHEAT = {
    text: [
      'Modo texto 80×25: mov ax, 3 / int 10h. Memoria de video en B800h: mov ax, 0b800h / mov es, ax.',
      'Cada celda ocupa 2 bytes: carácter y atributo. Una fila = 80 × 2 = 160 bytes. Posición (columna, fila): DI = 160*fila + columna*2.',
      'Pasos de DI: derecha +2 · izquierda −2 · abajo +160 · arriba −160 · diagonales: abajo-derecha +162, abajo-izquierda +158, arriba-derecha −158, arriba-izquierda −162.',
      'mov [es:di], ax escribe AL = carácter y AH = atributo. Atributo = fondo (4 bits altos) y texto (4 bits bajos).',
      'Colores: 0 negro · 1 azul · 2 verde · 3 cian · 4 rojo · 5 magenta · 6 marrón · 7 gris claro · 9 azul claro · 0Ah verde claro · 0Ch rojo claro · 0Eh amarillo · 0Fh blanco. Fondo azul = 10h, verde = 20h, rojo = 40h.',
      'Dígito → carácter: sumar 30h. Preguntas de paridad: shr al, 1 deja el bit 0 en CF (jc = impar) o test al, 1 (jnz = impar).'
    ],
    gfx: [
      'Modo gráfico 13h: mov ax, 13h / int 10h. Memoria de video en A000h: mov ax, 0a000h / mov es, ax. 320 × 200 píxeles.',
      'Cada píxel ocupa 1 byte (su color). Una fila = 320 bytes. Posición (x, y): DI = 320*y + x.',
      'Pasos de DI: derecha +1 · izquierda −1 · abajo +320 · arriba −320 · diagonales: abajo-derecha +321, abajo-izquierda +319, arriba-derecha −319, arriba-izquierda −321.',
      'mov [es:di], al pinta 1 píxel; mov [es:di], eax pinta 4 píxeles de golpe (4 bytes seguidos).',
      'Colores: 0 negro · 1 azul · 2 verde · 3 cian · 4 rojo · 5 magenta · 6 marrón · 7 gris claro · 9 azul claro · 0Ah verde claro · 0Ch rojo claro · 0Eh amarillo · 0Fh blanco.',
      'Tras un ciclo que escribe una fila de w píxeles, DI queda w posiciones a la derecha: para pasar a la fila siguiente (misma columna inicial) suma 320 − w.'
    ]
  };

  function stepWhy(mode, dx, dy) {
    const m = M[mode]; const p = [];
    if (dy) p.push((dy > 0 ? 'bajar una fila = +' : 'subir una fila = −') + m.row);
    if (dx) p.push((dx > 0 ? 'una ' + m.unit + ' a la derecha = +' : 'una ' + m.unit + ' a la izquierda = −') + m.cell);
    const t = stepOf(mode, dx, dy);
    return p.join(', ') + ' ⇒ ' + (t > 0 ? 'add di, ' : 'sub di, ') + Math.abs(t);
  }
  function startWhy(mode, c, r) { const m = M[mode]; return 'Inicio: DI = ' + m.expr(c, r) + ' = ' + (m.row * r + m.cell * c) + (mode === 'text' ? ' (fila × 160 + columna × 2)' : ' (y × 320 + x)') + '.'; }
  const posTxt = (mode, c, r) => (mode === 'text' ? '(columna ' + c + ', fila ' + r + ')' : '(x = ' + c + ', y = ' + r + ')');

  /* ---------- placement ---------- */
  const lineOffs = (dx, dy, n) => Array.from({ length: n }, (_, i) => [dx * i, dy * i]);
  function fit(mode, offs, margin) {
    const m = M[mode]; let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    offs.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    const cl = margin - x0, ch = m.W - 1 - margin - x1, rl = margin - y0, rh = m.H - 1 - margin - y1;
    if (cl > ch || rl > rh) return null;
    return { c: ri(cl, ch), r: ri(rl, rh) };
  }
  const lenFor = (mode, dx, dy) => (mode === 'text' ? (dy ? ri(3, 10) : ri(5, 30)) : (dy ? ri(10, 60) : ri(20, 120)));
  const margin = mode => (mode === 'text' ? 1 : 6);

  function mk(o) {
    const ex = Object.assign({ id: ++uid, type: 'program', skeleton: SKELETON, cheat: CHEAT[o.mode], limit: LIMIT }, o);
    ex.grade = src => grade(ex, src);
    return ex;
  }
  const modeName = mode => (mode === 'text' ? 'modo texto' : 'modo gráfico 13h');

  /* ================= family 1: one straight line ================= */
  function fMove(mode) {
    const m = M[mode];
    for (;;) {
      const key = pick(KEYS); const [dx, dy, dn] = DIRS[key]; const n = lenFor(mode, dx, dy);
      const pos = fit(mode, lineOffs(dx, dy, n), margin(mode)); if (!pos) continue;
      const { c, r } = pos; const sc = newScreen(mode); const step = stepOf(mode, dx, dy);
      let prompt, body, hint;
      if (mode === 'text') {
        const ch = pick(CHARS), at = randAttr();
        for (let i = 0; i < n; i++) put(sc, mode, c + dx * i, r + dy * i, ch.charCodeAt(0), at);
        prompt = 'En modo texto, muestra ' + n + ' caracteres «' + ch + '» ' + dn + ', a partir de la posición ' + posTxt(mode, c, r) + ', con ' + attrDesc(at) + '.';
        body = ['mov di, ' + m.expr(c, r), 'mov cx, ' + n, "mov al, '" + ch + "'", 'mov ah, ' + hx(at), '@@:', store(mode), stepAsm(step), 'loop @b'];
        hint = startWhy(mode, c, r) + ' Para ir ' + dn + ': ' + stepWhy(mode, dx, dy) + '. Atributo = ' + hx(at) + '.';
      } else {
        const col = pick(FG);
        for (let i = 0; i < n; i++) put(sc, mode, c + dx * i, r + dy * i, 0, col);
        prompt = 'En modo gráfico 13h, pinta ' + n + ' píxeles de color ' + cname(col) + ' ' + dn + ', a partir de la posición ' + posTxt(mode, c, r) + '.';
        body = ['mov di, ' + m.expr(c, r), 'mov cx, ' + n, 'mov al, ' + hx(col), '@@:', store(mode), stepAsm(step), 'loop @b'];
        hint = startWhy(mode, c, r) + ' Para ir ' + dn + ': ' + stepWhy(mode, dx, dy) + '. Color ' + cname(col) + ' = ' + hx(col) + '.';
      }
      return mk({ cat: 'v4move', mode, title: 'Mover el puntero · ' + modeName(mode), prompt, expected: sc, solution: prog(mode, body), hint });
    }
  }

  /* ================= family 2: two segments (the pointer must be re-aimed) ================= */
  function fPath(mode) {
    const m = M[mode];
    for (let tries = 0; tries < 400; tries++) {
      const k1 = pick(KEYS); let k2 = pick(KEYS); if (k2 === k1 || opposite(k1, k2)) continue;
      const [dx1, dy1, n1name] = DIRS[k1], [dx2, dy2, n2name] = DIRS[k2];
      const n1 = mode === 'text' ? ri(3, 9) : ri(15, 50), n2 = mode === 'text' ? ri(3, 9) : ri(15, 50);
      const offs = lineOffs(dx1, dy1, n1); const lx = dx1 * (n1 - 1), ly = dy1 * (n1 - 1);
      for (let i = 1; i <= n2; i++) offs.push([lx + dx2 * i, ly + dy2 * i]);
      const pos = fit(mode, offs, margin(mode)); if (!pos) continue;
      const { c, r } = pos; const sc = newScreen(mode); const s1 = stepOf(mode, dx1, dy1), s2 = stepOf(mode, dx2, dy2);
      let prompt, body, hint;
      if (mode === 'text') {
        const ch = pick(CHARS), at = randAttr();
        offs.forEach(([x, y]) => put(sc, mode, c + x, r + y, ch.charCodeAt(0), at));
        prompt = 'En modo texto, dibuja un camino con el carácter «' + ch + '» (' + attrDesc(at) + '): primero ' + n1 + ' caracteres ' + n1name + ' desde ' + posTxt(mode, c, r) + ' y, sin dejar huecos, desde el último carácter dibujado otros ' + n2 + ' ' + n2name + '.';
        body = ['mov di, ' + m.expr(c, r), 'mov al, \'' + ch + '\'', 'mov ah, ' + hx(at), ...loopLines(mode, n1, s1), s2 - s1 > 0 ? 'add di, ' + (s2 - s1) : 'sub di, ' + (s1 - s2), ...loopLines(mode, n2, s2)];
      } else {
        const col = pick(FG);
        offs.forEach(([x, y]) => put(sc, mode, c + x, r + y, 0, col));
        prompt = 'En modo gráfico 13h, dibuja un camino de color ' + cname(col) + ': primero ' + n1 + ' píxeles ' + n1name + ' desde ' + posTxt(mode, c, r) + ' y, sin dejar huecos, desde el último píxel dibujado otros ' + n2 + ' ' + n2name + '.';
        body = ['mov di, ' + m.expr(c, r), 'mov al, ' + hx(col), ...loopLines(mode, n1, s1), s2 - s1 > 0 ? 'add di, ' + (s2 - s1) : 'sub di, ' + (s1 - s2), ...loopLines(mode, n2, s2)];
      }
      hint = startWhy(mode, c, r) + ' Tramo 1: ' + stepWhy(mode, dx1, dy1) + '. Tramo 2: ' + stepWhy(mode, dx2, dy2) + '. Ojo: al acabar el primer ciclo DI ya avanzó UNA VEZ de más (apunta a la celda siguiente a la última): corrígelo restando el paso 1 y sumando el paso 2 (' + (s2 - s1 > 0 ? 'add di, ' : 'sub di, ') + Math.abs(s2 - s1) + '), o reposiciona DI con una expresión nueva.';
      return mk({ cat: 'v4path', mode, title: 'Camino de dos tramos · ' + modeName(mode), prompt, expected: sc, solution: prog(mode, body), hint });
    }
    return fMove(mode);
  }

  /* ================= family 3: an array drawn along a direction ================= */
  function fArr(mode) {
    const m = M[mode]; const lab = pick(['num', 'datos', 'arr', 'vec']);
    for (;;) {
      const key = pick(KEYS); const [dx, dy, dn] = DIRS[key]; const k = ri(5, 9);
      const pos = fit(mode, lineOffs(dx, dy, k), margin(mode)); if (!pos) continue;
      const { c, r } = pos; const step = stepOf(mode, dx, dy); const sc = newScreen(mode);
      const rule = mode === 'gfx' ? pick(['parity', 'threshold', 'value']) : pick(['parity', 'threshold']);
      const K = ri(3, 6); let vals;
      if (rule === 'value') vals = Array.from({ length: k }, () => pick([1, 2, 3, 4, 5, 9, 10, 12, 14, 15]));
      else { do { vals = Array.from({ length: k }, () => ri(0, 9)); } while (!(vals.some(v => (rule === 'parity' ? v % 2 : v > K)) && vals.some(v => !(rule === 'parity' ? v % 2 : v > K)))); }
      const [A, B] = pick2();                       // A: odd / greater, B: even / the rest
      const data = [lab + ' db ' + vals.join(',')];
      const first = [], tail = [];
      vals.forEach((v, i) => {
        const hi = rule === 'parity' ? v % 2 === 1 : v > K;
        const val = rule === 'value' ? v : (hi ? A : B);
        put(sc, mode, c + dx * i, r + dy * i, mode === 'text' ? 0x30 + v : 0, val);
      });
      const who = rule === 'parity' ? ['impares', 'pares'] : ['mayores que ' + K, 'menores o iguales que ' + K];
      let prompt, body, hint;
      const common = 'mov di, ' + m.expr(c, r);
      if (mode === 'text') {
        prompt = 'El arreglo «' + lab + ' db ' + vals.join(',') + '» está en memoria. Muestra cada elemento como un DÍGITO (carácter ASCII), uno por celda, ' + dn + ' a partir de ' + posTxt(mode, c, r) + '. Los ' + who[0] + ' en ' + cname(A) + ' y los ' + who[1] + ' en ' + cname(B) + '.';
        const sel = rule === 'parity'
          ? ['mov ah, ' + hx(B), 'shr al, 1', 'jnc sigue', 'mov ah, ' + hx(A)]
          : ['mov ah, ' + hx(B), 'cmp al, ' + K, 'jbe sigue', 'mov ah, ' + hx(A)];
        body = [common, 'mov cx, ' + k, 'mov si, ' + lab, '@@:', 'mov al, [si]', ...sel, 'sigue:', 'mov al, [si]', 'add al, 30h', store(mode), stepAsm(step), 'inc si', 'loop @b'];
        hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. Atributos: ' + cname(A) + ' = ' + hx(A) + ', ' + cname(B) + ' = ' + hx(B) + '. El dígito se convierte en carácter sumando 30h. ' + (rule === 'parity' ? 'Paridad: shr al, 1 deja el bit 0 en CF (CF = 1 ⇒ impar); como shr destruye AL, vuelve a leer [si] antes de escribir.' : 'Compara con cmp al, ' + K + ' y salta con jbe/ja; recarga AL antes de sumar 30h si lo modificaste.');
      } else {
        const sel = rule === 'value' ? ['mov al, [si]'] : rule === 'parity'
          ? ['mov al, [si]', 'shr al, 1', 'mov al, ' + hx(B), 'jnc sigue', 'mov al, ' + hx(A), 'sigue:']
          : ['mov al, [si]', 'cmp al, ' + K, 'mov al, ' + hx(B), 'jbe sigue', 'mov al, ' + hx(A), 'sigue:'];
        prompt = rule === 'value'
          ? 'El arreglo «' + lab + ' db ' + vals.join(',') + '» contiene colores. Pinta un píxel por elemento, ' + dn + ' a partir de ' + posTxt(mode, c, r) + ', cada uno del color indicado por el valor del elemento.'
          : 'El arreglo «' + lab + ' db ' + vals.join(',') + '» está en memoria. Pinta un píxel por elemento, ' + dn + ' a partir de ' + posTxt(mode, c, r) + ': los ' + who[0] + ' en ' + cname(A) + ' y los ' + who[1] + ' en ' + cname(B) + '.';
        body = [common, 'mov cx, ' + k, 'mov si, ' + lab, '@@:', ...sel, store(mode), stepAsm(step), 'inc si', 'loop @b'];
        hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. ' + (rule === 'value' ? 'El valor leído con mov al, [si] ya es el color.' : 'Colores: ' + cname(A) + ' = ' + hx(A) + ', ' + cname(B) + ' = ' + hx(B) + '. mov no modifica las banderas: puedes poner el color DESPUÉS de shr/cmp y saltar con jnc/jbe.');
      }
      return mk({ cat: 'v4arr', mode, title: 'Recorrer un arreglo · ' + modeName(mode), prompt, expected: sc, solution: prog(mode, body, data), hint, data: data[0] });
    }
  }

  /* ================= family 4: rectangles, frames, stairs, bands ================= */
  function rectAsm(mode, w, h, lab) {
    const m = M[mode];
    return ['mov dx, ' + h, lab + ':', 'mov cx, ' + w, '@@:', store(mode), stepAsm(m.cell), 'loop @b', 'add di, ' + (m.row - m.cell * w), 'dec dx', 'jnz ' + lab];
  }
  function fRect(mode) {
    const m = M[mode]; const kind = pick(['fill', 'frame', 'stairs', 'bands']);
    const text = mode === 'text'; const sc = newScreen(mode);
    const paint = (c, r, ch, v) => put(sc, mode, c, r, ch, v);
    let w, h, pos, prompt, body, hint;
    if (kind === 'fill') {
      w = text ? ri(4, 16) : ri(8, 40); h = text ? ri(2, 7) : ri(5, 25);
      pos = fit(mode, [[0, 0], [w - 1, h - 1]], margin(mode)); const { c, r } = pos;
      if (text) {
        const ch = pick(CHARS), at = randAttr();
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) paint(c + x, r + y, ch.charCodeAt(0), at);
        prompt = 'En modo texto, rellena un rectángulo de ' + w + ' columnas por ' + h + ' filas con el carácter «' + ch + '» (' + attrDesc(at) + '). Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.';
        body = ['mov di, ' + m.expr(c, r), "mov al, '" + ch + "'", 'mov ah, ' + hx(at), ...rectAsm(mode, w, h, 'fila')];
        hint = startWhy(mode, c, r) + ' Ciclo interno: ' + w + ' caracteres (DI avanza ' + w + '×2 = ' + 2 * w + '). Al terminar la fila hay que bajar a la fila siguiente y volver a la columna inicial: DI += 160 − ' + 2 * w + ' = ' + (160 - 2 * w) + '. Usa DX como contador de filas (LOOP ya usa CX). Atributo = ' + hx(at) + '.';
      } else {
        const col = pick(FG);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) paint(c + x, r + y, 0, col);
        prompt = 'En modo gráfico 13h, pinta de color ' + cname(col) + ' un rectángulo relleno de ' + w + ' píxeles de ancho por ' + h + ' de alto. Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.';
        body = ['mov di, ' + m.expr(c, r), 'mov al, ' + hx(col), ...rectAsm(mode, w, h, 'fila')];
        hint = startWhy(mode, c, r) + ' Ciclo interno: ' + w + ' píxeles (DI avanza ' + w + '). Al terminar la fila: DI += 320 − ' + w + ' = ' + (320 - w) + ' (baja una fila y vuelve a la columna inicial). Usa DX para contar filas porque LOOP usa CX. Color = ' + hx(col) + '.';
      }
    } else if (kind === 'frame') {
      w = text ? ri(5, 16) : ri(10, 60); h = text ? ri(3, 8) : ri(8, 40);
      pos = fit(mode, [[0, 0], [w - 1, h - 1]], margin(mode)); const { c, r } = pos;
      const ch = pick(CHARS), at = randAttr(), col = pick(FG); const v = text ? at : col;
      for (let x = 0; x < w; x++) { paint(c + x, r, ch.charCodeAt(0), v); paint(c + x, r + h - 1, ch.charCodeAt(0), v); }
      for (let y = 0; y < h; y++) { paint(c, r + y, ch.charCodeAt(0), v); paint(c + w - 1, r + y, ch.charCodeAt(0), v); }
      const set = text ? ["mov al, '" + ch + "'", 'mov ah, ' + hx(at)] : ['mov al, ' + hx(col)];
      body = [...set, 'mov di, ' + m.expr(c, r), ...loopLines(mode, w, m.cell), 'mov di, ' + m.expr(c, r + h - 1), ...loopLines(mode, w, m.cell), 'mov di, ' + m.expr(c, r), ...loopLines(mode, h, m.row), 'mov di, ' + m.expr(c + w - 1, r), ...loopLines(mode, h, m.row)];
      prompt = text
        ? 'En modo texto, dibuja el marco (solo el borde, sin relleno) de un rectángulo de ' + w + ' columnas por ' + h + ' filas con el carácter «' + ch + '» (' + attrDesc(at) + '). Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.'
        : 'En modo gráfico 13h, dibuja el marco (solo el borde, sin relleno) de un rectángulo de ' + w + ' píxeles de ancho por ' + h + ' de alto, de color ' + cname(col) + '. Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.';
      hint = startWhy(mode, c, r) + ' Son 4 lados: dos horizontales (' + w + ' celdas, paso +' + m.cell + ') y dos verticales (' + h + ' celdas, paso +' + m.row + '). Cada lado empieza en una esquina distinta: vuelve a cargar DI con la posición de cada esquina (el lado derecho empieza en la columna ' + (c + w - 1) + ' y el inferior en la fila ' + (r + h - 1) + ').';
    } else if (kind === 'stairs') {
      const n = text ? ri(3, 8) : ri(5, 20);
      pos = fit(mode, [[0, 0], [n - 1, n - 1]], margin(mode)); const { c, r } = pos;
      const ch = pick(CHARS), at = randAttr(), col = pick(FG);
      for (let i = 0; i < n; i++) for (let x = 0; x <= i; x++) paint(c + x, r + i, ch.charCodeAt(0), text ? at : col);
      const set = text ? ["mov al, '" + ch + "'", 'mov ah, ' + hx(at)] : ['mov al, ' + hx(col)];
      body = ['mov di, ' + m.expr(c, r), ...set, 'mov bx, 1', 'mov dx, ' + n, 'fila:', 'mov si, di', 'mov cx, bx', '@@:', store(mode), stepAsm(m.cell), 'loop @b', 'mov di, si', 'add di, ' + m.row, 'inc bx', 'dec dx', 'jnz fila'];
      prompt = text
        ? 'En modo texto, dibuja un triángulo escalonado de ' + n + ' filas con el carácter «' + ch + '» (' + attrDesc(at) + '): la fila 1 tiene 1 carácter, la fila 2 tiene 2, y así hasta ' + n + '. Todas las filas empiezan en la misma columna; la primera fila está en ' + posTxt(mode, c, r) + '.'
        : 'En modo gráfico 13h, dibuja un triángulo escalonado de ' + n + ' filas de color ' + cname(col) + ': la fila 1 tiene 1 píxel, la fila 2 tiene 2, y así hasta ' + n + '. Todas las filas empiezan en la misma columna; la primera fila está en ' + posTxt(mode, c, r) + '.';
      hint = startWhy(mode, c, r) + ' Necesitas un ciclo dentro de otro: el interno escribe i celdas (CX = BX, que crece en 1 cada fila) y el externo cuenta ' + n + ' filas (DX). Guarda el inicio de la fila en SI antes del ciclo interno (mov si, di) y al terminar vuelve a él y baja: mov di, si / add di, ' + m.row + '.';
    } else {
      const bh = text ? ri(1, 3) : ri(4, 10); w = text ? ri(10, 30) : ri(20, 60); h = bh * 3;
      pos = fit(mode, [[0, 0], [w - 1, h - 1]], margin(mode)); const { c, r } = pos;
      const cols = text ? shuffle([1, 2, 3, 4, 5, 6, 7]).slice(0, 3) : shuffle(FG).slice(0, 3);
      for (let b = 0; b < 3; b++) for (let y = 0; y < bh; y++) for (let x = 0; x < w; x++) paint(c + x, r + b * bh + y, 0x20, text ? cols[b] << 4 : cols[b]);
      body = ['mov di, ' + m.expr(c, r)];
      cols.forEach((v, b) => { body.push(...(text ? ['mov al, 20h', 'mov ah, ' + hx(v << 4)] : ['mov al, ' + hx(v)]), ...rectAsm(mode, w, bh, 'franja' + (b + 1))); });
      const names = cols.map(cname);
      prompt = text
        ? 'En modo texto, dibuja una bandera de 3 franjas horizontales de ' + w + ' columnas de ancho y ' + bh + (bh === 1 ? ' fila' : ' filas') + ' de alto cada una, una debajo de otra, de arriba abajo con FONDO ' + names[0] + ', ' + names[1] + ' y ' + names[2] + ' (usa el carácter espacio). Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.'
        : 'En modo gráfico 13h, dibuja una bandera de 3 franjas horizontales de ' + w + ' píxeles de ancho y ' + bh + ' de alto cada una, una debajo de otra, de colores ' + names[0] + ', ' + names[1] + ' y ' + names[2] + ' (de arriba abajo). Su esquina superior izquierda está en ' + posTxt(mode, c, r) + '.';
      hint = startWhy(mode, c, r) + ' Cada franja es un rectángulo relleno. Al terminar una franja DI queda al inicio de la fila siguiente: la franja de abajo empieza justo ahí, solo hay que cambiar el color. ' + (text ? 'En el atributo el fondo va en los 4 bits ALTOS: fondo ' + names[0] + ' = ' + hx(cols[0] << 4) + ', ' + names[1] + ' = ' + hx(cols[1] << 4) + ', ' + names[2] + ' = ' + hx(cols[2] << 4) + '.' : 'Colores: ' + cols.map((v, i) => names[i] + ' = ' + hx(v)).join(', ') + '.');
    }
    return mk({ cat: 'v4rect', mode, title: { fill: 'Rectángulo relleno', frame: 'Marco de rectángulo', stairs: 'Triángulo escalonado', bands: 'Bandera de 3 franjas' }[kind] + ' · ' + modeName(mode), prompt, expected: sc, solution: prog(mode, body), hint });
  }

  /* ================= family 5: color that changes while the pointer moves ================= */
  function fColor(mode) {
    const m = M[mode];
    for (;;) {
      const key = pick(KEYS); const [dx, dy, dn] = DIRS[key]; const step = stepOf(mode, dx, dy);
      const sc = newScreen(mode); let n, kind, body, prompt, hint, data, c, r;
      if (mode === 'text') {
        const word = pick(WORDS); n = word.length; kind = pick(['const', 'alt', 'inc']);
        const pos = fit(mode, lineOffs(dx, dy, n), 1); if (!pos) continue; c = pos.c; r = pos.r;
        data = ['msg db \'' + word + '\''];
        const head = ['mov di, ' + m.expr(c, r), 'mov cx, ' + n, 'mov si, msg'];
        if (kind === 'const') {
          const at = randAttr(); [...word].forEach((ch, i) => put(sc, mode, c + dx * i, r + dy * i, ch.charCodeAt(0), at));
          prompt = 'La cadena «msg db \'' + word + '\'» está en memoria. Muéstrala ' + dn + ' a partir de ' + posTxt(mode, c, r) + ', una letra por celda, con ' + attrDesc(at) + '.';
          body = [...head, 'mov ah, ' + hx(at), '@@:', 'mov al, [si]', store(mode), stepAsm(step), 'inc si', 'loop @b'];
          hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. Atributo = ' + hx(at) + ' (AH no cambia durante el ciclo).';
        } else if (kind === 'alt') {
          const [A, B] = pick2(); [...word].forEach((ch, i) => put(sc, mode, c + dx * i, r + dy * i, ch.charCodeAt(0), i % 2 ? B : A));
          prompt = 'La cadena «msg db \'' + word + '\'» está en memoria. Muéstrala ' + dn + ' a partir de ' + posTxt(mode, c, r) + ', alternando el color: la 1.ª letra en ' + cname(A) + ', la 2.ª en ' + cname(B) + ', la 3.ª en ' + cname(A) + ', y así sucesivamente.';
          body = [...head, 'mov ah, ' + hx(A), '@@:', 'mov al, [si]', store(mode), stepAsm(step), 'inc si', 'xor ah, ' + hx(A ^ B), 'loop @b'];
          hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. ' + cname(A) + ' = ' + hx(A) + ', ' + cname(B) + ' = ' + hx(B) + '. Truco: xor ah, ' + hx(A ^ B) + ' cambia el atributo de uno al otro en cada vuelta (' + hx(A) + ' xor ' + hx(A ^ B) + ' = ' + hx(B) + ' y viceversa).';
        } else {
          const s0 = ri(1, 15 - n + 1); [...word].forEach((ch, i) => put(sc, mode, c + dx * i, r + dy * i, ch.charCodeAt(0), s0 + i));
          prompt = 'La cadena «msg db \'' + word + '\'» está en memoria. Muéstrala ' + dn + ' a partir de ' + posTxt(mode, c, r) + ', una letra por celda. El atributo de la 1.ª letra es ' + hx(s0) + ' y el de cada letra siguiente es una unidad mayor que el de la anterior.';
          body = [...head, 'mov ah, ' + hx(s0), '@@:', 'mov al, [si]', store(mode), stepAsm(step), 'inc si', 'inc ah', 'loop @b'];
          hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. AH guarda el atributo: inc ah después de cada letra.';
        }
      } else {
        n = ri(10, 50); kind = pick(['inc', 'alt']);
        const pos = fit(mode, lineOffs(dx, dy, n), 6); if (!pos) continue; c = pos.c; r = pos.r;
        if (kind === 'inc') {
          const s0 = ri(16, 200);
          for (let i = 0; i < n; i++) put(sc, mode, c + dx * i, r + dy * i, 0, s0 + i);
          prompt = 'En modo gráfico 13h, pinta ' + n + ' píxeles ' + dn + ' a partir de ' + posTxt(mode, c, r) + '. El primero tiene el color ' + s0 + ' (' + hx(s0) + ') y cada píxel siguiente tiene un color una unidad mayor que el anterior.';
          body = ['mov di, ' + m.expr(c, r), 'mov cx, ' + n, 'mov al, ' + hx(s0), '@@:', store(mode), stepAsm(step), 'inc al', 'loop @b'];
          hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. AL es el color: inc al después de cada píxel.';
        } else {
          const [A, B] = pick2();
          for (let i = 0; i < n; i++) put(sc, mode, c + dx * i, r + dy * i, 0, i % 2 ? B : A);
          prompt = 'En modo gráfico 13h, pinta ' + n + ' píxeles ' + dn + ' a partir de ' + posTxt(mode, c, r) + ', alternando el color: el 1.º en ' + cname(A) + ', el 2.º en ' + cname(B) + ', el 3.º en ' + cname(A) + ', y así sucesivamente.';
          body = ['mov di, ' + m.expr(c, r), 'mov cx, ' + n, 'mov al, ' + hx(A), '@@:', store(mode), stepAsm(step), 'xor al, ' + hx(A ^ B), 'loop @b'];
          hint = startWhy(mode, c, r) + ' Paso: ' + stepWhy(mode, dx, dy) + '. ' + cname(A) + ' = ' + hx(A) + ', ' + cname(B) + ' = ' + hx(B) + '. xor al, ' + hx(A ^ B) + ' alterna entre los dos colores.';
        }
      }
      return mk({ cat: 'v4color', mode, title: (mode === 'text' ? 'Cadena con atributos' : 'Colores que cambian') + ' · ' + modeName(mode), prompt, expected: sc, solution: prog(mode, body, data), hint, data: data ? data[0] : null });
    }
  }

  /* ================= grading by execution ================= */
  const blank = (ch, at) => ((ch === 0x20 || ch === 0) ? { v: false, k: 0x20 * 256 + (at & 0xF0) } : { v: true, k: ch * 256 + at });
  const chTxt = ch => (ch >= 33 && ch < 127 ? '«' + String.fromCharCode(ch) + '»' : 'código ' + hx(ch));
  function cellTxt(ch, at) { const b = blank(ch, at); if (!b.v) return (at & 0xF0) ? 'espacio con fondo ' + cname((at >> 4) & 15) : 'vacío'; return chTxt(ch) + ' con atributo ' + hx(at) + ' (' + attrDesc(at) + ')'; }
  function diff(mode, exp, got) {
    const res = { total: 0, missing: 0, extra: 0, wrong: 0, list: [] };
    const n = mode === 'text' ? 2000 : 64000;
    for (let i = 0; i < n; i++) {
      let a, b, ea, gb;
      if (mode === 'text') { a = blank(exp.chars[i], exp.attrs[i]); b = blank(got.chars[i], got.attrs[i]); if (a.k === b.k) continue; }
      else { a = { v: exp.gfx[i] !== 0, k: exp.gfx[i] }; b = { v: got.gfx[i] !== 0, k: got.gfx[i] }; if (a.k === b.k) continue; }
      res.total++;
      if (a.v && !b.v) res.missing++; else if (!a.v && b.v) res.extra++; else if (a.v && b.v) res.wrong++; else res.wrong++;
      if (res.list.length < 10) {
        const w = mode === 'text' ? 80 : 320, c = i % w, r = Math.floor(i / w);
        const di = mode === 'text' ? 160 * r + 2 * c : i;
        res.list.push({ c, r, di, exp: mode === 'text' ? cellTxt(exp.chars[i], exp.attrs[i]) : (exp.gfx[i] ? 'color ' + exp.gfx[i] + ' (' + cname(exp.gfx[i]) + ')' : 'negro (sin pintar)'), got: mode === 'text' ? cellTxt(got.chars[i], got.attrs[i]) : (got.gfx[i] ? 'color ' + got.gfx[i] + ' (' + cname(got.gfx[i]) + ')' : 'negro (sin pintar)') });
      }
    }
    return res;
  }
  function diffScreen(mode, exp, got) {
    const sc = newScreen(mode);
    if (mode === 'text') {
      for (let i = 0; i < 2000; i++) {
        const a = blank(exp.chars[i], exp.attrs[i]), b = blank(got.chars[i], got.attrs[i]);
        if (a.k !== b.k) { sc.chars[i] = 0x58; sc.attrs[i] = 0x4F; } else if (a.v) { sc.chars[i] = 0x2E; sc.attrs[i] = 0x0A; }
      }
    } else {
      for (let i = 0; i < 64000; i++) if (exp.gfx[i] && exp.gfx[i] === got.gfx[i]) sc.gfx[i] = 2;
      for (let i = 0; i < 64000; i++) if (exp.gfx[i] !== got.gfx[i]) {
        const x = i % 320, y = Math.floor(i / 320);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && xx < 320 && yy >= 0 && yy < 200) sc.gfx[yy * 320 + xx] = 12; }
      }
    }
    return sc;
  }
  function grade(ex, src) {
    const r = Emu.runSource(src, { maxSteps: ex.limit || LIMIT });
    if (!r.prog.ok) return { ok: false, kind: 'asm', msg: 'No ensambla' + (r.prog.line != null ? ' (línea ' + (r.prog.line + 1) + ')' : '') + ': ' + r.prog.error + '. Recuerda que el simulador no soporta push/pop, call/ret, mul/div, rep ni instrucciones de cadena (lodsb, stosb…).' };
    const tr = r.trace, hh = tr.halted; const sc = Emu.screenAt(tr, tr.steps.length); const out = { screen: sc, steps: tr.steps.length };
    if (hh.reason === 'error') return Object.assign(out, { ok: false, kind: 'runtime', msg: 'Error al ejecutar: ' + hh.msg });
    if (hh.reason === 'noins') return Object.assign(out, { ok: false, kind: 'noend', msg: hh.msg });
    if (hh.reason === 'limit') return Object.assign(out, { ok: false, kind: 'limit', msg: 'Tu programa no termina (pasó de ' + (ex.limit || LIMIT) + ' instrucciones): ¿un ciclo infinito? ¿CX = 0 antes de un LOOP (da 65536 vueltas)? ¿falta decrementar el contador de un salto condicional?' });
    if (ex.mode === 'gfx' && sc.mode !== 'gfx') return Object.assign(out, { ok: false, kind: 'mode', msg: 'No fijaste el modo gráfico: faltan mov ax, 13h / int 10h (sin ellos la pantalla sigue en modo texto y lo que escribes en A000h no se ve).' });
    if (ex.mode === 'text' && sc.mode !== 'text') return Object.assign(out, { ok: false, kind: 'mode', msg: 'Este ejercicio es en modo texto, pero tu programa activó el modo gráfico 13h.' });
    const d = diff(ex.mode, ex.expected, sc);
    if (d.total === 0) return Object.assign(out, { ok: true, kind: 'ok', msg: 'Tu pantalla coincide exactamente con la esperada.', diff: d });
    const unit = ex.mode === 'text' ? 'celdas' : 'píxeles';
    return Object.assign(out, { ok: false, kind: 'diff', diff: d, diffScreen: diffScreen(ex.mode, ex.expected, sc), msg: 'La pantalla no coincide: ' + d.total + ' ' + unit + ' distintas (' + d.missing + ' que faltan, ' + d.extra + ' que sobran, ' + d.wrong + ' con otro ' + (ex.mode === 'text' ? 'carácter o atributo' : 'color') + ').' });
  }

  /* ================= the two exam questions from the photos ================= */
  const EXAM_Q3 = {
    mode: 'text', digits: [3, 4, 8, 7, 2, 6, 1, 5],
    source: ["format binary as 'img'", 'org 7C00h', 'mov ax, cs', 'mov ds, ax', '', 'mov ax, 3', 'int 10h', '', 'mov ax, 0b800h', 'mov es, ax', '', 'mov di, 160*12+37*2', 'mov cx, 8', 'mov si, num', '@@:', 'mov ah, 01h', 'mov al, [si]', 'shr al, 1', 'jc otro', 'mov ah, 02h', 'otro:', 'mov al, [si]', 'add al, 30h', 'mov [es:di], ax', 'sub di, 162', 'inc si', 'loop @b', '', 'jmp $', 'num db 3,4,8,7,2,6,1,5', 'times 510-($-$$) db 0', 'dw 0AA55h'].join('\n')
  };
  const EXAM_Q4 = {
    source: ["format binary as 'img'", 'org 7C00h', 'mov ax, cs', 'mov ds, ax', '', 'mov ax, 13h', 'int 10h', '', 'mov ax, 0a000h', 'mov es, ax', '', 'mov di, 320*100+160', '', 'mov eax, 01010101h', 'mov ebx, 04040202h', 'mov edx, 02020404h', 'mov cx, 3', '@@:', 'mov [es:di], eax', 'mov [es:di+318], ebx', 'mov [es:di+322], edx', 'add di, 640', 'loop @b', '', 'jmp $', 'times 510-($-$$) db 0', 'dw 0AA55h'].join('\n')
  };

  /* ================= registration ================= */
  const FAMS = { v4move: fMove, v4path: fPath, v4arr: fArr, v4rect: fRect, v4color: fColor };
  const MAKERS = {};
  Object.keys(FAMS).forEach(k => { MAKERS[k] = () => Object.assign(FAMS[k](pick(['text', 'gfx'])), { cat: k }); });
  const mixed = mode => () => pick(Object.keys(FAMS).map(k => FAMS[k]))(mode);
  MAKERS.v4text = () => Object.assign(mixed('text')(), { cat: 'v4text' });
  MAKERS.v4gfx = () => Object.assign(mixed('gfx')(), { cat: 'v4gfx' });
  MAKERS.v4any = () => Object.assign(mixed(pick(['text', 'gfx']))(), { cat: 'v4any' });
  Object.assign(Ex.MAKERS, MAKERS);

  const E4 = { MAKERS, FAMS, grade, diff, SKELETON, EXAM_Q3, EXAM_Q4, CHEAT, LIMIT, prog, hx, cname };
  if (isNode) module.exports = E4; else root.Ex4 = E4;
})(typeof window !== 'undefined' ? window : globalThis);
