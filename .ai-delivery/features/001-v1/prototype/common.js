/* DeonGame 原型公共脚本：数据写死，不连后端 */
var DEMO = {
  user: 'deon_wang',
  score: 1000,        // 象棋积分（新注册 1000）
  pokerChips: -2350   // 德扑账户筹码（可为负）
};

function qs(name) {
  var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search);
  return m ? decodeURIComponent(m[1]) : null;
}
function fmtChips(n) {
  var s = Math.abs(n).toLocaleString('en-US');
  return (n < 0 ? '−' : '') + s;
}
function toast(msg, isErr) {
  var t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast' + (isErr ? ' err' : ''); }, 2200);
}
function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

/* 渲染顶栏（大厅、房间共用） */
function renderTopbar(opts) {
  opts = opts || {};
  var score = opts.score != null ? opts.score : DEMO.score;
  var chips = opts.chips != null ? opts.chips : DEMO.pokerChips;
  var el = document.getElementById('topbar');
  el.className = 'topbar';
  el.innerHTML =
    '<a class="logo" href="lobby.html">Deon<span>Game</span></a>' +
    (opts.crumb ? '<span class="muted crumb">/ ' + opts.crumb + '</span>' : '') +
    '<div class="spacer"></div>' +
    '<div class="wallet">' +
      '<span class="w" title="中国象棋积分">♜<span class="lbl"> 象棋积分</span><b>' + score + '</b></span>' +
      '<span class="w" title="德州扑克账户筹码（累计盈亏，可为负）">♠<span class="lbl"> 德扑筹码</span><b class="' + (chips < 0 ? 'neg' : '') + '">' + fmtChips(chips) + '</b></span>' +
    '</div>' +
    '<div class="user-menu" id="userMenu">' +
      '<button class="btn" style="padding:4px 10px 4px 4px;border-radius:99px" onclick="document.getElementById(\'userMenu\').classList.toggle(\'open\')">' +
        '<span class="avatar">D</span><span class="uname">' + DEMO.user + ' ▾</span></button>' +
      '<div class="dropdown card">' +
        '<div class="row" style="margin-bottom:12px"><span class="avatar">D</span><div><b>' + DEMO.user + '</b><div class="muted" style="font-size:12px">注册于 2026-12-01</div></div></div>' +
        '<div class="row" style="justify-content:space-between;margin:6px 0"><span class="muted">象棋积分</span><b>' + score + '</b></div>' +
        '<div class="row" style="justify-content:space-between;margin:6px 0"><span class="muted">德扑账户筹码</span><b class="' + (chips < 0 ? 'neg' : '') + '">' + fmtChips(chips) + '</b></div>' +
        '<div class="muted" style="font-size:12px;margin:8px 0 12px;line-height:1.5">积分只在联机象棋中变化；德扑筹码只记德扑累计盈亏，可以为负，两者互不影响。</div>' +
        '<a class="btn" style="width:100%;justify-content:center" href="login.html?state=logout">退出登录</a>' +
      '</div>' +
    '</div>';
}

/* 原型状态面板：states = [{id,label,group?}]，切换时以 ?state= 重新打开本页 */
function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
function protoPanel(states, note, extraParams) {
  var cur = qs('state') || states[0].id;
  var p = document.createElement('div');
  var col = lsGet('protoCollapsed'); if (col === null && window.innerWidth < 700) col = '1';
  p.className = 'proto-panel' + (col === '1' ? ' collapsed' : '');
  var html = '<header>原型：切换画面状态<small>收起/展开</small></header><div class="body">';
  var lastGrp = null;
  states.forEach(function (s) {
    if (s.group && s.group !== lastGrp) { html += '<div class="grp">' + s.group + '</div>'; lastGrp = s.group; }
    var href = '?state=' + s.id + (s.params ? '&' + s.params : (extraParams ? '&' + extraParams : ''));
    var on = s.id === cur && (!s.params || location.search.indexOf(s.params) >= 0 || (s.params === 'mode=online' && location.search.indexOf('mode=ai') < 0));
    html += '<a href="' + href + '" class="' + (on ? 'cur' : '') + '">' + s.label + '</a>';
  });
  html += '<div class="grp">其他</div><a href="index.html">← 原型目录</a>';
  if (note) html += '<div class="note">' + note + '</div>';
  html += '</div>';
  p.innerHTML = html;
  p.querySelector('header').onclick = function () {
    p.classList.toggle('collapsed');
    lsSet('protoCollapsed', p.classList.contains('collapsed') ? '1' : '0');
  };
  document.body.appendChild(p);
  return cur;
}
