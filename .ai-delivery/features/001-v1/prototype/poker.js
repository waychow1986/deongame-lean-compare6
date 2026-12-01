/* 德州扑克牌桌原型：一手牌按脚本推进，数据写死，非生产代码 */
function C(r, s) { return { r: r, s: s }; }
var BOARD = [C('K','♥'), C('7','♣'), C('2','♦'), C('Q','♠'), C('9','♥')];
var P, street, curBet, logs, timerH, myLeft, phase, acct = DEMO.pokerChips, st;
var DEALER = 0, SB = 1, BB = 2;
var EXTRA = ['棋魂老张','zhao_99','红方必胜','月下独酌'];
function freshPlayers() {
  return [
    { name: 'deon_wang', stack: 1000, me: true, cards: [C('A','♠'), C('K','♦')], hand: '一对 K' },
    { name: 'tiger_k', stack: 1250, cards: [C('Q','♥'), C('Q','♣')], hand: '三条 Q' },
    { name: '小鱼儿', stack: 360, cards: [C('7','♥'), C('7','♦')], hand: '三条 7' },
    null,
    { name: '王大锤', stack: 1000, cards: [C('J','♣'), C('10','♣')] },
    { name: 'lucky7', stack: 2140, cards: [C('9','♠'), C('4','♠')] },
    null,
    { name: 'sun_wk', stack: 640, cards: [C('8','♦'), C('8','♠')] },
    null
  ].map(function (p) { if (p) { p.bet = 0; p.contrib = 0; p.folded = false; p.allin = false; p.tag = ''; } return p; });
}
// 每条街：轮到我之前其他人的动作（座位, 动作, 金额）
var SCRIPT = [
  { name: '翻牌前', show: 0, before: [[1,'post',5,'小盲'],[2,'post',10,'大盲'],[4,'fold'],[5,'fold'],[7,'call']] },
  { name: '翻牌', show: 3, before: [[1,'check'],[2,'bet',30],[7,'fold']] },
  { name: '转牌', show: 4, before: [[1,'bet',120],[2,'call']] },
  { name: '河牌', show: 5, before: [[1,'bet',300],[2,'call']] }
];
function fmt(n) { return fmtChips(n); }
function log(s) { logs.push(s); }
function act(i, type, amt, label) {
  var p = P[i]; if (!p || p.folded || p.allin) return;
  var put = 0;
  if (type === 'fold') { p.folded = true; p.tag = '弃牌'; log(p.name + ' 弃牌'); return; }
  if (type === 'check') { p.tag = '过牌'; log(p.name + ' 过牌'); return; }
  if (type === 'post' || type === 'bet' || type === 'raise') put = amt - p.bet;
  if (type === 'call') put = curBet - p.bet;
  if (put >= p.stack) { put = p.stack; p.allin = true; }
  p.stack -= put; p.bet += put; p.contrib += put; if (p.bet > curBet) curBet = p.bet;
  p.tag = p.allin ? '全下' : label || (type === 'call' ? '跟注' : type === 'bet' ? '下注' : type === 'raise' ? '加注' : '');
  log(p.name + ' ' + p.tag + ' ' + fmt(p.allin ? p.bet : (type === 'call' ? put : amt)));
}
function others(fn) { [1,2,4,5,7].forEach(function (i) { if (P[i]) fn(i, P[i]); }); }
function startStreet(k) {
  street = k; curBet = 0; P.forEach(function (p) { if (p) { p.bet = 0; if (!p.folded && !p.allin) p.tag = ''; } });
  log('—— ' + SCRIPT[k].name + (k ? '：' + BOARD.slice(0, SCRIPT[k].show).map(cardTxt).join(' ') : '：每人发两张底牌') + ' ——');
  SCRIPT[k].before.forEach(function (a) { act(a[0], a[1], a[2], a[3]); });
  if (!P[0]) { phase = 'others'; return; }
  if (P[0].folded) { finishStreet(); return; }
  phase = 'me'; myLeft = 30;
}
function finishStreet() {
  // 我之后的玩家补齐到当前注额
  others(function (i, p) { if (!p.folded && !p.allin && p.bet < curBet) act(i, 'call'); });
  if (street < 3) startStreet(street + 1); else showdown();
}
function myAction(type, amt) { window._userPlayed = true; _origMy(type, amt); }
function _origMy(type, amt) {
  if (phase !== 'me') return;
  var me = P[0];
  if (type === 'fold') act(0, 'fold');
  else if (type === 'check') act(0, 'check');
  else if (type === 'call') act(0, 'call');
  else act(0, curBet ? 'raise' : 'bet', amt);
  phase = 'others';
  finishStreet(); draw();
}
function showdown() {
  street = 4; phase = 'end';
  var live = P.filter(function (p) { return p && !p.folded; });
  var cap = P[2].contrib, main = 0, side = 0;
  var sideN = 0;
  P.forEach(function (p) { if (p) { main += Math.min(p.contrib, cap); side += Math.max(0, p.contrib - cap); if (p.contrib > cap) sideN++; } });
  log('—— 摊牌 ——');
  live.forEach(function (p) { log(p.name + ' 亮牌 ' + p.cards.map(cardTxt).join(' ') + '：' + (p.hand || '')); });
  P[1].win = main + side; P[1].stack += main + side;
  log('主池 ' + fmt(main) + ' → tiger_k（三条 Q）');
  if (side) log(sideN > 1 ? '边池 ' + fmt(side) + ' → tiger_k（三条 Q）' : '未被跟注的 ' + fmt(side) + ' 退回 tiger_k');
  window._pots = { main: main, side: side, sideN: sideN };
}
function cardTxt(c) { return c.r + c.s; }
function cardHtml(c, cls) { var red = c.s === '♥' || c.s === '♦'; return '<div class="pc-card ' + (red ? 'red ' : '') + (cls || '') + '">' + c.r + '<small>' + c.s + '</small></div>'; }
var WIN5 = ['Q♥','Q♣','Q♠','K♥','9♥'];

