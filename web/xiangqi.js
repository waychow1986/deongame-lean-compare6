/* 中国象棋 · 盲棋 对局页（FR-020～FR-035、FR-050～FR-053） */
'use strict';
(function () {
  var $ = DG.$, h = DG.h;
  var roomId = DG.qs('room');
  if (!roomId) { location.href = '/lobby'; return; }

  var GLYPH = { red: { king: '帥', advisor: '仕', elephant: '相', horse: '傌', chariot: '俥', cannon: '炮', pawn: '兵' },
    black: { king: '將', advisor: '士', elephant: '象', horse: '馬', chariot: '車', cannon: '砲', pawn: '卒' } };
  var NAME = { red: { king: '帅', advisor: '仕', elephant: '相', horse: '马', chariot: '车', cannon: '炮', pawn: '兵' },
    black: { king: '将', advisor: '士', elephant: '象', horse: '马', chariot: '车', cannon: '炮', pawn: '卒' } };
  var REASON = {
    checkmate: ['你将死了对方', '你被将死了'], stalemate: ['对方无子可走（困毙）', '你无子可走（困毙）'],
    timeout: ['对手 60 秒内未走子，超时判负', '你 60 秒内未走子，超时判负'], resign: ['对手认输', '你认输了'],
    leave: ['对手在对局中离开，按认输处理', '你在对局中离开，按认输处理'], perpetual_check: ['对手长将，判负', '你长将，判负'],
  };
  var DRAW_REASON = { draw_agreed: '双方同意和棋', repetition: '同一局面反复出现，判和', move_limit: '连续 60 回合没有吃子和翻开暗子，判和', bare_kings: '双方都只剩将帅，判和' };
  var TURN_SECONDS = 60; // 联机与人机对局每步限时（FR-035）

  var CELL = 56, OX = 45, OY = 45;
  var S = null; // 最新快照
  var me = null, selected = null, shownResultKey = null, poller = null, prevConnected = {}, prevCheck = null, firstState = true, prevDeclined = null;

  function computeSize() {
    var m = document.querySelector('main'), mw = m ? m.clientWidth : 700;
    // 整块棋盘尽量在一屏内（LF-006）：按棋盘顶端到屏幕底部的可用高度计算，棋盘高 = 10.6 格
    var top = $('board').getBoundingClientRect().top + window.scrollY;
    // 横幅在正常版面中，棋盘上沿随之下移；不再设桌面 44 像素的下限，只保留绝对下限 30（R9）
    var hLimit = (window.innerHeight - top - 8) / 10.6;
    CELL = Math.max(30, Math.floor(Math.min(84, mw / 9.6, hLimit)));
    OX = OY = Math.round(CELL * 0.8);
    var B = $('board');
    B.style.width = (8 * CELL + 2 * OX) + 'px'; B.style.height = (9 * CELL + 2 * OY) + 'px';
    B.style.setProperty('--pc', Math.round(CELL * 0.9) + 'px'); B.style.setProperty('--cell', CELL + 'px');
  }
  function flipped() { return S && S.mySide === 'black'; }
  function sx(col) { return OX + (flipped() ? 8 - col : col) * CELL; }
  function sy(row) { return OY + (flipped() ? row : 9 - row) * CELL; }
  function sqName(c, r) { return 'abcdefghi'[c] + r; }

  function drawGrid() {
    var old = document.querySelector('#board svg'); if (old) old.remove();
    var W = 8 * CELL + 2 * OX, H = 9 * CELL + 2 * OY, L = [];
    var px = function (c) { return OX + c * CELL; }, py = function (r) { return OY + r * CELL; };
    var x0 = px(0), x8 = px(8), y0 = py(0), y9 = py(9);
    for (var r = 0; r < 10; r++) L.push('<line x1="' + x0 + '" y1="' + py(r) + '" x2="' + x8 + '" y2="' + py(r) + '"/>');
    for (var c = 0; c < 9; c++) {
      if (c === 0 || c === 8) L.push('<line x1="' + px(c) + '" y1="' + y0 + '" x2="' + px(c) + '" y2="' + y9 + '"/>');
      else { L.push('<line x1="' + px(c) + '" y1="' + y0 + '" x2="' + px(c) + '" y2="' + py(4) + '"/>'); L.push('<line x1="' + px(c) + '" y1="' + py(5) + '" x2="' + px(c) + '" y2="' + y9 + '"/>'); }
    }
    [[0, 2], [7, 9]].forEach(function (p) { L.push('<line x1="' + px(3) + '" y1="' + py(p[0]) + '" x2="' + px(5) + '" y2="' + py(p[1]) + '"/>'); L.push('<line x1="' + px(5) + '" y1="' + py(p[0]) + '" x2="' + px(3) + '" y2="' + py(p[1]) + '"/>'); });
    var svg = '<svg aria-hidden="true" width="' + W + '" height="' + H + '" stroke="#5e3d14" stroke-width="' + (CELL > 44 ? 1.6 : 1.1) + '">' +
      '<rect x="' + (x0 - 6) + '" y="' + (y0 - 6) + '" width="' + (x8 - x0 + 12) + '" height="' + (y9 - y0 + 12) + '" fill="none" stroke-width="3"/>' + L.join('') +
      '<text x="' + px(1.5) + '" y="' + (py(4.5) + Math.round(CELL * 0.18)) + '" fill="#6b4a1c" stroke="none" font-size="' + Math.round(CELL * 0.5) + '" font-family="KaiTi,STKaiti,serif">楚 河</text>' +
      '<text x="' + px(5.5) + '" y="' + (py(4.5) + Math.round(CELL * 0.18)) + '" fill="#6b4a1c" stroke="none" font-size="' + Math.round(CELL * 0.5) + '" font-family="KaiTi,STKaiti,serif">漢 界</text></svg>';
    $('board').insertAdjacentHTML('afterbegin', svg);
  }

  function game() { return S && S.game; }
  function myTurn() { var g = game(); return !!(g && !g.result && S.mySide && g.turn === S.mySide); }
  function pieceAt(sq) { var g = game(); if (!g) return null; for (var i = 0; i < g.board.length; i++) if (g.board[i].sq === sq) return g.board[i]; return null; }

  /* ---------- 棋盘 ---------- */
  function renderBoard() {
    var B = $('board');
    B.querySelectorAll('[role=row], .overlay').forEach(function (e) { e.remove(); });
    var g = game();
    var targets = selected && g && g.legalMoves[selected] ? g.legalMoves[selected] : [];
    var last = g && g.lastMove ? [g.lastMove.from, g.lastMove.to] : [];
    // 按屏幕从上到下的顺序输出行，方便读屏与键盘导航
    for (var vr = 0; vr < 10; vr++) {
      var row = h('div', { role: 'row' });
      var r = flipped() ? vr : 9 - vr;
      for (var vc = 0; vc < 9; vc++) {
        var c = flipped() ? 8 - vc : vc;
        var sq = sqName(c, r);
        var cell = h('div', { class: 'cell', role: 'gridcell', 'data-sq': sq, style: 'left:' + sx(c) + 'px;top:' + sy(r) + 'px' });
        cell.addEventListener('click', onCellClick.bind(null, sq));
        if (last.indexOf(sq) >= 0) cell.appendChild(h('div', { class: 'last', 'aria-hidden': 'true' }));
        var p = pieceAt(sq);
        if (p) {
          var side = p.side === 'red' ? '红' : '黑';
          var label = sq + ' ' + side + (p.hidden ? '暗子' : NAME[p.side][p.type]);
          var flip = S._flipAt === sq;
          cell.appendChild(h('button', { type: 'button', class: 'pc ' + (p.side === 'red' ? 'r' : 'b') + (p.hidden ? ' hid' : '') + (selected === sq ? ' sel' : '') + (flip ? ' flip' : ''),
            'aria-label': label, 'aria-pressed': selected === sq ? 'true' : null, title: p.hidden ? '暗子：第一次按所在位置的棋子走法走，走完翻开' : label },
            p.hidden ? '暗' : GLYPH[p.side][p.type]));
        }
        if (targets.indexOf(sq) >= 0) {
          cell.appendChild(h('button', { type: 'button', class: 'dot' + (p ? ' cap' : ''), 'aria-label': '走到 ' + sq }));
        }
        row.appendChild(cell);
      }
      B.appendChild(row);
    }
    S._flipAt = null;
    renderOverlay();
  }

  function onCellClick(sq, e) {
    e.stopPropagation();
    var g = game();
    if (!g || g.result || !S.mySide) return;
    var p = pieceAt(sq);
    if (selected && sq !== selected && !(p && p.side === S.mySide)) { submitMove(selected, sq); return; }
    if (p && p.side === S.mySide) {
      if (!myTurn()) { DG.toast('还没轮到你走', true); return; }
      if (selected === sq) { selected = null; renderBoard(); return; }
      selected = sq;
      if (!g.legalMoves[sq]) DG.toast(p.hidden ? '这枚暗子现在没有可走的位置' : '这个棋子现在没有可走的位置', true);
      renderBoard();
      return;
    }
    if (p && p.side !== S.mySide && !selected) DG.toast('只能走自己的棋子', true);
  }

  var moving = false;
  function submitMove(from, to) {
    if (moving) return;
    var g = game();
    moving = true;
    DG.api('POST', '/api/rooms/' + roomId + '/xiangqi/move', { from: from, to: to, moveNo: g.moveNo }).then(function (r) {
      moving = false;
      if (r.ok) { selected = null; poller.refresh(); return; }
      var err = r.data && r.data.error;
      if (err && err.code === 'STALE_STATE') { selected = null; poller.refresh(); }
      DG.toast(DG.errMsg(r), true); // 局面不变（FR-024、FR-026、FR-028、FR-029）
    });
  }

  /* ---------- 覆盖层：等待对手 / 双方就位 ---------- */
  function renderOverlay() {
    if (!S) return;
    var B = $('board'), ov = null;
    if (S.phase === 'waiting') {
      ov = h('div', { class: 'overlay' }, h('div', { style: 'font-size:40px', 'aria-hidden': 'true' }, '⏳'), h('h2', { style: 'margin:0' }, '等待对手加入…'),
        h('div', { class: 'muted' }, '房间号 ', h('b', { style: 'color:var(--text)' }, S.roomId), ' · 其他玩家可以在大厅的房间列表里看到并加入'));
    } else if (S.phase === 'ready') {
      var vs = h('div', { class: 'vs' });
      S.players.forEach(function (p, i) {
        if (i === 1) vs.appendChild(h('div', { style: 'font-size:26px;font-weight:900;color:var(--brand)' }, 'VS'));
        vs.appendChild(h('div', null, h('span', { class: 'avatar', style: 'width:52px;height:52px;font-size:20px' + (p.userId === me.id ? '' : ';background:linear-gradient(135deg,#ff8a5c,#d9466f)') }, p.username.slice(0, 1).toUpperCase()),
          h('div', { style: 'margin-top:6px' }, p.username + (p.userId === me.id ? '（我）' : '')), h('div', { class: 'muted', style: 'font-size:12px' }, '积分 ' + p.xiangqiScore),
          h('span', { class: 'badge' + (p.ready ? ' badge-ok' : '') }, p.ready ? '已准备' : '未准备')));
      });
      var mine = S.players.filter(function (p) { return p.userId === me.id; })[0];
      ov = h('div', { class: 'overlay' }, h('h2', { style: 'margin:0' }, '双方已就位'), h('div', { class: 'muted' }, '两人都点“准备”后自动开局，红黑方随机分配，红方先走'), vs,
        h('button', { class: 'btn ' + (mine && mine.ready ? '' : 'btn-primary'), type: 'button', onclick: function () { setReady(!(mine && mine.ready)); } }, mine && mine.ready ? '取消准备' : '准备'));
    }
    if (ov) B.appendChild(ov);
  }
  function setReady(v) {
    DG.api('POST', '/api/rooms/' + roomId + '/xiangqi/ready', { ready: v }).then(function (r) {
      if (!r.ok) DG.toast(DG.errMsg(r), true); else poller.refresh();
    });
  }

  /* ---------- 信息栏 ---------- */
  function playerOf(side) { return S.players.filter(function (p) { return p.side === side; })[0]; }
  function playerCard(p, side, isMe) {
    var g = game();
    var turn = g && !g.result && g.turn === side;
    var timed = !p.isAi;
    var left = turn && g.turnDeadline ? DG.secondsLeft(g.turnDeadline) : null;
    var sideCls = side === 'red' ? 'r' : 'b';
    return h('div', { class: 'player' + (turn ? ' turn' : ''), 'data-testid': isMe ? 'player-me' : 'player-opponent' },
      h('span', { class: 'avatar', style: isMe ? '' : 'background:linear-gradient(135deg,#ff8a5c,#d9466f)', 'aria-hidden': 'true' }, p.isAi ? '🤖' : p.username.slice(0, 1).toUpperCase()),
      h('div', { class: 'info' },
        h('div', { class: 'row', style: 'gap:6px' }, h('b', null, p.username), isMe ? h('span', { class: 'muted', style: 'font-size:12px' }, '（我）') : null,
          p.isOwner ? h('span', { class: 'badge', style: 'font-size:11px' }, '房主') : null,
          !p.connected ? h('span', { class: 'badge', style: 'color:var(--bad);border-color:#82303b' }, '掉线中') : null),
        h('div', { class: 'muted', style: 'font-size:12px;margin-top:2px' },
          side ? h('span', { class: 'side ' + sideCls, style: 'width:18px;height:18px;font-size:11px;vertical-align:middle' }, side === 'red' ? '红' : '黑') : null, ' ',
          p.isAi ? '一种难度' : '积分 ' + p.xiangqiScore,
          turn ? [' · ', h('b', { style: 'color:var(--brand)' }, isMe ? '轮到你走' : (p.isAi ? '思考中…' : '对手思考中…'))] : null)),
      timed ? h('div', { class: 'clock' + (turn ? (left !== null && left < 10 ? ' warn' : '') : ' idle'), 'data-clock': side, 'aria-label': (isMe ? '我的' : '对手的') + '剩余时间' }, turn ? DG.fmtClock(left) : '1:00')
        : h('div', { class: 'muted', style: 'font-size:12px' }, '不计时'));
  }
  function emptySeat() {
    return h('div', { class: 'player', style: 'border-style:dashed' }, h('span', { class: 'avatar', style: 'background:#2a3550', 'aria-hidden': 'true' }, '?'),
      h('div', { style: 'flex:1' }, h('b', { class: 'muted' }, '空位'), h('div', { class: 'muted', style: 'font-size:12px' }, '等待玩家加入…')));
  }
  function renderSide() {
    var mine = S.players.filter(function (p) { return p.userId === me.id; })[0];
    var opp = S.players.filter(function (p) { return p.userId !== me.id; })[0];
    var mySide = S.mySide, oppSide = mySide ? (mySide === 'red' ? 'black' : 'red') : null;
    DG.clear($('pOpp')).appendChild(opp ? playerCard(opp, oppSide, false) : emptySeat());
    DG.clear($('pMe')).appendChild(mine ? playerCard(mine, mySide, true) : emptySeat());
    var g = game();
    var cap = function (side) {
      var list = g ? g.captured[side] : [];
      if (!list.length) return h('span', { class: 'muted', style: 'background:none;width:auto;font-size:12px;font-family:inherit' }, (side === 'red' ? '红方' : '黑方') + '暂无被吃的棋子');
      return list.map(function (t) { return h('span', { class: side === 'red' ? 'r' : 'b', title: NAME[side][t] }, GLYPH[side][t]); });
    };
    DG.clear($('capR')).appendChild(h('div', { style: 'display:contents' }, cap('red')));
    DG.clear($('capB')).appendChild(h('div', { style: 'display:contents' }, cap('black')));
    var mv = DG.clear($('moves'));
    if (!g || !g.moves.length) mv.appendChild(h('span', { class: 'muted' }, '尚未走子'));
    else g.moves.forEach(function (m) { mv.appendChild(h('div', null, m.no + '. ' + m.text)); });
    mv.scrollTop = mv.scrollHeight;
    renderActions();
  }

  function renderActions() {
    var A = DG.clear($('actions'));
    var g = game();
    if (S.phase === 'playing') {
      A.appendChild(h('div', { class: 'row' },
        h('button', { class: 'btn btn-danger', style: 'flex:1;justify-content:center', type: 'button', onclick: openResign }, '🏳 认输'),
        S.mode === 'online' ? h('button', { class: 'btn', style: 'flex:1;justify-content:center', type: 'button', disabled: !!g.drawOffer, onclick: offerDraw }, '🤝 求和') : null,
        h('button', { class: 'btn', style: 'flex:1;justify-content:center', type: 'button', onclick: openLeave }, '离开')));
      A.appendChild(h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px;line-height:1.6' },
        S.mode === 'online' ? '认输或对局中离开按输棋结算；求和需对方同意，和棋积分不变。' : '人机对局认输或离开判负，不计积分。'));
    } else {
      A.appendChild(h('button', { class: 'btn', style: 'width:100%;justify-content:center', type: 'button', onclick: leaveNow }, '离开'));
      A.appendChild(h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px;line-height:1.6' }, '开局前可以随时离开，不影响积分。房间里没有人时自动关闭；房主离开时房间留给另一名玩家，由他成为房主。'));
      if (S.phase === 'ended') {
        A.insertBefore(h('button', { class: 'btn btn-primary', style: 'width:100%;justify-content:center;margin-bottom:8px', type: 'button', onclick: rematch }, '再来一局'), A.firstChild);
      }
    }
  }

  /* ---------- 状态栏与横幅 ---------- */
  /** 显示或清除横幅；key 相同（内容没变）时不重建，避免倒计时导致闪烁。内容变化后按剩余高度重画棋盘（R9） */
  var bannerKey = '';
  function banner(kind, nodes, key) {
    var k = kind ? kind + '|' + (key || (typeof nodes === 'string' ? nodes : '')) : '';
    if (k === bannerKey && k !== kind + '|') return;
    bannerKey = k;
    var b = DG.clear($('banner'));
    if (kind) b.appendChild(h('div', { class: 'alert alert-' + kind }, nodes));
    relayout();
  }
  function relayout() {
    if (!S) return;
    computeSize(); drawGrid(); renderBoard();
  }
  var declinedKey = null, declinedDismissed = null;
  /** 打开页面时对局已在进行（自己回到对局）：记下当时的局号与步数 */
  var returned = null;
  function renderStatus() {
    var st = $('status'), g = game();
    st.classList.remove('chk');
    var text = '';
    if (S.phase === 'waiting') text = '等待对手加入';
    else if (S.phase === 'ready') text = '双方就位，等待准备';
    else if (g && g.result) text = '对局结束';
    else if (g) {
      if (g.inCheck) { st.classList.add('chk'); text = g.inCheck === S.mySide ? '将军！你被将军了 · ' : '将军 · '; }
      var turnP = playerOf(g.turn);
      text += myTurn() ? '轮到你走' : turnP && turnP.isAi ? '电脑思考中…' : '对手思考中…';
    }
    st.textContent = text;
  }
  /** 其他横幅取代“回到对局”横幅：之后不再回到它 */
  function show(kind, nodes, key) { returned = null; banner(kind, nodes, key); }
  function renderBanner() {
    var g = game();
    if (!g || g.result) { banner(null); return; }
    var opp = S.players.filter(function (p) { return p.userId !== me.id && !p.isAi; })[0];
    if (g.drawOffer && g.drawOffer.from !== S.mySide) {
      show('info', [h('span', null, '🤝 对手 ' + (opp ? opp.username : '') + ' 请求和棋。同意后对局结束，双方积分不变。'),
        h('span', { class: 'acts' },
          h('button', { class: 'btn btn-sm btn-ok', type: 'button', onclick: function () { answerDraw(true); } }, '同意和棋'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { answerDraw(false); } }, '拒绝'))], 'oppOffer:' + g.moveNo);
      return;
    }
    if (g.drawOffer && g.drawOffer.from === S.mySide) { show('info', '🤝 已向对手发出求和，等待对方回应…'); return; }
    if (opp && !opp.connected) {
      var oppTurn = g.turn === opp.side;
      show('warn', oppTurn
        ? ['对手 ' + opp.username + ' 掉线了，正在等待重连：剩余 ', h('b', { 'data-countdown': 'opp' }, String(DG.secondsLeft(g.turnDeadline))), ' 秒，超时未回来判对手负。']
        : '对手 ' + opp.username + ' 掉线了。轮到对手走时开始计时 60 秒，超时未回来判对手负。', 'offline:' + opp.userId + ':' + oppTurn);
      return;
    }
    // 对手拒绝求和：横幅提示，点“知道了”或下一步走子后消失（FR-036）
    if (declinedKey && declinedKey === prevDeclined && declinedDismissed !== declinedKey) {
      show('warn', [h('span', null, '对手拒绝了求和，对局继续。'),
        h('span', { class: 'acts' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { declinedDismissed = declinedKey; renderBanner(); } }, '知道了'))], 'declined:' + declinedKey);
      return;
    }
    if (myTurn() && g.turnDeadline && DG.secondsLeft(g.turnDeadline) < 10) { show('warn', '还剩不到 10 秒！60 秒内不走子将超时判负。'); return; }
    // 自己回到对局：显示到下一步走子为止；轮到自己时剩余秒数随倒计时更新（FR-036、LF-012）
    if (returned && returned.gameNo === g.gameNo && returned.moveNo === g.moveNo) {
      if (myTurn() && g.turnDeadline) banner('ok', ['已重新连接，回到对局。当前轮到你走，剩余 ', h('b', { 'data-countdown': 'me' }, String(DG.secondsLeft(g.turnDeadline))), ' 秒。'], 'back:mine:' + g.moveNo);
      else banner('ok', '已重新连接，回到对局。');
      return;
    }
    returned = null;
    if ($('banner').dataset.keep) return;
    banner(null);
  }
  function flash(kind, text, ms) {
    show(kind, text);
    $('banner').dataset.keep = '1';
    setTimeout(function () { delete $('banner').dataset.keep; if (S) renderBanner(); }, ms || 3000);
  }

  /* ---------- 结果框（LF-008） ---------- */
  function renderResult() {
    var g = game();
    if (!g || !g.result) { DG.closeModal('mResult'); return; }
    var key = g.gameNo + ':' + (g.result.settlement.pending ? 'p' : 'd');
    if (shownResultKey === key) return;
    var firstShow = !shownResultKey || shownResultKey.split(':')[0] !== String(g.gameNo);
    shownResultKey = key;
    var res = g.result, mySide = S.mySide;
    var kind = res.winner === null ? 'draw' : res.winner === mySide ? 'win' : 'lose';
    var title = kind === 'win' ? '你赢了' : kind === 'lose' ? '你输了' : '和棋';
    var color = kind === 'win' ? 'var(--ok)' : kind === 'lose' ? 'var(--bad)' : 'var(--info)';
    var why = res.winner === null ? DRAW_REASON[res.reason] || '和棋' : (REASON[res.reason] || ['', ''])[kind === 'win' ? 0 : 1];
    var opp = S.players.filter(function (p) { return p.userId !== me.id; })[0];
    var st = res.settlement;
    var mine = st.entries.filter(function (e) { return e.userId === me.id; })[0] || { before: me.xiangqiScore, after: me.xiangqiScore, delta: 0 };
    var note = '';
    if (!st.rated) note = '和电脑对战不计积分，积分保持不变。';
    else if (kind === 'draw') note = '和棋双方积分不变。';
    else if (kind === 'lose' && mine.before === 0) note = '积分最低为 0，已为 0 时输棋不再扣分。';
    var dTxt = mine.delta > 0 ? h('span', { class: 'pos' }, '（+' + mine.delta + '）') : mine.delta < 0 ? h('span', { class: 'neg' }, '（−' + Math.abs(mine.delta) + '）') : h('span', { class: 'muted' }, '（±0）');
    var body = DG.clear($('resultBody'));
    body.setAttribute('aria-label', title);
    body.appendChild(h('div', { class: 'result-big', style: 'color:' + color }, title));
    body.appendChild(h('div', { class: 'muted', style: 'text-align:center' }, why + (S.mode === 'ai' ? ' · 人机对战' : opp ? ' · 对手 ' + opp.username : '')));
    // 结算中（LF-005、FR-020）：一直保持到计入，长轮询拿到新快照后自动变为“前 → 后”
    if (st.pending) {
      body.appendChild(h('div', { class: 'score-change score-pending', 'data-testid': 'score-pending', role: 'status' },
        h('span', { class: 'spin', 'aria-hidden': 'true' }), '象棋积分结算中…'));
      body.appendChild(h('div', { class: 'alert alert-warn', style: 'text-align:center' }, '服务暂时繁忙，这一局的积分会在恢复后自动计入（只计一次），无需任何操作。'));
    } else body.appendChild(h('div', { class: 'score-change', 'data-testid': 'score-change' }, h('span', { class: 'muted', style: 'font-size:14px' }, '象棋积分'), String(mine.before), h('span', { class: 'muted' }, '→'), String(mine.after), dTxt));
    if (note && !st.pending) body.appendChild(h('div', { class: 'alert alert-info', style: 'text-align:center' }, note));
    body.appendChild(h('div', { class: 'actions', style: 'justify-content:center' },
      h('button', { class: 'btn', type: 'button', onclick: leaveNow }, '回到大厅'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: rematch }, '再来一局')));
    if (S.mode === 'online') body.appendChild(h('div', { class: 'muted', style: 'font-size:12px;text-align:center;margin-top:10px' }, '再来一局：双方留在房间，都点“准备”后重新随机开局'));
    if (firstShow || $('mResult').classList.contains('show')) DG.openModal('mResult');
  }

  /* ---------- 操作 ---------- */
  function post(path, body) {
    return DG.api('POST', '/api/rooms/' + roomId + path, body || {}).then(function (r) {
      if (!r.ok && r.status !== 401) DG.toast(DG.errMsg(r), true);
      if (r.ok) poller.refresh();
      return r;
    });
  }
  function rematch() {
    DG.closeModal('mResult');
    if (S.mode === 'ai') post('/xiangqi/rematch');
    else if (S.phase === 'ended') post('/xiangqi/ready', { ready: true }).then(function (r) { if (r.ok) DG.toast('已准备，等待对手准备'); });
  }
  function offerDraw() { post('/xiangqi/draw-offer').then(function (r) { if (r.ok) poller.refresh(); }); }
  function answerDraw(accept) { post('/xiangqi/draw-response', { accept: accept }); }
  function scoreText() {
    var s = me.xiangqiScore;
    if (S.mode === 'ai') return '人机对局不计积分。';
    return s === 0 ? '你的积分为 0，输棋后仍为 0。' : '象棋积分 ' + s + ' → ' + Math.max(0, s - 10) + '（−' + Math.min(10, s) + '）。';
  }
  function openResign() { $('resignText').textContent = '认输按输棋结算：' + scoreText(); DG.openModal('mResign'); }
  function openLeave() { $('leaveText').textContent = '对局进行中离开房间按认输处理：' + scoreText(); DG.openModal('mLeave'); }
  $('resignNo').onclick = function () { DG.closeModal('mResign'); };
  $('resignYes').onclick = function () { DG.closeModal('mResign'); post('/xiangqi/resign'); };
  $('leaveNo').onclick = function () { DG.closeModal('mLeave'); };
  $('leaveYes').onclick = function () { DG.closeModal('mLeave'); leaveNow(); };
  function leaveNow() {
    poller.stop();
    DG.api('POST', '/api/rooms/' + roomId + '/leave', {}).then(function () { location.href = '/lobby'; });
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { ['mResign', 'mLeave'].forEach(DG.closeModal); if (selected) { selected = null; renderBoard(); } }
  });

  /* ---------- 状态更新 ---------- */
  function onState(d) {
    var prev = S;
    me = d.me;
    DG.updateWallet(me);
    S = d.room;
    var g = game();
    // 翻子动画：最新一步翻开了暗子
    if (g && prev && prev.game && g.moveNo === prev.game.moveNo + 1 && g.moves.length && g.moves[g.moves.length - 1].revealed) S._flipAt = g.lastMove.to;
    if (!g || !prev || !prev.game || prev.game.moveNo !== g.moveNo || prev.game.gameNo !== g.gameNo || !myTurn()) selected = null;
    if (g && g.inCheck && g.inCheck !== prevCheck) { var cb = $('checkBanner'); cb.classList.add('show'); setTimeout(function () { cb.classList.remove('show'); }, 900); }
    prevCheck = g ? g.inCheck : null;
    // 对手重新连接 / 掉线
    S.players.forEach(function (p) {
      if (p.userId !== me.id && !p.isAi && prevConnected[p.userId] === false && p.connected && S.phase === 'playing') flash('ok', '对手 ' + p.username + ' 已重新连接，对局继续。');
      prevConnected[p.userId] = p.connected;
    });
    if (g && g.lastDrawDeclinedBy && g.lastDrawDeclinedBy !== S.mySide && prevDeclined !== g.lastDrawDeclinedBy + g.moveNo && prev) declinedKey = g.lastDrawDeclinedBy + g.moveNo;
    prevDeclined = g && g.lastDrawDeclinedBy ? g.lastDrawDeclinedBy + g.moveNo : null;
    if (firstState) {
      firstState = false;
      $('roomTitle').textContent = S.mode === 'ai' ? '和电脑对战' : S.name;
      $('roomNo').textContent = '房间号 ' + S.roomId;
      $('roomNo').style.display = S.mode === 'ai' ? 'none' : '';
      $('modeBadge').textContent = S.mode === 'ai' ? '人机对战 · 不计积分' : '联机对战 · 计积分';
      $('ruleClock').textContent = S.mode === 'ai' ? '你每步限时 60 秒，超时判负；电脑不计时。' : '每步限时 60 秒，超时判负。';
      DG.renderTopbar(me, '中国象棋 · 盲棋');
      computeSize(); drawGrid();
      // 打开页面时对局已在进行，就是回到对局（含第一步之前掉线）；刚开局 3 秒内进入（例如开人机对局后进入房间页）不算
      if (g && !g.result && S.mySide && (g.moveNo > 0 || (g.turnDeadline && DG.secondsLeft(g.turnDeadline) <= TURN_SECONDS - 3))) {
        returned = { gameNo: g.gameNo, moveNo: g.moveNo };
      }
    }
    renderBoard(); renderSide(); renderStatus(); renderBanner(); renderResult();
  }

  function tick() {
    if (!S) return;
    var g = game();
    if (!g || g.result || !g.turnDeadline) return;
    var left = DG.secondsLeft(g.turnDeadline);
    document.querySelectorAll('[data-clock="' + g.turn + '"]').forEach(function (el) {
      el.textContent = DG.fmtClock(left);
      el.classList.toggle('warn', left < 10);
    });
    var cd = document.querySelector('[data-countdown]');
    if (cd) cd.textContent = String(left);
    if (myTurn() && left < 10 && !$('banner').dataset.keep) renderBanner();
  }
  setInterval(tick, 250);

  var rw = window.innerWidth, rh = window.innerHeight;
  window.addEventListener('resize', function () {
    if (!S || (window.innerWidth === rw && window.innerHeight === rh)) return;
    rw = window.innerWidth; rh = window.innerHeight;
    computeSize(); drawGrid(); renderBoard();
  });

  DG.loadMe().then(function (d) {
    if (!d) return;
    me = d.user;
    DG.renderTopbar(me, '中国象棋 · 盲棋');
    if (!d.activeRoom || d.activeRoom.roomId !== roomId) {
      if (d.activeRoom) { location.href = DG.roomUrl(d.activeRoom); return; }
      // 不在这个房间：尝试加入（从链接直接进入）
      DG.api('POST', '/api/rooms/' + encodeURIComponent(roomId) + '/join', {}).then(function (r) {
        if (r.ok) start();
        else { DG.toast(DG.errMsg(r, '无法进入房间'), true); setTimeout(function () { location.href = '/lobby'; }, 1500); }
      });
      return;
    }
    start();
  });
  function start() {
    poller = DG.pollRoom(roomId, onState, function () {
      DG.toast('你已不在这个房间', true);
      setTimeout(function () { location.href = '/lobby'; }, 1200);
    });
  }
})();
