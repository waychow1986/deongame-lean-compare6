/* 象棋积分排行榜原型：数据全部写死在本文件中，不连后端 */
'use strict';

/* 原型里出现、意图没有的规则：第 2 轮全部已定（产品负责人：全部按推荐） */
var RULES = [
  { id: 'R1', text: '自己已在榜单中时，榜单下方的“我的名次”条照常显示（附“定位到我”），同时高亮榜单中自己那一行。', alt: '备选：自己在榜内时只高亮那一行，不显示下方的“我的名次”条（只在不在前 100 名时显示）。' },
  { id: 'R2', text: '与第 100 名同分的玩家很多时（例如大量仍为 1000 分的账号），全部列在同一个可滚动的列表里（表头固定），列表上方提示“第 N 名有 X 人同分，已全部列出”。', alt: '备选：同分部分先列出一部分，点“展开其余 X 人”再列出全部。' },
  { id: 'R3', text: '联机对局分出胜负时数据库暂不可用：结果框显示“积分结算中，恢复后自动计入，无需任何操作”，一直保持到计入成功，随后自动变为“前 → 后”；不再出现“结算暂未完成，请稍后在顶栏查看积分”。结算中仍可“回到大厅”或“再来一局”。', alt: '备选：结算中超过 30 秒后，提示改为“服务暂时繁忙，积分会在恢复后自动计入，可以先离开”。' },
  { id: 'R4', text: '离开房间后这一局才结算完成时，不另外提示；顶栏、“我的战绩”和排行榜在下次打开或刷新时显示新积分。', alt: '备选：在大厅弹出短提示“上一局积分已计入：1180 → 1190”。' },
  { id: 'R5', text: '某一局还在结算中时，排行榜和顶栏照常显示结算前的积分，不加“结算中”标注。', alt: '备选：在排行榜自己那一行加“有一局结算中”的小标记。' }
];
function tbd(id) {
  var r = RULES.filter(function (x) { return x.id === id; })[0];
  return '<span class="tbd done" title="' + id + ' 已定（第 2 轮，按推荐）：' + r.text.replace(/"/g, '&quot;') + '">已定 ' + id + '</span>';
}

/* ---------- 写死的玩家数据 ---------- */
var A = ['qi', 'pao', 'ma', 'che', 'xiang', 'shi', 'bing', 'jiang', 'he', 'chu', 'han', 'lan', 'yun', 'feng', 'shan', 'xue'];
var B = ['wang', 'ke', 'xia', 'shen', 'mi', 'long', 'hu', 'ying', 'zi', 'hai', 'tian', 'yu'];
function uname(i) { return A[i % A.length] + B[(i * 7) % B.length] + (i % 5 === 0 ? '' : String(10 + (i * 37) % 89)); }
var TOP = [['qiwang_88', 1460], ['楚河汉界', 1420], ['Alpha车', 1420], ['blindmaster', 1390]]; // 1、2、2、4
var STEP = [10, 0, 0, 0, 10, 0, 0, 10, 0, 0];

/** 生成从高到低的积分表：先放 TOP，再按 STEP 依次递减，直到 count 人 */
function gen(count, startScore, offset) {
  var list = TOP.map(function (t) { return { name: t[0], score: t[1] }; });
  var s = startScore, i = 0;
  while (list.length < count) { s -= STEP[i % STEP.length]; list.push({ name: uname(i + (offset || 0)), score: s }); i++; }
  return list;
}
/** 名次 = 积分比他高的人数 + 1；同分按用户名排序（只影响先后） */
function rankAll(list) {
  list.sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name, 'zh'); });
  var higher = 0;
  list.forEach(function (p, i) { if (i > 0 && p.score < list[i - 1].score) higher = i; p.rank = higher + 1; });
  return list;
}
/** 只保留名次在 100 以内的（与第 100 名同分的全部保留） */
function top100(list) { return list.filter(function (p) { return p.rank <= 100; }); }

var ME = { deon: 'deon', xiaoyu: 'xiaoyu', newbie: 'xinshou2026' };