/* ---------- 绘制 ---------- */
/* 牌桌几何：按容器宽度算出座位、下注筹码、中央区域的位置，保证互不重叠 */
function pokerLayout(W) {
  var c = W < 760;
  // 窄屏座位宽度：保证相邻座位（最近的两对）左右错开
  var swc = Math.floor(Math.min(78, (0.342 * W - 6.74) / 1.342, (0.3215 * W - 6.57) / 1.3215)) - 2;
  var L = { compact: c, W: W, sw: c ? swc : 140, sh: c ? 110 : 144, cw: c ? 26 : 56, ch: c ? 37 : 78, cg: c ? 3 : 8,
    scw: c ? 24 : 38, sch: c ? 34 : 54, fs: c ? (swc < 74 ? 10 : 11) : 13, cbw: c ? 148 : 340, cbh: c ? 132 : 165, chipW: 70, chipH: 22 };
  var rx = W / 2 - L.sw / 2 - 4;
  function rect(x, y, w, h) { return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 }; }
  function hit(p, q, gap) { return p.l < q.r + gap && q.l < p.r + gap && p.t < q.b + gap && q.t < p.b + gap; }
  for (var ry = Math.max(L.sh, rx * 0.48); ry < 3000; ry += 4) {
    var cx = W / 2, cy = ry + L.sh / 2 + 4, seats = [], chips = [], rs = [], ok = true;
    for (var i = 0; i < 9; i++) {
      var a = (90 + i * 40) * Math.PI / 180, x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
      seats.push([x, y]); rs.push(rect(x, y, L.sw, L.sh));
      var dx = cx - x, dy = cy - y, len = Math.sqrt(dx * dx + dy * dy), ux = dx / len, uy = dy / len;
      var d = Math.min(Math.abs(ux) > 1e-6 ? (L.sw / 2) / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? (L.sh / 2) / Math.abs(uy) : 1e9) + L.chipW / 2 * Math.abs(ux) + L.chipH / 2 * Math.abs(uy) + 8;
      chips.push([x + ux * d, y + uy * d]);
    }
    var cen = rect(cx, cy, L.cbw, L.cbh);
    for (i = 0; i < 9 && ok; i++) {
      if (hit(rs[i], cen, 4)) ok = false;
      for (var j = i + 1; j < 9 && ok; j++) if (hit(rs[i], rs[j], 4)) ok = false;
      if (!c) { // 宽屏：下注筹码画在座位与中央之间
        var cr = rect(chips[i][0], chips[i][1], L.chipW, L.chipH);
        if (hit(cr, cen, 2)) ok = false;
        for (j = 0; j < 9 && ok; j++) { if (hit(cr, rs[j], 2)) ok = false; if (j > i && hit(cr, rect(chips[j][0], chips[j][1], L.chipW, L.chipH), 2)) ok = false; }
      }
    }
    if (ok) break;
  }
  L.rx = rx; L.ry = ry; L.cx = cx; L.cy = cy; L.H = Math.ceil(2 * ry + L.sh + 8); L.seats = seats; L.chips = chips;
  return L;
}
var G;
function applyLayout() {
  var T = document.getElementById('table');
  G = pokerLayout(T.clientWidth || 900);
  T.style.height = G.H + 'px';
  ['cw','ch','cg'].forEach(function (k) { T.style.setProperty('--' + k, G[k] + 'px'); });
  T.style.setProperty('--sw-cw', G.scw + 'px'); T.style.setProperty('--sw-ch', G.sch + 'px'); T.style.setProperty('--fs', G.fs + 'px');
  var F = document.getElementById('felt'), fw = G.rx * 1.62, fh = G.ry * 1.5;
  F.style.left = (G.cx - fw / 2) + 'px'; F.style.top = (G.cy - fh / 2) + 'px'; F.style.width = fw + 'px'; F.style.height = fh + 'px';
  F.style.borderWidth = (G.compact ? 8 : 14) + 'px';
  var C = document.getElementById('center'); C.style.left = G.cx + 'px'; C.style.top = G.cy + 'px'; C.style.width = G.cbw + 'px';
}
function draw() {
  var T = document.getElementById('table');
  if (!G || Math.abs((T.clientWidth || 900) - G.W) > 1) applyLayout();
  T.querySelectorAll('.seat,.betchip').forEach(function (e) { e.remove(); });
  var reveal = street === 4;
  P.forEach(function (p, i) {
    var pos = G.seats[i], el = document.createElement('div');
    el.style.left = (pos[0] - G.sw / 2) + 'px'; el.style.top = (pos[1] - G.sh / 2) + 'px'; el.style.width = G.sw + 'px'; el.style.height = G.sh + 'px';
    if (!p) {
      el.className = 'seat empty';
      el.innerHTML = '<div class="box" onclick="' + (st === 'buyin' ? 'openModal(\'mBuyin\')' : st === 'full' ? '' : 'toast(\'你已经在座位上\')') + '">' + (st === 'buyin' ? '空位<br><small>点击入座</small>' : '空位') + '</div>';
      T.appendChild(el); return;
    }
    var acting = phase === 'me' && p.me || (st === 'drop' && i === 1 && phase === 'drop');
    el.className = 'seat' + (acting ? ' act' : '') + (p.folded ? ' fold' : '') + (reveal && p.win ? ' win' : '');
    var cards = '';
    if (street >= 0) {
      if (p.me || (reveal && !p.folded)) cards = p.cards.map(function (c) { return cardHtml(c, 'sm' + (reveal && p.win && WIN5.indexOf(cardTxt(c)) >= 0 ? ' hi' : '')); }).join('');
      else if (!p.folded) cards = '<div class="pc-card sm back"></div><div class="pc-card sm back"></div>';
    }
    var sub = p.tag ? p.tag : (i === SB ? '小盲' : i === BB ? '大盲' : '');
    if (G.compact && p.bet && street < 4) sub = (sub ? sub + ' ' : '下注 ') + fmt(p.bet);
    if (p.offline) sub = '<span style="color:var(--bad)">掉线中</span>';
    if (reveal && !p.folded && p.hand) sub = '<b style="color:' + (p.win ? 'var(--ok)' : 'var(--text)') + '">' + p.hand + (p.win ? ' · 赢 ' + fmt(p.win) : '') + '</b>';
    var secs = p.me ? myLeft : 18;
    if (acting) sub = '<span id="tsec">' + secs + ' 秒</span>' + (p.offline ? ' · <span style="color:var(--bad)">掉线</span>' : '');
    el.innerHTML = '<div class="box">' + (i === DEALER ? '<span class="dbtn" title="庄家">D</span>' : '') +
      '<div class="cards">' + cards + '</div>' +
      '<div class="nm"' + (p.me ? ' style="color:var(--brand)"' : '') + '>' + p.name + (p.me && !G.compact ? '（我）' : '') + '</div><div class="stk">' + fmt(p.stack) + '</div><div class="tag">' + (sub || '&nbsp;') + '</div>' +
      (acting ? '<div class="timer"><i id="tbar" style="width:' + (100 * secs / 30) + '%"></i></div>' : '') + '</div>';
    T.appendChild(el);
    if (!G.compact && p.bet && street < 4) {
      var b = document.createElement('div'); b.className = 'betchip';
      b.style.left = G.chips[i][0] + 'px'; b.style.top = G.chips[i][1] + 'px'; b.textContent = fmt(p.bet);
      T.appendChild(b);
    }
  });
  // 中央：公共牌 + 底池
  var shown = street < 0 ? 0 : street >= 4 ? 5 : SCRIPT[street].show;
  var bc = ''; for (var k = 0; k < 5; k++) bc += k < shown ? cardHtml(BOARD[k], street === 4 && WIN5.indexOf(cardTxt(BOARD[k])) >= 0 ? 'hi' : '') : '<div class="pc-card slot"></div>';
  var pot = 0; P.forEach(function (p) { if (p) pot += p.contrib; });
  var cen = '';
  if (street < 0) cen = '<div style="font-size:' + (G.compact ? 14 : 18) + 'px;font-weight:700">' + (st === 'waiting' ? '等待其他玩家入座…' : '下一手即将开始') + '</div><div class="muted" style="margin-top:6px;font-size:' + (G.compact ? 12 : 14) + 'px">至少 2 名玩家入座才会开始发牌（当前 ' + P.filter(Boolean).length + '/9）</div><div class="muted" style="font-size:12px;margin-top:6px">满 2 人后 5 秒自动开始</div>';
  else {
    cen = '<div class="muted" style="font-size:12px;margin-bottom:' + (G.compact ? 3 : 6) + 'px">' + (street === 4 ? '摊牌' : SCRIPT[street].name) + '</div><div class="board-cards">' + bc + '</div><div class="pot">';
    if (street === 4) cen += '<span>主池 ' + fmt(_pots.main) + ' → tiger_k</span>' + (_pots.side ? '<span>' + (_pots.sideN > 1 ? '边池 ' : '退回 ') + fmt(_pots.side) + ' → tiger_k</span>' : '');
    else cen += '<span>底池 ' + fmt(pot) + '</span>';
    cen += '</div>';
    if (street === 4) cen += '<div class="muted" style="font-size:' + (G.compact ? 11 : 12) + 'px;margin-top:6px">下一手 5 秒后自动开始</div>';
  }
  document.getElementById('center').innerHTML = cen;
  document.getElementById('seatCount').textContent = P.filter(Boolean).length + '/9 人';
  document.getElementById('myStack').textContent = P[0] && P[0].me ? fmt(P[0].stack) : '—';
  document.getElementById('myAcct').textContent = fmt(acct); document.getElementById('myAcct').className = acct < 0 ? 'neg' : '';
  document.getElementById('log').innerHTML = logs.length ? logs.map(function (l) { return '<div>' + l + '</div>'; }).join('') : '<span class="muted">还没有牌局</span>';
  var lg = document.getElementById('log'); lg.scrollTop = lg.scrollHeight;
  drawActions();
  if (street === 4 && P[0] && P[0].me) settle();
}
function drawActions() {
  var A = document.getElementById('actionbar'), me = P[0];
  if (!me || !me.me) { A.innerHTML = '<span class="muted">你还没有入座。</span>'; return; }
  if (phase !== 'me') {
    var msg = street < 0 ? '等待开局…' : me.folded ? (me.tag === '超时弃牌' ? '你已超时自动弃牌，等待本手结束' : '你已弃牌，等待本手结束') : street === 4 ? '本手已结束' : '等待其他玩家行动…';
    A.innerHTML = '<span class="muted">' + msg + '</span><span class="spacer"></span><span class="muted" style="font-size:12px">我的底牌</span>' + me.cards.map(function (c) { return cardHtml(c, 'sm'); }).join('');
    return;
  }
  var toCall = Math.min(curBet - me.bet, me.stack), minR = Math.min(Math.max(curBet * 2, 10) , me.bet + me.stack), maxR = me.bet + me.stack;
  A.innerHTML = '<div class="turninfo"><div style="font-weight:700;color:var(--brand)">轮到你行动</div><div class="muted" style="font-size:12px">剩余 <b id="mysec">' + myLeft + '</b> 秒，超时自动弃牌</div></div><span class="spacer"></span>' +
    '<button class="btn btn-danger" onclick="myAction(\'fold\')">弃牌</button>' +
    (toCall <= 0 ? '<button class="btn" onclick="myAction(\'check\')">过牌</button>' : '<button class="btn btn-ok" onclick="myAction(\'call\')">跟注 ' + fmt(toCall) + '</button>') +
    '<div class="raise" style="display:flex;flex-direction:column;gap:4px"><input type="range" id="rng" min="' + minR + '" max="' + maxR + '" step="10" value="' + minR + '" oninput="document.getElementById(\'rv\').textContent=fmtChips(+this.value)">' +
    '<div class="row" style="gap:4px"><button class="btn btn-sm" onclick="setR(' + Math.max(minR, Math.round(potNow() / 2)) + ')">½池</button><button class="btn btn-sm" onclick="setR(' + Math.max(minR, potNow()) + ')">1池</button><button class="btn btn-sm" onclick="setR(' + maxR + ')">全下</button></div></div>' +
    '<button class="btn btn-primary" onclick="myAction(\'raise\',+document.getElementById(\'rng\').value)">' + (curBet ? '加注到 ' : '下注 ') + '<span id="rv">' + fmt(minR) + '</span></button>';
}
function potNow() { var s = 0; P.forEach(function (p) { if (p) s += p.contrib; }); return s; }
function setR(v) { var r = document.getElementById('rng'); r.value = v; document.getElementById('rv').textContent = fmtChips(+v); }
var settled = false;
function settle() {
  if (settled) return; settled = true;
  var me = P[0], delta = me.stack - 1000, before = acct, after = acct + delta;
  acct = after; renderTopbar({ crumb: '德州扑克', chips: after });
  document.getElementById('myAcct').textContent = fmt(after);
  document.getElementById('leaveAcct').textContent = fmt(after);
  document.getElementById('settleBody').innerHTML = '<h3>本手结算</h3>' +
    '<div class="kv"><span class="muted">结果</span><span>' + (me.folded ? '弃牌' : '摊牌输给 tiger_k（三条 Q）') + '</span></div>' +
    '<div class="kv"><span class="muted">本手盈亏</span><b class="' + (delta < 0 ? 'neg' : 'pos') + '">' + (delta > 0 ? '+' : '') + fmt(delta) + '</b></div>' +
    '<div class="kv"><span class="muted">桌上筹码</span><span>1,000 → ' + fmt(me.stack) + '</span></div>' +
    '<div class="kv"><span class="muted">账户筹码</span><span>' + '<span class="' + (before < 0 ? 'neg' : '') + '">' + fmt(before) + '</span> → <b class="neg">' + fmt(after) + '</b></span></div>' +
    '<div class="alert alert-info" style="margin-top:12px">账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。</div>' +
    '<div class="muted" style="font-size:12px;line-height:1.6">桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，并计入账户筹码，不用离桌</div>' +
    '<div class="actions"><a class="btn" href="lobby.html?state=poker">离桌回大厅</a><button class="btn btn-primary" onclick="closeModal(\'mSettle\')">继续下一手</button></div>';
  if (st === 'lost' || window._userPlayed) openModal('mSettle');
}

