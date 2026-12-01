/* 盲棋（揭棋）原型引擎：仅用于演示走法与界面，非生产代码 */
var CELL = 56, OX = 56, OY = 56; // 棋盘 9 列 × 10 行；格宽随屏幕宽度计算（最大 56）
function computeSize() {
  // 棋盘尽量大：受可用宽度和屏幕高度限制，格宽最大 84；四周留边 0.8 格。
  // 高度按“棋盘上沿到屏幕底部”实际剩余的空间算：标题行和提示横幅占了多少，棋盘就缩多少，保证 9 列 10 行全部格点在一屏内。
  var m = document.querySelector('main'), mw = m ? m.clientWidth : 700;
  var B = document.getElementById('board');
  var top = B.getBoundingClientRect().top + (window.pageYOffset || 0);
  var hLimit = (window.innerHeight - top - 10) / 10.6; // 棋盘高 = 9 格 + 上下留边各 0.8 格 = 10.6 格
  CELL = Math.max(28, Math.floor(Math.min(84, mw / 9.6, hLimit))); OX = OY = Math.round(CELL * 0.8);
  B.style.width = (8 * CELL + 2 * OX) + 'px'; B.style.height = (9 * CELL + 2 * OY) + 'px';
  B.style.setProperty('--pc', Math.round(CELL * 0.9) + 'px'); B.style.setProperty('--cell', CELL + 'px');
}
function relayout() { computeSize(); drawGrid(); if (board) render(); }
var NAMES = { r: {K:'帥',A:'仕',B:'相',N:'傌',R:'俥',C:'炮',P:'兵'}, b: {K:'將',A:'士',B:'象',N:'馬',R:'車',C:'砲',P:'卒'} };
var TYPE_CN = {K:'将帅',A:'士',B:'象',N:'马',R:'车',C:'炮',P:'兵卒'};
var START = [ // [col,row(红方视角，红在下 row 9),type]
  [0,9,'R'],[1,9,'N'],[2,9,'B'],[3,9,'A'],[5,9,'A'],[6,9,'B'],[7,9,'N'],[8,9,'R'],
  [1,7,'C'],[7,7,'C'],[0,6,'P'],[2,6,'P'],[4,6,'P'],[6,6,'P'],[8,6,'P']
];
var board, turn, selected, lastMove, moveLog, captured, gameOver;
var mode = qs('mode') === 'ai' ? 'ai' : 'online';
var ME = 'r', OPP = 'b';
var OPP_NAME = mode === 'ai' ? '电脑' : 'li_xiaoming';

function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function at(c, r) { return (c < 0 || c > 8 || r < 0 || r > 9) ? undefined : board[r][c]; }
function setupInitial() {
  board = []; for (var r = 0; r < 10; r++) { board.push([null,null,null,null,null,null,null,null,null]); }
  ['r','b'].forEach(function (side) {
    var pool = shuffle(START.map(function (s) { return s[2]; }));
    START.forEach(function (s, i) {
      var c = s[0], r = side === 'r' ? s[1] : 9 - s[1];
      board[r][c] = { side: side, hidden: true, as: s[2], real: pool[i] };
    });
    board[side === 'r' ? 9 : 0][4] = { side: side, hidden: false, as: 'K', real: 'K' };
  });
}
function etype(p) { return p.hidden ? p.as : p.real; }
function inPalace(side, c, r) { return c >= 3 && c <= 5 && (side === 'r' ? r >= 7 : r <= 2); }
function ownHalf(side, r) { return side === 'r' ? r >= 5 : r <= 4; }

