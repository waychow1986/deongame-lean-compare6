/* 登录页（FR-003、FR-051、A-02、A-08） */
'use strict';
(function () {
  var $ = DG.$, h = DG.h;
  var alertBox = $('alert');
  function showAlert(kind, nodes) { DG.clear(alertBox).appendChild(h('div', { class: 'alert alert-' + kind }, nodes)); }

  var reason = DG.qs('reason');
  if (reason === 'logout') showAlert('info', '你已退出登录。积分和德扑筹码保存在账号上，下次登录仍在。');
  if (reason === 'replaced') showAlert('warn', '你的账号已在别处登录，本页面已退出。如需继续，请重新登录。');

  /** 有进行中的对局：提示并 1 秒后直接回到对局（FR-051、R14） */
  function backToGame(ar) {
    var left = ar.myTurnDeadline ? DG.secondsLeft(ar.myTurnDeadline) : null;
    var where = DG.gameName(ar.game) + ' · 房间 ' + ar.roomId;
    if (left !== null) showAlert('warn', ['你有一局进行中的对局（' + where + '），行动限时剩余 ', h('b', null, left + ' 秒'), '。正在回到对局…']);
    else showAlert('warn', '你有一局进行中的对局（' + where + '），正在回到对局…');
    setTimeout(function () { location.href = DG.roomUrl(ar); }, 1000);
  }

  // 浏览器仍有有效会话：有对局就提示并回去，否则直接进大厅
  DG.api('GET', '/api/me', undefined, { noAuthRedirect: true }).then(function (r) {
    if (!r.ok || !r.data) return;
    DG.syncClock(r.data.serverNow);
    var ar = r.data.activeRoom;
    if (ar && ar.inGame) backToGame(ar);
    else if (ar) location.href = DG.roomUrl(ar);
    else location.href = '/lobby';
  });

  $('f').addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('u').value.trim(), p = $('p').value;
    $('um').textContent = ''; $('pm').textContent = '';
    $('u').classList.remove('err'); $('p').classList.remove('err');
    var bad = false;
    if (!u) { $('um').textContent = '请输入用户名'; $('u').classList.add('err'); bad = true; }
    if (!p) { $('pm').textContent = '请输入密码'; $('p').classList.add('err'); bad = true; }
    if (bad) return;
    var btn = $('submit'); btn.disabled = true;
    DG.api('POST', '/api/auth/login', { username: u, password: p }, { noAuthRedirect: true }).then(function (r) {
      btn.disabled = false;
      if (r.ok) {
        var ar = r.data.activeRoom;
        if (ar && ar.inGame) { btn.disabled = true; backToGame(ar); }
        else location.href = ar ? DG.roomUrl(ar) : '/lobby';
        return;
      }
      $('p').value = '';
      $('p').classList.add('err');
      showAlert('err', DG.errMsg(r, '登录失败，请稍后再试'));
    });
  });
})();