/* ---------- 状态 ---------- */
function banner(html, cls) { document.getElementById('banner').innerHTML = html ? '<div class="alert ' + cls + '">' + html + '</div>' : ''; }
function tick() {
  clearInterval(timerH);
  timerH = setInterval(function () {
    if (phase !== 'me') return;
    myLeft--;
    var s = document.getElementById('mysec'); if (s) s.textContent = myLeft;
    var t = document.getElementById('tsec'); if (t) t.textContent = myLeft + ' 秒';
    var b = document.getElementById('tbar'); if (b) b.style.width = (100 * myLeft / 30) + '%';
    if (myLeft <= 0) { act(0, 'fold'); P[0].tag = '超时弃牌'; logs[logs.length - 1] = 'deon_wang 超时，自动弃牌'; phase = 'others'; finishStreet(); draw();
      banner('你 30 秒内没有行动，系统已自动替你弃牌。', 'alert-warn'); }
  }, 1000);
}
function toFlop() { // 翻牌前走完、停在翻牌圈开始（演示用）
  startStreet(0); if (P[0]) act(0, 'call'); others(function (i, p) { if (!p.folded && !p.allin && p.bet < curBet) act(i, 'call'); });
  street = 1; curBet = 0; P.forEach(function (p) { if (p) { p.bet = 0; if (!p.folded) p.tag = ''; } });
  log('—— 翻牌：' + BOARD.slice(0, 3).map(cardTxt).join(' ') + ' ——');
}
function go(s) { st = s; init(); }
function init() {
  P = freshPlayers(); logs = []; street = -1; phase = 'idle'; curBet = 0; settled = false; acct = DEMO.pokerChips; window._userPlayed = false;
  banner(''); renderTopbar({ crumb: '德州扑克', chips: acct });
  if (st === 'waiting') {
    P = [P[0], null, null, null, null, null, null, null, null];
  } else if (st === 'buyin') {
    P[0] = null; toFlop(); phase = 'others'; openModal('mBuyin');
  } else if (st === 'full') {
    [3, 6, 8].forEach(function (i, k) { P[i] = { name: EXTRA[k], stack: 1000, cards: [C('2','♣'), C('3','♣')], bet: 0, contrib: 0, folded: false, allin: false, tag: '' }; });
    P[0] = { name: 'jack_q', stack: 1000, cards: [C('5','♣'), C('5','♦')], bet: 0, contrib: 0, folded: false, allin: false, tag: '' };
    startStreet(0); phase = 'others'; others(function (i, p) { if (p.bet < curBet && !p.folded) act(i, 'call'); });
    banner('（第 10 名玩家视角）牌桌已坐满 9 人，无法入座；大厅里这张牌桌显示为“已满”。德扑没有电脑玩家。', 'alert-info');
    openModal('mFull');
  } else if (st === 'drop') {
    toFlop(); phase = 'drop'; P[1].offline = true;
    banner('tiger_k 掉线了。现在轮到他行动：剩余 18 秒内重新登录可回到牌桌继续；超时自动弃牌。', 'alert-warn');
  } else {
    startStreet(0);
    var upto = { river: 3, showdown: 4, lost: 4 }[st] || 0;
    while (street < upto) _origMy('call');
    if (st === 'autofold') {
      act(0, 'fold'); P[0].tag = '超时弃牌'; logs[logs.length - 1] = 'deon_wang 超时，自动弃牌'; phase = 'others';
      others(function (i, p) { if (!p.folded && !p.allin && p.bet < curBet) act(i, 'call'); });
      banner('你 30 秒内没有行动，系统已自动替你弃牌。连续 2 手超时将自动离桌并释放座位', 'alert-warn');
    }
    if (st === 'lost') window._userPlayed = true;
    if (st === 'leave') openModal('mLeave');
  }
  draw(); tick();
}
st = protoPanel([
  {id:'waiting', label:'只有我（等人开局）', group:'入座'},
  {id:'buyin', label:'入座带入（账户为负）'},
  {id:'full', label:'满 9 人，第 10 人无法入座'},
  {id:'preflop', label:'翻牌前·轮到我（可点击推进）', group:'牌局'},
  {id:'drop', label:'翻牌·其他玩家掉线'},
  {id:'river', label:'河牌·有人全下'},
  {id:'autofold', label:'超时自动弃牌'},
  {id:'showdown', label:'摊牌·主池/边池', group:'结算'},
  {id:'lost', label:'本手结算·账户变得更负'},
  {id:'leave', label:'离桌'}
], '在“翻牌前”状态下点击弃牌/跟注/加注，可以一路推进到摊牌和结算。其他玩家的动作由原型脚本给出。');
init();
var _pw = window.innerWidth;
window.addEventListener('resize', function () { if (window.innerWidth === _pw) return; _pw = window.innerWidth; G = null; draw(); });
