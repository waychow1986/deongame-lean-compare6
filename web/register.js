/* 注册页（FR-001、FR-002、AC15） */
'use strict';
(function () {
  var $ = DG.$;
  var MSG = {
    username: { REQUIRED: '请输入用户名', USERNAME_FORMAT: '用户名需为 3～16 位中文、字母、数字或下划线', USERNAME_TAKEN: '该用户名已被注册，换一个试试' },
    password: { REQUIRED: '请输入密码', PASSWORD_FORMAT: '密码需为 6～32 位' },
    confirmPassword: { REQUIRED: '请再输入一次密码', PASSWORD_MISMATCH: '两次输入的密码不一致' },
  };
  var IDS = { username: ['u', 'um'], password: ['p', 'pm'], confirmPassword: ['p2', 'p2m'] };
  var RE = /^[㐀-鿿豈-﫿A-Za-z0-9_]+$/;

  function showFields(fields) {
    Object.keys(IDS).forEach(function (k) {
      var ids = IDS[k], code = fields[k];
      $(ids[1]).textContent = code ? (MSG[k][code] || '格式不正确') : '';
      $(ids[0]).classList.toggle('err', !!code);
      $(ids[0]).setAttribute('aria-invalid', code ? 'true' : 'false');
    });
  }

  function localCheck(u, p, p2) {
    var f = {}, n = Array.from(u).length;
    if (!u) f.username = 'REQUIRED';
    else if (n < 3 || n > 16 || !RE.test(u)) f.username = 'USERNAME_FORMAT';
    var pn = Array.from(p).length;
    if (!p) f.password = 'REQUIRED';
    else if (pn < 6 || pn > 32) f.password = 'PASSWORD_FORMAT';
    if (!p2) f.confirmPassword = 'REQUIRED';
    else if (p && p !== p2) f.confirmPassword = 'PASSWORD_MISMATCH';
    return f;
  }

  DG.api('GET', '/api/me', undefined, { noAuthRedirect: true }).then(function (r) { if (r.ok) location.href = '/lobby'; });

  $('f').addEventListener('submit', function (e) {
    e.preventDefault();
    DG.clear($('alert'));
    var u = $('u').value.trim(), p = $('p').value, p2 = $('p2').value;
    var f = localCheck(u, p, p2);
    showFields(f);
    if (Object.keys(f).length) return;
    var btn = $('submit'); btn.disabled = true;
    DG.api('POST', '/api/auth/register', { username: u, password: p, confirmPassword: p2 }, { noAuthRedirect: true }).then(function (r) {
      btn.disabled = false;
      if (r.ok) {
        $('newName').textContent = r.data.user.username;
        $('newScore').textContent = String(r.data.user.xiangqiScore);
        $('newChips').textContent = DG.fmtChips(r.data.user.pokerChips);
        $('formCard').style.display = 'none'; $('okCard').style.display = 'block';
        var n = 3;
        var t = setInterval(function () { n--; $('cd').textContent = String(Math.max(n, 0)); if (n <= 0) { clearInterval(t); location.href = '/lobby'; } }, 1000);
        return;
      }
      var err = r.data && r.data.error;
      if (err && err.fields) showFields(err.fields);
      else DG.clear($('alert')).appendChild(DG.h('div', { class: 'alert alert-err' }, DG.errMsg(r, '注册失败，请稍后再试')));
    });
  });
})();