function scenario(s) {
  var list, me, myRank, myScore, notice = '', foot = '';
  if (s === 'in') {
    list = gen(115, 1380, 0);
    list.splice(30, 0, { name: ME.deon, score: 1180 });
    list = top100(rankAll(list)); me = ME.deon;
  } else if (s === 'out') {
    list = top100(rankAll(gen(130, 1380, 3)));
    me = ME.xiaoyu; myScore = 1020; myRank = 214;
  } else if (s === 'tie100') {
    list = gen(98, 1380, 5);
    var last = list[list.length - 1].score - 10;
    ['huoche9', 'Ming_X', 'paopao', 'zhuque', '老将军'].forEach(function (n) { list.push({ name: n, score: last }); });
    list.push({ name: 'shangxian', score: last - 10 });
    list = top100(rankAll(list)); me = ME.xiaoyu; myScore = 1020; myRank = 158;
    foot = '共 ' + list.length + ' 人上榜：第 99 名有 5 人同分，名次都在 100 以内，全部列出；之后的玩家名次为 104 及以后，不上榜。';
  } else if (s === 'many') {
    list = gen(99, 1290, 7).filter(function (p) { return p.score > 1000; });
    while (list.length < 99) list.push({ name: uname(500 + list.length), score: 1010 });
    for (var k = 0; k < 1850; k++) list.push({ name: k === 1203 ? ME.newbie : 'p' + String(100000 + k * 7919 % 900000), score: 1000 });
    list = top100(rankAll(list)); me = ME.newbie;
    var tieRank = list[list.length - 1].rank, tieN = list.filter(function (p) { return p.rank === tieRank; }).length;
    notice = '<div class="alert alert-info" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">ℹ 第 ' + tieRank + ' 名有 ' + tieN.toLocaleString('en-US') + ' 人同分（1000 分，多为还没下过联机对局的账号），已全部列出，可在列表中滚动查看。' + tbd('R2') + '</div>';
  } else if (s === 'few') {
    list = rankAll([{ name: 'qiwang_88', score: 1020 }, { name: '楚河汉界', score: 1010 }, { name: 'blindmaster', score: 1010 }, { name: ME.deon, score: 1000 }, { name: 'xiaoyu', score: 1000 }, { name: 'Alpha车', score: 990 }]);
    me = ME.deon;
    foot = '刚上线人少时，所有注册账号都在榜上，包括还没下过联机对局、仍为 1000 分的账号。';
  }
  var mine = list && list.filter(function (p) { return p.name === me; })[0];
  if (mine) { myRank = mine.rank; myScore = mine.score; }
  return { list: list, me: me, myRank: myRank, myScore: myScore, inList: !!mine, notice: notice, foot: foot };
}