/* 伪合法走法（不检查自己被将） */
function pseudo(c, r) {
  var p = board[r][c], t = etype(p), out = [], s = p.side, fwd = s === 'r' ? -1 : 1;
  function add(nc, nr) { var q = at(nc, nr); if (q === undefined) return false; if (q === null) { out.push([nc, nr]); return true; } if (q.side !== s) out.push([nc, nr]); return false; }
  if (t === 'K') { [[1,0],[-1,0],[0,1],[0,-1]].forEach(function (d) { var nc = c + d[0], nr = r + d[1]; if (inPalace(s, nc, nr)) add(nc, nr); }); }
  else if (t === 'A') {
    [[1,1],[1,-1],[-1,1],[-1,-1]].forEach(function (d) { var nc = c + d[0], nr = r + d[1];
      if (p.hidden && !inPalace(s, nc, nr)) return; // 暗子在士位：按正常士走（九宫内）
      add(nc, nr); }); // 翻开后的士：不受九宫限制
  } else if (t === 'B') {
    [[2,2],[2,-2],[-2,2],[-2,-2]].forEach(function (d) { var nc = c + d[0], nr = r + d[1];
      if (at(c + d[0] / 2, r + d[1] / 2) !== null) return; // 塞象眼
      if (p.hidden && !ownHalf(s, nr)) return;               // 暗子在象位：按正常象走（不过河）
      add(nc, nr); });                                       // 翻开后的象：可过河
  } else if (t === 'N') {
    [[1,2],[-1,2],[1,-2],[-1,-2],[2,1],[2,-1],[-2,1],[-2,-1]].forEach(function (d) {
      var lc = Math.abs(d[0]) === 2 ? c + d[0] / 2 : c, lr = Math.abs(d[1]) === 2 ? r + d[1] / 2 : r;
      if (at(lc, lr) === null) add(c + d[0], r + d[1]); });
  } else if (t === 'R' || t === 'C') {
    [[1,0],[-1,0],[0,1],[0,-1]].forEach(function (d) {
      var nc = c + d[0], nr = r + d[1], jumped = false;
      while (at(nc, nr) !== undefined) {
        var q = at(nc, nr);
        if (t === 'R') { if (q === null) out.push([nc, nr]); else { if (q.side !== s) out.push([nc, nr]); break; } }
        else { if (!jumped) { if (q === null) out.push([nc, nr]); else jumped = true; } else if (q !== null) { if (q.side !== s) out.push([nc, nr]); break; } }
        nc += d[0]; nr += d[1];
      }
    });
  } else if (t === 'P') {
    add(c, r + fwd);
    if (!ownHalf(s, r)) { add(c + 1, r); add(c - 1, r); }
  }
  return out;
}
function findKing(s) { for (var r = 0; r < 10; r++) for (var c = 0; c < 9; c++) { var p = board[r][c]; if (p && p.side === s && p.real === 'K') return [c, r]; } return null; }
function inCheck(s) {
  var k = findKing(s); if (!k) return true;
  // 将帅照面
  var ok2 = findKing(s === 'r' ? 'b' : 'r');
  if (ok2 && ok2[0] === k[0]) { var blocked = false; for (var r = Math.min(k[1], ok2[1]) + 1; r < Math.max(k[1], ok2[1]); r++) if (board[r][k[0]]) { blocked = true; break; } if (!blocked) return true; }
  for (var r2 = 0; r2 < 10; r2++) for (var c = 0; c < 9; c++) { var p = board[r2][c]; if (p && p.side !== s) { var ms = pseudo(c, r2); for (var i = 0; i < ms.length; i++) if (ms[i][0] === k[0] && ms[i][1] === k[1]) return true; } }
  return false;
}
function legal(c, r) {
  var p = board[r][c];
  return pseudo(c, r).filter(function (m) {
    var cap = board[m[1]][m[0]]; board[m[1]][m[0]] = p; board[r][c] = null;
    var bad = inCheck(p.side); board[r][c] = p; board[m[1]][m[0]] = cap; return !bad;
  });
}
function allLegal(s) { var all = []; for (var r = 0; r < 10; r++) for (var c = 0; c < 9; c++) { var p = board[r][c]; if (p && p.side === s) legal(c, r).forEach(function (m) { all.push([c, r, m[0], m[1]]); }); } return all; }

