#!/usr/bin/env bash
# DeonGame 依赖探测：PostgreSQL（依赖名 postgres）。
# 只用 bash 与 python3（探测环境没有 psql）；按 PostgreSQL 前后端协议 v3 连接、认证（SCRAM-SHA-256 / MD5 / 明文）
# 并执行一次只读查询。结果写入 $AIDH_PROBE_RESULT；不输出任何机密。
set -uo pipefail

: "${AIDH_PROBE_RESULT:?AIDH_PROBE_RESULT 未设置}"

timeout 25 python3 -I - <<'PY'
import base64, hashlib, hmac, json, os, socket, ssl, struct

out_path = os.environ["AIDH_PROBE_RESULT"]
result = {"reachable": False, "authenticated": False, "results": []}

def write():
    with open(out_path, "w") as f:
        json.dump(result, f)

addr = os.environ.get("AIDH_DEP_POSTGRES_ADDRESS", "")
db = os.environ.get("AIDH_DEP_POSTGRES_DATABASE", "")
user = os.environ.get("AIDH_DEP_POSTGRES_USER", "")
pw = os.environ.get("AIDH_DEP_POSTGRES_PASSWORD", "")
sslmode = (os.environ.get("AIDH_DEP_POSTGRES_SSLMODE", "") or "disable").lower()

host, _, port = addr.rpartition(":")
try:
    port = int(port)
except ValueError:
    write(); raise SystemExit(0)

class AuthFailed(Exception):
    pass

def recv_exact(s, n):
    buf = b""
    while len(buf) < n:
        chunk = s.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("closed")
        buf += chunk
    return buf

def read_msg(s):
    t = recv_exact(s, 1)
    (ln,) = struct.unpack("!I", recv_exact(s, 4))
    return t, recv_exact(s, ln - 4)

def send(s, t, body):
    s.sendall(t + struct.pack("!I", len(body) + 4) + body)

def err_fields(body):
    fields = {}
    for part in body.split(b"\x00"):
        if part:
            fields[chr(part[0])] = part[1:].decode("utf-8", "replace")
    return fields

try:
    sock = socket.create_connection((host, port), timeout=10)
except OSError:
    write(); raise SystemExit(0)
result["reachable"] = True

try:
    if sslmode in ("require", "verify-ca", "verify-full"):
        sock.sendall(struct.pack("!II", 8, 80877103))
        if recv_exact(sock, 1) != b"S":
            raise ConnectionError("server refused TLS")
        ctx = ssl.create_default_context()
        if sslmode == "require":
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        sock = ctx.wrap_socket(sock, server_hostname=host)

    params = b"user\x00" + user.encode() + b"\x00database\x00" + db.encode() + b"\x00\x00"
    body = struct.pack("!I", 196608) + params
    sock.sendall(struct.pack("!I", len(body) + 4) + body)

    nonce = scram_first_bare = server_sig = None
    while True:
        t, b = read_msg(sock)
        if t == b"E":
            f = err_fields(b)
            # 28P01 密码错误、28000 授权失败、3D000 库不存在
            if f.get("C", "").startswith("28") or f.get("C") == "3D000":
                raise AuthFailed()
            raise ConnectionError("server error " + f.get("C", ""))
        if t == b"R":
            (code,) = struct.unpack("!I", b[:4])
            if code == 0:
                continue
            if code == 3:
                send(sock, b"p", pw.encode() + b"\x00")
            elif code == 5:
                salt = b[4:8]
                inner = hashlib.md5(pw.encode() + user.encode()).hexdigest().encode()
                send(sock, b"p", b"md5" + hashlib.md5(inner + salt).hexdigest().encode() + b"\x00")
            elif code == 10:
                if b"SCRAM-SHA-256" not in b[4:].split(b"\x00"):
                    raise ConnectionError("no supported SASL mechanism")
                nonce = base64.b64encode(os.urandom(18)).decode()
                scram_first_bare = "n=,r=" + nonce
                first = ("n,," + scram_first_bare).encode()
                send(sock, b"p", b"SCRAM-SHA-256\x00" + struct.pack("!I", len(first)) + first)
            elif code == 11:
                server_first = b[4:].decode()
                attrs = dict(kv.split("=", 1) for kv in server_first.split(","))
                if not attrs["r"].startswith(nonce):
                    raise ConnectionError("bad SCRAM nonce")
                salted = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(attrs["s"]), int(attrs["i"]))
                client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
                stored_key = hashlib.sha256(client_key).digest()
                final_wo_proof = "c=biws,r=" + attrs["r"]
                auth_msg = ",".join([scram_first_bare, server_first, final_wo_proof]).encode()
                client_sig = hmac.new(stored_key, auth_msg, hashlib.sha256).digest()
                proof = bytes(a ^ b2 for a, b2 in zip(client_key, client_sig))
                server_key = hmac.new(salted, b"Server Key", hashlib.sha256).digest()
                server_sig = base64.b64encode(hmac.new(server_key, auth_msg, hashlib.sha256).digest()).decode()
                send(sock, b"p", (final_wo_proof + ",p=" + base64.b64encode(proof).decode()).encode())
            elif code == 12:
                if b[4:].decode() != "v=" + server_sig:
                    raise ConnectionError("bad SCRAM server signature")
            else:
                raise ConnectionError("unsupported auth method %d" % code)
        elif t == b"Z":
            break
    result["authenticated"] = True

    # 应用启动时会在该库的 public 模式中建表：查询是否有建表权限（只读查询，不改库）
    q = b"SELECT has_schema_privilege(current_user, 'public', 'CREATE')::text\x00"
    send(sock, b"Q", q)
    while True:
        t, b = read_msg(sock)
        if t == b"Z":
            break
    send(sock, b"X", b"")
except AuthFailed:
    result["authenticated"] = False
except (OSError, ConnectionError, ssl.SSLError, ValueError, KeyError):
    pass
finally:
    try:
        sock.close()
    except Exception:
        pass
write()
PY
rc=$?
if [ ! -s "$AIDH_PROBE_RESULT" ]; then
  echo '{"reachable":false,"authenticated":false,"results":[]}' > "$AIDH_PROBE_RESULT"
fi
exit 0
