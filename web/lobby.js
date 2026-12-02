/* 游戏大厅（FR-010～FR-015、AC2、AC18） */
'use strict';
(function () {
  var $ = DG.$, h = DG.h;
  var game = DG.qs('game') === 'poker' ? 'poker' : 'xiangqi';
  var filter = 'all', page = 1, query = '', me = null, loading = 0;
  var view = 'rooms', lbSeq = 0;
  var wantLb = location.hash === '#leaderboard';

  function setGame(g) {
    game = g;
    page = 1;
    $('g-xiangqi').classList.toggle('on', g === 'xiangqi');
    $('g-poker').classList.toggle('on', g === 'poker');
    $('g-xiangqi').setAttribute('aria-pressed', g === 'xiangqi' ? 'true' : 'false');
    $('g-poker').setAttribute('aria-pressed', g === 'poker' ? 'true' : 'false');
    $('title').textContent = g === 'poker' ? '德州扑克 牌桌' : '中国象棋 · 盲棋 房间';
    $('fnote').textContent = g === 'poker' ? '已满的牌桌不能入座；牌局进行中可以入座，从下一手开始参与' : '对局中的房间不能加入';
    // 积分排行榜只在象棋下有（FR-001）；选中德州扑克时隐藏页签并回到房间列表
    $('tabLb').hidden = g === 'poker';
    if (g === 'poker' && view === 'lb') showView('rooms');
    syncUrl();
    load();
  }

  function syncUrl() {
    history.replaceState(null, '', (game === 'poker' ? '/lobby?game=poker' : '/lobby') + (view === 'lb' ? '#leaderboard' : ''));
  }

  /* ---------- 页签：房间列表 / 积分排行榜（LF-001） ---------- */
  function showView(v, focusTab) {
    view = v;
    var lb = v === 'lb';
    [['tabRooms', !lb], ['tabLb', lb]].forEach(function (x) {
      var t = $(x[0]);
      t.classList.toggle('on', x[1]);
      t.setAttribute('aria-selected', x[1] ? 'true' : 'false');
      t.setAttribute('tabindex', x[1] ? '0' : '-1');
    });
    $('viewRooms').hidden = lb;
    $('viewLb').hidden = !lb;
    if (focusTab) $(lb ? 'tabLb' : 'tabRooms').focus();
    syncUrl();
    if (lb) loadLb();
  }
  $('tabRooms').onclick = function () { if (view !== 'rooms') showView('rooms'); };
  $('tabLb').onclick = function () { showView('lb'); };
  $('tabs').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    if ($('tabLb').hidden) return;
    e.preventDefault();
    var next = e.key === 'Home' ? 'rooms' : e.key === 'End' ? 'lb' : view === 'lb' ? 'rooms' : 'lb';
    if (next !== view) showView(next, true);
  });
  // 左侧“查看象棋积分排行榜”：选中德州扑克时先切到象棋（实现中自定的事项 S2）
  $('sideLb').onclick = function (e) {
    e.preventDefault();
    if (game !== 'xiangqi') setGame('xiangqi');
    showView('lb', true);
  };

  /* ---------- 象棋积分排行榜（FR-001～FR-015、LF-002～LF-004） ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function lbHeadRow() {
    return h('thead', null, h('tr', null,
      h('th', { class: 'c-rank', scope: 'col' }, '名次'), h('th', { scope: 'col' }, '玩家'), h('th', { class: 'c-score', scope: 'col' }, '象棋积分')));
  }
  function loadLb() {
    var my = ++lbSeq;
    var wrap = DG.clear($('lbWrap'));
    DG.clear($('lbNotice'));
    DG.clear($('lbTime')).appendChild(h('span', { 'data-testid': 'lb-loading', role: 'status' }, '正在加载排行榜…'));
    $('lbRefresh').disabled = true;
    var sk = h('tbody', null);
    for (var i = 0; i < 8; i++) {
      sk.appendChild(h('tr', { 'aria-hidden': 'true' },
        h('td', { class: 'c-rank' }, h('div', { class: 'skel', style: 'width:30px' })),
        h('td', null, h('div', { class: 'skel', style: 'width:' + (120 + (i * 17) % 90) + 'px' })),
        h('td', { class: 'c-score' }, h('div', { class: 'skel', style: 'width:50px;margin-left:auto' }))));
    }
    wrap.appendChild(h('div', { class: 'lb-scroll' }, h('table', { class: 'lb', 'aria-label': '象棋积分排行榜', 'aria-busy': 'true' }, lbHeadRow(), sk)));
    DG.api('GET', '/api/leaderboard/xiangqi').then(function (r) {
      if (my !== lbSeq) return;
      $('lbRefresh').disabled = false;
      if (!r.ok) {
        if (r.status === 401) return;
        // 加载失败：不保留旧数据（FR-015）
        DG.clear($('lbTime'));
        DG.clear(wrap).appendChild(h('div', { class: 'lb-state', role: 'alert' },
          h('div', { class: 'big', 'aria-hidden': 'true' }, '⚠'),
          h('div', { style: 'margin:8px 0 14px;color:var(--text)' }, '排行榜加载失败，请稍后再试'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: loadLb }, '重试')));
        return;
      }
      renderLb(r.data);
      // 顶栏与“我的战绩”与榜单同一时刻（实现中自定的事项 S4）
      DG.loadMe().then(function (d) { if (d && my === lbSeq) { me = d.user; DG.updateWallet(me); renderStats(); } });
    });
  }

  function renderLb(d) {
    var t = new Date(d.generatedAt);
    DG.clear($('lbTime')).appendChild(h('span', { 'data-testid': 'lb-updated' }, '更新于 ' + pad2(t.getHours()) + ':' + pad2(t.getMinutes())));
    var notice = DG.clear($('lbNotice'));
    if (d.tailTie) {
      notice.appendChild(h('div', { class: 'alert alert-info lb-notice', role: 'status', 'data-testid': 'lb-tie-notice' },
        h('span', { 'aria-hidden': 'true' }, 'ℹ'),
        h('span', { class: 'txt' }, '第 ' + d.tailTie.rank + ' 名有 ' + d.tailTie.count.toLocaleString('en-US') + ' 人同分，已全部列出，可在列表中滚动查看。')));
    }
    var body = h('tbody', null);
    var myRow = null;
    d.entries.forEach(function (e) {
      var tr = h('tr', e.isMe ? { class: 'me', 'data-testid': 'lb-me-row' } : null,
        h('td', { class: 'c-rank' }, h('span', { class: 'rk' + (e.rank <= 3 ? ' r' + e.rank : '') }, String(e.rank)), e.tied ? h('span', { class: 'tie' }, '并列') : null),
        h('td', null, h('span', { class: 'pname' },
          h('span', { class: 'avatar', 'aria-hidden': 'true' }, Array.from(e.username)[0].toUpperCase()),
          h('span', { class: 'n', title: e.username }, e.username),
          e.isMe ? h('span', { class: 'metag' }, '我') : null)),
        h('td', { class: 'c-score' }, String(e.xiangqiScore)));
      if (e.isMe) myRow = tr;
      body.appendChild(tr);
    });
    var scroll = h('div', { class: 'lb-scroll' }, h('table', { class: 'lb', 'aria-label': '象棋积分排行榜' }, lbHeadRow(), body));
    var m = d.me;
    var bar = h('section', { class: 'mybar', 'aria-label': '我的名次', 'data-testid': 'lb-mybar' },
      h('span', { class: 'muted' }, '我的名次'),
      h('span', { class: 'big' }, '第 ' + m.rank + ' 名'),
      h('span', { class: 'who' }, m.username + ' · ', h('b', null, String(m.xiangqiScore)), ' 分'),
      h('span', { class: 'spacer' }),
      m.inList && myRow
        ? h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { myRow.scrollIntoView({ block: 'center' }); } }, '定位到我')
        : h('span', { class: 'muted', style: 'font-size:12px' }, '未进入前 ' + d.rankLimit + ' 名 · 联机对局赢一局 +10 分'));
    DG.clear($('lbWrap')).appendChild(scroll);
    $('lbWrap').appendChild(bar);
  }
  $('lbRefresh').onclick = loadLb;

  function renderStats() {
    $('statScore').textContent = String(me.xiangqiScore);
    var c = $('statChips');
    c.textContent = DG.fmtChips(me.pokerChips);
    c.className = me.pokerChips < 0 ? 'neg' : '';
  }

  function emptyBox(icon, title, text, actions) {
    return h('div', { class: 'empty' }, h('div', { class: 'big', 'aria-hidden': 'true' }, icon), h('h3', { style: 'color:var(--text)' }, title),
      h('div', null, text), actions ? h('div', { class: 'row', style: 'margin-top:16px;justify-content:center;flex-wrap:wrap' }, actions) : null);
  }

  function roomCard(r) {
    var isPk = r.game === 'poker';
    var badge = r.joinable
      ? h('span', { class: 'badge badge-ok' }, isPk && r.status === 'open' ? '可入座' : '等待中')
      : r.status === 'full' ? h('span', { class: 'badge badge-full' }, '已满') : h('span', { class: 'badge badge-busy' }, '对局中');
    var seats = h('div', { class: 'seats', 'aria-hidden': 'true' });
    // 德扑座位点：真人绿色、电脑玩家蓝色（LF-015）
    var nb = isPk ? r.bots || 0 : 0;
    for (var i = 0; i < r.capacity; i++) seats.appendChild(h('i', { class: i < r.players - nb ? 'f' : i < r.players ? 'f bot' : '' }));
    var right = r.joinable
      ? h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: function () { join(r); } }, isPk ? '入座' : '加入')
      : h('span', { class: 'muted', style: 'font-size:12px' }, r.status === 'full' ? '人数已满' : '对局进行中');
    return h('article', { class: 'room' + (r.joinable ? '' : ' off'), 'aria-label': '房间 ' + r.id },
      h('div', { class: 't' }, h('b', { title: r.name }, r.name), h('span', { class: 'spacer' }), badge),
      h('div', { class: 'no' }, '房间号 ' + r.id + ' · 房主 ' + r.owner.username + (isPk ? '' : '（积分 ' + r.owner.xiangqiScore + '）')),
      h('div', { class: 'row' }, seats, h('span', { class: 'muted', style: 'font-size:12px' }, r.players + '/' + r.capacity), h('span', { class: 'spacer' }), right),
      nb ? h('div', { class: 'muted', style: 'font-size:12px' }, h('i', { class: 'botdot', 'aria-hidden': 'true' }), ' 其中电脑玩家 ' + nb + ' 名') : null,
      isPk && r.joinable && r.status === 'open' ? h('div', { class: 'muted', style: 'font-size:12px' }, '牌局进行中，入座后从下一手开始参与') : null);
  }

  function load() {
    var my = ++loading;
    var url = '/api/rooms?game=' + game + '&filter=' + filter + '&page=' + page + (query ? '&q=' + encodeURIComponent(query) : '');
    DG.api('GET', url).then(function (r) {
      if (my !== loading) return;
      var L = DG.clear($('list'));
      if (!r.ok) {
        if (r.status === 401) return;
        L.appendChild(emptyBox('⚠️', '房间列表加载失败', r.status === 0 ? '网络连接不稳定，请稍后再试。' : DG.errMsg(r),
          [h('button', { class: 'btn btn-primary', type: 'button', onclick: load }, '重试')]));
        return;
      }
      var d = r.data;
      if (d.rooms.length === 0 && page > 1) { page = 1; load(); return; }
      if (d.rooms.length === 0) {
        if (query || filter !== 'all') {
          L.appendChild(emptyBox('🔍', '没有符合条件的' + (game === 'poker' ? '牌桌' : '房间'), '换个关键词或筛选条件试试。', null));
        } else if (game === 'poker') {
          L.appendChild(emptyBox('🃏', '现在还没有德扑牌桌', '开一张牌桌，等其他玩家入座（至少 2 人开始）。',
            [h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { openCreate('poker'); } }, '＋ 开牌桌')]));
        } else {
          L.appendChild(emptyBox('🀄', '现在还没有象棋房间', '开一个房间等朋友加入，或者先和电脑下一局。',
            [h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { openCreate('xiangqi'); } }, '＋ 开房间'),
              h('button', { class: 'btn', type: 'button', onclick: function () { createRoom({ game: 'xiangqi', mode: 'ai' }); } }, '🤖 和电脑下一局')]));
        }
        return;
      }
      L.appendChild(h('div', { class: 'rooms' }, d.rooms.map(roomCard)));
      var pages = Math.ceil(d.total / d.pageSize);
      if (pages > 1) {
        var pager = h('nav', { class: 'pager', 'aria-label': '分页' },
          h('button', { class: 'btn btn-sm', type: 'button', disabled: page <= 1, onclick: function () { page--; load(); } }, '上一页'));
        for (var p = 1; p <= pages; p++) {
          (function (p) {
            pager.appendChild(h('button', { class: 'btn btn-sm', type: 'button', 'aria-current': p === page ? 'page' : null,
              style: p === page ? 'border-color:var(--brand)' : null, onclick: function () { page = p; load(); } }, String(p)));
          })(p);
        }
        pager.appendChild(h('button', { class: 'btn btn-sm', type: 'button', disabled: page >= pages, onclick: function () { page++; load(); } }, '下一页'));
        pager.appendChild(h('span', { class: 'muted', style: 'font-size:12px;align-self:center' }, '共 ' + d.total + ' 个' + (game === 'poker' ? '牌桌' : '房间')));
        L.appendChild(pager);
      }
    });
  }

  function join(r) {
    if (r.game === 'poker') { location.href = '/poker?room=' + encodeURIComponent(r.id); return; }
    DG.api('POST', '/api/rooms/' + encodeURIComponent(r.id) + '/join', {}).then(function (res) {
      if (res.ok) { location.href = '/xiangqi?room=' + encodeURIComponent(r.id); return; }
      if (res.status === 401) return;
      var err = res.data && res.data.error;
      if (err && err.code === 'ALREADY_IN_ROOM') { location.href = DG.roomUrl({ game: err.details.game, roomId: err.details.roomId }); return; }
      var msg = err && err.code === 'ROOM_NOT_JOINABLE' ? '你点“加入”的同时，房间 ' + r.id + ' 已被其他玩家加入并开始对局，不能再加入。'
        : err && err.code === 'ROOM_NOT_FOUND' ? '房间 ' + r.id + ' 已经关闭。' : DG.errMsg(res);
      $('jfMsg').textContent = msg;
      DG.openModal('mJoinFail');
      load();
    });
  }

  // ---------- 开房间 ----------
  var cGame = 'xiangqi', cMode = 'online', nameTouched = false;
  function syncCreate() {
    document.querySelectorAll('#optGame label').forEach(function (l) { var on = l.dataset.v === cGame; l.classList.toggle('on', on); l.querySelector('input').checked = on; });
    document.querySelectorAll('#optMode label').forEach(function (l) { var on = l.dataset.v === cMode; l.classList.toggle('on', on); l.querySelector('input').checked = on; });
    $('xqOpts').style.display = cGame === 'xiangqi' ? '' : 'none';
    $('pkOpts').style.display = cGame === 'poker' ? '' : 'none';
    $('nameField').style.display = cGame === 'xiangqi' && cMode === 'ai' ? 'none' : '';
    $('sideNote').textContent = cMode === 'ai' ? '你执红先走，电脑执黑；电脑不计时' : '红黑方开局时随机分配，红方先走；每步限时 60 秒';
    $('nameHint').textContent = '最多 20 个字，默认“用户名 的' + (cGame === 'poker' ? '牌桌' : '房间') + '”';
    if (!nameTouched) $('roomName').value = me.username + ' 的' + (cGame === 'poker' ? '牌桌' : '房间');
    $('nameMsg').textContent = '';
  }
  function openCreate(g) { cGame = g || game; cMode = 'online'; nameTouched = false; syncCreate(); DG.openModal('mCreate'); }
  document.querySelectorAll('#optGame input').forEach(function (i) { i.addEventListener('change', function () { cGame = i.value; syncCreate(); }); });
  document.querySelectorAll('#optMode input').forEach(function (i) { i.addEventListener('change', function () { cMode = i.value; syncCreate(); }); });
  $('roomName').addEventListener('input', function () { nameTouched = true; });
  $('cCancel').onclick = function () { DG.closeModal('mCreate'); };
  $('cOk').onclick = function () {
    var name = $('roomName').value.trim();
    if (Array.from(name).length > 20) { $('nameMsg').textContent = '房间名最多 20 个字'; return; }
    var body = cGame === 'poker' ? { game: 'poker', name: name } : { game: 'xiangqi', mode: cMode, name: cMode === 'ai' ? undefined : name };
    createRoom(body);
  };
  function createRoom(body) {
    var btn = $('cOk'); btn.disabled = true;
    DG.api('POST', '/api/rooms', body).then(function (r) {
      btn.disabled = false;
      if (r.ok) { location.href = DG.roomUrl({ game: r.data.room.game, roomId: r.data.room.id }); return; }
      var err = r.data && r.data.error;
      if (err && err.code === 'ALREADY_IN_ROOM') { location.href = DG.roomUrl({ game: err.details.game, roomId: err.details.roomId }); return; }
      if (err && err.fields && err.fields.name) { $('nameMsg').textContent = '房间名最多 20 个字'; return; }
      DG.toast(DG.errMsg(r), true);
    });
  }

  $('jfOk').onclick = function () { DG.closeModal('mJoinFail'); };
  $('jfCreate').onclick = function () { DG.closeModal('mJoinFail'); openCreate(); };
  $('g-xiangqi').onclick = function () { if (game !== 'xiangqi') setGame('xiangqi'); };
  $('g-poker').onclick = function () { if (game !== 'poker') setGame('poker'); };
  $('refresh').onclick = function () { load(); DG.loadMe().then(function (d) { if (d) { me = d.user; DG.updateWallet(me); renderStats(); } }); };
  $('create').onclick = function () { openCreate(); };
  document.querySelectorAll('.filters button').forEach(function (b) {
    b.onclick = function () {
      filter = b.dataset.f; page = 1;
      document.querySelectorAll('.filters button').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      load();
    };
  });
  var qTimer = null;
  $('search').addEventListener('input', function () {
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { query = $('search').value.trim(); page = 1; load(); }, 300);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') ['mCreate', 'mJoinFail'].forEach(DG.closeModal);
  });

  DG.loadMe().then(function (d) {
    if (!d) return;
    me = d.user;
    DG.renderTopbar(me, '游戏大厅');
    renderStats();
    var ar = d.activeRoom;
    if (ar) {
      // 已在房间里（一人一房，R14）：直接回到房间
      var url = DG.roomUrl(ar);
      if (ar.inGame) {
        $('rcWhere').textContent = DG.gameName(ar.game) + ' · 房间 ' + ar.roomId;
        var left = DG.secondsLeft(ar.myTurnDeadline);
        $('rcMsg').textContent = left !== null ? '对局还在进行，当前轮到你，剩余 ' + left + ' 秒。超过限时未回到对局将按超时处理。' : '对局还在进行，正在带你回到对局。';
        $('rcGo').href = url;
        DG.openModal('mReconnect');
        setTimeout(function () { location.href = url; }, 1000);
      } else location.href = url;
      return;
    }
    setGame(game);
    // 直接访问 /lobby#leaderboard 时打开排行榜
    if (game === 'xiangqi' && wantLb) showView('lb');
  });
})();