/* ---------- 界面 ---------- */
var st, clocks = { r: 60, b: 60 }, tickH = null, oppOffline = false, aiTimer = null;
var baseScore = 1000;
function px(c) { return OX + c * CELL; } function py(r) { return OY + r * CELL; }
function drawGrid() {
  var old = document.querySelector('#board svg'); if (old) old.remove();
  var W = 8 * CELL + 2 * OX, H = 9 * CELL + 2 * OY, L = [], x0 = px(0), x8 = px(8), y0 = py(0), y9 = py(9);
  for (var r = 0; r < 10; r++) L.push('<line x1="' + x0 + '" y1="' + py(r) + '" x2="' + x8 + '" y2="' + py(r) + '"/>');
  for (var c = 0; c < 9; c++) {
    if (c === 0 || c === 8) L.push('<line x1="' + px(c) + '" y1="' + y0 + '" x2="' + px(c) + '" y2="' + y9 + '"/>');
    else { L.push('<line x1="' + px(c) + '" y1="' + y0 + '" x2="' + px(c) + '" y2="' + py(4) + '"/>'); L.push('<line x1="' + px(c) + '" y1="' + py(5) + '" x2="' + px(c) + '" y2="' + y9 + '"/>'); }
  }
  [[0,2],[7,9]].forEach(function (p) { L.push('<line x1="' + px(3) + '" y1="' + py(p[0]) + '" x2="' + px(5) + '" y2="' + py(p[1]) + '"/>'); L.push('<line x1="' + px(5) + '" y1="' + py(p[0]) + '" x2="' + px(3) + '" y2="' + py(p[1]) + '"/>'); });
  var svg = '<svg width="' + W + '" height="' + H + '" stroke="#5e3d14" stroke-width="' + (CELL > 44 ? 1.6 : 1.1) + '">' +
    '<rect x="' + (x0 - 6) + '" y="' + (y0 - 6) + '" width="' + (x8 - x0 + 12) + '" height="' + (y9 - y0 + 12) + '" fill="none" stroke-width="3"/>' + L.join('') +
    '<text x="' + px(1.5) + '" y="' + (py(4.5) + Math.round(CELL * 0.18)) + '" fill="#6b4a1c" stroke="none" font-size="' + Math.round(CELL * 0.5) + '" font-family="KaiTi,serif">楚 河</text>' +
    '<text x="' + px(5.5) + '" y="' + (py(4.5) + Math.round(CELL * 0.18)) + '" fill="#6b4a1c" stroke="none" font-size="' + Math.round(CELL * 0.5) + '" font-family="KaiTi,serif">漢 界</text></svg>';
  document.getElementById('board').insertAdjacentHTML('afterbegin', svg);
}
function render(flipAt) {
  var B = document.getElementById('board');
  B.querySelectorAll('.pc,.dot,.last').forEach(function (e) { e.remove(); });
  if (lastMove) lastMove.forEach(function (m) { B.insertAdjacentHTML('beforeend', '<div class="last" style="left:' + px(m[0]) + 'px;top:' + py(m[1]) + 'px"></div>'); });
  for (var r = 0; r < 10; r++) for (var c = 0; c < 9; c++) {
    var p = board[r][c]; if (!p) continue;
    var el = document.createElement('div');
    el.className = 'pc ' + p.side + (p.hidden ? ' hid' : '') + (selected && selected[0] === c && selected[1] === r ? ' sel' : '') + (flipAt && flipAt[0] === c && flipAt[1] === r ? ' flip' : '');
    el.textContent = p.hidden ? '暗' : NAMES[p.side][p.real];
    el.title = p.hidden ? '暗子（' + TYPE_CN[p.as] + '位）：第一次按' + TYPE_CN[p.as] + '的走法走，走完翻开' : NAMES[p.side][p.real];
    el.style.left = px(c) + 'px'; el.style.top = py(r) + 'px';
    (function (c, r) { el.onclick = function (e) { e.stopPropagation(); clickAt(c, r); }; })(c, r);
    B.appendChild(el);
  }
  if (selected) legal(selected[0], selected[1]).forEach(function (m) {
    var d = document.createElement('div'); d.className = 'dot' + (board[m[1]][m[0]] ? ' cap' : '');
    d.style.left = px(m[0]) + 'px'; d.style.top = py(m[1]) + 'px';
    d.onclick = function (e) { e.stopPropagation(); doMove(selected[0], selected[1], m[0], m[1]); };
    B.appendChild(d);
  });
  renderSide();
}
function nearest(e) { var R = document.getElementById('board').getBoundingClientRect(); return [Math.round((e.clientX - R.left - OX) / CELL), Math.round((e.clientY - R.top - OY) / CELL)]; }
function clickAt(c, r) {
  if (gameOver) return;
  var p = at(c, r);
  if (turn !== ME) { toast('还没轮到你走，等' + (mode === 'ai' ? '电脑' : '对手') + '走完', true); return; }
  if (p && p.side === ME) { selected = [c, r]; render(); return; }
  if (selected) {
    var sp = board[selected[1]][selected[0]];
    var ok = legal(selected[0], selected[1]).some(function (m) { return m[0] === c && m[1] === r; });
    if (!ok) {
      var why = pseudo(selected[0], selected[1]).some(function (m) { return m[0] === c && m[1] === r; }) ? '这样走后自己的将帅会被将，不能走' :
        (sp.hidden ? '这枚暗子在' + TYPE_CN[sp.as] + '位上，只能按' + TYPE_CN[sp.as] + '的走法走' : NAMES[sp.side][sp.real] + '不能这样走');
      toast(why, true); return;
    }
    doMove(selected[0], selected[1], c, r);
  }
}
function doMove(c, r, nc, nr, silent) {
  var p = board[r][c], cap = board[nr][nc], wasHidden = p.hidden;
  board[nr][nc] = p; board[r][c] = null; selected = null; lastMove = [[c, r], [nc, nr]];
  if (p.hidden) p.hidden = false;
  if (cap) { cap.hidden = false; captured[cap.side].push(cap); }
  var who = p.side === 'r' ? '红' : '黑';
  var desc = who + '：' + (wasHidden ? '暗子（' + TYPE_CN[p.as] + '位）' : NAMES[p.side][p.real]) + ' (' + (c + 1) + ',' + (10 - r) + ')→(' + (nc + 1) + ',' + (10 - nr) + ')' +
    (wasHidden ? '，翻开为【' + NAMES[p.side][p.real] + '】' : '') + (cap ? '，吃' + (cap.side === 'r' ? '红' : '黑') + '【' + NAMES[cap.side][cap.real] + '】' : '');
  moveLog.push(desc);
  turn = turn === 'r' ? 'b' : 'r'; clocks[turn] = 60;
  if (silent) return;
  render(wasHidden ? [nc, nr] : null);
  afterMove();
}
function afterMove() {
  var moves = allLegal(turn), chk = inCheck(turn);
  if (moves.length === 0) { endGame(turn === ME ? 'lose' : 'win', chk ? '将死' : '困毙'); return; }
  if (chk) { var cb = document.getElementById('checkBanner'); cb.classList.add('show'); setTimeout(function () { cb.classList.remove('show'); }, 900); }
  if (turn === OPP && !oppOffline) { aiTimer = setTimeout(oppMove, mode === 'ai' ? 700 : 1300); }
}
var VAL = {K:100,R:9,C:5,N:4,B:2,A:2,P:1};
function oppMove() {
  if (gameOver || turn !== OPP) return;
  var ms = allLegal(OPP); if (!ms.length) return;
  var best = -1, pick = [];
  ms.forEach(function (m) { var q = board[m[3]][m[2]]; var v = q ? VAL[q.real] : 0; if (v > best) { best = v; pick = [m]; } else if (v === best) pick.push(m); });
  var m = pick[Math.floor(Math.random() * pick.length)];
  doMove(m[0], m[1], m[2], m[3]);
}
function playerCard(side, name, score, isMe) {
  var t = !gameOver && turn === side && st !== 'waiting' && st !== 'ready';
  var showClock = !(mode === 'ai' && !isMe);
  var cl = clocks[side];
  return '<div class="player' + (t ? ' turn' : '') + '"><span class="avatar" style="' + (isMe ? '' : 'background:linear-gradient(135deg,#ff8a5c,#d9466f)') + '">' + (mode === 'ai' && !isMe ? '🤖' : name[0].toUpperCase()) + '</span>' +
    '<div style="flex:1"><div class="row" style="gap:6px"><b>' + name + '</b>' + (isMe ? '<span class="muted" style="font-size:12px">（我）</span>' : '') +
    (!isMe && oppOffline ? '<span class="badge" style="color:var(--bad);border-color:#82303b">掉线中</span>' : '') + '</div>' +
    '<div class="muted" style="font-size:12px;margin-top:2px"><span class="side ' + side + '" style="width:18px;height:18px;font-size:11px;vertical-align:middle">' + (side === 'r' ? '红' : '黑') + '</span> ' +
    (score != null ? '积分 ' + score : '一种难度') + (t ? ' · <b style="color:var(--brand)">' + (isMe ? '轮到你走' : '思考中…') + '</b>' : '') + '</div></div>' +
    (showClock ? '<div class="clock' + (t && cl <= 10 ? ' warn' : '') + '">' + (t ? Math.floor(cl / 60) + ':' + ('0' + cl % 60).slice(-2) : '1:00') + '</div>' : '<div class="muted" style="font-size:12px">不计时</div>') + '</div>';
}
function renderSide() {
  var oppScore = mode === 'ai' ? null : 1080;
  document.getElementById('pOpp').innerHTML = st === 'waiting'
    ? '<div class="player" style="border-style:dashed"><span class="avatar" style="background:#2a3550">?</span><div style="flex:1"><b class="muted">空位</b><div class="muted" style="font-size:12px">等待玩家加入…</div></div></div>'
    : playerCard(OPP, OPP_NAME, oppScore, false);
  document.getElementById('pMe').innerHTML = playerCard(ME, DEMO.user, baseScore, true);
  var capHtml = function (s) { return captured[s].map(function (p) { return '<span class="' + p.side + '">' + NAMES[p.side][p.real] + '</span>'; }).join('') || '<span class="muted" style="background:none;width:auto;font-size:12px;font-family:inherit">' + (s === 'r' ? '红方' : '黑方') + '暂无</span>'; };
  document.getElementById('capR').innerHTML = capHtml('r'); document.getElementById('capB').innerHTML = capHtml('b');
  document.getElementById('moves').innerHTML = moveLog.length ? moveLog.map(function (m, i) { return '<div>' + (i + 1) + '. ' + m + '</div>'; }).join('') : '<span class="muted">尚未走子</span>';
  var mv = document.getElementById('moves'); mv.scrollTop = mv.scrollHeight;
}
function renderActions() {
  var A = document.getElementById('actions');
  if (st === 'waiting' || st === 'ready') { A.innerHTML = '<a class="btn" style="width:100%;justify-content:center" href="lobby.html">离开房间</a>' +
    '<div class="muted" style="font-size:12px;margin-top:8px;line-height:1.6">开局前可以随时离开。房间里没有人时自动关闭；房主离开时房间留给另一名玩家，由他成为房主</div>'; return; }
  A.innerHTML = '<div class="row">' +
    '<button class="btn btn-danger" style="flex:1;justify-content:center" onclick="openModal(\'mResign\')">🏳 认输</button>' +
    (mode === 'online' ? '<button class="btn" style="flex:1;justify-content:center" onclick="askDraw()">🤝 求和</button>' : '') +
    '<button class="btn" style="flex:1;justify-content:center" onclick="openModal(\'mLeave\')">离开</button></div>' +
    '<div class="muted" style="font-size:12px;margin-top:8px">认输、求和与中途离开的处理</div>';
}
function askDraw() {
  banner('🤝 已向对手发出求和，等待对方回应…', 'alert-info');
  setTimeout(function () { if (!gameOver) banner('对手拒绝了求和，对局继续。<span class="acts"><button class="btn btn-sm" onclick="banner(\'\')">知道了</button></span>', 'alert-warn'); }, 2200);
}
function drawOffer() { // 对手发来求和
  banner('🤝 对手 li_xiaoming 请求和棋。同意后对局结束，双方积分不变。<span class="acts"><button class="btn btn-sm btn-ok" onclick="banner(\'\');endGame(\'draw\',\'和棋\')">同意和棋</button><button class="btn btn-sm" onclick="banner(\'已拒绝求和，对局继续。\',\'alert-info\')">拒绝</button></span>', 'alert-info');
}
function startClock() {
  clearInterval(tickH);
  tickH = setInterval(function () {
    if (gameOver || st === 'waiting' || st === 'ready') return;
    if (mode === 'ai' && turn !== ME) return;
    clocks[turn]--;
    if (clocks[turn] <= 0) { clocks[turn] = 0; endGame(turn === ME ? 'lose' : 'win', '超时'); return; }
    if (oppOffline && turn === OPP) { var e = document.getElementById('dropLeft'); if (e) e.textContent = clocks[turn]; }
    renderSide();
  }, 1000);
}

