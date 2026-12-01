/* DeonGame 公共脚本：接口调用、提示、顶栏与个人信息、长轮询、倒计时 */
'use strict';

var DG = (function () {
  var serverOffset = 0; // 服务端时间 − 本机时间

  function qs(name) {
    return new URLSearchParams(location.search).get(name);
  }

  /** 生成 DOM：h('div', {class:'x', onclick: fn}, '文字', child) ——文本一律走 textContent，避免注入 */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'style') el.setAttribute('style', v);
        else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function $(id) { return document.getElementById(id); }

  function fmtChips(n) {
    var s = Math.abs(n).toLocaleString('en-US');
    return (n < 0 ? '−' : '') + s;
  }
  function fmtSigned(n) {
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n).toLocaleString('en-US');
  }

  function toast(msg, isErr) {
    var t = $('toast');
    if (!t) { t = h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast' + (isErr ? ' err' : ''); }, 2600);
  }
  function openModal(id) { $(id).classList.add('show'); var f = $(id).querySelector('button, input'); if (f) setTimeout(function () { f.focus(); }, 30); }
  function closeModal(id) { $(id).classList.remove('show'); }

  var leaving = false;
  function handleAuthError(res) {
    if (res.status !== 401 || leaving) return false;
    leaving = true;
    var code = res.data && res.data.error && res.data.error.code;
    if (code === 'SESSION_REPLACED') {
      toast('账号已在别处登录，本页面已退出', true);
      setTimeout(function () { location.href = '/login?reason=replaced'; }, 1500);
    } else {
      location.href = '/login';
    }
    return true;
  }

  /** 调用接口：返回 {ok, status, data}；网络错误时 status=0 */
  function api(method, path, body, opts) {
    opts = opts || {};
    var init = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    if (opts.signal) init.signal = opts.signal;
    return fetch(path, init).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = null; }
        var res = { ok: r.ok, status: r.status, data: data };
        if (!opts.noAuthRedirect) handleAuthError(res);
        return res;
      });
    }, function () { return { ok: false, status: 0, data: null }; });
  }
  function errMsg(res, fallback) {
    if (res && res.data && res.data.error && res.data.error.message) return res.data.error.message;
    if (res && res.status === 0) return '网络连接失败，请检查网络后重试';
    return fallback || '操作失败，请稍后再试';
  }

  function syncClock(serverNow) { if (typeof serverNow === 'number') serverOffset = serverNow - Date.now(); }
  function now() { return Date.now() + serverOffset; }
  function secondsLeft(deadline) { return deadline ? Math.max(0, Math.ceil((deadline - now()) / 1000)) : null; }
  function fmtClock(sec) { if (sec === null) return '—'; var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }

  /* 顶栏（LF-002）：标识与位置、象棋积分、德扑筹码、头像菜单（个人信息、退出登录） */
  var meCache = null;
  function renderTopbar(me, crumb) {
    meCache = me;
    var el = $('topbar');
    el.className = 'topbar';
    clear(el);
    var initial = (me.username || '?').slice(0, 1).toUpperCase();
    var neg = me.pokerChips < 0 ? 'neg' : '';
    var menu = h('div', { class: 'user-menu', id: 'userMenu' },
      h('button', { class: 'btn', style: 'padding:4px 10px 4px 4px;border-radius:99px', 'aria-label': '个人信息', 'aria-haspopup': 'true', 'aria-expanded': 'false', id: 'userMenuBtn',
        onclick: function (e) { e.stopPropagation(); var open = menu.classList.toggle('open'); this.setAttribute('aria-expanded', open ? 'true' : 'false'); } },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, initial), h('span', { class: 'uname' }, me.username + ' ▾')),
      h('div', { class: 'dropdown card', role: 'region', 'aria-label': '个人信息面板' },
        h('div', { class: 'row', style: 'margin-bottom:12px' }, h('span', { class: 'avatar' }, initial),
          h('div', null, h('b', { 'data-testid': 'profile-username' }, me.username), h('div', { class: 'muted', style: 'font-size:12px' }, '注册于 ' + String(me.createdAt || '').slice(0, 10)))),
        h('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, h('span', { class: 'muted' }, '象棋积分'), h('b', { 'data-testid': 'profile-score' }, String(me.xiangqiScore))),
        h('div', { class: 'row', style: 'justify-content:space-between;margin:6px 0' }, h('span', { class: 'muted' }, '德扑账户筹码'), h('b', { class: neg, 'data-testid': 'profile-chips' }, fmtChips(me.pokerChips))),
        h('div', { class: 'muted', style: 'font-size:12px;margin:8px 0 12px;line-height:1.5' }, '积分只在联机象棋中变化；德扑筹码只记德扑累计盈亏，可以为负，两者互不影响。'),
        h('button', { class: 'btn', onclick: logout }, '退出登录')));
    el.appendChild(h('a', { class: 'logo', href: '/lobby' }, 'Deon', h('span', null, 'Game')));
    if (crumb) el.appendChild(h('span', { class: 'muted crumb' }, '/ ' + crumb));
    el.appendChild(h('div', { class: 'spacer' }));
    el.appendChild(h('div', { class: 'wallet' },
      h('span', { class: 'w', title: '中国象棋积分' }, '♜', h('span', { class: 'lbl' }, ' 象棋积分'), h('b', { 'data-testid': 'wallet-score' }, String(me.xiangqiScore))),
      h('span', { class: 'w', title: '德州扑克账户筹码（累计盈亏，可为负）' }, '♠', h('span', { class: 'lbl' }, ' 德扑筹码'), h('b', { class: neg, 'data-testid': 'wallet-chips' }, fmtChips(me.pokerChips)))));
    el.appendChild(menu);
  }
  function updateWallet(me) {
    if (!meCache || !me) return;
    if (me.xiangqiScore === meCache.xiangqiScore && me.pokerChips === meCache.pokerChips) return;
    var crumbEl = document.querySelector('#topbar .crumb');
    renderTopbar(me, crumbEl ? crumbEl.textContent.replace(/^\/ /, '') : null);
  }
  document.addEventListener('click', function (e) {
    var m = $('userMenu');
    if (m && m.classList.contains('open') && !m.contains(e.target)) { m.classList.remove('open'); var b = $('userMenuBtn'); if (b) b.setAttribute('aria-expanded', 'false'); }
  });

  function logout() {
    api('POST', '/api/auth/logout', {}, { noAuthRedirect: true }).then(function () { location.href = '/login?reason=logout'; });
  }

  /** 取当前用户；未登录时跳到登录页 */
  function loadMe() {
    return api('GET', '/api/me').then(function (r) {
      if (!r.ok) {
        if (r.status !== 401) toast(errMsg(r, '加载失败，请刷新页面'), true);
        return null;
      }
      syncClock(r.data.serverNow);
      return r.data;
    });
  }

  function roomUrl(ar) { return (ar.game === 'poker' ? '/poker' : '/xiangqi') + '?room=' + encodeURIComponent(ar.roomId); }
  function gameName(g) { return g === 'poker' ? '德州扑克' : '中国象棋'; }

  /**
   * 房间状态长轮询（D4）：onState(data) 收到新快照；onGone(res) 房间关闭或已不在房间。
   * 返回 {stop(), refresh()}。
   */
  function pollRoom(roomId, onState, onGone) {
    var version = null, stopped = false, ctrl = null, timer = null, gen = 0;
    function loop() {
      if (stopped) return;
      var my = ++gen;
      ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var url = '/api/rooms/' + encodeURIComponent(roomId) + '/state' + (version === null ? '' : '?after=' + version);
      api('GET', url, undefined, { signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
        if (stopped || my !== gen) return;
        if (r.ok && r.data) {
          syncClock(r.data.serverNow);
          if (version === null || r.data.version !== version) { version = r.data.version; onState(r.data); }
          timer = setTimeout(loop, 0);
        } else if (r.status === 204) {
          timer = setTimeout(loop, 0);
        } else if (r.status === 404 || r.status === 403) {
          stopped = true; onGone(r);
        } else if (r.status === 401) {
          stopped = true;
        } else {
          timer = setTimeout(loop, 1000); // 网络错误或网关断开：稍后重试（K2）
        }
      });
    }
    loop();
    return {
      stop: function () { stopped = true; if (ctrl) ctrl.abort(); clearTimeout(timer); },
      refresh: function () { version = null; gen++; if (ctrl) ctrl.abort(); clearTimeout(timer); stopped = false; timer = setTimeout(loop, 0); },
    };
  }

  return {
    qs: qs, h: h, clear: clear, $: $, fmtChips: fmtChips, fmtSigned: fmtSigned, toast: toast,
    openModal: openModal, closeModal: closeModal, api: api, errMsg: errMsg,
    syncClock: syncClock, now: now, secondsLeft: secondsLeft, fmtClock: fmtClock,
    renderTopbar: renderTopbar, updateWallet: updateWallet, loadMe: loadMe, logout: logout,
    roomUrl: roomUrl, gameName: gameName, pollRoom: pollRoom,
  };
})();
