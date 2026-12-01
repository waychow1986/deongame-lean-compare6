/* 德州扑克牌桌页（FR-040～FR-047、FR-050～FR-053） */
'use strict';
(function () {
  var $ = DG.$, h = DG.h;
  var roomId = DG.qs('room');
  if (!roomId) { location.href = '/lobby?game=poker'; return; }
  var SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' }, SUIT_CN = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
  var ACT = { fold: '弃牌', check: '过牌', call: '跟注', bet: '下注', raise: '加注', allin: '全下', timeout_fold: '超时弃牌', sb: '小盲', bb: '大盲' };
  var PHASE = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌', complete: '本手结束' };
  var fmt = DG.fmtChips;
  var S = null, me = null, poller = null, G = null, member = false, buyinShown = false, lastSettleHand = null, lastTimeoutToast = null;

  function rank(c) { return c[0] === 'T' ? '10' : c[0]; }
  function cardName(c) { return SUIT_CN[c[1]] + ' ' + rank(c); }
  function card(c, cls) {
    if (!c) return h('div', { class: 'pc-card back ' + (cls || ''), role: 'img', 'aria-label': '盖着的牌' });
    var red = c[1] === 'h' || c[1] === 'd';
    return h('div', { class: 'pc-card ' + (red ? 'red ' : '') + (cls || ''), role: 'img', 'aria-label': cardName(c) }, rank(c), h('small', { 'aria-hidden': 'true' }, SUIT[c[1]]));
  }

  /* ---------- 牌桌几何（原型第 3 轮算法：座位、下注筹码、中央区域互不重叠） ---------- */
  function pokerLayout(W) {
    var c = W < 760;
    var swc = Math.floor(Math.min(78, (0.342 * W - 6.74) / 1.342, (0.3215 * W - 6.57) / 1.3215)) - 2;
    var L = { compact: c, W: W, sw: c ? swc : 140, sh: c ? 110 : 144, cw: c ? 26 : 56, ch: c ? 37 : 78, cg: c ? 3 : 8,
      scw: c ? 24 : 38, sch: c ? 34 : 54, fs: c ? (swc < 74 ? 10 : 11) : 13, cbw: c ? 148 : 340, cbh: c ? 164 : 165, chipW: 70, chipH: 22 };
    var rx = W / 2 - L.sw / 2 - 4, cx, cy, ry, seats, chips;
    function rect(x, y, w, hh) { return { l: x - w / 2, r: x + w / 2, t: y - hh / 2, b: y + hh / 2 }; }
    function hit(p, q, gap) { return p.l < q.r + gap && q.l < p.r + gap && p.t < q.b + gap && q.t < p.b + gap; }
    for (ry = Math.max(L.sh, rx * 0.48); ry < 3000; ry += 4) {
      cx = W / 2; cy = ry + L.sh / 2 + 4; seats = []; chips = [];
      var rs = [], ok = true, i, j;
      for (i = 0; i < 9; i++) {
        var a = (90 + i * 40) * Math.PI / 180, x = cx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
        seats.push([x, y]); rs.push(rect(x, y, L.sw, L.sh));
        var dx = cx - x, dy = cy - y, len = Math.sqrt(dx * dx + dy * dy), ux = dx / len, uy = dy / len;
        var d = Math.min(Math.abs(ux) > 1e-6 ? (L.sw / 2) / Math.abs(ux) : 1e9, Math.abs(uy) > 1e-6 ? (L.sh / 2) / Math.abs(uy) : 1e9) + L.chipW / 2 * Math.abs(ux) + L.chipH / 2 * Math.abs(uy) + 8;
        chips.push([x + ux * d, y + uy * d]);
      }
      var cen = rect(cx, cy, L.cbw, L.cbh);
      for (i = 0; i < 9 && ok; i++) {
        if (hit(rs[i], cen, 4)) ok = false;
        for (j = i + 1; j < 9 && ok; j++) if (hit(rs[i], rs[j], 4)) ok = false;
        if (!c) {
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
  function applyLayout() {
    var T = $('table');
    G = pokerLayout(T.clientWidth || 900);
    T.style.height = G.H + 'px';
    T.classList.toggle('compact', G.compact);
    ['cw', 'ch', 'cg'].forEach(function (k) { T.style.setProperty('--' + k, G[k] + 'px'); });
    T.style.setProperty('--sw-cw', G.scw + 'px'); T.style.setProperty('--sw-ch', G.sch + 'px'); T.style.setProperty('--fs', G.fs + 'px');
    var F = $('felt'), fw = G.rx * 1.62, fh = G.ry * 1.5;
    F.style.left = (G.cx - fw / 2) + 'px'; F.style.top = (G.cy - fh / 2) + 'px'; F.style.width = fw + 'px'; F.style.height = fh + 'px';
    F.style.borderWidth = (G.compact ? 8 : 14) + 'px';
    var C = $('center'); C.style.left = G.cx + 'px'; C.style.top = G.cy + 'px'; C.style.width = G.cbw + 'px';
  }

  /* ---------- 绘制 ---------- */
  function mySeat() { return S && S.me.seat; }
  function isOwner() { return !!(S && S.me.isOwner); }
  function seatedN() { return S.counts ? S.counts.seated : S.seats.filter(function (x) { return x.player; }).length; }
  function botsN() { return S.counts ? S.counts.bots : 0; }
  function tableFull() { return seatedN() >= 9; }
  function hand() { return S && S.hand; }
  function winnerSeats() {
    var hd = hand(), out = {};
    if (hd && hd.result) hd.result.pots.forEach(function (p) { p.winners.forEach(function (w) { out[w.seat] = (out[w.seat] || 0) + w.amount; }); });
    return out;
  }
  function seatEl(i, vis) {
    var pos = G.seats[vis];
    var sd = S.seats[i], p = sd.player, hd = hand();
    var style = 'left:' + (pos[0] - G.sw / 2) + 'px;top:' + (pos[1] - G.sh / 2) + 'px;width:' + G.sw + 'px;height:' + G.sh + 'px';
    if (!p) {
      var canSit = member && mySeat() === null && buyinShown;
      var canAdd = isOwner() && !tableFull();
      var inner = [];
      if (canSit) inner.push(h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { sit(i); } }, '坐这里'));
      if (canAdd) inner.push(h('button', { class: 'btn btn-sm addbot-btn', type: 'button', 'aria-label': '在座位 ' + (i + 1) + ' 加入电脑玩家', title: '房主：在这个座位加入电脑玩家', onclick: function () { addBot(i); } }, '＋ 电脑玩家'));
      return h('div', { class: 'seat empty' + (canAdd && !canSit ? ' addbot' : ''), style: style, role: 'region', 'aria-label': '座位 ' + (i + 1) },
        h('div', { class: 'box' }, inner.length ? h('div', { class: 'stack-btns' }, canSit ? null : h('span', null, '空位'), inner) : '空位'));
    }
    var bot = p.kind === 'bot';
    var acting = hd && !hd.result && hd.toActSeat === i;
    var wins = winnerSeats();
    var cls = 'seat' + (bot ? ' bot' : '') + (acting ? ' act' : '') + (p.folded ? ' fold' : '') + (wins[i] ? ' win' : '') + (!p.connected ? ' off' : '');
    var isMe = p.userId === me.id;
    var cards = h('div', { class: 'cards' });
    if (hd && (p.inHand || (hd.result && hd.shown[i]) || (isMe && hd.myHole && !p.waitingNextHand))) {
      if (isMe && hd.myHole) hd.myHole.forEach(function (c) { cards.appendChild(card(c, 'sm')); });
      else if (hd.shown[i]) hd.shown[i].forEach(function (c) { cards.appendChild(card(c, 'sm')); });
      else if (!p.folded) { cards.appendChild(card(null, 'sm')); cards.appendChild(card(null, 'sm')); }
    }
    var tag = '';
    if (p.waitingNextHand) tag = '下一手参与';
    else if (p.lastAction) tag = ACT[p.lastAction] || '';
    else if (hd && !hd.result && i === hd.sbSeat) tag = '小盲';
    else if (hd && !hd.result && i === hd.bbSeat) tag = '大盲';
    if (p.allIn && !hd.result) tag = '全下';
    if (G.compact && p.bet && hd && !hd.result) tag = (tag ? tag + ' ' : '下注 ') + fmt(p.bet);
    if (!tag && bot) tag = '电脑玩家';
    var tagEl = h('div', { class: 'tag' }, tag || ' ');
    if (bot && p.removing) tagEl = h('div', { class: 'tag leaving' }, '本手结束后离座');
    if (!p.connected) tagEl = h('div', { class: 'tag', style: 'color:var(--bad)' }, '掉线中' + (acting ? '' : ''));
    if (hd && hd.result && hd.shown[i]) {
      var hn = (hd.handNames && hd.handNames[i]) || '';
      tagEl = h('div', { class: 'tag' }, h('b', { style: 'color:' + (wins[i] ? 'var(--ok)' : 'var(--text)') }, wins[i] ? hn + ' · 赢 ' + fmt(wins[i]) : hn));
    } else if (hd && hd.result && wins[i]) tagEl = h('div', { class: 'tag' }, h('b', { style: 'color:var(--ok)' }, '赢 ' + fmt(wins[i])));
    var actingEl = null;
    if (acting && bot) actingEl = h('div', { class: 'tag think' }, '思考中…'); // 电脑玩家不设 30 秒限时（S15）
    else if (acting) actingEl = h('div', { class: 'tag' }, h('span', { 'data-sec': 'seat' }, String(DG.secondsLeft(hd.actionDeadline))), ' 秒', !p.connected ? h('span', { style: 'color:var(--bad)' }, ' · 掉线') : null);
    var box = h('div', { class: 'box' },
      hd && hd.buttonSeat === i ? h('span', { class: 'dbtn', title: '庄家', 'aria-label': '庄家' }, 'D') : null,
      bot && isOwner() ? h('button', { class: 'rmbot', type: 'button', title: '移除电脑玩家', 'aria-label': '移除 ' + p.username, onclick: function (e) { e.stopPropagation(); askRemoveBot(i); } }, '×') : null,
      cards,
      h('div', { class: 'nm', style: isMe ? 'color:var(--brand)' : null }, (bot ? '🤖 ' : '') + p.username + (isMe && !G.compact ? '（我）' : '')),
      h('div', { class: 'stk' }, fmt(p.stack)),
      actingEl || tagEl,
      acting && !bot ? h('div', { class: 'timer', 'aria-hidden': 'true' }, h('i', { 'data-bar': '1', style: 'width:' + Math.min(100, 100 * DG.secondsLeft(hd.actionDeadline) / S.config.actionSeconds) + '%' })) : null);
    return h('div', { class: cls, style: style, role: 'region', 'aria-label': '座位 ' + (i + 1) + (bot ? ' · ' + p.username : '') }, box);
  }

  function draw() {
    var T = $('table');
    if (!G || Math.abs((T.clientWidth || 900) - G.W) > 1) applyLayout();
    T.querySelectorAll('.seat,.betchip').forEach(function (e) { e.remove(); });
    var base = mySeat() === null ? 0 : mySeat();
    var hd = hand();
    for (var i = 0; i < 9; i++) {
      var vis = (i - base + 9) % 9; // 自己在正下方
      T.appendChild(seatEl(i, vis));
      var p = S.seats[i].player;
      if (!G.compact && p && p.bet && hd && !hd.result) T.appendChild(h('div', { class: 'betchip', style: 'left:' + G.chips[vis][0] + 'px;top:' + G.chips[vis][1] + 'px', 'aria-label': p.username + ' 下注 ' + fmt(p.bet) }, fmt(p.bet)));
    }
    drawCenter();
    $('seatCount').textContent = seatedN() + '/9 人' + (botsN() ? ' · 含电脑 ' + botsN() : '');
    drawBotCtl();
    var mine = mySeat() !== null ? S.seats[mySeat()].player : null;
    $('myStack').textContent = mine ? fmt(mine.stack) : '—';
    var acct = S.me.accountChips;
    $('myAcct').textContent = fmt(acct); $('myAcct').className = acct < 0 ? 'neg' : '';
    $('leaveAcct').textContent = fmt(acct); $('leaveAcct').className = acct < 0 ? 'neg' : '';
    var lg = DG.clear($('log'));
    if (!hd) lg.appendChild(h('span', { class: 'muted' }, '还没有牌局'));
    else hd.log.forEach(function (l) { lg.appendChild(h('div', null, l)); });
    lg.scrollTop = lg.scrollHeight;
    drawActions();
  }

  function drawCenter() {
    var C = DG.clear($('center')), hd = hand(), seated = seatedN();
    C.setAttribute('role', 'region'); C.setAttribute('aria-label', '公共牌');
    if (!hd) {
      var noHuman = seated >= 2 && S.seats.every(function (x) { return !x.player || x.player.kind === 'bot'; });
      C.appendChild(h('div', { class: 'msg', style: 'font-size:' + (G.compact ? 14 : 18) + 'px' }, seated < 2 ? '等待其他玩家入座…' : noHuman ? '至少 1 名真人入座才会开始发牌' : '下一手即将开始'));
      C.appendChild(h('div', { class: 'muted', style: 'margin-top:6px;font-size:' + (G.compact ? 12 : 14) + 'px' }, '至少 2 人入座才会开始发牌（当前 ' + seated + '/9，含电脑玩家）'));
      if (seated < 2 && isOwner()) C.appendChild(h('button', { class: 'btn btn-sm', type: 'button', style: 'margin-top:8px', 'aria-label': '加入电脑玩家补位', onclick: function () { addBot(); } }, '🤖 加入电脑玩家补位'));
      C.appendChild(h('div', { class: 'muted', style: 'font-size:12px;margin-top:6px' }, S.nextHandAt ? h('span', null, h('span', { 'data-next': '1' }, String(DG.secondsLeft(S.nextHandAt))), ' 秒后开始') : '满 2 人后 5 秒自动开始'));
      return;
    }
    C.appendChild(h('div', { class: 'muted', style: 'font-size:12px;margin-bottom:' + (G.compact ? 3 : 6) + 'px' }, '第 ' + hd.handNo + ' 手 · ' + PHASE[hd.phase]));
    var bc = h('div', { class: 'board-cards' });
    for (var k = 0; k < 5; k++) bc.appendChild(k < hd.board.length ? card(hd.board[k]) : h('div', { class: 'pc-card slot', 'aria-hidden': 'true' }));
    C.appendChild(bc);
    var pot = h('div', { class: 'pot', role: 'region', 'aria-label': '底池' });
    if (hd.result) {
      // 分池标签一律单行（过长省略，完整内容在提示里），最多 4 个；电脑宽度 3 个以上排成两列，保证摊牌时中央区域高度固定，不压到座位（LF-009）
      var pots = hd.result.pots, MAXP = 4;
      var full = pots.map(function (p, i) {
        var label = (pots.length > 1 ? (i === 0 ? '主池 ' : '边池 ') : '底池 ') + fmt(p.amount) + ' → ';
        return { label: label, text: label + p.winners.map(function (w) { return w.username + (w.handName ? '（' + w.handName + '）' : ''); }).join('、'), p: p };
      });
      var shown = pots.length > MAXP ? full.slice(0, MAXP - 1) : full;
      if (!G.compact && pots.length > 2) pot.classList.add('grid');
      shown.forEach(function (x) {
        var ws = x.p.winners, names;
        // 3 人以上平分只写人数，赢家与牌型见各自座位框（“顺子 · 赢 1,000”）
        if (ws.length > 2) names = ws.length + ' 人平分';
        else names = ws.map(function (w) { return w.username + (!G.compact && w.handName ? '（' + w.handName + '）' : ''); }).join('、');
        pot.appendChild(h('span', { class: 'win', title: x.text }, x.label + names));
      });
      if (shown.length < full.length) {
        var rest = full.slice(shown.length);
        pot.appendChild(h('span', { class: 'win', title: rest.map(function (x) { return x.text; }).join('\n') }, '另 ' + rest.length + ' 个边池 …'));
      }
    } else {
      var total = 0;
      hd.pots.forEach(function (p) { total += p.amount; });
      S.seats.forEach(function (x) { if (x.player) total += x.player.bet; });
      pot.appendChild(h('span', null, '底池 ' + fmt(total)));
      if (hd.pots.length > 1) hd.pots.slice(1).forEach(function (p, i) { pot.appendChild(h('span', null, '边池' + (i + 1) + ' ' + fmt(p.amount))); });
    }
    C.appendChild(pot);
    if (hd.result && S.nextHandAt) C.appendChild(h('div', { class: 'muted', style: 'font-size:' + (G.compact ? 11 : 12) + 'px;margin-top:6px' }, '下一手 ', h('span', { 'data-next': '1' }, String(DG.secondsLeft(S.nextHandAt))), ' 秒后自动开始'));
  }

  /* ---------- 操作区（LF-010） ---------- */
  function drawActions() {
    var A = DG.clear($('actionbar')), hd = hand(), seat = mySeat();
    if (seat === null) {
      if (!member || !buyinShown) A.appendChild(h('span', { class: 'muted' }, '你还没有入座。'));
      else A.appendChild(h('span', { class: 'muted' }, S.me.notice === 'auto_left' ? '你连续 2 手超时，已自动离桌。点一个空座位重新入座，或点“离桌”回到大厅。' : '点一个空座位上的“坐这里”入座（带入 1,000）。'));
      return;
    }
    var p = S.seats[seat].player, o = hd && hd.myOptions;
    if (!o) {
      var msg = !hd ? '等待开局…' : p.waitingNextHand ? '你从下一手开始参与' : hd.result ? '本手已结束' : p.lastAction === 'timeout_fold' ? '你已超时，被自动弃牌，等待本手结束' : p.folded ? '你已弃牌，等待本手结束' : p.allIn ? '你已全下，等待本手结束' : '等待其他玩家行动…';
      A.appendChild(h('span', { class: 'muted' }, msg));
      A.appendChild(h('span', { class: 'spacer' }));
      if (hd && hd.myHole) { A.appendChild(h('span', { class: 'muted', style: 'font-size:12px' }, '我的底牌')); hd.myHole.forEach(function (c) { A.appendChild(card(c, 'sm')); }); }
      return;
    }
    var potNow = 0;
    hd.pots.forEach(function (x) { potNow += x.amount; });
    S.seats.forEach(function (x) { if (x.player) potNow += x.player.bet; });
    A.appendChild(h('div', { class: 'turninfo' }, h('div', { style: 'font-weight:700;color:var(--brand)' }, '轮到你行动'),
      h('div', { class: 'muted', style: 'font-size:12px' }, '剩余 ', h('b', { 'data-sec': 'me' }, String(DG.secondsLeft(hd.actionDeadline))), ' 秒，超时自动弃牌')));
    A.appendChild(h('span', { class: 'spacer' }));
    A.appendChild(h('button', { class: 'btn btn-danger', type: 'button', onclick: function () { send('fold'); } }, '弃牌'));
    if (o.canCheck) A.appendChild(h('button', { class: 'btn', type: 'button', onclick: function () { send('check'); } }, '过牌'));
    else A.appendChild(h('button', { class: 'btn btn-ok', type: 'button', onclick: function () { send('call'); } }, '跟注 ' + fmt(o.callAmount) + (o.callAmount >= p.stack ? '（全下）' : '')));
    if (o.canBet || o.canRaise) {
      var verb = o.canBet ? '下注' : '加注到';
      var label = h('span', null, fmt(o.minRaiseTo));
      var mainBtn = h('button', { class: 'btn btn-primary', type: 'button' }, verb + ' ', label);
      var rng = h('input', { type: 'range', min: o.minRaiseTo, max: o.maxRaiseTo, step: 1, value: o.minRaiseTo, 'aria-label': '加注额' });
      var setV = function (v) {
        v = Math.max(o.minRaiseTo, Math.min(o.maxRaiseTo, Math.round(v)));
        rng.value = String(v);
        var all = v >= o.maxRaiseTo;
        mainBtn.firstChild.textContent = all ? '全下 ' : verb + ' ';
        label.textContent = fmt(v);
      };
      rng.addEventListener('input', function () { setV(+rng.value); });
      var callAmt = o.callAmount;
      // ½池 / 1池：跟注后的底池按比例加注（“加注到”为本轮下注总额）
      var potTo = function (f) { return (o.canBet ? 0 : S.seats[seat].player.bet + callAmt) + Math.round((potNow + callAmt) * f); };
      A.appendChild(h('div', { class: 'raise', style: 'display:flex;flex-direction:column;gap:4px' }, rng,
        h('div', { class: 'row', style: 'gap:4px' },
          h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { setV(potTo(0.5)); } }, '½池'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { setV(potTo(1)); } }, '1池'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { setV(o.maxRaiseTo); } }, '全下'))));
      mainBtn.addEventListener('click', function () {
        var v = +rng.value;
        if (v >= o.maxRaiseTo) send('allin');
        else send(o.canBet ? 'bet' : 'raise', v);
      });
      A.appendChild(mainBtn);
    } else if (!o.canCheck && p.stack > o.callAmount) {
      // 不能再加注（不足一次完整加注的全下没有重新开放加注权）
    } else if (o.canCheck && p.stack > 0) {
      A.appendChild(h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { send('allin'); } }, '全下 ' + fmt(p.stack)));
    }
  }

  var sending = false;
  function send(action, amount) {
    if (sending) return;
    sending = true;
    DG.api('POST', '/api/rooms/' + roomId + '/poker/action', { action: action, amount: amount, actionSeq: hand().actionSeq }).then(function (r) {
      sending = false;
      if (!r.ok && r.status !== 401) DG.toast(DG.errMsg(r), true);
      poller.refresh();
    });
  }
  function sit(i) {
    DG.api('POST', '/api/rooms/' + roomId + '/poker/sit', { seat: i }).then(function (r) {
      if (r.ok) { DG.toast('已入座，带入 1,000'); poller.refresh(); return; }
      var code = r.data && r.data.error && r.data.error.code;
      if (code === 'ROOM_FULL') { DG.openModal('mFull'); return; }
      DG.toast(DG.errMsg(r), true);
      poller.refresh();
    });
  }

  /* ---------- 本手结算（FR-044、FR-048、FR-066、A-11） ---------- */
  var settleRendered = null; // 已渲染的“手号:是否已确认计入”
  function showSettlement() {
    var hd = hand();
    if (!hd || !hd.result) return;
    var mineD = hd.result.deltas.filter(function (d) { return d.userId === me.id; })[0];
    if (!mineD) return;
    var key = hd.handNo + ':' + (mineD.applied ? 1 : 0);
    if (lastSettleHand === hd.handNo) {
      // 已弹出过：只在“结算中”变为“已确认”且框还开着时更新内容
      if (settleRendered !== key && $('mSettle').classList.contains('show')) renderSettlement(hd, mineD, key);
      return;
    }
    lastSettleHand = hd.handNo;
    renderSettlement(hd, mineD, key);
    DG.openModal('mSettle');
  }
  function renderSettlement(hd, mineD, key) {
    settleRendered = key;
    var wins = winnerSeats(), seat = mySeat();
    var how = seat !== null && wins[seat] ? '赢得 ' + fmt(wins[seat]) : mineD.delta < 0 ? '输 ' + fmt(-mineD.delta) : '持平';
    var B = DG.clear($('settleBody'));
    B.appendChild(h('h3', null, '本手结算 ', h('span', { class: 'muted', style: 'font-size:13px;font-weight:400' }, '第 ' + hd.handNo + ' 手')));
    B.appendChild(h('div', { class: 'kv' }, h('span', { class: 'muted' }, '结果'), h('span', null, how)));
    B.appendChild(h('div', { class: 'kv' }, h('span', { class: 'muted' }, '本手盈亏'), h('b', { class: mineD.delta < 0 ? 'neg' : mineD.delta > 0 ? 'pos' : '' }, DG.fmtSigned(mineD.delta))));
    var afterEl = mineD.applied
      ? h('b', { class: mineD.after < 0 ? 'neg' : '' }, fmt(mineD.after))
      : h('span', { class: 'muted' }, '结算中…（自动重试中）');
    B.appendChild(h('div', { class: 'kv' }, h('span', { class: 'muted' }, '账户筹码'), h('span', { 'data-testid': 'settle-account' }, h('span', { class: mineD.before < 0 ? 'neg' : '' }, fmt(mineD.before)), ' → ', afterEl)));
    B.appendChild(h('div', { class: 'alert alert-info', style: 'margin-top:12px' }, '账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 ' + me.xiangqiScore + '）。'));
    B.appendChild(h('div', { class: 'muted', 'data-testid': 'settle-once-note', style: 'font-size:12px;line-height:1.6;margin-bottom:6px' }, '每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。'));
    if (hd.withBots) B.appendChild(h('div', { class: 'muted', 'data-testid': 'settle-bot-note', style: 'font-size:12px;line-height:1.6;margin-bottom:6px' }, '和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。'));
    B.appendChild(h('div', { class: 'muted', style: 'font-size:12px;line-height:1.6' }, '桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。'));
    B.appendChild(h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: function () { DG.closeModal('mSettle'); openLeave(); } }, '离桌'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { DG.closeModal('mSettle'); } }, '继续下一手')));
  }

  /* ---------- 电脑玩家（FR-060～FR-068） ---------- */
  function drawBotCtl() {
    var el = DG.clear($('botCtl'));
    if (!isOwner()) return;
    var full = tableFull();
    el.appendChild(h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': '加入电脑玩家', disabled: full ? 'disabled' : null, title: full ? '已坐满 9 人' : '在空位加入一名电脑玩家', onclick: function () { addBot(); } }, '🤖 加入电脑玩家'));
    if (full) el.appendChild(h('span', { class: 'muted', style: 'font-size:12px;margin-left:6px' }, '已坐满 9 人'));
  }
  var botBusy = false;
  function addBot(seat) {
    if (botBusy) return;
    botBusy = true;
    DG.api('POST', '/api/rooms/' + roomId + '/poker/bots', seat === undefined ? {} : { seat: seat }).then(function (r) {
      botBusy = false;
      if (r.ok) DG.toast(r.data.name + ' 已入座' + (hand() && !hand().result ? '，从下一手开始参与' : ''));
      else if (r.status !== 401) DG.toast(DG.errMsg(r), true);
      poller.refresh();
    });
  }
  function askRemoveBot(i) {
    var p = S.seats[i].player;
    if (!p || p.kind !== 'bot') return;
    var hd = hand();
    var inHand = hd && !hd.result && p.inHand;
    var T = DG.clear($('botRmText'));
    if (inHand) T.appendChild(h('span', null, '牌局进行中。', h('b', { style: 'color:var(--text)' }, p.username), ' 会把这一手打完，本手结束后离座。'));
    else T.appendChild(h('span', null, h('b', { style: 'color:var(--text)' }, p.username), ' 将立即离座，空出这个座位。'));
    $('botRmOk').onclick = function () {
      DG.closeModal('mBotRm');
      DG.api('POST', '/api/rooms/' + roomId + '/poker/bots/remove', { seat: i }).then(function (r) {
        if (r.ok) DG.toast(r.data.removed === 'after_hand' ? p.username + ' 将在本手结束后离座' : '已移除 ' + p.username);
        else if (r.status !== 401) DG.toast(DG.errMsg(r), true);
        poller.refresh();
      });
    };
    DG.openModal('mBotRm');
  }
  $('botRmNo').onclick = function () { DG.closeModal('mBotRm'); };

  /* ---------- 状态 ---------- */
  function onState(d) {
    var prevHand = S && S.hand ? S.hand.handNo : null;
    me = d.me;
    DG.updateWallet(me);
    S = d.room;
    var hd = hand();
    if (hd && prevHand !== null && hd.handNo !== prevHand) DG.closeModal('mSettle');
    $('tName').textContent = S.name;
    $('tNo').textContent = '房间号 ' + S.roomId;
    if (S.me.seat === null && !buyinShown) openBuyin();
    var seat = mySeat();
    if (seat !== null && hd && S.seats[seat].player && S.seats[seat].player.lastAction === 'timeout_fold' && lastTimeoutToast !== hd.handNo) {
      lastTimeoutToast = hd.handNo;
      DG.toast('你已超时，被自动弃牌', true);
    }
    renderBanner();
    draw();
    showSettlement();
  }
  function renderBanner() {
    var b = DG.clear($('banner')), hd = hand();
    if (S.me.notice === 'auto_left') { b.appendChild(h('div', { class: 'alert alert-warn' }, '你连续 2 手超时被自动弃牌，已自动离桌，座位已释放。')); return; }
    if (!hd || hd.result) return;
    var off = S.seats.filter(function (x) { return x.player && !x.player.connected && x.player.userId !== me.id && x.player.inHand; });
    if (off.length) {
      var acting = off.filter(function (x) { return x.seat === hd.toActSeat; })[0];
      b.appendChild(h('div', { class: 'alert alert-warn' }, off.map(function (x) { return x.player.username; }).join('、') + ' 掉线中。',
        acting ? [' 正在等待其重连：剩余 ', h('b', { 'data-sec': 'off' }, String(DG.secondsLeft(hd.actionDeadline))), ' 秒，超时自动弃牌。'] : ' 轮到其行动时限时 30 秒，超时自动弃牌。'));
    }
  }

  function tick() {
    if (!S) return;
    var hd = hand();
    document.querySelectorAll('[data-next]').forEach(function (e) { e.textContent = String(DG.secondsLeft(S.nextHandAt) || 0); });
    if (!hd || hd.result || !hd.actionDeadline) return;
    var left = DG.secondsLeft(hd.actionDeadline);
    document.querySelectorAll('[data-sec]').forEach(function (e) { e.textContent = String(left); });
    document.querySelectorAll('[data-bar]').forEach(function (e) { e.style.width = Math.min(100, 100 * left / S.config.actionSeconds) + '%'; });
  }
  setInterval(tick, 250);

  /* ---------- 入座确认与离桌 ---------- */
  function openBuyin(summary) {
    var acct = S ? S.me.accountChips : me.pokerChips;
    $('biAcct').textContent = fmt(acct); $('biAcct').className = acct < 0 ? 'neg' : '';
    var seated = S ? S.seats.filter(function (x) { return x.player; }).length : summary ? summary.players : 0;
    $('biTable').textContent = (S ? S.name : summary ? summary.name : '牌桌 ' + roomId) + ' · ' + seated + '/9 人';
    DG.openModal('mBuyin');
  }
  $('biBack').onclick = function () {
    if (member) DG.api('POST', '/api/rooms/' + roomId + '/leave', {}).then(function () { location.href = '/lobby?game=poker'; });
    else location.href = '/lobby?game=poker';
  };
  $('biOk').onclick = function () {
    if (member) { buyinShown = true; DG.closeModal('mBuyin'); draw(); return; }
    DG.api('POST', '/api/rooms/' + encodeURIComponent(roomId) + '/join', {}).then(function (r) {
      if (r.ok) { member = true; buyinShown = true; DG.closeModal('mBuyin'); start(); return; }
      var code = r.data && r.data.error && r.data.error.code;
      DG.closeModal('mBuyin');
      if (code === 'ROOM_FULL') { DG.openModal('mFull'); return; }
      if (code === 'ALREADY_IN_ROOM') { location.href = DG.roomUrl({ game: r.data.error.details.game, roomId: r.data.error.details.roomId }); return; }
      $('fullMsg').textContent = DG.errMsg(r, '无法入座');
      DG.openModal('mFull');
    });
  };
  function lastHuman() { return !!(S && S.counts && S.counts.humanMembers === 1); }
  function openLeave() {
    var L = $('leaveLast'), n = S && S.counts ? S.counts.bots : 0;
    if (lastHuman()) {
      L.textContent = '你是桌上最后一名真人玩家。离开后牌桌关闭，' + (n ? '桌上的 ' + n + ' 名电脑玩家一并移出，' : '') + '大厅不再显示这张牌桌。';
      L.style.display = '';
    } else L.style.display = 'none';
    DG.openModal('mLeave');
  }
  $('btnLeave').onclick = function () {
    if (!member) { location.href = '/lobby?game=poker'; return; }
    // 没入座时直接离开；但如果是最后一名真人且桌上有电脑玩家，先确认（FR-068）
    if (mySeat() === null && !(lastHuman() && botsN() > 0)) { leaveNow(); return; }
    openLeave();
  };
  $('leaveNo').onclick = function () { DG.closeModal('mLeave'); };
  $('leaveYes').onclick = leaveNow;
  function leaveNow() {
    if (poller) poller.stop();
    DG.api('POST', '/api/rooms/' + roomId + '/leave', {}).then(function () { location.href = '/lobby?game=poker'; });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { DG.closeModal('mLeave'); DG.closeModal('mSettle'); DG.closeModal('mBotRm'); } });
  var pw = window.innerWidth;
  window.addEventListener('resize', function () { if (window.innerWidth === pw || !S) return; pw = window.innerWidth; G = null; draw(); });

  function start() {
    poller = DG.pollRoom(roomId, onState, function () {
      DG.toast('你已不在这张牌桌', true);
      setTimeout(function () { location.href = '/lobby?game=poker'; }, 1200);
    });
  }

  DG.loadMe().then(function (d) {
    if (!d) return;
    me = d.user;
    DG.renderTopbar(me, '德州扑克');
    var ar = d.activeRoom;
    if (ar && ar.roomId !== roomId) { location.href = DG.roomUrl(ar); return; }
    if (ar) { member = true; start(); return; }
    // 还不是成员：先看牌桌信息，弹出入座确认（FR-040）
    DG.api('GET', '/api/rooms?game=poker&q=' + encodeURIComponent(roomId)).then(function (r) {
      var s = r.ok ? r.data.rooms.filter(function (x) { return x.id === roomId; })[0] : null;
      if (!s) { DG.toast('牌桌不存在或已关闭', true); setTimeout(function () { location.href = '/lobby?game=poker'; }, 1500); return; }
      $('tName').textContent = s.name; $('tNo').textContent = '房间号 ' + s.id; $('seatCount').textContent = s.players + '/9 人';
      applyLayout();
      if (!s.joinable) { DG.openModal('mFull'); return; }
      openBuyin(s);
    });
  });
})();