function endGame(kind, reason) {
  if (gameOver) return;
  gameOver = true; clearTimeout(aiTimer); renderSide();
  var title = kind === 'win' ? '你赢了' : kind === 'lose' ? '你输了' : '和棋';
  var color = kind === 'win' ? 'var(--ok)' : kind === 'lose' ? 'var(--bad)' : 'var(--info)';
  var why = { '将死': kind === 'win' ? '你将死了对方' : '你被将死', '困毙': kind === 'win' ? '对方无子可走（困毙）' : '你无子可走（困毙）',
    '超时': kind === 'win' ? '对手 60 秒内未走子，超时判负' : '你 60 秒内未走子，超时判负', '认输': kind === 'win' ? '对手认输' : '你认输了', '和棋': '双方同意和棋' }[reason] || reason;
  var after = baseScore, delta = 0, note = '';
  if (mode === 'ai') note = '和电脑对战不计积分，积分保持不变。';
  else if (kind === 'win') { delta = 10; after = baseScore + 10; }
  else if (kind === 'lose') { delta = baseScore >= 10 ? -10 : -baseScore; after = baseScore + delta; if (baseScore === 0) note = '积分最低为 0，已为 0 时输棋不再扣分。'; }
  else note = '和棋双方积分不变。';
  var dTxt = delta > 0 ? '<span class="pos">+' + delta + '</span>' : delta < 0 ? '<span class="neg">' + delta + '</span>' : '<span class="muted">±0</span>';
  document.getElementById('resultBody').innerHTML =
    '<div class="result-big" style="color:' + color + '">' + title + '</div>' +
    '<div class="muted" style="text-align:center">' + why + (mode === 'ai' ? ' · 人机对战' : ' · 对手 ' + OPP_NAME) + '</div>' +
    '<div class="score-change"><span class="muted" style="font-size:14px">象棋积分</span>' + baseScore + ' <span class="muted">→</span> ' + after + ' ' + dTxt + '</div>' +
    (note ? '<div class="alert alert-info" style="text-align:center">' + note + '</div>' : '') +
    '<div class="actions" style="justify-content:center">' +
    '<a class="btn" href="lobby.html">回到大厅</a>' +
    '<button class="btn btn-primary" onclick="closeModal(\'mResult\');' + (mode === 'ai' ? 'newGame()' : 'setState(\'ready\')') + '">再来一局</button></div>' +
    (mode === 'online' ? '<div class="muted" style="font-size:12px;text-align:center;margin-top:10px">再来一局：双方留在房间，都点“准备”后重新随机开局</div>' : '');
  openModal('mResult');
  renderTopbar({ crumb: '中国象棋 · 盲棋', score: after });
}
function newGame() {
  clearTimeout(aiTimer); setupInitial(); turn = 'r'; selected = null; lastMove = null; moveLog = []; captured = { r: [], b: [] }; gameOver = false; clocks = { r: 60, b: 60 };
  if (st === 'waiting' || st === 'ready') st = 'playing';
  clearOverlay(); renderActions(); render();
  if (turn === OPP) afterMove();
}
function midGame(plies) { // 演示用：随机走若干步得到中局
  for (var i = 0; i < plies; i++) { var ms = allLegal(turn); if (!ms.length) break; var m = ms[Math.floor(Math.random() * ms.length)]; doMove(m[0], m[1], m[2], m[3], true); }
  if (turn !== ME) { var ms2 = allLegal(turn); if (ms2.length) { var m2 = ms2[0]; doMove(m2[0], m2[1], m2[2], m2[3], true); } }
}
function clearOverlay() { var o = document.querySelector('#board .overlay'); if (o) o.remove(); }
function overlay(html) { clearOverlay(); document.getElementById('board').insertAdjacentHTML('beforeend', '<div class="overlay">' + html + '</div>'); }
function setState(s) { st = s; init(); }
// 提示横幅放在标题行下方的独立位置；出现或消失后按剩余高度重新计算棋盘大小
function banner(html, cls) {
  var el = document.getElementById('banner'), was = el.innerHTML !== '';
  el.innerHTML = html ? '<div class="alert ' + cls + '">' + html + '</div>' : '';
  if (was || html) relayout();
}