/* ---------- 渲染 ---------- */
function $(id) { return document.getElementById(id); }
function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function rankChip(p, list, i) {
  var tied = (list[i - 1] && list[i - 1].rank === p.rank) || (list[i + 1] && list[i + 1].rank === p.rank);
  return '<span class="rk' + (p.rank <= 3 ? ' r' + p.rank : '') + '">' + p.rank + '</span>' + (tied ? '<span class="tie">并列</span>' : '');
}
function render(s) {
  var wrap = $('lbWrap');
  $('lbNotice').innerHTML = ''; $('lbFoot').innerHTML = '';
  if (s === 'loading') {
    var sk = ''; for (var i = 0; i < 8; i++) sk += '<tr><td class="c-rank"><div class="skel" style="width:30px"></div></td><td><div class="skel" style="width:' + (120 + i * 17 % 90) + 'px"></div></td><td class="c-score"><div class="skel" style="width:50px;margin-left:auto"></div></td></tr>';
    wrap.innerHTML = '<table class="lb"><thead><tr><th class="c-rank">名次</th><th>玩家</th><th class="c-score">象棋积分</th></tr></thead><tbody>' + sk + '</tbody></table>';
    $('lbTime').textContent = '正在加载排行榜…';
    setTopbar(ME.deon, 1180);
    return;
  }
  if (s === 'error') {
    wrap.innerHTML = '<div class="lb-state"><div class="big">⚠</div><div style="margin:8px 0 14px;color:var(--text)">排行榜加载失败，请稍后再试</div><button class="btn btn-primary" onclick="location.hash=\'s=in\'">重试</button></div>';
    $('lbTime').textContent = '';
    setTopbar(ME.deon, 1180);
    return;
  }
  var d = scenario(s);
  setTopbar(d.me, d.myScore);
  $('lbTime').textContent = '更新于 14:32';
  $('lbNotice').innerHTML = d.notice;
  var rows = d.list.map(function (p, i) {
    var isMe = p.name === d.me;
    return '<tr' + (isMe ? ' class="me" id="myRow"' : '') + '><td class="c-rank">' + rankChip(p, d.list, i) + '</td><td><span class="pname"><span class="avatar">' + esc(p.name.slice(0, 1).toUpperCase()) + '</span><span class="n">' + esc(p.name) + '</span>' + (isMe ? '<span class="metag">我</span>' : '') + '</span></td><td class="c-score">' + p.score + '</td></tr>';
  }).join('');
  var bar;
  if (d.inList) {
    bar = '<div class="mybar" style="outline-offset:-3px"><span class="muted">我的名次</span><span class="big">第 ' + d.myRank + ' 名</span><span>' + esc(d.me) + ' · <b>' + d.myScore + '</b> 分</span><span class="spacer"></span><button class="btn btn-sm" type="button" onclick="document.getElementById(\'myRow\').scrollIntoView({block:\'center\'})">定位到我</button>' + tbd('R1') + '</div>';
  } else {
    bar = '<div class="mybar"><span class="muted">我的名次</span><span class="big">第 ' + d.myRank + ' 名</span><span>' + esc(d.me) + ' · <b>' + d.myScore + '</b> 分</span><span class="spacer"></span><span class="muted" style="font-size:12px">未进入前 100 名 · 联机对局赢一局 +10 分</span></div>';
  }
  wrap.innerHTML = '<div class="lb-scroll"><table class="lb"><thead><tr><th class="c-rank">名次</th><th>玩家</th><th class="c-score">象棋积分</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + bar;
  $('lbFoot').innerHTML = (d.foot ? d.foot + '<br>' : '') + '积分相同的玩家名次相同，后面的名次跳号（例如 1460、1420、1420、1390 依次为第 1、2、2、4 名）；同分玩家按用户名排列。排行榜显示打开或刷新时的积分。';
}
function setTopbar(name, score) {
  $('topScore').textContent = score; $('statScore').textContent = score;
  $('topName').textContent = name + ' ▾'; $('topAvatar').textContent = name.slice(0, 1).toUpperCase();
}

/* ---------- 交互 ---------- */
var current = 'in';
function showTab(lb) {
  $('tabLb').classList.toggle('on', lb); $('tabRooms').classList.toggle('on', !lb);
  $('viewLb').style.display = lb ? '' : 'none'; $('viewRooms').style.display = lb ? 'none' : '';
}
function route() {
  var m = /s=(\w+)/.exec(location.hash); current = m ? m[1] : 'in';
  document.querySelectorAll('#protoBar [data-s]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-s') === current); });
  showTab(true); render(current);
}
if ($('lbWrap')) {
  $('tabRooms').onclick = function () { showTab(false); };
  $('tabLb').onclick = function () { showTab(true); };
  $('sideLb').onclick = function (e) { e.preventDefault(); showTab(true); };
  $('lbRefresh').onclick = function () { render('loading'); setTimeout(function () { render(current === 'loading' || current === 'error' ? 'in' : current); }, 700); };
  $('g-poker').onclick = function () {
    this.classList.add('on'); $('g-xiangqi').classList.remove('on');
    $('tabLb').style.display = 'none'; showTab(false); $('roomsTitle').textContent = '德州扑克 房间';
  };
  $('g-xiangqi').onclick = function () {
    this.classList.add('on'); $('g-poker').classList.remove('on');
    $('tabLb').style.display = ''; $('roomsTitle').textContent = '中国象棋 · 盲棋 房间';
  };
  $('rulesLink').onclick = function (e) { e.preventDefault(); $('rules').scrollIntoView(); };
  window.addEventListener('hashchange', function () { if (location.hash !== '#rules') route(); });
  route();
}
if ($('rulesList')) {
  $('rulesList').innerHTML = RULES.map(function (r) { return '<li><b>' + r.id + '</b> ' + esc(r.text) + '<br><span class="pos" style="font-size:12px">已定：按推荐（产品负责人，第 2 轮）</span></li>'; }).join('');
}