function init() {
  clearTimeout(aiTimer); oppOffline = false; banner('');
  setupInitial(); turn = 'r'; selected = null; lastMove = null; moveLog = []; captured = { r: [], b: [] }; gameOver = false; clocks = { r: 60, b: 60 };
  baseScore = st === 'losezero' ? 0 : 1000;
  renderTopbar({ crumb: '中国象棋 · 盲棋', score: baseScore });
  document.getElementById('modeBadge').textContent = mode === 'ai' ? '人机对战 · 不计积分' : '联机对战 · 计积分';
  if (mode === 'ai') { document.getElementById('roomTitle').textContent = '和电脑对战'; document.getElementById('roomNo').style.display = 'none'; }
  renderActions();
  if (st === 'waiting') {
    render();
    overlay('<div style="font-size:40px">⏳</div><h2 style="margin:0">等待对手加入…</h2><div class="muted">房间号 <b style="color:var(--text)">1024</b> · 其他玩家可以在大厅的房间列表里看到并加入</div>' +
      '<button class="btn" style="margin-top:6px" onclick="setState(\'ready\')">（原型）模拟 li_xiaoming 加入</button>');
  } else if (st === 'ready') {
    render();
    overlay('<h2 style="margin:0">双方已就位</h2><div class="muted">两人都点“准备”后自动开局，红黑方随机分配，红方先走</div>' +
      '<div class="row" style="gap:30px;margin:10px 0"><div><span class="avatar" style="width:52px;height:52px;font-size:20px">D</span><div style="margin-top:6px">deon_wang</div><div class="muted" style="font-size:12px">积分 1000</div><span class="badge" id="myReady">未准备</span></div>' +
      '<div style="font-size:26px;font-weight:900;color:var(--brand)">VS</div>' +
      '<div><span class="avatar" style="width:52px;height:52px;font-size:20px;background:linear-gradient(135deg,#ff8a5c,#d9466f)">L</span><div style="margin-top:6px">li_xiaoming</div><div class="muted" style="font-size:12px">积分 1080</div><span class="badge badge-ok">已准备</span></div></div>' +
      '<button class="btn btn-primary" onclick="toast(\'双方都已准备，开局！\');setState(\'playing\')">准备</button>');
  } else if (st === 'crossing') {
    // 士象过河示例：红相已翻开、位于本方河岸；红仕已翻开、位于对方阵地
    board[9][2] = null; board[9][5] = null; board[6][2] = null;
    board[5][2] = { side: 'r', hidden: false, as: 'B', real: 'B' };
    board[4][5] = { side: 'r', hidden: false, as: 'A', real: 'A' };
    board[3][4] = null; board[0][6] = null;
    board[6][6] = null; board[6][7] = { side: 'b', hidden: false, as: 'B', real: 'B' };
    moveLog = ['红：暗子（象位）… 翻开为【相】（之前的着法略）', '黑：暗子（象位）… 翻开为【象】，已过河', '红：暗子（士位）… 翻开为【仕】，已走出九宫并过河'];
    selected = [2, 5]; render();
    banner('示例：红【相】已翻开，蓝点显示它可以按田字走过楚河汉界；红【仕】已在对方阵地，可以继续斜走一步，不受九宫限制。点击红【仕】看它的走法。', 'alert-info');
  } else {
    if (st !== 'playing') midGame(12);
    render();
    if (st === 'timeout') { clocks[ME] = 9; banner('还剩不到 10 秒！60 秒内不走子将超时判负。', 'alert-warn'); }
    if (st === 'oppdrop') {
      turn = OPP; clocks[OPP] = 42; oppOffline = true; render();
      banner('对手 li_xiaoming 掉线了，正在等待重连：剩余 <b id="dropLeft">42</b> 秒，超时未回来判对手负。 <button class="btn btn-sm" onclick="oppOffline=false;banner(\'对手已重新连接，对局继续。\',\'alert-ok\');renderSide();afterMove()">（原型）模拟对手重连</button>', 'alert-warn');
    }
    if (st === 'drawoffer') drawOffer();
    if (st === 'back') { clocks[ME] = 38; banner('已重新连接，回到对局。当前轮到你走，剩余 38 秒。', 'alert-ok'); }
    if (st === 'win') endGame('win', '将死');
    if (st === 'lose' || st === 'losezero') endGame('lose', '将死');
    if (st === 'timeoutlose') endGame('lose', '超时');
    if (st === 'draw') endGame('draw', '和棋');
    if (st === 'aiend') endGame('lose', '将死');
  }
  renderSide();
  startClock();
}

st = protoPanel(mode === 'ai' ? [
  {id:'playing', label:'人机开局（可走子）', params:'mode=ai'},
  {id:'timeout', label:'中局·即将超时', params:'mode=ai'},
  {id:'aiend', label:'分出胜负（积分不变）', params:'mode=ai'},
  {id:'playing', label:'→ 切换到联机对局', params:'mode=online'}
] : [
  {id:'waiting', label:'等待对手加入', group:'房间'},
  {id:'ready', label:'双方就位·准备'},
  {id:'playing', label:'开局（可走子）', group:'对局'},
  {id:'crossing', label:'士象过河示例'},
  {id:'timeout', label:'即将超时（剩 9 秒）'},
  {id:'drawoffer', label:'对手求和（横幅）'},
  {id:'oppdrop', label:'对手掉线等待重连'},
  {id:'back', label:'自己掉线后回到对局'},
  {id:'win', label:'赢（+10）', group:'结算'},
  {id:'lose', label:'输（−10）'},
  {id:'losezero', label:'积分为 0 时输'},
  {id:'timeoutlose', label:'超时判负'},
  {id:'draw', label:'和棋（不变）'},
  {id:'playing', label:'→ 切换到人机对局', params:'mode=ai'}
], '对局中可直接点击走子；对手由原型脚本自动应着。“重新随机”可看到每局暗子排列不同。', mode === 'ai' ? 'mode=ai' : '');
computeSize(); drawGrid();
var _rw = window.innerWidth;
var _rh = window.innerHeight;
window.addEventListener('resize', function () {
  // 宽度变化，或高度明显变化（手机地址栏收放的小变化忽略）时重新计算棋盘
  if (window.innerWidth === _rw && Math.abs(window.innerHeight - _rh) < 80) return;
  _rw = window.innerWidth; _rh = window.innerHeight; relayout();
});
document.getElementById('board').onclick = function (e) { var p = nearest(e); if (p[0] >= 0 && p[0] <= 8 && p[1] >= 0 && p[1] <= 9) clickAt(p[0], p[1]); };
init();
// 页面完全加载（字体、滚动条就位）后按最终的可视高度再算一次棋盘
window.addEventListener('load', function () { _rw = window.innerWidth; _rh = window.innerHeight; relayout(); });
