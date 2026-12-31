// Plugin: multi-language SNMP Trap / SUBTREE code generator (NMS + peer simulator).
(function () {
  const App = window.App;
  const { h } = App;
  const U = App.utils;

  function oidKey(oid) {
    return String(oid).split(".").map((x) => parseInt(x, 10) || 0);
  }

  function trapOidOf(p) {
    const ent = String(p.enterpriseOid || "1.3.6.1.4.1.99999").trim().replace(/\.$/, "");
    return ent + ".0." + (parseInt(p.specificTrap, 10) || 1);
  }

  const TOKENS = {
    HOST: (p) => p.host,
    BIND_HOST: (p) => p.bindHost,
    TARGET_PORT: (p) => p.targetPort,
    LISTEN_PORT: (p) => p.listenPort,
    COMMUNITY: (p) => p.community,
    ENTERPRISE_OID: (p) => p.enterpriseOid,
    SPECIFIC_TRAP: (p) => parseInt(p.specificTrap, 10) || 0,
    TRAP_OID: (p) => trapOidOf(p),
    TRAP_VERSION: (p) => p.trapVersion,
    AGENT_IP: (p) => p.agentIp,
    ROOT_OID: (p) => p.rootOid,
    MAX_REPETITIONS: (p) => parseInt(p.maxRepetitions, 10) || 10,
    NON_REPEATERS: (p) => parseInt(p.nonRepeaters, 10) || 0,
    WALK_MODE: (p) => p.walkMode,
  };

  function fill(tpl, p) {
    return tpl.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, key) => {
      const fn = TOKENS[key];
      return fn ? String(fn(p)) : m;
    });
  }

  // =========================================================================
  // Python 3
  // =========================================================================
  const PY_COMMON = `# ---- BER / SNMP 编解码核心 ----
def enc_len(n):
    if n < 0x80:
        return bytes([n])
    body = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(body)]) + body

def tlv(tag, content):
    return bytes([tag]) + enc_len(len(content)) + content

def enc_uint(v, tag=0x02):
    if v == 0:
        body = b"\\x00"
    else:
        body = v.to_bytes((v.bit_length() + 7) // 8, "big")
        if body[0] & 0x80:
            body = b"\\x00" + body
    return tlv(tag, body)

def enc_str(s):
    return tlv(0x04, s if isinstance(s, bytes) else s.encode("utf-8"))

def enc_oid(dotted):
    arcs = [int(x) for x in dotted.split(".")]
    out = bytearray()
    def b128(v):
        chunk = [v & 0x7f]
        v >>= 7
        while v:
            chunk.append(0x80 | (v & 0x7f))
            v >>= 7
        out.extend(reversed(chunk))
    b128(arcs[0] * 40 + arcs[1])
    for a in arcs[2:]:
        b128(a)
    return tlv(0x06, bytes(out))

def enc_seq(*items):
    return tlv(0x30, b"".join(items))

def enc_varbind(oid, value_tlv):
    return enc_seq(enc_oid(oid), value_tlv)

def read_tlv(data, pos):
    tag = data[pos]; pos += 1
    n = data[pos]; pos += 1
    if n & 0x80:
        k = n & 0x7f
        n = int.from_bytes(data[pos:pos + k], "big"); pos += k
    return tag, data[pos:pos + n], pos + n

def dec_int(b):
    return int.from_bytes(b, "big", signed=True)

def dec_uint(b):
    return int.from_bytes(b, "big", signed=False)

def dec_oid(b):
    arcs = []; val = 0; first = True
    for x in b:
        val = (val << 7) | (x & 0x7f)
        if not (x & 0x80):
            if first:
                if val < 40: arcs += [0, val]
                elif val < 80: arcs += [1, val - 40]
                else: arcs += [2, val - 80]
                first = False
            else:
                arcs.append(val)
            val = 0
    return ".".join(map(str, arcs))

def dec_value(tag, b):
    if tag == 0x02: return "INTEGER", str(dec_int(b))
    if tag == 0x04:
        try: return "OCTET STRING", b.decode("utf-8")
        except UnicodeDecodeError: return "OCTET STRING", "0x" + b.hex()
    if tag == 0x05: return "NULL", ""
    if tag == 0x06: return "OID", dec_oid(b)
    if tag == 0x40: return "IpAddress", ".".join(map(str, b))
    if tag == 0x41: return "Counter32", str(dec_uint(b))
    if tag == 0x42: return "Gauge32", str(dec_uint(b))
    if tag == 0x43: return "TimeTicks", str(dec_uint(b))
    if tag == 0x44: return "Opaque", "0x" + b.hex()
    if tag == 0x46: return "Counter64", str(dec_uint(b))
    if tag == 0x80: return "noSuchObject", ""
    if tag == 0x81: return "noSuchInstance", ""
    if tag == 0x82: return "endOfMibView", ""
    return "Tag0x%02x" % tag, "0x" + b.hex()

def parse_varbinds_raw(vb_bytes):
    binds = []; pos = 0
    while pos < len(vb_bytes):
        _, item, pos = read_tlv(vb_bytes, pos)
        _, name, q = read_tlv(item, 0)
        vtag, vbytes, _ = read_tlv(item, q)
        binds.append((dec_oid(name), vtag, vbytes))
    return binds`;

  const PY = {
    trapNms(p) {
      return `#!/usr/bin/env python3
"""SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，标准库实现。"""
import socket
import json

BIND = "{{BIND_HOST}}"
PORT = {{LISTEN_PORT}}
COMMUNITY_FILTER = "{{COMMUNITY}}"   # 留空表示接受任意 community` + "\n\n" + PY_COMMON + "\n\n" + `def parse_trap(data):
    _, msg, _ = read_tlv(data, 0)
    _, vbytes, pos = read_tlv(msg, 0)
    version = dec_int(vbytes)                     # 0 = SNMPv1, 1 = SNMPv2c
    _, community, pos = read_tlv(msg, pos)
    ptag, pbody, _ = read_tlv(msg, pos)
    if version == 1 and ptag == 0xA7:             # SNMPv2-Trap-PDU [7]
        _, rid, q = read_tlv(pbody, 0)
        _, _, q = read_tlv(pbody, q)
        _, _, q = read_tlv(pbody, q)
        _, vblist, _ = read_tlv(pbody, q)
        binds = [(o, *dec_value(t, b)) for o, t, b in parse_varbinds_raw(vblist)]
        trap_oid = next((v for o, t, v in binds if o == "1.3.6.1.6.3.1.1.4.1.0"), "")
        return "v2c", community.decode("utf-8", "replace"), trap_oid, binds
    if version == 0 and ptag == 0xA4:             # SNMPv1-Trap-PDU [4]
        _, ent, q = read_tlv(pbody, 0)
        _, addr, q = read_tlv(pbody, q)           # agent-addr (IpAddress 0x40)
        _, gen, q = read_tlv(pbody, q)
        _, spec, q = read_tlv(pbody, q)
        _, ts, q = read_tlv(pbody, q)
        _, vblist, _ = read_tlv(pbody, q)
        g, s = dec_int(gen), dec_int(spec)
        # RFC 2576: 标准 Trap(0..5) 映射到 snmpTraps.x，其余为 enterprise.0.specific
        trap_oid = "1.3.6.1.6.3.1.1.5." + str(g + 1) if 0 <= g <= 5 else dec_oid(ent) + ".0." + str(s)
        binds = [(o, *dec_value(t, b)) for o, t, b in parse_varbinds_raw(vblist)]
        return "v1", community.decode("utf-8", "replace"), trap_oid, binds
    raise ValueError("not a Trap PDU: 0x%02x" % ptag)

def main():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((BIND, PORT))
    print("Trap listener on %s:%d" % (BIND, PORT))
    while True:
        data, addr = sock.recvfrom(65535)
        try:
            version, community, trap_oid, binds = parse_trap(data)
        except Exception as exc:
            print(json.dumps({"source": "%s:%d" % addr, "error": str(exc), "rawHex": data.hex()}))
            continue
        if COMMUNITY_FILTER and community != COMMUNITY_FILTER:
            continue
        print(json.dumps({
            "source": "%s:%d" % addr, "version": version, "community": community,
            "trapOid": trap_oid,
            "varbinds": [{"oid": o, "type": t, "value": v} for o, t, v in binds],
            "rawHex": data.hex(),
        }, ensure_ascii=False))

if __name__ == "__main__":
    main()`;
    },

    trapSim(p) {
      return `#!/usr/bin/env python3
"""SNMP Trap 发送端（对端模拟软件）— v1 / v2c，标准库实现。"""
import socket
import time

TARGET = ("{{HOST}}", {{TARGET_PORT}})
COMMUNITY = b"{{COMMUNITY}}"
ENTERPRISE = "{{ENTERPRISE_OID}}"
SPECIFIC = {{SPECIFIC_TRAP}}
VERSION = "{{TRAP_VERSION}}"          # "v2c" 或 "v1"
AGENT_IP = "{{AGENT_IP}}"
START_TIME = time.monotonic()` + "\n\n" + PY_COMMON + "\n\n" + `def build_trap():
    uptime = int((time.monotonic() - START_TIME) * 100)  # TimeTicks: 1/100 秒
    trap_oid = "{{TRAP_OID}}"
    extra = enc_varbind(ENTERPRISE + ".1.1.0", enc_str("simulated alarm"))
    if VERSION == "v1":
        # v1 Trap 没有 snmpTrapOID 字段：用 enterprise + generic=6 + specific + agent-addr
        pdu = tlv(0xA4, b"".join([
            enc_oid(ENTERPRISE),
            tlv(0x40, socket.inet_aton(AGENT_IP)),
            enc_uint(6),                             # generic-trap = enterpriseSpecific
            enc_uint(SPECIFIC),                      # specific-trap
            enc_uint(uptime, 0x43),                  # time-stamp
            enc_seq(extra),
        ]))
        version = 0
    else:
        binds = [
            enc_varbind("1.3.6.1.2.1.1.3.0", enc_uint(uptime, 0x43)),   # sysUpTime.0
            enc_varbind("1.3.6.1.6.3.1.1.4.1.0", enc_oid(trap_oid)),    # snmpTrapOID.0
            extra,
        ]
        pdu = tlv(0xA7, enc_uint(1) + enc_uint(0) + enc_uint(0) + enc_seq(*binds))
        version = 1
    return enc_seq(enc_uint(version), enc_str(COMMUNITY), pdu)

if __name__ == "__main__":
    packet = build_trap()
    print("Trap OID:", "{{TRAP_OID}}", "size:", len(packet))
    print(packet.hex())
    socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(packet, TARGET)`;
    },

    subtreeNms(p) {
      return `#!/usr/bin/env python3
"""SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext 标准库实现。"""
import socket

HOST = "{{HOST}}"
PORT = {{TARGET_PORT}}
COMMUNITY = b"{{COMMUNITY}}"
ROOT = "{{ROOT_OID}}"
MAX_REPETITIONS = {{MAX_REPETITIONS}}
NON_REPEATERS = {{NON_REPEATERS}}
USE_BULK = True    # False: 使用 GetNext(0xA1)，v1 也可用` + "\n\n" + PY_COMMON + "\n\n" + `def oid_key(oid):
    return tuple(int(x) for x in oid.split("."))

ROOT_KEY = oid_key(ROOT)

def in_subtree(oid):
    k = oid_key(oid)
    return len(k) > len(ROOT_KEY) and k[:len(ROOT_KEY)] == ROOT_KEY

def build_request(req_id, oid, bulk):
    vb = tlv(0x30, enc_varbind(oid, tlv(0x05, b"")))
    if bulk:
        pdu = tlv(0xA5, enc_uint(req_id) + enc_uint(NON_REPEATERS) + enc_uint(MAX_REPETITIONS) + vb)
    else:
        pdu = tlv(0xA1, enc_uint(req_id) + enc_uint(0) + enc_uint(0) + vb)
    return enc_seq(enc_uint(1), enc_str(COMMUNITY), pdu)

def decode_response(data):
    _, msg, _ = read_tlv(data, 0)
    _, _, pos = read_tlv(msg, 0)
    _, _, pos = read_tlv(msg, pos)
    ptag, pbody, _ = read_tlv(msg, pos)
    if ptag != 0xA2:
        raise ValueError("not GetResponse: 0x%02x" % ptag)
    _, _, q = read_tlv(pbody, 0)
    _, err_b, q = read_tlv(pbody, q)
    _, idx_b, q = read_tlv(pbody, q)
    _, vblist, _ = read_tlv(pbody, q)
    if dec_int(err_b) != 0:
        raise ValueError("SNMP error-status=%d index=%d" % (dec_int(err_b), dec_int(idx_b)))
    return parse_varbinds_raw(vblist)

def main():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(3.0)
    cursor = ROOT
    cursor_key = ROOT_KEY
    req_id = 1
    rows = []
    while True:
        sock.sendto(build_request(req_id, cursor, USE_BULK), (HOST, PORT))
        binds = decode_response(sock.recvfrom(65535)[0])
        req_id += 1
        if not binds:
            break
        done = False
        progressed = False
        for oid, vtag, vbytes in binds:
            if vtag == 0x82:                 # endOfMibView
                done = True
                break
            if not in_subtree(oid):          # 离开 ROOT 子树
                done = True
                break
            k = oid_key(oid)
            if k <= cursor_key:              # 防重复/回退
                continue
            rows.append((oid, *dec_value(vtag, vbytes)))
            cursor, cursor_key = oid, k
            progressed = True
        if done or not progressed:
            break
    print("subtree %s : %d entries" % (ROOT, len(rows)))
    for oid, typ, val in rows:
        print("%-40s %-12s %s" % (oid, typ, val))

if __name__ == "__main__":
    main()`;
    },

    subtreeSim(p) {
      return `#!/usr/bin/env python3
"""SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。"""
import socket

BIND = "{{BIND_HOST}}"
PORT = {{LISTEN_PORT}}
COMMUNITY = b"{{COMMUNITY}}"
ROOT = "{{ROOT_OID}}"` + "\n\n" + PY_COMMON + "\n\n" + `def oid_key(oid):
    return tuple(int(x) for x in oid.split("."))

ROOT_KEY = oid_key(ROOT)

def in_subtree(key):
    return len(key) > len(ROOT_KEY) and key[:len(ROOT_KEY)] == ROOT_KEY

# 模拟 MIB 子树（按 OID 字典序排序；value 为已编码的 TLV）
MIB = sorted([
    (ROOT + ".1.0", enc_str("openMibBrowser simulated agent")),      # sysDescr.0
    (ROOT + ".2.0", enc_oid("1.3.6.1.4.1.8072.3.2.10")),             # sysObjectID.0
    (ROOT + ".3.0", enc_uint(123456, 0x43)),                         # sysUpTime.0
    (ROOT + ".4.0", enc_str("ops@example.com")),                     # sysContact.0
    (ROOT + ".5.0", enc_str("sim-agent-01")),                        # sysName.0
    (ROOT + ".6.0", enc_str("lab-rack-1")),                          # sysLocation.0
    (ROOT + ".7.0", enc_uint(72)),                                   # sysServices.0
], key=lambda item: oid_key(item[0]))

def next_entry(cur_key):
    for oid, value_tlv in MIB:
        k = oid_key(oid)
        if k > cur_key and in_subtree(k):
            return oid, value_tlv
    return None

def parse_request_names(vb_bytes):
    names = []; pos = 0
    while pos < len(vb_bytes):
        _, item, pos = read_tlv(vb_bytes, pos)
        _, name, _ = read_tlv(item, 0)
        names.append(dec_oid(name))
    return names

def build_response(req_id, binds):
    # binds: [(oid, value_tlv_bytes)]
    vb = tlv(0x30, b"".join(enc_varbind(oid, val) for oid, val in binds))
    pdu = tlv(0xA2, enc_uint(req_id) + enc_uint(0) + enc_uint(0) + vb)
    return enc_seq(enc_uint(1), enc_str(COMMUNITY), pdu)

def handle(data):
    _, msg, _ = read_tlv(data, 0)
    _, _, pos = read_tlv(msg, 0)
    _, _, pos = read_tlv(msg, pos)
    ptag, pbody, _ = read_tlv(msg, pos)
    if ptag not in (0xA1, 0xA5):             # GetNext / GetBulk
        return None
    _, rid_b, q = read_tlv(pbody, 0)
    _, f1_b, q = read_tlv(pbody, q)
    _, f2_b, q = read_tlv(pbody, q)
    _, vblist, _ = read_tlv(pbody, q)
    names = parse_request_names(vblist)
    binds = []
    if ptag == 0xA1:
        for name in names:
            nxt = next_entry(oid_key(name))
            binds.append((name, tlv(0x82, b"")) if nxt is None else nxt)
    else:
        non_rep = max(0, dec_int(f1_b))
        max_rep = max(0, dec_int(f2_b))
        for name in names[:non_rep]:
            nxt = next_entry(oid_key(name))
            binds.append((name, tlv(0x82, b"")) if nxt is None else nxt)
        repeaters = names[non_rep:]
        cursors = [oid_key(n) for n in repeaters]
        for _ in range(max_rep):
            for i, cur in enumerate(cursors):
                nxt = next_entry(cur)
                if nxt is None:
                    binds.append((repeaters[i], tlv(0x82, b"")))
                else:
                    binds.append(nxt)
                    cursors[i] = oid_key(nxt[0])
    return build_response(dec_int(rid_b), binds)

if __name__ == "__main__":
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind((BIND, PORT))
    print("SUBTREE agent simulator on %s:%d, root %s" % (BIND, PORT, ROOT))
    while True:
        data, addr = sock.recvfrom(65535)
        try:
            resp = handle(data)
            if resp is not None:
                sock.sendto(resp, addr)
        except Exception as exc:
            print("bad request from %s: %s" % (addr, exc))`;
    },
  };

  // =========================================================================
  // Node.js (>= 18)
  // =========================================================================
  const JS_COMMON = `// ---- BER / SNMP 编解码核心 ----
function encLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  const body = [];
  let v = n;
  while (v > 0) { body.unshift(v & 0xff); v = Math.floor(v / 256); }
  return Buffer.from([0x80 | body.length].concat(body));
}
function tlv(tag, content) {
  const c = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return Buffer.concat([Buffer.from([tag]), encLen(c.length), c]);
}
function encUint(v, tag) {
  if (tag === undefined) tag = 0x02;
  let x = BigInt(v);
  if (x === 0n) return tlv(tag, Buffer.from([0]));
  const bytes = [];
  while (x > 0n) { bytes.unshift(Number(x & 0xffn)); x >>= 8n; }
  if (bytes[0] & 0x80) bytes.unshift(0);
  return tlv(tag, Buffer.from(bytes));
}
function encStr(s) {
  return tlv(0x04, Buffer.isBuffer(s) ? s : Buffer.from(String(s), "utf8"));
}
function encOid(dotted) {
  const arcs = String(dotted).split(".").map(function (x) { return parseInt(x, 10); });
  const out = [];
  function b128(v) {
    const chunk = [v & 0x7f];
    v = Math.floor(v / 128);
    while (v > 0) { chunk.push(0x80 | (v & 0x7f)); v = Math.floor(v / 128); }
    for (let i = chunk.length - 1; i >= 0; i--) out.push(chunk[i]);
  }
  b128(arcs[0] * 40 + arcs[1]);
  for (let i = 2; i < arcs.length; i++) b128(arcs[i]);
  return tlv(0x06, Buffer.from(out));
}
function encSeq() {
  return tlv(0x30, Buffer.concat(Array.prototype.slice.call(arguments)));
}
function encVarbind(oid, valueTlv) { return encSeq(encOid(oid), valueTlv); }
function readTlv(buf, pos) {
  const tag = buf[pos]; pos += 1;
  let n = buf[pos]; pos += 1;
  if (n & 0x80) {
    const k = n & 0x7f; n = 0;
    for (let i = 0; i < k; i++) { n = n * 256 + buf[pos]; pos += 1; }
  }
  return { tag: tag, content: buf.subarray(pos, pos + n), next: pos + n };
}
function decInt(buf) {
  let v = 0n;
  for (const b of buf) v = (v << 8n) | BigInt(b);
  if (buf[0] & 0x80) v -= 1n << BigInt(buf.length * 8);
  return Number(v);
}
function decUint(buf) {
  let v = 0n;
  for (const b of buf) v = (v << 8n) | BigInt(b);
  return v.toString();
}
function decOid(buf) {
  const arcs = []; let val = 0; let first = true;
  for (const x of buf) {
    val = val * 128 + (x & 0x7f);
    if (!(x & 0x80)) {
      if (first) {
        if (val < 40) arcs.push(0, val);
        else if (val < 80) arcs.push(1, val - 40);
        else arcs.push(2, val - 80);
        first = false;
      } else arcs.push(val);
      val = 0;
    }
  }
  return arcs.join(".");
}
function decValue(tag, b) {
  if (tag === 0x02) return ["INTEGER", String(decInt(b))];
  if (tag === 0x04) return ["OCTET STRING", b.toString("utf8")];
  if (tag === 0x05) return ["NULL", ""];
  if (tag === 0x06) return ["OID", decOid(b)];
  if (tag === 0x40) return ["IpAddress", Array.from(b).join(".")];
  if (tag === 0x41) return ["Counter32", decUint(b)];
  if (tag === 0x42) return ["Gauge32", decUint(b)];
  if (tag === 0x43) return ["TimeTicks", decUint(b)];
  if (tag === 0x44) return ["Opaque", "0x" + b.toString("hex")];
  if (tag === 0x46) return ["Counter64", decUint(b)];
  if (tag === 0x80) return ["noSuchObject", ""];
  if (tag === 0x81) return ["noSuchInstance", ""];
  if (tag === 0x82) return ["endOfMibView", ""];
  return ["Tag0x" + tag.toString(16), "0x" + b.toString("hex")];
}
function parseVarbindsRaw(vbBytes) {
  const binds = []; let pos = 0;
  while (pos < vbBytes.length) {
    const item = readTlv(vbBytes, pos); pos = item.next;
    const name = readTlv(item.content, 0);
    const val = readTlv(item.content, name.next);
    binds.push({ oid: decOid(name.content), tag: val.tag, bytes: val.content });
  }
  return binds;
}`;

  const JS = {
    trapNms(p) {
      return `#!/usr/bin/env node
// SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，Node.js 标准库 dgram 实现。
const dgram = require("dgram");

const BIND = "{{BIND_HOST}}";
const PORT = {{LISTEN_PORT}};
const COMMUNITY_FILTER = "{{COMMUNITY}}"; // 留空表示接受任意 community

${JS_COMMON}

function parseV1(pduContent, community) {
  let pos = 0;
  let f = readTlv(pduContent, pos); const enterprise = decOid(f.content);
  const addr = readTlv(pduContent, f.next);
  const gen = readTlv(pduContent, addr.next);
  const spec = readTlv(pduContent, gen.next);
  const ts = readTlv(pduContent, spec.next);
  const vblist = readTlv(pduContent, ts.next);
  const g = decInt(gen.content), s = decInt(spec.content);
  const trapOid = (g >= 0 && g <= 5) ? "1.3.6.1.6.3.1.1.5." + (g + 1) : enterprise + ".0." + s;
  const binds = parseVarbindsRaw(vblist.content).map(function (b) {
    const dec = decValue(b.tag, b.bytes);
    return { oid: b.oid, type: dec[0], value: dec[1] };
  });
  return { version: "v1", community: community, trapOid: trapOid, agentAddr: Array.from(addr.content).join("."), binds: binds };
}

const sock = dgram.createSocket("udp4");
sock.on("message", function (data, rinfo) {
  const source = rinfo.address + ":" + rinfo.port;
  try {
    const outer = readTlv(data, 0);
    const ver = readTlv(outer.content, 0);
    const version = decInt(ver.content);
    const comm = readTlv(outer.content, ver.next);
    const pdu = readTlv(outer.content, comm.next);
    const community = comm.content.toString("utf8");
    if (COMMUNITY_FILTER && community !== COMMUNITY_FILTER) return;
    let trap;
    if (version === 0 && pdu.tag === 0xA4) {
      trap = parseV1(pdu.content, community);
    } else if (version === 1 && pdu.tag === 0xA7) {
      const rid = readTlv(pdu.content, 0);
      const st = readTlv(pdu.content, rid.next);
      const idx = readTlv(pdu.content, st.next);
      const vblist = readTlv(pdu.content, idx.next);
      const binds = parseVarbindsRaw(vblist.content).map(function (b) {
        const dec = decValue(b.tag, b.bytes);
        return { oid: b.oid, type: dec[0], value: dec[1] };
      });
      const hit = binds.find(function (b) { return b.oid === "1.3.6.1.6.3.1.1.4.1.0"; });
      trap = { version: "v2c", community: community, trapOid: hit ? hit.value : "", binds: binds };
    } else {
      throw new Error("unsupported PDU tag 0x" + pdu.tag.toString(16));
    }
    console.log(JSON.stringify(Object.assign({ source: source, rawHex: data.toString("hex") }, trap)));
  } catch (err) {
    console.log(JSON.stringify({ source: source, error: err.message, rawHex: data.toString("hex") }));
  }
});
sock.bind(PORT, BIND, function () { console.log("Trap listener on " + BIND + ":" + PORT); });
`;
    },

    trapSim(p) {
      return `#!/usr/bin/env node
// SNMP Trap 发送端（对端模拟软件）— v1 / v2c，Node.js 标准库 dgram 实现。
const dgram = require("dgram");

const TARGET_HOST = "{{HOST}}";
const TARGET_PORT = {{TARGET_PORT}};
const COMMUNITY = "{{COMMUNITY}}";
const ENTERPRISE = "{{ENTERPRISE_OID}}";
const SPECIFIC = {{SPECIFIC_TRAP}};
const TRAP_OID = "{{TRAP_OID}}";
const VERSION = "{{TRAP_VERSION}}"; // "v2c" or "v1"
const AGENT_IP = "{{AGENT_IP}}";

${JS_COMMON}

function buildTrap() {
  const uptime = Math.floor(process.uptime() * 100);
  const extra = encVarbind(ENTERPRISE + ".1.1.0", encStr("simulated alarm"));
  if (VERSION === "v1") {
    const pdu = tlv(0xA4, Buffer.concat([
      encOid(ENTERPRISE),
      tlv(0x40, Buffer.from(AGENT_IP.split(".").map(Number))),
      encUint(6),
      encUint(SPECIFIC),
      encUint(uptime, 0x43),
      encSeq(extra),
    ]));
    return encSeq(encUint(0), encStr(COMMUNITY), pdu);
  }
  const binds = [
    encVarbind("1.3.6.1.2.1.1.3.0", encUint(uptime, 0x43)),
    encVarbind("1.3.6.1.6.3.1.1.4.1.0", encOid(TRAP_OID)),
    extra,
  ];
  const pdu = tlv(0xA7, Buffer.concat([encUint(1), encUint(0), encUint(0), encSeq.apply(null, binds)]));
  return encSeq(encUint(1), encStr(COMMUNITY), pdu);
}

const packet = buildTrap();
console.log("Trap OID:", TRAP_OID, "size:", packet.length, packet.toString("hex"));
const sock = dgram.createSocket("udp4");
sock.send(packet, TARGET_PORT, TARGET_HOST, function (err) {
  if (err) console.error(err);
  else console.log("sent to " + TARGET_HOST + ":" + TARGET_PORT);
  sock.close();
});
`;
    },

    subtreeNms(p) {
      return `#!/usr/bin/env node
// SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext。
const dgram = require("dgram");

const HOST = "{{HOST}}";
const PORT = {{TARGET_PORT}};
const COMMUNITY = "{{COMMUNITY}}";
const ROOT = "{{ROOT_OID}}";
const MAX_REPETITIONS = {{MAX_REPETITIONS}};
const NON_REPEATERS = {{NON_REPEATERS}};

${JS_COMMON}

function oidKey(oid) { return String(oid).split(".").map(function (x) { return parseInt(x, 10) || 0; }); }
function cmpKey(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = i < a.length ? a[i] : -1;
    const y = i < b.length ? b[i] : -1;
    if (x !== y) return x - y;
  }
  return 0;
}
function inSubtree(k, rk) {
  if (k.length <= rk.length) return false;
  for (let i = 0; i < rk.length; i++) if (k[i] !== rk[i]) return false;
  return true;
}
const ROOT_KEY = oidKey(ROOT);

function buildRequest(reqId, oid, bulk) {
  const vb = encSeq(encVarbind(oid, tlv(0x05, Buffer.alloc(0))));
  const pdu = bulk
    ? tlv(0xA5, Buffer.concat([encUint(reqId), encUint(NON_REPEATERS), encUint(MAX_REPETITIONS), vb]))
    : tlv(0xA1, Buffer.concat([encUint(reqId), encUint(0), encUint(0), vb]));
  return encSeq(encUint(1), encStr(COMMUNITY), pdu);
}
function parseResponse(data) {
  const outer = readTlv(data, 0);
  const ver = readTlv(outer.content, 0);
  const comm = readTlv(outer.content, ver.next);
  const pdu = readTlv(outer.content, comm.next);
  if (pdu.tag !== 0xA2) throw new Error("not GetResponse: 0x" + pdu.tag.toString(16));
  const rid = readTlv(pdu.content, 0);
  const err = readTlv(pdu.content, rid.next);
  const idx = readTlv(pdu.content, err.next);
  const vblist = readTlv(pdu.content, idx.next);
  if (decInt(err.content) !== 0) throw new Error("SNMP error-status=" + decInt(err.content));
  return parseVarbindsRaw(vblist.content);
}
function sendAndWait(packet) {
  return new Promise(function (resolve, reject) {
    const sock = dgram.createSocket("udp4");
    const timer = setTimeout(function () { sock.close(); reject(new Error("timeout")); }, 3000);
    sock.on("message", function (msg) { clearTimeout(timer); sock.close(); resolve(msg); });
    sock.send(packet, PORT, HOST, function (err) { if (err) { clearTimeout(timer); sock.close(); reject(err); } });
  });
}

async function main() {
  let cursor = ROOT;
  let cursorKey = ROOT_KEY;
  let reqId = 1;
  const rows = [];
  while (true) {
    const data = await sendAndWait(buildRequest(reqId++, cursor, true));
    const binds = parseResponse(data);
    if (!binds.length) break;
    let done = false;
    let progressed = false;
    for (const b of binds) {
      if (b.tag === 0x82) { done = true; break; }
      const k = oidKey(b.oid);
      if (!inSubtree(k, ROOT_KEY)) { done = true; break; }
      if (cmpKey(k, cursorKey) <= 0) continue;
      const dec = decValue(b.tag, b.bytes);
      rows.push({ oid: b.oid, type: dec[0], value: dec[1] });
      cursor = b.oid; cursorKey = k; progressed = true;
    }
    if (done || !progressed) break;
  }
  console.log("subtree " + ROOT + " : " + rows.length + " entries");
  for (const r of rows) console.log(r.oid.padEnd(40), r.type.padEnd(12), r.value);
}
main().catch(function (err) { console.error(err); process.exit(1); });
`;
    },

    subtreeSim(p) {
      return `#!/usr/bin/env node
// SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。
const dgram = require("dgram");

const BIND = "{{BIND_HOST}}";
const PORT = {{LISTEN_PORT}};
const COMMUNITY = "{{COMMUNITY}}";
const ROOT = "{{ROOT_OID}}";

${JS_COMMON}

function oidKey(oid) { return String(oid).split(".").map(function (x) { return parseInt(x, 10) || 0; }); }
function cmpKey(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = i < a.length ? a[i] : -1;
    const y = i < b.length ? b[i] : -1;
    if (x !== y) return x - y;
  }
  return 0;
}
const ROOT_KEY = oidKey(ROOT);
function inSubtree(k) {
  if (k.length <= ROOT_KEY.length) return false;
  for (let i = 0; i < ROOT_KEY.length; i++) if (k[i] !== ROOT_KEY[i]) return false;
  return true;
}
const MIB = [
  { oid: ROOT + ".1.0", value: encStr("openMibBrowser simulated agent") },
  { oid: ROOT + ".2.0", value: encOid("1.3.6.1.4.1.8072.3.2.10") },
  { oid: ROOT + ".3.0", value: encUint(123456, 0x43) },
  { oid: ROOT + ".4.0", value: encStr("ops@example.com") },
  { oid: ROOT + ".5.0", value: encStr("sim-agent-01") },
  { oid: ROOT + ".6.0", value: encStr("lab-rack-1") },
  { oid: ROOT + ".7.0", value: encUint(72) },
].sort(function (a, b) { return cmpKey(oidKey(a.oid), oidKey(b.oid)); });

function nextEntry(curKey) {
  for (const e of MIB) {
    const k = oidKey(e.oid);
    if (cmpKey(k, curKey) > 0 && inSubtree(k)) return e;
  }
  return null;
}
function parseRequestNames(vbBytes) {
  const names = []; let pos = 0;
  while (pos < vbBytes.length) {
    const item = readTlv(vbBytes, pos); pos = item.next;
    const name = readTlv(item.content, 0);
    names.push(decOid(name.content));
  }
  return names;
}
function buildResponse(reqId, binds) {
  const vbs = binds.map(function (b) { return encVarbind(b.oid, b.value); });
  const pdu = tlv(0xA2, Buffer.concat([encUint(reqId), encUint(0), encUint(0), encSeq.apply(null, vbs)]));
  return encSeq(encUint(1), encStr(COMMUNITY), pdu);
}
function endOfMib(oid) { return { oid: oid, value: tlv(0x82, Buffer.alloc(0)) }; }

function handle(data) {
  const outer = readTlv(data, 0);
  const ver = readTlv(outer.content, 0);
  const comm = readTlv(outer.content, ver.next);
  const pdu = readTlv(outer.content, comm.next);
  if (pdu.tag !== 0xA1 && pdu.tag !== 0xA5) return null;
  const rid = readTlv(pdu.content, 0);
  const f1 = readTlv(pdu.content, rid.next);
  const f2 = readTlv(pdu.content, f1.next);
  const vblist = readTlv(pdu.content, f2.next);
  const names = parseRequestNames(vblist.content);
  const binds = [];
  if (pdu.tag === 0xA1) {
    for (const name of names) {
      const nxt = nextEntry(oidKey(name));
      binds.push(nxt ? { oid: nxt.oid, value: nxt.value } : endOfMib(name));
    }
  } else {
    const nonRep = Math.max(0, decInt(f1.content));
    const maxRep = Math.max(0, decInt(f2.content));
    for (const name of names.slice(0, nonRep)) {
      const nxt = nextEntry(oidKey(name));
      binds.push(nxt ? { oid: nxt.oid, value: nxt.value } : endOfMib(name));
    }
    const repeaters = names.slice(nonRep);
    const cursors = repeaters.map(oidKey);
    for (let r = 0; r < maxRep; r++) {
      for (let i = 0; i < repeaters.length; i++) {
        const nxt = nextEntry(cursors[i]);
        if (!nxt) binds.push(endOfMib(repeaters[i]));
        else { binds.push({ oid: nxt.oid, value: nxt.value }); cursors[i] = oidKey(nxt.oid); }
      }
    }
  }
  return buildResponse(decInt(rid.content), binds);
}

const sock = dgram.createSocket("udp4");
sock.on("message", function (data, rinfo) {
  try {
    const resp = handle(data);
    if (resp) sock.send(resp, rinfo.port, rinfo.address);
  } catch (err) {
    console.log("bad request from " + rinfo.address + ":" + rinfo.port + ": " + err.message);
  }
});
sock.bind(PORT, BIND, function () { console.log("SUBTREE agent simulator on " + BIND + ":" + PORT + ", root " + ROOT); });
`;
    },
  };

  // =========================================================================
  // Go (>= 1.20)
  // =========================================================================
  const GO_COMMON = `// ---- BER / SNMP 编解码核心 ----
func encLen(n int) []byte {
	if n < 0x80 {
		return []byte{byte(n)}
	}
	var body []byte
	for v := n; v > 0; v >>= 8 {
		body = append([]byte{byte(v & 0xff)}, body...)
	}
	return append([]byte{byte(0x80 | len(body))}, body...)
}

func tlv(tag byte, content []byte) []byte {
	out := []byte{tag}
	out = append(out, encLen(len(content))...)
	out = append(out, content...)
	return out
}

func concat(parts ...[]byte) []byte {
	var out []byte
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

func encUint(v uint64, tag byte) []byte {
	if v == 0 {
		return tlv(tag, []byte{0})
	}
	var body []byte
	for x := v; x > 0; x >>= 8 {
		body = append([]byte{byte(x & 0xff)}, body...)
	}
	if body[0]&0x80 != 0 {
		body = append([]byte{0}, body...)
	}
	return tlv(tag, body)
}

func encStr(s string) []byte { return tlv(0x04, []byte(s)) }

func encOid(dotted string) []byte {
	parts := strings.Split(dotted, ".")
	arcs := make([]int, len(parts))
	for i, p := range parts {
		arcs[i], _ = strconv.Atoi(p)
	}
	var out []byte
	b128 := func(v int) {
		chunk := []byte{byte(v & 0x7f)}
		for v >>= 7; v > 0; v >>= 7 {
			chunk = append([]byte{byte(0x80 | (v & 0x7f))}, chunk...)
		}
		out = append(out, chunk...)
	}
	b128(arcs[0]*40 + arcs[1])
	for _, a := range arcs[2:] {
		b128(a)
	}
	return tlv(0x06, out)
}

func encSeq(items ...[]byte) []byte { return tlv(0x30, concat(items...)) }
func encVarbind(oid string, value []byte) []byte { return encSeq(encOid(oid), value) }
func encVbList(items ...[]byte) []byte { return tlv(0x30, concat(items...)) }

func readTlv(data []byte, pos int) (byte, []byte, int, error) {
	if pos+2 > len(data) {
		return 0, nil, pos, fmt.Errorf("short TLV")
	}
	tag := data[pos]
	pos++
	n := int(data[pos])
	pos++
	if n&0x80 != 0 {
		k := n & 0x7f
		if k == 0 || k > 4 || pos+k > len(data) {
			return 0, nil, pos, fmt.Errorf("bad BER length")
		}
		n = 0
		for i := 0; i < k; i++ {
			n = n<<8 | int(data[pos])
			pos++
		}
	}
	if pos+n > len(data) {
		return 0, nil, pos, fmt.Errorf("content exceeds buffer")
	}
	return tag, data[pos : pos+n], pos + n, nil
}

func decInt(b []byte) int64 {
	var v int64
	if len(b) > 0 && b[0]&0x80 != 0 {
		v = -1
	}
	for _, x := range b {
		v = (v << 8) | int64(x)
	}
	return v
}

func decUint(b []byte) uint64 {
	var v uint64
	for _, x := range b {
		v = (v << 8) | uint64(x)
	}
	return v
}

func decOid(b []byte) string {
	var arcs []uint64
	var val uint64
	first := true
	for _, x := range b {
		val = (val << 7) | uint64(x&0x7f)
		if x&0x80 == 0 {
			if first {
				if val < 40 {
					arcs = append(arcs, 0, val)
				} else if val < 80 {
					arcs = append(arcs, 1, val-40)
				} else {
					arcs = append(arcs, 2, val-80)
				}
				first = false
			} else {
				arcs = append(arcs, val)
			}
			val = 0
		}
	}
	parts := make([]string, len(arcs))
	for i, a := range arcs {
		parts[i] = strconv.FormatUint(a, 10)
	}
	return strings.Join(parts, ".")
}

type vbRaw struct {
	oid   string
	tag   byte
	bytes []byte
}

func parseVarbindsRaw(vbBytes []byte) ([]vbRaw, error) {
	var binds []vbRaw
	pos := 0
	for pos < len(vbBytes) {
		_, item, next, err := readTlv(vbBytes, pos)
		if err != nil {
			return nil, err
		}
		pos = next
		_, name, q, err := readTlv(item, 0)
		if err != nil {
			return nil, err
		}
		vtag, vbytes, _, err := readTlv(item, q)
		if err != nil {
			return nil, err
		}
		binds = append(binds, vbRaw{oid: decOid(name), tag: vtag, bytes: vbytes})
	}
	return binds, nil
}

func decValue(tag byte, b []byte) (string, string) {
	switch tag {
	case 0x02:
		return "INTEGER", strconv.FormatInt(decInt(b), 10)
	case 0x04:
		return "OCTET STRING", string(b)
	case 0x05:
		return "NULL", ""
	case 0x06:
		return "OID", decOid(b)
	case 0x40:
		return "IpAddress", net.IP(b).String()
	case 0x41:
		return "Counter32", strconv.FormatUint(decUint(b), 10)
	case 0x42:
		return "Gauge32", strconv.FormatUint(decUint(b), 10)
	case 0x43:
		return "TimeTicks", strconv.FormatUint(decUint(b), 10)
	case 0x44:
		return "Opaque", "0x" + hex.EncodeToString(b)
	case 0x46:
		return "Counter64", strconv.FormatUint(decUint(b), 10)
	case 0x80:
		return "noSuchObject", ""
	case 0x81:
		return "noSuchInstance", ""
	case 0x82:
		return "endOfMibView", ""
	}
	return fmt.Sprintf("Tag0x%02x", tag), "0x" + hex.EncodeToString(b)
}

func hexOf(b []byte) string { return hex.EncodeToString(b) }`;

  const GO = {
    trapNms(p) {
      return `package main

// SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，Go 标准库实现。
import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"strconv"
	"strings"
)

const (
	bindHost        = "{{BIND_HOST}}"
	listenPort      = {{LISTEN_PORT}}
	communityFilter = "{{COMMUNITY}}" // 留空表示接受任意 community
)

${GO_COMMON}

func bindList(raw []vbRaw) []map[string]string {
	out := make([]map[string]string, 0, len(raw))
	for _, b := range raw {
		t, v := decValue(b.tag, b.bytes)
		out = append(out, map[string]string{"oid": b.oid, "type": t, "value": v})
	}
	return out
}

func parseTrap(data []byte) (map[string]interface{}, error) {
	_, msg, _, err := readTlv(data, 0)
	if err != nil {
		return nil, err
	}
	_, verB, pos, err := readTlv(msg, 0)
	if err != nil {
		return nil, err
	}
	version := decInt(verB)
	_, commB, pos, err := readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	ptag, pbody, _, err := readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	community := string(commB)
	if version == 1 && ptag == 0xA7 { // SNMPv2-Trap-PDU [7]
		_, _, q, err := readTlv(pbody, 0)
		if err != nil {
			return nil, err
		}
		_, _, q, err = readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		_, _, q, err = readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		_, vblist, _, err := readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		raw, err := parseVarbindsRaw(vblist)
		if err != nil {
			return nil, err
		}
		trapOid := ""
		for _, b := range raw {
			if b.oid == "1.3.6.1.6.3.1.1.4.1.0" {
				_, trapOid = decValue(b.tag, b.bytes)
			}
		}
		return map[string]interface{}{
			"version": "v2c", "community": community, "trapOid": trapOid, "varbinds": bindList(raw),
		}, nil
	}
	if version == 0 && ptag == 0xA4 { // SNMPv1-Trap-PDU [4]
		_, ent, q, err := readTlv(pbody, 0)
		if err != nil {
			return nil, err
		}
		_, addr, q, err := readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		_, gen, q, err := readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		_, spec, q, err := readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		_, _, q, err = readTlv(pbody, q) // time-stamp
		if err != nil {
			return nil, err
		}
		_, vblist, _, err := readTlv(pbody, q)
		if err != nil {
			return nil, err
		}
		raw, err := parseVarbindsRaw(vblist)
		if err != nil {
			return nil, err
		}
		g, s := decInt(gen), decInt(spec)
		trapOid := ""
		if g >= 0 && g <= 5 {
			trapOid = fmt.Sprintf("1.3.6.1.6.3.1.1.5.%d", g+1) // RFC 2576 映射
		} else {
			trapOid = fmt.Sprintf("%s.0.%d", decOid(ent), s)
		}
		return map[string]interface{}{
			"version": "v1", "community": community, "trapOid": trapOid,
			"agentAddr": net.IP(addr).String(), "varbinds": bindList(raw),
		}, nil
	}
	return nil, fmt.Errorf("not a Trap PDU: 0x%02x", ptag)
}

func main() {
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf("%s:%d", bindHost, listenPort))
	if err != nil {
		panic(err)
	}
	conn, err := net.ListenUDP("udp", addr)
	if err != nil {
		panic(err)
	}
	defer conn.Close()
	fmt.Println("Trap listener on", addr.String())
	buf := make([]byte, 65535)
	for {
		n, src, err := conn.ReadFromUDP(buf)
		if err != nil {
			fmt.Println("read error:", err)
			continue
		}
		pkt := append([]byte(nil), buf[:n]...)
		ev, err := parseTrap(pkt)
		if err != nil {
			raw, _ := json.Marshal(map[string]interface{}{
				"source": src.String(), "error": err.Error(), "rawHex": hex.EncodeToString(pkt),
			})
			fmt.Println(string(raw))
			continue
		}
		if communityFilter != "" && ev["community"] != communityFilter {
			continue
		}
		ev["source"] = src.String()
		ev["rawHex"] = hex.EncodeToString(pkt)
		raw, _ := json.Marshal(ev)
		fmt.Println(string(raw))
	}
}
`;
    },

    trapSim(p) {
      return `package main

// SNMP Trap 发送端（对端模拟软件）— v1 / v2c，Go 标准库实现。
import (
	"encoding/hex"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

const (
	targetHost  = "{{HOST}}"
	targetPort  = {{TARGET_PORT}}
	community   = "{{COMMUNITY}}"
	enterprise  = "{{ENTERPRISE_OID}}"
	specific    = {{SPECIFIC_TRAP}}
	trapOid     = "{{TRAP_OID}}"
	versionMode = "{{TRAP_VERSION}}" // "v2c" 或 "v1"
	agentIp     = "{{AGENT_IP}}"
)

var startTime = time.Now()

${GO_COMMON}

func buildTrap() []byte {
	uptime := uint64(time.Since(startTime) / (10 * time.Millisecond)) // TimeTicks: 1/100 秒
	extra := encVarbind(enterprise+".1.1.0", encStr("simulated alarm"))
	if versionMode == "v1" {
		pdu := tlv(0xA4, concat(
			encOid(enterprise),
			tlv(0x40, net.ParseIP(agentIp).To4()), // agent-addr
			encUint(6, 0x02),                      // generic-trap = enterpriseSpecific
			encUint(uint64(specific), 0x02),       // specific-trap
			encUint(uptime, 0x43),                 // time-stamp
			encVbList(extra),
		))
		return encSeq(encUint(0, 0x02), encStr(community), pdu)
	}
	binds := encVbList(
		encVarbind("1.3.6.1.2.1.1.3.0", encUint(uptime, 0x43)), // sysUpTime.0
		encVarbind("1.3.6.1.6.3.1.1.4.1.0", encOid(trapOid)),   // snmpTrapOID.0
		extra,
	)
	pdu := tlv(0xA7, concat(encUint(1, 0x02), encUint(0, 0x02), encUint(0, 0x02), binds))
	return encSeq(encUint(1, 0x02), encStr(community), pdu)
}

func main() {
	packet := buildTrap()
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf("%s:%d", targetHost, targetPort))
	if err != nil {
		panic(err)
	}
	conn, err := net.DialUDP("udp", nil, addr)
	if err != nil {
		panic(err)
	}
	defer conn.Close()
	fmt.Println("Trap OID:", trapOid, "size:", len(packet), "hex:", fmt.Sprintf("%x", packet))
	if _, err := conn.Write(packet); err != nil {
		panic(err)
	}
}
`;
    },

    subtreeNms(p) {
      return `package main

// SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext。
import (
	"encoding/hex"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

const (
	host           = "{{HOST}}"
	port           = {{TARGET_PORT}}
	community      = "{{COMMUNITY}}"
	rootOid        = "{{ROOT_OID}}"
	maxRepetitions = {{MAX_REPETITIONS}}
	nonRepeaters   = {{NON_REPEATERS}}
)

${GO_COMMON}

func oidKey(oid string) []int {
	parts := strings.Split(oid, ".")
	key := make([]int, len(parts))
	for i, p := range parts {
		key[i], _ = strconv.Atoi(p)
	}
	return key
}

func cmpOid(a, b []int) int {
	n := len(a)
	if len(b) > n {
		n = len(b)
	}
	for i := 0; i < n; i++ {
		x, y := -1, -1
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}

func inSubtree(k, root []int) bool {
	if len(k) <= len(root) {
		return false
	}
	for i := range root {
		if k[i] != root[i] {
			return false
		}
	}
	return true
}

func buildRequest(reqId int64, oid string, bulk bool) []byte {
	vb := encVbList(encVarbind(oid, tlv(0x05, nil)))
	var pdu []byte
	if bulk {
		pdu = tlv(0xA5, concat(encUint(uint64(reqId), 0x02), encUint(uint64(nonRepeaters), 0x02), encUint(uint64(maxRepetitions), 0x02), vb))
	} else {
		pdu = tlv(0xA1, concat(encUint(uint64(reqId), 0x02), encUint(0, 0x02), encUint(0, 0x02), vb))
	}
	return encSeq(encUint(1, 0x02), encStr(community), pdu)
}

func parseResponse(data []byte) ([]vbRaw, error) {
	_, msg, _, err := readTlv(data, 0)
	if err != nil {
		return nil, err
	}
	_, _, pos, err := readTlv(msg, 0)
	if err != nil {
		return nil, err
	}
	_, _, pos, err = readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	ptag, pbody, _, err := readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	if ptag != 0xA2 {
		return nil, fmt.Errorf("not GetResponse: 0x%02x", ptag)
	}
	_, _, q, err := readTlv(pbody, 0)
	if err != nil {
		return nil, err
	}
	_, errB, q, err := readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	_, _, q, err = readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	_, vblist, _, err := readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	if decInt(errB) != 0 {
		return nil, fmt.Errorf("SNMP error-status=%d", decInt(errB))
	}
	return parseVarbindsRaw(vblist)
}

func main() {
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf("%s:%d", host, port))
	if err != nil {
		panic(err)
	}
	conn, err := net.DialUDP("udp", nil, addr)
	if err != nil {
		panic(err)
	}
	defer conn.Close()
	rootKey := oidKey(rootOid)
	cursor := rootOid
	cursorKey := rootKey
	var reqId int64 = 1
	type row struct{ oid, typ, val string }
	var rows []row
	buf := make([]byte, 65535)
	for {
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		if _, err := conn.Write(buildRequest(reqId, cursor, true)); err != nil {
			panic(err)
		}
		reqId++
		n, err := conn.Read(buf)
		if err != nil {
			panic(err)
		}
		binds, err := parseResponse(buf[:n])
		if err != nil {
			panic(err)
		}
		if len(binds) == 0 {
			break
		}
		done, progressed := false, false
		for _, b := range binds {
			if b.tag == 0x82 { // endOfMibView
				done = true
				break
			}
			k := oidKey(b.oid)
			if !inSubtree(k, rootKey) {
				done = true
				break
			}
			if cmpOid(k, cursorKey) <= 0 {
				continue
			}
			t, v := decValue(b.tag, b.bytes)
			rows = append(rows, row{b.oid, t, v})
			cursor, cursorKey = b.oid, k
			progressed = true
		}
		if done || !progressed {
			break
		}
	}
	fmt.Println("subtree", rootOid, ":", len(rows), "entries")
	for _, r := range rows {
		fmt.Println(r.oid, r.typ, r.val)
	}
}
`;
    },

    subtreeSim(p) {
      return `package main

// SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。
import (
	"encoding/hex"
	"fmt"
	"net"
	"sort"
	"strconv"
	"strings"
)

const (
	bindHost  = "{{BIND_HOST}}"
	listenPort = {{LISTEN_PORT}}
	community = "{{COMMUNITY}}"
	rootOid   = "{{ROOT_OID}}"
)

${GO_COMMON}

type mibEntry struct {
	oid   string
	value []byte
}

type vbOut struct {
	oid   string
	value []byte
}

func oidKey(oid string) []int {
	parts := strings.Split(oid, ".")
	key := make([]int, len(parts))
	for i, p := range parts {
		key[i], _ = strconv.Atoi(p)
	}
	return key
}

func cmpOid(a, b []int) int {
	n := len(a)
	if len(b) > n {
		n = len(b)
	}
	for i := 0; i < n; i++ {
		x, y := -1, -1
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}

func inSubtree(k, root []int) bool {
	if len(k) <= len(root) {
		return false
	}
	for i := range root {
		if k[i] != root[i] {
			return false
		}
	}
	return true
}

func nextEntry(cur []int, mib []mibEntry, root []int) (mibEntry, bool) {
	for _, e := range mib {
		k := oidKey(e.oid)
		if cmpOid(k, cur) > 0 && inSubtree(k, root) {
			return e, true
		}
	}
	return mibEntry{}, false
}

func endOfMib(oid string) vbOut { return vbOut{oid: oid, value: tlv(0x82, nil)} }

func buildResponse(reqId int64, binds []vbOut) []byte {
	items := make([][]byte, 0, len(binds))
	for _, b := range binds {
		items = append(items, encVarbind(b.oid, b.value))
	}
	pdu := tlv(0xA2, concat(encUint(uint64(reqId), 0x02), encUint(0, 0x02), encUint(0, 0x02), encVbList(items...)))
	return encSeq(encUint(1, 0x02), encStr(community), pdu)
}

func parseRequestNames(vbBytes []byte) ([]string, error) {
	var names []string
	pos := 0
	for pos < len(vbBytes) {
		_, item, next, err := readTlv(vbBytes, pos)
		if err != nil {
			return nil, err
		}
		pos = next
		_, name, _, err := readTlv(item, 0)
		if err != nil {
			return nil, err
		}
		names = append(names, decOid(name))
	}
	return names, nil
}

func handle(data []byte, mib []mibEntry, root []int) ([]byte, error) {
	_, msg, _, err := readTlv(data, 0)
	if err != nil {
		return nil, err
	}
	_, _, pos, err := readTlv(msg, 0)
	if err != nil {
		return nil, err
	}
	_, _, pos, err = readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	ptag, pbody, _, err := readTlv(msg, pos)
	if err != nil {
		return nil, err
	}
	if ptag != 0xA1 && ptag != 0xA5 {
		return nil, nil
	}
	_, ridB, q, err := readTlv(pbody, 0)
	if err != nil {
		return nil, err
	}
	_, f1B, q, err := readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	_, f2B, q, err := readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	_, vblist, _, err := readTlv(pbody, q)
	if err != nil {
		return nil, err
	}
	names, err := parseRequestNames(vblist)
	if err != nil {
		return nil, err
	}
	reqId := decInt(ridB)
	var binds []vbOut
	if ptag == 0xA1 {
		for _, name := range names {
			if nxt, ok := nextEntry(oidKey(name), mib, root); ok {
				binds = append(binds, vbOut{nxt.oid, nxt.value})
			} else {
				binds = append(binds, endOfMib(name))
			}
		}
	} else {
		nonRep := int(decInt(f1B))
		if nonRep < 0 {
			nonRep = 0
		}
		if nonRep > len(names) {
			nonRep = len(names)
		}
		maxRep := int(decInt(f2B))
		if maxRep < 0 {
			maxRep = 0
		}
		for _, name := range names[:nonRep] {
			if nxt, ok := nextEntry(oidKey(name), mib, root); ok {
				binds = append(binds, vbOut{nxt.oid, nxt.value})
			} else {
				binds = append(binds, endOfMib(name))
			}
		}
		repeaters := names[nonRep:]
		cursors := make([][]int, len(repeaters))
		for i, n := range repeaters {
			cursors[i] = oidKey(n)
		}
		for r := 0; r < maxRep; r++ {
			for i := range repeaters {
				if nxt, ok := nextEntry(cursors[i], mib, root); ok {
					binds = append(binds, vbOut{nxt.oid, nxt.value})
					cursors[i] = oidKey(nxt.oid)
				} else {
					binds = append(binds, endOfMib(repeaters[i]))
				}
			}
		}
	}
	return buildResponse(reqId, binds), nil
}

func main() {
	mib := []mibEntry{
		{rootOid + ".1.0", encStr("openMibBrowser simulated agent")},
		{rootOid + ".2.0", encOid("1.3.6.1.4.1.8072.3.2.10")},
		{rootOid + ".3.0", encUint(123456, 0x43)},
		{rootOid + ".4.0", encStr("ops@example.com")},
		{rootOid + ".5.0", encStr("sim-agent-01")},
		{rootOid + ".6.0", encStr("lab-rack-1")},
		{rootOid + ".7.0", encUint(72, 0x02)},
	}
	sort.Slice(mib, func(i, j int) bool { return cmpOid(oidKey(mib[i].oid), oidKey(mib[j].oid)) < 0 })
	root := oidKey(rootOid)
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf("%s:%d", bindHost, listenPort))
	if err != nil {
		panic(err)
	}
	conn, err := net.ListenUDP("udp", addr)
	if err != nil {
		panic(err)
	}
	defer conn.Close()
	fmt.Println("SUBTREE agent simulator on", addr.String(), "root", rootOid)
	buf := make([]byte, 65535)
	for {
		n, src, err := conn.ReadFromUDP(buf)
		if err != nil {
			continue
		}
		resp, err := handle(append([]byte(nil), buf[:n]...), mib, root)
		if err != nil {
			fmt.Println("bad request from", src.String(), ":", err)
			continue
		}
		if resp != nil {
			_, _ = conn.WriteToUDP(resp, src)
		}
	}
}
`;
    },
  };

  // =========================================================================
  // C# / .NET 6+
  // =========================================================================
  const CS_COMMON = `// ---- BER / SNMP 编解码核心 ----
static byte[] EncLen(int n)
{
    if (n < 0x80) return new byte[] { (byte)n };
    var body = new List<byte>();
    for (int v = n; v > 0; v >>= 8) body.Insert(0, (byte)(v & 0xff));
    var res = new List<byte> { (byte)(0x80 | body.Count) };
    res.AddRange(body);
    return res.ToArray();
}

static byte[] Tlv(byte tag, byte[] content)
{
    var len = EncLen(content.Length);
    var res = new byte[1 + len.Length + content.Length];
    res[0] = tag;
    Buffer.BlockCopy(len, 0, res, 1, len.Length);
    Buffer.BlockCopy(content, 0, res, 1 + len.Length, content.Length);
    return res;
}

static byte[] Concat(params byte[][] parts)
{
    int total = 0;
    foreach (var p in parts) total += p.Length;
    var res = new byte[total];
    int off = 0;
    foreach (var p in parts) { Buffer.BlockCopy(p, 0, res, off, p.Length); off += p.Length; }
    return res;
}

static byte[] EncUint(ulong v, byte tag = 0x02)
{
    if (v == 0) return Tlv(tag, new byte[] { 0 });
    var body = new List<byte>();
    while (v > 0) { body.Insert(0, (byte)(v & 0xff)); v >>= 8; }
    if ((body[0] & 0x80) != 0) body.Insert(0, 0);
    return Tlv(tag, body.ToArray());
}

static byte[] EncStr(string s) => Tlv(0x04, Encoding.UTF8.GetBytes(s));

static byte[] EncOid(string dotted)
{
    var arcs = dotted.Split('.').Select(int.Parse).ToArray();
    var body = new List<byte>();
    void B128(int value)
    {
        var chunk = new List<byte> { (byte)(value & 0x7f) };
        for (value >>= 7; value > 0; value >>= 7) chunk.Insert(0, (byte)(0x80 | (value & 0x7f)));
        body.AddRange(chunk);
    }
    B128(arcs[0] * 40 + arcs[1]);
    for (int i = 2; i < arcs.Length; i++) B128(arcs[i]);
    return Tlv(0x06, body.ToArray());
}

static byte[] EncSeq(params byte[][] items) => Tlv(0x30, Concat(items));
static byte[] EncVarbind(string oid, byte[] value) => EncSeq(EncOid(oid), value);
static byte[] EncVbList(params byte[][] items) => Tlv(0x30, Concat(items));

static (byte tag, byte[] content, int next) ReadTlv(byte[] d, int pos)
{
    byte tag = d[pos++];
    int n = d[pos++];
    if ((n & 0x80) != 0)
    {
        int k = n & 0x7f;
        n = 0;
        for (int i = 0; i < k; i++) n = (n << 8) | d[pos++];
    }
    var content = new byte[n];
    Buffer.BlockCopy(d, pos, content, 0, n);
    return (tag, content, pos + n);
}

static long DecInt(byte[] b)
{
    long v = (b.Length > 0 && (b[0] & 0x80) != 0) ? -1 : 0;
    foreach (var x in b) v = (v << 8) | x;
    return v;
}

static ulong DecUint(byte[] b)
{
    ulong v = 0;
    foreach (var x in b) v = (v << 8) | x;
    return v;
}

static string DecOid(byte[] b)
{
    var arcs = new List<ulong>();
    ulong val = 0;
    bool first = true;
    foreach (var x in b)
    {
        val = (val << 7) | (ulong)(x & 0x7f);
        if ((x & 0x80) == 0)
        {
            if (first)
            {
                if (val < 40) { arcs.Add(0); arcs.Add(val); }
                else if (val < 80) { arcs.Add(1); arcs.Add(val - 40); }
                else { arcs.Add(2); arcs.Add(val - 80); }
                first = false;
            }
            else arcs.Add(val);
            val = 0;
        }
    }
    return string.Join(".", arcs);
}

static (string type, string value) DecValue(byte tag, byte[] b)
{
    switch (tag)
    {
        case 0x02: return ("INTEGER", DecInt(b).ToString());
        case 0x04: return ("OCTET STRING", Encoding.UTF8.GetString(b));
        case 0x05: return ("NULL", "");
        case 0x06: return ("OID", DecOid(b));
        case 0x40: return ("IpAddress", string.Join(".", b));
        case 0x41: return ("Counter32", DecUint(b).ToString());
        case 0x42: return ("Gauge32", DecUint(b).ToString());
        case 0x43: return ("TimeTicks", DecUint(b).ToString());
        case 0x44: return ("Opaque", "0x" + Hex(b));
        case 0x46: return ("Counter64", DecUint(b).ToString());
        case 0x80: return ("noSuchObject", "");
        case 0x81: return ("noSuchInstance", "");
        case 0x82: return ("endOfMibView", "");
        default: return ("Tag0x" + tag.ToString("x2"), "0x" + Hex(b));
    }
}

sealed class VbRaw
{
    public string Oid = "";
    public byte Tag;
    public byte[] Bytes = Array.Empty<byte>();
}

static List<VbRaw> ParseVarbindsRaw(byte[] vbBytes)
{
    var binds = new List<VbRaw>();
    int pos = 0;
    while (pos < vbBytes.Length)
    {
        var item = ReadTlv(vbBytes, pos);
        pos = item.next;
        var name = ReadTlv(item.content, 0);
        var val = ReadTlv(item.content, name.next);
        binds.Add(new VbRaw { Oid = DecOid(name.content), Tag = val.tag, Bytes = val.content });
    }
    return binds;
}

static string Hex(byte[] b) => Convert.ToHexString(b).ToLowerInvariant();`;

  const CS = {
    trapNms(p) {
      return `using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

// SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，.NET 标准库实现。
class Program
{
    const string BindHost = "{{BIND_HOST}}";
    const int ListenPort = {{LISTEN_PORT}};
    const string CommunityFilter = "{{COMMUNITY}}"; // 留空表示接受任意 community

${CS_COMMON}

    static List<Dictionary<string, string>> BindList(List<VbRaw> raw)
    {
        var list = new List<Dictionary<string, string>>();
        foreach (var b in raw)
        {
            var dv = DecValue(b.Tag, b.Bytes);
            list.Add(new Dictionary<string, string> { ["oid"] = b.Oid, ["type"] = dv.type, ["value"] = dv.value });
        }
        return list;
    }

    static Dictionary<string, object> ParseTrap(byte[] data)
    {
        var outer = ReadTlv(data, 0);
        var msg = outer.content;
        var ver = ReadTlv(msg, 0);
        long version = DecInt(ver.content);
        var comm = ReadTlv(msg, ver.next);
        var pdu = ReadTlv(msg, comm.next);
        string community = Encoding.UTF8.GetString(comm.content);
        if (version == 1 && pdu.tag == 0xA7) // SNMPv2-Trap-PDU [7]
        {
            var rid = ReadTlv(pdu.content, 0);
            var st = ReadTlv(pdu.content, rid.next);
            var idx = ReadTlv(pdu.content, st.next);
            var vbl = ReadTlv(pdu.content, idx.next);
            var raw = ParseVarbindsRaw(vbl.content);
            string trapOid = "";
            foreach (var b in raw)
                if (b.Oid == "1.3.6.1.6.3.1.1.4.1.0") trapOid = DecValue(b.Tag, b.Bytes).value;
            return new Dictionary<string, object>
            {
                ["version"] = "v2c", ["community"] = community,
                ["trapOid"] = trapOid, ["varbinds"] = BindList(raw),
            };
        }
        if (version == 0 && pdu.tag == 0xA4) // SNMPv1-Trap-PDU [4]
        {
            var ent = ReadTlv(pdu.content, 0);
            var addr = ReadTlv(pdu.content, ent.next);
            var gen = ReadTlv(pdu.content, addr.next);
            var spec = ReadTlv(pdu.content, gen.next);
            var ts = ReadTlv(pdu.content, spec.next);
            var vbl = ReadTlv(pdu.content, ts.next);
            long g = DecInt(gen.content), s = DecInt(spec.content);
            string trapOid = (g >= 0 && g <= 5)
                ? "1.3.6.1.6.3.1.1.5." + (g + 1)
                : DecOid(ent.content) + ".0." + s;
            return new Dictionary<string, object>
            {
                ["version"] = "v1", ["community"] = community, ["trapOid"] = trapOid,
                ["agentAddr"] = string.Join(".", addr.content),
                ["varbinds"] = BindList(ParseVarbindsRaw(vbl.content)),
            };
        }
        throw new Exception("not a Trap PDU: 0x" + pdu.tag.ToString("x2"));
    }

    static void Main()
    {
        using var udp = new UdpClient(new IPEndPoint(IPAddress.Parse(BindHost), ListenPort));
        Console.WriteLine("Trap listener on " + BindHost + ":" + ListenPort);
        var remote = new IPEndPoint(IPAddress.Any, 0);
        while (true)
        {
            var data = udp.Receive(ref remote);
            try
            {
                var ev = ParseTrap(data);
                if (CommunityFilter != "" && (string)ev["community"] != CommunityFilter) continue;
                ev["source"] = remote.ToString();
                ev["rawHex"] = Hex(data);
                Console.WriteLine(JsonSerializer.Serialize(ev));
            }
            catch (Exception ex)
            {
                var err = new Dictionary<string, object>
                {
                    ["source"] = remote.ToString(), ["error"] = ex.Message, ["rawHex"] = Hex(data),
                };
                Console.WriteLine(JsonSerializer.Serialize(err));
            }
        }
    }
}
`;
    },

    trapSim(p) {
      return `using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;

// SNMP Trap 发送端（对端模拟软件）— v1 / v2c，.NET 标准库实现。
class Program
{
    const string TargetHost = "{{HOST}}";
    const int TargetPort = {{TARGET_PORT}};
    const string Community = "{{COMMUNITY}}";
    const string Enterprise = "{{ENTERPRISE_OID}}";
    const int Specific = {{SPECIFIC_TRAP}};
    const string TrapOid = "{{TRAP_OID}}";
    const string VersionMode = "{{TRAP_VERSION}}"; // "v2c" 或 "v1"
    const string AgentIp = "{{AGENT_IP}}";
    static readonly DateTime StartTime = DateTime.UtcNow;

${CS_COMMON}

    static byte[] BuildTrap()
    {
        ulong uptime = (ulong)((DateTime.UtcNow - StartTime).TotalMilliseconds / 10); // TimeTicks: 1/100 秒
        var extra = EncVarbind(Enterprise + ".1.1.0", EncStr("simulated alarm"));
        if (VersionMode == "v1")
        {
            var pdu = Tlv(0xA4, Concat(
                EncOid(Enterprise),
                Tlv(0x40, IPAddress.Parse(AgentIp).GetAddressBytes()), // agent-addr
                EncUint(6),                                             // generic-trap = enterpriseSpecific
                EncUint((ulong)Specific),                               // specific-trap
                EncUint(uptime, 0x43),                                  // time-stamp
                EncVbList(extra)));
            return EncSeq(EncUint(0), EncStr(Community), pdu);
        }
        var binds = EncVbList(
            EncVarbind("1.3.6.1.2.1.1.3.0", EncUint(uptime, 0x43)), // sysUpTime.0
            EncVarbind("1.3.6.1.6.3.1.1.4.1.0", EncOid(TrapOid)),   // snmpTrapOID.0
            extra);
        var trapPdu = Tlv(0xA7, Concat(EncUint(1), EncUint(0), EncUint(0), binds));
        return EncSeq(EncUint(1), EncStr(Community), trapPdu);
    }

    static void Main()
    {
        var packet = BuildTrap();
        Console.WriteLine("Trap OID: " + TrapOid + " size: " + packet.Length + " hex: " + Hex(packet));
        using var udp = new UdpClient();
        udp.Send(packet, packet.Length, TargetHost, TargetPort);
    }
}
`;
    },

    subtreeNms(p) {
      return `using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;

// SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext。
class Program
{
    const string Host = "{{HOST}}";
    const int Port = {{TARGET_PORT}};
    const string Community = "{{COMMUNITY}}";
    const string RootOid = "{{ROOT_OID}}";
    const int MaxRepetitions = {{MAX_REPETITIONS}};
    const int NonRepeaters = {{NON_REPEATERS}};

${CS_COMMON}

    static int[] OidKey(string oid) => oid.Split('.').Select(x => int.Parse(x)).ToArray();

    static int CmpOid(int[] a, int[] b)
    {
        int n = Math.Max(a.Length, b.Length);
        for (int i = 0; i < n; i++)
        {
            int x = i < a.Length ? a[i] : -1;
            int y = i < b.Length ? b[i] : -1;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    static bool InSubtree(int[] k, int[] root)
    {
        if (k.Length <= root.Length) return false;
        for (int i = 0; i < root.Length; i++) if (k[i] != root[i]) return false;
        return true;
    }

    static byte[] BuildRequest(long reqId, string oid, bool bulk)
    {
        var vb = EncVbList(EncVarbind(oid, Tlv(0x05, Array.Empty<byte>())));
        byte[] pdu = bulk
            ? Tlv(0xA5, Concat(EncUint((ulong)reqId), EncUint((ulong)NonRepeaters), EncUint((ulong)MaxRepetitions), vb))
            : Tlv(0xA1, Concat(EncUint((ulong)reqId), EncUint(0), EncUint(0), vb));
        return EncSeq(EncUint(1), EncStr(Community), pdu);
    }

    static List<VbRaw> ParseResponse(byte[] data)
    {
        var outer = ReadTlv(data, 0);
        var msg = outer.content;
        var ver = ReadTlv(msg, 0);
        var comm = ReadTlv(msg, ver.next);
        var pdu = ReadTlv(msg, comm.next);
        if (pdu.tag != 0xA2) throw new Exception("not GetResponse: 0x" + pdu.tag.ToString("x2"));
        var rid = ReadTlv(pdu.content, 0);
        var err = ReadTlv(pdu.content, rid.next);
        var idx = ReadTlv(pdu.content, err.next);
        var vbl = ReadTlv(pdu.content, idx.next);
        if (DecInt(err.content) != 0) throw new Exception("SNMP error-status=" + DecInt(err.content));
        return ParseVarbindsRaw(vbl.content);
    }

    static void Main()
    {
        using var udp = new UdpClient();
        udp.Client.ReceiveTimeout = 3000;
        var rootKey = OidKey(RootOid);
        string cursor = RootOid;
        var cursorKey = rootKey;
        long reqId = 1;
        var rows = new List<(string oid, string type, string value)>();
        var remote = new IPEndPoint(IPAddress.Any, 0);
        while (true)
        {
            var packet = BuildRequest(reqId++, cursor, true);
            udp.Send(packet, packet.Length, Host, Port);
            var binds = ParseResponse(udp.Receive(ref remote));
            if (binds.Count == 0) break;
            bool done = false, progressed = false;
            foreach (var b in binds)
            {
                if (b.Tag == 0x82) { done = true; break; } // endOfMibView
                var k = OidKey(b.Oid);
                if (!InSubtree(k, rootKey)) { done = true; break; }
                if (CmpOid(k, cursorKey) <= 0) continue;
                var dv = DecValue(b.Tag, b.Bytes);
                rows.Add((b.Oid, dv.type, dv.value));
                cursor = b.Oid;
                cursorKey = k;
                progressed = true;
            }
            if (done || !progressed) break;
        }
        Console.WriteLine("subtree " + RootOid + " : " + rows.Count + " entries");
        foreach (var r in rows) Console.WriteLine(r.oid + "  " + r.type + "  " + r.value);
    }
}
`;
    },

    subtreeSim(p) {
      return `using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;

// SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。
class Program
{
    const string BindHost = "{{BIND_HOST}}";
    const int ListenPort = {{LISTEN_PORT}};
    const string Community = "{{COMMUNITY}}";
    const string RootOid = "{{ROOT_OID}}";

${CS_COMMON}

    sealed class Entry { public string Oid = ""; public byte[] Value = Array.Empty<byte>(); }

    static int[] OidKey(string oid) => oid.Split('.').Select(x => int.Parse(x)).ToArray();

    static int CmpOid(int[] a, int[] b)
    {
        int n = Math.Max(a.Length, b.Length);
        for (int i = 0; i < n; i++)
        {
            int x = i < a.Length ? a[i] : -1;
            int y = i < b.Length ? b[i] : -1;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    static bool InSubtree(int[] k, int[] root)
    {
        if (k.Length <= root.Length) return false;
        for (int i = 0; i < root.Length; i++) if (k[i] != root[i]) return false;
        return true;
    }

    static Entry NextEntry(int[] cur, List<Entry> mib, int[] root)
    {
        foreach (var e in mib)
        {
            var k = OidKey(e.Oid);
            if (CmpOid(k, cur) > 0 && InSubtree(k, root)) return e;
        }
        return null;
    }

    static (string oid, byte[] value) EndOfMib(string oid) => (oid, Tlv(0x82, Array.Empty<byte>()));

    static byte[] BuildResponse(long reqId, List<(string oid, byte[] value)> binds)
    {
        var items = binds.Select(b => EncVarbind(b.oid, b.value)).ToArray();
        var pdu = Tlv(0xA2, Concat(EncUint((ulong)reqId), EncUint(0), EncUint(0), EncVbList(items)));
        return EncSeq(EncUint(1), EncStr(Community), pdu);
    }

    static List<string> ParseRequestNames(byte[] vbBytes)
    {
        var names = new List<string>();
        int pos = 0;
        while (pos < vbBytes.Length)
        {
            var item = ReadTlv(vbBytes, pos);
            pos = item.next;
            var name = ReadTlv(item.content, 0);
            names.Add(DecOid(name.content));
        }
        return names;
    }

    static byte[] Handle(byte[] data, List<Entry> mib, int[] root)
    {
        var outer = ReadTlv(data, 0);
        var msg = outer.content;
        var ver = ReadTlv(msg, 0);
        var comm = ReadTlv(msg, ver.next);
        var pdu = ReadTlv(msg, comm.next);
        if (pdu.tag != 0xA1 && pdu.tag != 0xA5) return null;
        var rid = ReadTlv(pdu.content, 0);
        var f1 = ReadTlv(pdu.content, rid.next);
        var f2 = ReadTlv(pdu.content, f1.next);
        var vbl = ReadTlv(pdu.content, f2.next);
        var names = ParseRequestNames(vbl.content);
        var binds = new List<(string oid, byte[] value)>();
        if (pdu.tag == 0xA1)
        {
            foreach (var name in names)
            {
                var nxt = NextEntry(OidKey(name), mib, root);
                binds.Add(nxt == null ? EndOfMib(name) : (nxt.Oid, nxt.Value));
            }
        }
        else
        {
            int nonRep = Math.Max(0, (int)DecInt(f1.content));
            if (nonRep > names.Count) nonRep = names.Count;
            int maxRep = Math.Max(0, (int)DecInt(f2.content));
            for (int i = 0; i < nonRep; i++)
            {
                var nxt = NextEntry(OidKey(names[i]), mib, root);
                binds.Add(nxt == null ? EndOfMib(names[i]) : (nxt.Oid, nxt.Value));
            }
            var repeaters = names.Skip(nonRep).ToList();
            var cursors = repeaters.Select(OidKey).ToList();
            for (int r = 0; r < maxRep; r++)
            {
                for (int i = 0; i < repeaters.Count; i++)
                {
                    var nxt = NextEntry(cursors[i], mib, root);
                    if (nxt == null) binds.Add(EndOfMib(repeaters[i]));
                    else { binds.Add((nxt.Oid, nxt.Value)); cursors[i] = OidKey(nxt.Oid); }
                }
            }
        }
        return BuildResponse(DecInt(rid.content), binds);
    }

    static void Main()
    {
        var mib = new List<Entry>
        {
            new Entry { Oid = RootOid + ".1.0", Value = EncStr("openMibBrowser simulated agent") },
            new Entry { Oid = RootOid + ".2.0", Value = EncOid("1.3.6.1.4.1.8072.3.2.10") },
            new Entry { Oid = RootOid + ".3.0", Value = EncUint(123456, 0x43) },
            new Entry { Oid = RootOid + ".4.0", Value = EncStr("ops@example.com") },
            new Entry { Oid = RootOid + ".5.0", Value = EncStr("sim-agent-01") },
            new Entry { Oid = RootOid + ".6.0", Value = EncStr("lab-rack-1") },
            new Entry { Oid = RootOid + ".7.0", Value = EncUint(72) },
        };
        mib.Sort((a, b) => CmpOid(OidKey(a.Oid), OidKey(b.Oid)));
        var root = OidKey(RootOid);
        using var udp = new UdpClient(new IPEndPoint(IPAddress.Parse(BindHost), ListenPort));
        Console.WriteLine("SUBTREE agent simulator on " + BindHost + ":" + ListenPort + ", root " + RootOid);
        while (true)
        {
            var remote = new IPEndPoint(IPAddress.Any, 0);
            var data = udp.Receive(ref remote);
            try
            {
                var resp = Handle(data, mib, root);
                if (resp != null) udp.Send(resp, resp.Length, remote);
            }
            catch (Exception ex)
            {
                Console.WriteLine("bad request from " + remote + ": " + ex.Message);
            }
        }
    }
}
`;
    },
  };

  // =========================================================================
  // Java 17+
  // =========================================================================
  const JAVA_COMMON = `// ---- BER / SNMP 编解码核心 ----
record Tlv(int tag, byte[] content, int next) {}

static byte[] encLen(int n) {
    if (n < 0x80) return new byte[] { (byte) n };
    int k = 1;
    while ((n >>> (8 * k)) != 0) k++;
    byte[] out = new byte[1 + k];
    out[0] = (byte) (0x80 | k);
    for (int i = 0; i < k; i++) out[1 + i] = (byte) (n >>> (8 * (k - 1 - i)));
    return out;
}

static byte[] tlv(int tag, byte[] content) {
    byte[] len = encLen(content.length);
    byte[] out = new byte[1 + len.length + content.length];
    out[0] = (byte) tag;
    System.arraycopy(len, 0, out, 1, len.length);
    System.arraycopy(content, 0, out, 1 + len.length, content.length);
    return out;
}

static byte[] concat(byte[]... parts) {
    int total = 0;
    for (byte[] p : parts) total += p.length;
    byte[] out = new byte[total];
    int off = 0;
    for (byte[] p : parts) { System.arraycopy(p, 0, out, off, p.length); off += p.length; }
    return out;
}

static byte[] encUint(long v, int tag) {
    if (v == 0) return tlv(tag, new byte[] { 0 });
    byte[] buf = new byte[9];
    int pos = 9;
    long x = v;
    while (x != 0) { buf[--pos] = (byte) (x & 0xff); x >>>= 8; }
    if ((buf[pos] & 0x80) != 0) buf[--pos] = 0;
    return tlv(tag, Arrays.copyOfRange(buf, pos, 9));
}

static byte[] encUint(long v) { return encUint(v, 0x02); }
static byte[] encStr(String s) { return tlv(0x04, s.getBytes(StandardCharsets.UTF_8)); }

static void b128(ByteArrayOutputStream out, int v) {
    byte[] tmp = new byte[5];
    int i = 4;
    tmp[i] = (byte) (v & 0x7f);
    v >>>= 7;
    while (v > 0) { tmp[--i] = (byte) (0x80 | (v & 0x7f)); v >>>= 7; }
    out.write(tmp, i, 5 - i);
}

static byte[] encOid(String dotted) {
    String[] parts = dotted.split("\\\\.");
    int[] arcs = new int[parts.length];
    for (int i = 0; i < parts.length; i++) arcs[i] = Integer.parseInt(parts[i]);
    ByteArrayOutputStream body = new ByteArrayOutputStream();
    b128(body, arcs[0] * 40 + arcs[1]);
    for (int i = 2; i < arcs.length; i++) b128(body, arcs[i]);
    return tlv(0x06, body.toByteArray());
}

static byte[] encSeq(byte[]... items) { return tlv(0x30, concat(items)); }
static byte[] encVarbind(String oid, byte[] value) { return encSeq(encOid(oid), value); }
static byte[] encVbList(byte[]... items) { return tlv(0x30, concat(items)); }

static Tlv readTlv(byte[] d, int pos) {
    int tag = d[pos++] & 0xff;
    int n = d[pos++] & 0xff;
    if ((n & 0x80) != 0) {
        int k = n & 0x7f;
        n = 0;
        for (int i = 0; i < k; i++) n = (n << 8) | (d[pos++] & 0xff);
    }
    byte[] content = Arrays.copyOfRange(d, pos, pos + n);
    return new Tlv(tag, content, pos + n);
}

static long decInt(byte[] b) {
    long v = (b.length > 0 && (b[0] & 0x80) != 0) ? -1 : 0;
    for (byte x : b) v = (v << 8) | (x & 0xff);
    return v;
}

static long decUint(byte[] b) {
    long v = 0;
    for (byte x : b) v = (v << 8) | (x & 0xff);
    return v;
}

static String decOid(byte[] b) {
    List<Long> arcs = new ArrayList<>();
    long val = 0;
    boolean first = true;
    for (byte xb : b) {
        int x = xb & 0xff;
        val = (val << 7) | (x & 0x7f);
        if ((x & 0x80) == 0) {
            if (first) {
                if (val < 40) { arcs.add(0L); arcs.add(val); }
                else if (val < 80) { arcs.add(1L); arcs.add(val - 40); }
                else { arcs.add(2L); arcs.add(val - 80); }
                first = false;
            } else arcs.add(val);
            val = 0;
        }
    }
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < arcs.size(); i++) { if (i > 0) sb.append('.'); sb.append(arcs.get(i)); }
    return sb.toString();
}

static String hex(byte[] b) {
    StringBuilder sb = new StringBuilder();
    for (byte x : b) sb.append(String.format("%02x", x & 0xff));
    return sb.toString();
}

static String[] decValue(int tag, byte[] b) {
    switch (tag) {
        case 0x02: return new String[] { "INTEGER", Long.toString(decInt(b)) };
        case 0x04: return new String[] { "OCTET STRING", new String(b, StandardCharsets.UTF_8) };
        case 0x05: return new String[] { "NULL", "" };
        case 0x06: return new String[] { "OID", decOid(b) };
        case 0x40: return new String[] { "IpAddress", (b[0] & 0xff) + "." + (b[1] & 0xff) + "." + (b[2] & 0xff) + "." + (b[3] & 0xff) };
        case 0x41: return new String[] { "Counter32", new BigInteger(1, b).toString() };
        case 0x42: return new String[] { "Gauge32", new BigInteger(1, b).toString() };
        case 0x43: return new String[] { "TimeTicks", new BigInteger(1, b).toString() };
        case 0x44: return new String[] { "Opaque", "0x" + hex(b) };
        case 0x46: return new String[] { "Counter64", new BigInteger(1, b).toString() };
        case 0x80: return new String[] { "noSuchObject", "" };
        case 0x81: return new String[] { "noSuchInstance", "" };
        case 0x82: return new String[] { "endOfMibView", "" };
        default: return new String[] { String.format("Tag0x%02x", tag), "0x" + hex(b) };
    }
}

static class VbRaw {
    String oid;
    int tag;
    byte[] bytes;
    VbRaw(String oid, int tag, byte[] bytes) { this.oid = oid; this.tag = tag; this.bytes = bytes; }
}

static List<VbRaw> parseVarbindsRaw(byte[] vbBytes) {
    List<VbRaw> binds = new ArrayList<>();
    int pos = 0;
    while (pos < vbBytes.length) {
        Tlv item = readTlv(vbBytes, pos);
        pos = item.next();
        Tlv name = readTlv(item.content(), 0);
        Tlv val = readTlv(item.content(), name.next());
        binds.add(new VbRaw(decOid(name.content()), val.tag(), val.content()));
    }
    return binds;
}`;

  const JAVA = {
    trapNms(p) {
      return `import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

// SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，JDK 标准库实现。
// 运行: java TrapReceiver.java
public class TrapReceiver {
    static final String BIND = "{{BIND_HOST}}";
    static final int PORT = {{LISTEN_PORT}};
    static final String COMMUNITY_FILTER = "{{COMMUNITY}}"; // 留空表示接受任意 community

${JAVA_COMMON}

    record TrapEvent(String version, String community, String trapOid, String agentAddr, List<String> varbinds) {}

    static List<String> fmtBinds(List<VbRaw> raw) {
        List<String> out = new ArrayList<>();
        for (VbRaw b : raw) {
            String[] dv = decValue(b.tag, b.bytes);
            out.add(b.oid + " | " + dv[0] + " | " + dv[1]);
        }
        return out;
    }

    static TrapEvent parseTrap(byte[] data) {
        Tlv outer = readTlv(data, 0);
        byte[] msg = outer.content();
        Tlv ver = readTlv(msg, 0);
        long version = decInt(ver.content());
        Tlv comm = readTlv(msg, ver.next());
        Tlv pdu = readTlv(msg, comm.next());
        String community = new String(comm.content(), StandardCharsets.UTF_8);
        if (version == 1 && pdu.tag() == 0xA7) { // SNMPv2-Trap-PDU [7]
            Tlv rid = readTlv(pdu.content(), 0);
            Tlv st = readTlv(pdu.content(), rid.next());
            Tlv idx = readTlv(pdu.content(), st.next());
            Tlv vbl = readTlv(pdu.content(), idx.next());
            List<VbRaw> raw = parseVarbindsRaw(vbl.content());
            String trapOid = "";
            for (VbRaw b : raw) {
                if (b.oid.equals("1.3.6.1.6.3.1.1.4.1.0")) trapOid = decValue(b.tag, b.bytes)[1];
            }
            return new TrapEvent("v2c", community, trapOid, "", fmtBinds(raw));
        }
        if (version == 0 && pdu.tag() == 0xA4) { // SNMPv1-Trap-PDU [4]
            Tlv ent = readTlv(pdu.content(), 0);
            Tlv addr = readTlv(pdu.content(), ent.next());
            Tlv gen = readTlv(pdu.content(), addr.next());
            Tlv spec = readTlv(pdu.content(), gen.next());
            Tlv ts = readTlv(pdu.content(), spec.next());
            Tlv vbl = readTlv(pdu.content(), ts.next());
            long g = decInt(gen.content()), s = decInt(spec.content());
            String trapOid = (g >= 0 && g <= 5)
                ? "1.3.6.1.6.3.1.1.5." + (g + 1)
                : decOid(ent.content()) + ".0." + s;
            StringBuilder agent = new StringBuilder();
            for (int i = 0; i < addr.content().length; i++) {
                if (i > 0) agent.append('.');
                agent.append(addr.content()[i] & 0xff);
            }
            return new TrapEvent("v1", community, trapOid, agent.toString(), fmtBinds(parseVarbindsRaw(vbl.content())));
        }
        throw new IllegalArgumentException("not a Trap PDU: 0x" + Integer.toHexString(pdu.tag()));
    }

    public static void main(String[] args) throws Exception {
        try (DatagramSocket sock = new DatagramSocket(new InetSocketAddress(BIND, PORT))) {
            System.out.println("Trap listener on " + BIND + ":" + PORT);
            byte[] buf = new byte[65535];
            while (true) {
                DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                sock.receive(pkt);
                byte[] data = Arrays.copyOf(pkt.getData(), pkt.getLength());
                String source = pkt.getAddress().getHostAddress() + ":" + pkt.getPort();
                try {
                    TrapEvent ev = parseTrap(data);
                    if (!COMMUNITY_FILTER.isEmpty() && !ev.community().equals(COMMUNITY_FILTER)) continue;
                    System.out.println("source=" + source + " version=" + ev.version()
                        + " community=" + ev.community() + " trapOid=" + ev.trapOid()
                        + " agentAddr=" + ev.agentAddr() + " rawHex=" + hex(data));
                    for (String vb : ev.varbinds()) System.out.println("  " + vb);
                } catch (Exception ex) {
                    System.out.println("source=" + source + " error=" + ex.getMessage() + " rawHex=" + hex(data));
                }
            }
        }
    }
}
`;
    },

    trapSim(p) {
      return `import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

// SNMP Trap 发送端（对端模拟软件）— v1 / v2c，JDK 标准库实现。
// 运行: java TrapSender.java
public class TrapSender {
    static final String TARGET_HOST = "{{HOST}}";
    static final int TARGET_PORT = {{TARGET_PORT}};
    static final String COMMUNITY = "{{COMMUNITY}}";
    static final String ENTERPRISE = "{{ENTERPRISE_OID}}";
    static final int SPECIFIC = {{SPECIFIC_TRAP}};
    static final String TRAP_OID = "{{TRAP_OID}}";
    static final String VERSION_MODE = "{{TRAP_VERSION}}"; // "v2c" 或 "v1"
    static final String AGENT_IP = "{{AGENT_IP}}";
    static final long START_NANOS = System.nanoTime();

${JAVA_COMMON}

    static byte[] buildTrap() throws Exception {
        long uptime = (System.nanoTime() - START_NANOS) / 10_000_000L; // TimeTicks: 1/100 秒
        byte[] extra = encVarbind(ENTERPRISE + ".1.1.0", encStr("simulated alarm"));
        if (VERSION_MODE.equals("v1")) {
            byte[] pdu = tlv(0xA4, concat(
                encOid(ENTERPRISE),
                tlv(0x40, InetAddress.getByName(AGENT_IP).getAddress()), // agent-addr
                encUint(6),                                                // generic-trap = enterpriseSpecific
                encUint(SPECIFIC),                                         // specific-trap
                encUint(uptime, 0x43),                                     // time-stamp
                encVbList(extra)));
            return encSeq(encUint(0), encStr(COMMUNITY), pdu);
        }
        byte[] binds = encVbList(
            encVarbind("1.3.6.1.2.1.1.3.0", encUint(uptime, 0x43)), // sysUpTime.0
            encVarbind("1.3.6.1.6.3.1.1.4.1.0", encOid(TRAP_OID)),  // snmpTrapOID.0
            extra);
        byte[] trapPdu = tlv(0xA7, concat(encUint(1), encUint(0), encUint(0), binds));
        return encSeq(encUint(1), encStr(COMMUNITY), trapPdu);
    }

    public static void main(String[] args) throws Exception {
        byte[] packet = buildTrap();
        System.out.println("Trap OID: " + TRAP_OID + " size: " + packet.length + " hex: " + hex(packet));
        try (DatagramSocket sock = new DatagramSocket()) {
            sock.send(new DatagramPacket(packet, packet.length, InetAddress.getByName(TARGET_HOST), TARGET_PORT));
        }
    }
}
`;
    },

    subtreeNms(p) {
      return `import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

// SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext。
// 运行: java SubtreeWalk.java
public class SubtreeWalk {
    static final String HOST = "{{HOST}}";
    static final int PORT = {{TARGET_PORT}};
    static final String COMMUNITY = "{{COMMUNITY}}";
    static final String ROOT = "{{ROOT_OID}}";
    static final int MAX_REPETITIONS = {{MAX_REPETITIONS}};
    static final int NON_REPEATERS = {{NON_REPEATERS}};

${JAVA_COMMON}

    static int[] oidKey(String oid) {
        String[] parts = oid.split("\\\\.");
        int[] key = new int[parts.length];
        for (int i = 0; i < parts.length; i++) key[i] = Integer.parseInt(parts[i]);
        return key;
    }

    static int cmpOid(int[] a, int[] b) {
        int n = Math.max(a.length, b.length);
        for (int i = 0; i < n; i++) {
            int x = i < a.length ? a[i] : -1;
            int y = i < b.length ? b[i] : -1;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    static boolean inSubtree(int[] k, int[] root) {
        if (k.length <= root.length) return false;
        for (int i = 0; i < root.length; i++) if (k[i] != root[i]) return false;
        return true;
    }

    static byte[] buildRequest(long reqId, String oid, boolean bulk) {
        byte[] vb = encVbList(encVarbind(oid, tlv(0x05, new byte[0])));
        byte[] pdu = bulk
            ? tlv(0xA5, concat(encUint(reqId), encUint(NON_REPEATERS), encUint(MAX_REPETITIONS), vb))
            : tlv(0xA1, concat(encUint(reqId), encUint(0), encUint(0), vb));
        return encSeq(encUint(1), encStr(COMMUNITY), pdu);
    }

    static List<VbRaw> parseResponse(byte[] data) {
        Tlv outer = readTlv(data, 0);
        byte[] msg = outer.content();
        Tlv ver = readTlv(msg, 0);
        Tlv comm = readTlv(msg, ver.next());
        Tlv pdu = readTlv(msg, comm.next());
        if (pdu.tag() != 0xA2) throw new IllegalStateException("not GetResponse: 0x" + Integer.toHexString(pdu.tag()));
        Tlv rid = readTlv(pdu.content(), 0);
        Tlv err = readTlv(pdu.content(), rid.next());
        Tlv idx = readTlv(pdu.content(), err.next());
        Tlv vbl = readTlv(pdu.content(), idx.next());
        if (decInt(err.content()) != 0) throw new IllegalStateException("SNMP error-status=" + decInt(err.content()));
        return parseVarbindsRaw(vbl.content());
    }

    public static void main(String[] args) throws Exception {
        InetAddress addr = InetAddress.getByName(HOST);
        int[] rootKey = oidKey(ROOT);
        String cursor = ROOT;
        int[] cursorKey = rootKey;
        long reqId = 1;
        List<String> rows = new ArrayList<>();
        try (DatagramSocket sock = new DatagramSocket()) {
            sock.setSoTimeout(3000);
            byte[] buf = new byte[65535];
            while (true) {
                byte[] req = buildRequest(reqId++, cursor, true);
                sock.send(new DatagramPacket(req, req.length, addr, PORT));
                DatagramPacket resp = new DatagramPacket(buf, buf.length);
                sock.receive(resp);
                List<VbRaw> binds = parseResponse(Arrays.copyOf(resp.getData(), resp.getLength()));
                if (binds.isEmpty()) break;
                boolean done = false, progressed = false;
                for (VbRaw b : binds) {
                    if (b.tag == 0x82) { done = true; break; } // endOfMibView
                    int[] k = oidKey(b.oid);
                    if (!inSubtree(k, rootKey)) { done = true; break; }
                    if (cmpOid(k, cursorKey) <= 0) continue;
                    String[] dv = decValue(b.tag, b.bytes);
                    rows.add(b.oid + "  " + dv[0] + "  " + dv[1]);
                    cursor = b.oid;
                    cursorKey = k;
                    progressed = true;
                }
                if (done || !progressed) break;
            }
        }
        System.out.println("subtree " + ROOT + " : " + rows.size() + " entries");
        for (String row : rows) System.out.println(row);
    }
}
`;
    },

    subtreeSim(p) {
      return `import java.io.*;
import java.math.BigInteger;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

// SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。
// 运行: java SubtreeAgent.java
public class SubtreeAgent {
    static final String BIND = "{{BIND_HOST}}";
    static final int PORT = {{LISTEN_PORT}};
    static final String COMMUNITY = "{{COMMUNITY}}";
    static final String ROOT = "{{ROOT_OID}}";

${JAVA_COMMON}

    static class Entry {
        String oid;
        byte[] value;
        Entry(String oid, byte[] value) { this.oid = oid; this.value = value; }
    }

    static int[] oidKey(String oid) {
        String[] parts = oid.split("\\\\.");
        int[] key = new int[parts.length];
        for (int i = 0; i < parts.length; i++) key[i] = Integer.parseInt(parts[i]);
        return key;
    }

    static int cmpOid(int[] a, int[] b) {
        int n = Math.max(a.length, b.length);
        for (int i = 0; i < n; i++) {
            int x = i < a.length ? a[i] : -1;
            int y = i < b.length ? b[i] : -1;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    static boolean inSubtree(int[] k, int[] root) {
        if (k.length <= root.length) return false;
        for (int i = 0; i < root.length; i++) if (k[i] != root[i]) return false;
        return true;
    }

    static Entry nextEntry(int[] cur, List<Entry> mib, int[] root) {
        for (Entry e : mib) {
            int[] k = oidKey(e.oid);
            if (cmpOid(k, cur) > 0 && inSubtree(k, root)) return e;
        }
        return null;
    }

    static List<String> parseRequestNames(byte[] vbBytes) {
        List<String> names = new ArrayList<>();
        int pos = 0;
        while (pos < vbBytes.length) {
            Tlv item = readTlv(vbBytes, pos);
            pos = item.next();
            Tlv name = readTlv(item.content(), 0);
            names.add(decOid(name.content()));
        }
        return names;
    }

    static byte[] buildResponse(long reqId, List<String> oids, List<byte[]> values) {
        byte[][] items = new byte[oids.size()][];
        for (int i = 0; i < oids.size(); i++) items[i] = encVarbind(oids.get(i), values.get(i));
        byte[] pdu = tlv(0xA2, concat(encUint(reqId), encUint(0), encUint(0), encVbList(items)));
        return encSeq(encUint(1), encStr(COMMUNITY), pdu);
    }

    static byte[] handle(byte[] data, List<Entry> mib, int[] root) {
        Tlv outer = readTlv(data, 0);
        byte[] msg = outer.content();
        Tlv ver = readTlv(msg, 0);
        Tlv comm = readTlv(msg, ver.next());
        Tlv pdu = readTlv(msg, comm.next());
        if (pdu.tag() != 0xA1 && pdu.tag() != 0xA5) return null;
        Tlv rid = readTlv(pdu.content(), 0);
        Tlv f1 = readTlv(pdu.content(), rid.next());
        Tlv f2 = readTlv(pdu.content(), f1.next());
        Tlv vbl = readTlv(pdu.content(), f2.next());
        List<String> names = parseRequestNames(vbl.content());
        List<String> outOids = new ArrayList<>();
        List<byte[]> outVals = new ArrayList<>();
        byte[] end = tlv(0x82, new byte[0]);
        if (pdu.tag() == 0xA1) {
            for (String name : names) {
                Entry nxt = nextEntry(oidKey(name), mib, root);
                if (nxt == null) { outOids.add(name); outVals.add(end); }
                else { outOids.add(nxt.oid); outVals.add(nxt.value); }
            }
        } else {
            int nonRep = Math.max(0, (int) decInt(f1.content()));
            if (nonRep > names.size()) nonRep = names.size();
            int maxRep = Math.max(0, (int) decInt(f2.content()));
            for (int i = 0; i < nonRep; i++) {
                Entry nxt = nextEntry(oidKey(names.get(i)), mib, root);
                if (nxt == null) { outOids.add(names.get(i)); outVals.add(end); }
                else { outOids.add(nxt.oid); outVals.add(nxt.value); }
            }
            List<String> repeaters = names.subList(nonRep, names.size());
            List<int[]> cursors = new ArrayList<>();
            for (String r : repeaters) cursors.add(oidKey(r));
            for (int r = 0; r < maxRep; r++) {
                for (int i = 0; i < repeaters.size(); i++) {
                    Entry nxt = nextEntry(cursors.get(i), mib, root);
                    if (nxt == null) { outOids.add(repeaters.get(i)); outVals.add(end); }
                    else { outOids.add(nxt.oid); outVals.add(nxt.value); cursors.set(i, oidKey(nxt.oid)); }
                }
            }
        }
        return buildResponse(decInt(rid.content()), outOids, outVals);
    }

    public static void main(String[] args) throws Exception {
        List<Entry> mib = new ArrayList<>();
        mib.add(new Entry(ROOT + ".1.0", encStr("openMibBrowser simulated agent")));
        mib.add(new Entry(ROOT + ".2.0", encOid("1.3.6.1.4.1.8072.3.2.10")));
        mib.add(new Entry(ROOT + ".3.0", encUint(123456, 0x43)));
        mib.add(new Entry(ROOT + ".4.0", encStr("ops@example.com")));
        mib.add(new Entry(ROOT + ".5.0", encStr("sim-agent-01")));
        mib.add(new Entry(ROOT + ".6.0", encStr("lab-rack-1")));
        mib.add(new Entry(ROOT + ".7.0", encUint(72)));
        mib.sort((a, b) -> cmpOid(oidKey(a.oid), oidKey(b.oid)));
        int[] root = oidKey(ROOT);
        try (DatagramSocket sock = new DatagramSocket(new InetSocketAddress(BIND, PORT))) {
            System.out.println("SUBTREE agent simulator on " + BIND + ":" + PORT + ", root " + ROOT);
            byte[] buf = new byte[65535];
            while (true) {
                DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                sock.receive(pkt);
                byte[] data = Arrays.copyOf(pkt.getData(), pkt.getLength());
                try {
                    byte[] resp = handle(data, mib, root);
                    if (resp != null) sock.send(new DatagramPacket(resp, resp.length, pkt.getAddress(), pkt.getPort()));
                } catch (Exception ex) {
                    System.out.println("bad request from " + pkt.getAddress() + ": " + ex.getMessage());
                }
            }
        }
    }
}
`;
    },
  };

  // =========================================================================
  // PHP 8+
  // =========================================================================
  const PHP_COMMON = `// ---- BER / SNMP 编解码核心 ----
function enc_len(int $n): string {
    if ($n < 0x80) return chr($n);
    $body = '';
    for ($v = $n; $v > 0; $v >>= 8) $body = chr($v & 0xff) . $body;
    return chr(0x80 | strlen($body)) . $body;
}

function tlv(int $tag, string $content): string {
    return chr($tag) . enc_len(strlen($content)) . $content;
}

function enc_uint(int $v, int $tag = 0x02): string {
    if ($v === 0) return tlv($tag, "\\x00");
    $body = '';
    for ($x = $v; $x > 0; $x >>= 8) $body = chr($x & 0xff) . $body;
    if ((ord($body[0]) & 0x80) !== 0) $body = "\\x00" . $body;
    return tlv($tag, $body);
}

function enc_str(string $s): string { return tlv(0x04, $s); }

function enc_oid(string $dotted): string {
    $arcs = array_map('intval', explode('.', $dotted));
    $out = '';
    $b128 = function (int $v) use (&$out): void {
        $chunk = chr($v & 0x7f);
        for ($v >>= 7; $v > 0; $v >>= 7) $chunk = chr(0x80 | ($v & 0x7f)) . $chunk;
        $out .= $chunk;
    };
    $b128($arcs[0] * 40 + $arcs[1]);
    for ($i = 2; $i < count($arcs); $i++) $b128($arcs[$i]);
    return tlv(0x06, $out);
}

function enc_seq(string ...$items): string { return tlv(0x30, implode('', $items)); }
function enc_varbind(string $oid, string $valueTlv): string { return enc_seq(enc_oid($oid), $valueTlv); }
function enc_vb_list(string ...$items): string { return tlv(0x30, implode('', $items)); }

function read_tlv(string $data, int $pos): array {
    $tag = ord($data[$pos]);
    $pos++;
    $n = ord($data[$pos]);
    $pos++;
    if (($n & 0x80) !== 0) {
        $k = $n & 0x7f;
        $n = 0;
        for ($i = 0; $i < $k; $i++) { $n = ($n << 8) | ord($data[$pos]); $pos++; }
    }
    return [$tag, substr($data, $pos, $n), $pos + $n];
}

function dec_int(string $b): int {
    if ($b === '') return 0;
    $v = (ord($b[0]) & 0x80) ? -1 : 0;
    for ($i = 0; $i < strlen($b); $i++) $v = ($v << 8) | ord($b[$i]);
    return $v;
}

function dec_uint(string $b): int {
    $v = 0;
    for ($i = 0; $i < strlen($b); $i++) $v = ($v << 8) | ord($b[$i]);
    return $v;
}

function dec_oid(string $b): string {
    $arcs = []; $val = 0; $first = true;
    for ($i = 0; $i < strlen($b); $i++) {
        $x = ord($b[$i]);
        $val = ($val << 7) | ($x & 0x7f);
        if (($x & 0x80) === 0) {
            if ($first) {
                if ($val < 40) { $arcs[] = 0; $arcs[] = $val; }
                elseif ($val < 80) { $arcs[] = 1; $arcs[] = $val - 40; }
                else { $arcs[] = 2; $arcs[] = $val - 80; }
                $first = false;
            } else $arcs[] = $val;
            $val = 0;
        }
    }
    return implode('.', $arcs);
}

function dec_value(int $tag, string $b): array {
    switch ($tag) {
        case 0x02: return ['INTEGER', (string) dec_int($b)];
        case 0x04: return ['OCTET STRING', $b];
        case 0x05: return ['NULL', ''];
        case 0x06: return ['OID', dec_oid($b)];
        case 0x40: return ['IpAddress', implode('.', array_map('ord', str_split($b)))];
        case 0x41: return ['Counter32', (string) dec_uint($b)];
        case 0x42: return ['Gauge32', (string) dec_uint($b)];
        case 0x43: return ['TimeTicks', (string) dec_uint($b)];
        case 0x44: return ['Opaque', '0x' . bin2hex($b)];
        case 0x46: return ['Counter64', (string) dec_uint($b)];
        case 0x80: return ['noSuchObject', ''];
        case 0x81: return ['noSuchInstance', ''];
        case 0x82: return ['endOfMibView', ''];
        default: return [sprintf('Tag0x%02x', $tag), '0x' . bin2hex($b)];
    }
}

function parse_varbinds_raw(string $vbBytes): array {
    $binds = []; $pos = 0;
    while ($pos < strlen($vbBytes)) {
        [$unused, $item, $pos] = read_tlv($vbBytes, $pos);
        [$unused2, $name, $q] = read_tlv($item, 0);
        [$vtag, $vbytes, $unused3] = read_tlv($item, $q);
        $binds[] = ['oid' => dec_oid($name), 'tag' => $vtag, 'bytes' => $vbytes];
    }
    return $binds;
}`;

  const PHP = {
    trapNms(p) {
      return `<?php
// SNMP Trap 接收端（网络管理软件 NMS）— v1 / v2c，PHP 8 标准库（sockets 扩展）实现。
// 运行: php trap_receiver.php
$bind = "{{BIND_HOST}}";
$port = {{LISTEN_PORT}};
$communityFilter = "{{COMMUNITY}}"; // 留空表示接受任意 community

${PHP_COMMON}

function parse_trap(string $data): array {
    [$unused, $msg, $n1] = read_tlv($data, 0);
    [$unused2, $verB, $pos] = read_tlv($msg, 0);
    $version = dec_int($verB);
    [$unused3, $commB, $pos] = read_tlv($msg, $pos);
    [$ptag, $pbody, $pnext] = read_tlv($msg, $pos);
    $community = $commB;
    if ($version === 1 && $ptag === 0xA7) { // SNMPv2-Trap-PDU [7]
        [$unused4, $ridB, $q] = read_tlv($pbody, 0);
        [$unused5, $stB, $q] = read_tlv($pbody, $q);
        [$unused6, $idxB, $q] = read_tlv($pbody, $q);
        [$unused7, $vblist, $q] = read_tlv($pbody, $q);
        $trapOid = '';
        $binds = [];
        foreach (parse_varbinds_raw($vblist) as $b) {
            [$type, $value] = dec_value($b['tag'], $b['bytes']);
            $binds[] = ['oid' => $b['oid'], 'type' => $type, 'value' => $value];
            if ($b['oid'] === '1.3.6.1.6.3.1.1.4.1.0') $trapOid = $value;
        }
        return ['v2c', $community, $trapOid, '', $binds];
    }
    if ($version === 0 && $ptag === 0xA4) { // SNMPv1-Trap-PDU [4]
        [$unused4, $ent, $q] = read_tlv($pbody, 0);
        [$unused5, $addrB, $q] = read_tlv($pbody, $q);
        [$unused6, $genB, $q] = read_tlv($pbody, $q);
        [$unused7, $specB, $q] = read_tlv($pbody, $q);
        [$unused8, $tsB, $q] = read_tlv($pbody, $q);
        [$unused9, $vblist, $q] = read_tlv($pbody, $q);
        $g = dec_int($genB);
        $s = dec_int($specB);
        $trapOid = ($g >= 0 && $g <= 5) ? '1.3.6.1.6.3.1.1.5.' . ($g + 1) : dec_oid($ent) . '.0.' . $s;
        $agent = implode('.', array_map('ord', str_split($addrB)));
        $binds = [];
        foreach (parse_varbinds_raw($vblist) as $b) {
            [$type, $value] = dec_value($b['tag'], $b['bytes']);
            $binds[] = ['oid' => $b['oid'], 'type' => $type, 'value' => $value];
        }
        return ['v1', $community, $trapOid, $agent, $binds];
    }
    throw new RuntimeException('not a Trap PDU');
}

$sock = socket_create(AF_INET, SOCK_DGRAM, SOL_UDP);
if (!@socket_bind($sock, $bind, $port)) {
    fwrite(STDERR, socket_strerror(socket_last_error($sock)) . PHP_EOL);
    exit(1);
}
echo "Trap listener on $bind:$port" . PHP_EOL;
while (true) {
    $data = '';
    $addr = '';
    $remotePort = 0;
    if (@socket_recvfrom($sock, $data, 65535, 0, $addr, $remotePort) === false) continue;
    $source = $addr . ':' . $remotePort;
    try {
        [$version, $community, $trapOid, $agent, $binds] = parse_trap($data);
        if ($communityFilter !== '' && $community !== $communityFilter) continue;
        echo json_encode([
            'source' => $source, 'version' => $version, 'community' => $community,
            'trapOid' => $trapOid, 'agentAddr' => $agent, 'varbinds' => $binds,
            'rawHex' => bin2hex($data),
        ], JSON_UNESCAPED_UNICODE) . PHP_EOL;
    } catch (Throwable $ex) {
        echo json_encode(['source' => $source, 'error' => $ex->getMessage(), 'rawHex' => bin2hex($data)]) . PHP_EOL;
    }
}
`;
    },

    trapSim(p) {
      return `<?php
// SNMP Trap 发送端（对端模拟软件）— v1 / v2c，PHP 8 标准库（sockets 扩展）实现。
// 运行: php trap_sender.php
$targetHost = "{{HOST}}";
$targetPort = {{TARGET_PORT}};
$community = "{{COMMUNITY}}";
$enterprise = "{{ENTERPRISE_OID}}";
$specific = {{SPECIFIC_TRAP}};
$trapOid = "{{TRAP_OID}}";
$versionMode = "{{TRAP_VERSION}}"; // "v2c" 或 "v1"
$agentIp = "{{AGENT_IP}}";

${PHP_COMMON}

function build_trap(string $enterprise, int $specific, string $trapOid, string $versionMode, string $agentIp, string $community): string {
    $startTime = $_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true);
    $uptime = (int) floor((microtime(true) - $startTime) * 100); // TimeTicks: 1/100 秒
    $extra = enc_varbind($enterprise . '.1.1.0', enc_str('simulated alarm'));
    if ($versionMode === 'v1') {
        $pdu = tlv(0xA4, implode('', [
            enc_oid($enterprise),
            tlv(0x40, inet_pton($agentIp)), // agent-addr
            enc_uint(6),                    // generic-trap = enterpriseSpecific
            enc_uint($specific),            // specific-trap
            enc_uint($uptime, 0x43),        // time-stamp
            enc_vb_list($extra),
        ]));
        return enc_seq(enc_uint(0), enc_str($community), $pdu);
    }
    $binds = enc_vb_list(
        enc_varbind('1.3.6.1.2.1.1.3.0', enc_uint($uptime, 0x43)),
        enc_varbind('1.3.6.1.6.3.1.1.4.1.0', enc_oid($trapOid)),
        $extra
    );
    $pdu = tlv(0xA7, enc_uint(1) . enc_uint(0) . enc_uint(0) . $binds);
    return enc_seq(enc_uint(1), enc_str($community), $pdu);
}

$packet = build_trap($enterprise, $specific, $trapOid, $versionMode, $agentIp, $community);
echo "Trap OID: $trapOid size: " . strlen($packet) . " hex: " . bin2hex($packet) . PHP_EOL;
$sock = socket_create(AF_INET, SOCK_DGRAM, SOL_UDP);
socket_sendto($sock, $packet, strlen($packet), 0, $targetHost, $targetPort);
`;
    },

    subtreeNms(p) {
      return `<?php
// SUBTREE 遍历客户端（网络管理软件 NMS）— GetBulk / GetNext。
// 运行: php subtree_walk.php
$host = "{{HOST}}";
$port = {{TARGET_PORT}};
$community = "{{COMMUNITY}}";
$root = "{{ROOT_OID}}";
$maxRepetitions = {{MAX_REPETITIONS}};
$nonRepeaters = {{NON_REPEATERS}};

${PHP_COMMON}

function oid_key(string $oid): array { return array_map('intval', explode('.', $oid)); }

function cmp_oid(array $a, array $b): int {
    $n = max(count($a), count($b));
    for ($i = 0; $i < $n; $i++) {
        $x = $i < count($a) ? $a[$i] : -1;
        $y = $i < count($b) ? $b[$i] : -1;
        if ($x !== $y) return $x < $y ? -1 : 1;
    }
    return 0;
}

function in_subtree(array $k, array $root): bool {
    if (count($k) <= count($root)) return false;
    for ($i = 0; $i < count($root); $i++) if ($k[$i] !== $root[$i]) return false;
    return true;
}

function build_request(int $reqId, string $oid, bool $bulk, string $community, int $nonRep, int $maxRep): string {
    $vb = enc_vb_list(enc_varbind($oid, tlv(0x05, '')));
    $pdu = $bulk
        ? tlv(0xA5, enc_uint($reqId) . enc_uint($nonRep) . enc_uint($maxRep) . $vb)
        : tlv(0xA1, enc_uint($reqId) . enc_uint(0) . enc_uint(0) . $vb);
    return enc_seq(enc_uint(1), enc_str($community), $pdu);
}

function parse_response(string $data): array {
    [$u1, $msg, $n1] = read_tlv($data, 0);
    [$u2, $verB, $pos] = read_tlv($msg, 0);
    [$u3, $commB, $pos] = read_tlv($msg, $pos);
    [$ptag, $pbody, $pnext] = read_tlv($msg, $pos);
    if ($ptag !== 0xA2) throw new RuntimeException('not GetResponse: 0x' . dechex($ptag));
    [$u4, $ridB, $q] = read_tlv($pbody, 0);
    [$u5, $errB, $q] = read_tlv($pbody, $q);
    [$u6, $idxB, $q] = read_tlv($pbody, $q);
    [$u7, $vblist, $q] = read_tlv($pbody, $q);
    if (dec_int($errB) !== 0) throw new RuntimeException('SNMP error-status=' . dec_int($errB));
    return parse_varbinds_raw($vblist);
}

$rootKey = oid_key($root);
$cursor = $root;
$cursorKey = $rootKey;
$reqId = 1;
$rows = [];
$sock = socket_create(AF_INET, SOCK_DGRAM, SOL_UDP);
socket_set_option($sock, SOL_SOCKET, SO_RCVTIMEO, ['sec' => 3, 'usec' => 0]);
while (true) {
    $req = build_request($reqId++, $cursor, true, $community, $nonRepeaters, $maxRepetitions);
    socket_sendto($sock, $req, strlen($req), 0, $host, $port);
    $data = '';
    $addr = '';
    $remotePort = 0;
    if (@socket_recvfrom($sock, $data, 65535, 0, $addr, $remotePort) === false) {
        throw new RuntimeException('timeout waiting for GetResponse');
    }
    $binds = parse_response($data);
    if (!$binds) break;
    $done = false;
    $progressed = false;
    foreach ($binds as $b) {
        if ($b['tag'] === 0x82) { $done = true; break; } // endOfMibView
        $k = oid_key($b['oid']);
        if (!in_subtree($k, $rootKey)) { $done = true; break; }
        if (cmp_oid($k, $cursorKey) <= 0) continue;
        [$type, $value] = dec_value($b['tag'], $b['bytes']);
        $rows[] = [$b['oid'], $type, $value];
        $cursor = $b['oid'];
        $cursorKey = $k;
        $progressed = true;
    }
    if ($done || !$progressed) break;
}
echo "subtree $root : " . count($rows) . " entries" . PHP_EOL;
foreach ($rows as $r) echo $r[0] . '  ' . $r[1] . '  ' . $r[2] . PHP_EOL;
`;
    },

    subtreeSim(p) {
      return `<?php
// SUBTREE 被管端模拟器（对端模拟软件）— 响应 GetNext / GetBulk。
// 运行: php subtree_agent.php
$bind = "{{BIND_HOST}}";
$port = {{LISTEN_PORT}};
$community = "{{COMMUNITY}}";
$root = "{{ROOT_OID}}";

${PHP_COMMON}

function oid_key(string $oid): array { return array_map('intval', explode('.', $oid)); }

function cmp_oid(array $a, array $b): int {
    $n = max(count($a), count($b));
    for ($i = 0; $i < $n; $i++) {
        $x = $i < count($a) ? $a[$i] : -1;
        $y = $i < count($b) ? $b[$i] : -1;
        if ($x !== $y) return $x < $y ? -1 : 1;
    }
    return 0;
}

function in_subtree(array $k, array $root): bool {
    if (count($k) <= count($root)) return false;
    for ($i = 0; $i < count($root); $i++) if ($k[$i] !== $root[$i]) return false;
    return true;
}

function next_entry(array $cur, array $mib, array $root): ?array {
    foreach ($mib as $e) {
        $k = oid_key($e['oid']);
        if (cmp_oid($k, $cur) > 0 && in_subtree($k, $root)) return $e;
    }
    return null;
}

function parse_request_names(string $vbBytes): array {
    $names = []; $pos = 0;
    while ($pos < strlen($vbBytes)) {
        [$u1, $item, $pos] = read_tlv($vbBytes, $pos);
        [$u2, $name, $q] = read_tlv($item, 0);
        $names[] = dec_oid($name);
    }
    return $names;
}

function build_response(int $reqId, array $binds, string $community): string {
    $items = [];
    foreach ($binds as $b) $items[] = enc_varbind($b['oid'], $b['value']);
    $pdu = tlv(0xA2, enc_uint($reqId) . enc_uint(0) . enc_uint(0) . enc_vb_list(...$items));
    return enc_seq(enc_uint(1), enc_str($community), $pdu);
}

function handle_request(string $data, array $mib, array $rootKey, string $community): ?string {
    [$u1, $msg, $n1] = read_tlv($data, 0);
    [$u2, $verB, $pos] = read_tlv($msg, 0);
    [$u3, $commB, $pos] = read_tlv($msg, $pos);
    [$ptag, $pbody, $pnext] = read_tlv($msg, $pos);
    if ($ptag !== 0xA1 && $ptag !== 0xA5) return null;
    [$u4, $ridB, $q] = read_tlv($pbody, 0);
    [$u5, $f1B, $q] = read_tlv($pbody, $q);
    [$u6, $f2B, $q] = read_tlv($pbody, $q);
    [$u7, $vblist, $q] = read_tlv($pbody, $q);
    $names = parse_request_names($vblist);
    $binds = [];
    $end = tlv(0x82, '');
    if ($ptag === 0xA1) {
        foreach ($names as $name) {
            $nxt = next_entry(oid_key($name), $mib, $rootKey);
            $binds[] = $nxt ? ['oid' => $nxt['oid'], 'value' => $nxt['value']] : ['oid' => $name, 'value' => $end];
        }
    } else {
        $nonRep = max(0, dec_int($f1B));
        if ($nonRep > count($names)) $nonRep = count($names);
        $maxRep = max(0, dec_int($f2B));
        for ($i = 0; $i < $nonRep; $i++) {
            $nxt = next_entry(oid_key($names[$i]), $mib, $rootKey);
            $binds[] = $nxt ? ['oid' => $nxt['oid'], 'value' => $nxt['value']] : ['oid' => $names[$i], 'value' => $end];
        }
        $repeaters = array_slice($names, $nonRep);
        $cursors = [];
        foreach ($repeaters as $r) $cursors[] = oid_key($r);
        for ($rep = 0; $rep < $maxRep; $rep++) {
            for ($i = 0; $i < count($repeaters); $i++) {
                $nxt = next_entry($cursors[$i], $mib, $rootKey);
                if ($nxt === null) {
                    $binds[] = ['oid' => $repeaters[$i], 'value' => $end];
                } else {
                    $binds[] = ['oid' => $nxt['oid'], 'value' => $nxt['value']];
                    $cursors[$i] = oid_key($nxt['oid']);
                }
            }
        }
    }
    return build_response(dec_int($ridB), $binds, $community);
}

$rootKey = oid_key($root);
$mib = [
    ['oid' => $root . '.1.0', 'value' => enc_str('openMibBrowser simulated agent')],
    ['oid' => $root . '.2.0', 'value' => enc_oid('1.3.6.1.4.1.8072.3.2.10')],
    ['oid' => $root . '.3.0', 'value' => enc_uint(123456, 0x43)],
    ['oid' => $root . '.4.0', 'value' => enc_str('ops@example.com')],
    ['oid' => $root . '.5.0', 'value' => enc_str('sim-agent-01')],
    ['oid' => $root . '.6.0', 'value' => enc_str('lab-rack-1')],
    ['oid' => $root . '.7.0', 'value' => enc_uint(72)],
];
usort($mib, fn($a, $b) => cmp_oid(oid_key($a['oid']), oid_key($b['oid'])));
$sock = socket_create(AF_INET, SOCK_DGRAM, SOL_UDP);
if (!@socket_bind($sock, $bind, $port)) {
    fwrite(STDERR, socket_strerror(socket_last_error($sock)) . PHP_EOL);
    exit(1);
}
echo "SUBTREE agent simulator on $bind:$port, root $root" . PHP_EOL;
while (true) {
    $data = '';
    $addr = '';
    $remotePort = 0;
    if (@socket_recvfrom($sock, $data, 65535, 0, $addr, $remotePort) === false) continue;
    try {
        $resp = handle_request($data, $mib, $rootKey, $community);
        if ($resp !== null) socket_sendto($sock, $resp, strlen($resp), 0, $addr, $remotePort);
    } catch (Throwable $ex) {
        echo "bad request from $addr: " . $ex->getMessage() . PHP_EOL;
    }
}
`;
    },
  };

  const LANGS = [
    { id: "python", name: "Python 3", ext: "py", snippets: PY },
    { id: "node", name: "Node.js", ext: "js", snippets: JS },
    { id: "go", name: "Go", ext: "go", snippets: GO },
    { id: "csharp", name: "C#", ext: "cs", snippets: CS },
    { id: "java", name: "Java 17", ext: "java", snippets: JAVA },
    { id: "php", name: "PHP 8", ext: "php", snippets: PHP },
  ];

  const ROLE_DEFS = {
    trap: [
      { id: "trapNms", name: "网络管理端 NMS（接收/解析）", file: "trap_receiver" },
      { id: "trapSim", name: "对端模拟端（发送 Trap）", file: "trap_sender" },
    ],
    subtree: [
      { id: "subtreeNms", name: "网络管理端 NMS（遍历子树）", file: "subtree_walk" },
      { id: "subtreeSim", name: "对端模拟端（Agent 响应）", file: "subtree_agent" },
    ],
  };

  const TRAP_DEFAULTS = {
    host: "127.0.0.1",
    targetPort: 162,
    agentIp: "127.0.0.1",
    bindHost: "0.0.0.0",
    listenPort: 162,
    community: "public",
    enterpriseOid: "1.3.6.1.4.1.99999",
    specificTrap: 1,
    trapVersion: "v2c",
  };

  const SUBTREE_DEFAULTS = {
    host: "127.0.0.1",
    targetPort: 161,
    bindHost: "0.0.0.0",
    listenPort: 1161,
    community: "public",
    rootOid: "1.3.6.1.2.1.1",
    maxRepetitions: 10,
    nonRepeaters: 0,
  };

  const TRAP_FIELDS = [
    { key: "host", label: "发送目标地址", type: "text" },
    { key: "targetPort", label: "发送目标端口", type: "number" },
    { key: "agentIp", label: "模拟设备 IP（v1 agent-addr）", type: "text" },
    { key: "bindHost", label: "接收监听地址", type: "text" },
    { key: "listenPort", label: "接收监听端口", type: "number" },
    { key: "community", label: "Community", type: "text" },
    { key: "enterpriseOid", label: "Enterprise OID", type: "text" },
    { key: "specificTrap", label: "Specific Trap", type: "number" },
    { key: "trapVersion", label: "发送版本", type: "select", options: ["v2c", "v1"] },
  ];

  const SUBTREE_FIELDS = [
    { key: "host", label: "Agent 地址", type: "text" },
    { key: "targetPort", label: "Agent 端口", type: "number" },
    { key: "bindHost", label: "模拟器监听地址", type: "text" },
    { key: "listenPort", label: "模拟器监听端口", type: "number" },
    { key: "community", label: "Community", type: "text" },
    { key: "rootOid", label: "SUBTREE 根 OID", type: "text" },
    { key: "maxRepetitions", label: "Max-Repetitions", type: "number" },
    { key: "nonRepeaters", label: "Non-Repeaters", type: "number" },
  ];

  const TRAP_NOTES = [
    "TLV 结构：tag（1 字节）+ length（<128 单字节，否则 0x80|字节数 + 大端长度）+ value；整数使用最短大端补码，最高位为 1 的正数需补 0x00。",
    "SNMPv2c Trap：version=1，PDU tag=0xA7；SNMPv1 Trap：version=0，PDU tag=0xA4，字段顺序为 enterprise / agent-addr / generic-trap / specific-trap / time-stamp / varbinds。",
    "v2c/v3 通知的 VarBind 顺序约定：sysUpTime.0（1.3.6.1.2.1.1.3.0，TimeTicks 0x43）在前，snmpTrapOID.0（1.3.6.1.6.3.1.1.4.1.0，OID 0x06）第二，事件类型由 snmpTrapOID.0 的值决定。",
    "SNMPv1 Trap 的事件类型由 generic-trap（0..5 映射到 snmpTraps.x，6 表示 enterpriseSpecific）+ specific-trap 决定；Trap 基于 UDP 无确认，生产环境关键事件建议使用 Inform 或配合重试。",
    "应用类型 tag：IpAddress 0x40、Counter32 0x41、Gauge32 0x42、TimeTicks 0x43、Opaque 0x44、Counter64 0x46；异常值 endOfMibView 为 0x82 0x00。",
    "SNMPv3 Trap 需要 USM 安全参数与 HMAC/AES 本地化密钥，示例聚焦 v1/v2c BER 编码；生产环境 v3 建议使用成熟 SNMP 库（如 pysnmp、SNMP4J、gosnmp、SharpSnmpLib）。",
  ];

  const SUBTREE_NOTES = [
    "GetNext（0xA1）每次返回严格大于请求 OID 的下一个 OID；GetBulk（0xA5）使用 non-repeaters 与 max-repetitions 一次取回多行，响应均为 GetResponse（0xA2）。",
    "SUBTREE 边界：返回 OID 必须位于 root 根下（按数字弧比较，不要用字符串比较）；遇到子树外 OID、endOfMibView（0x82，长度 0）或结果不再前进时结束遍历。",
    "GetBulk 中前 non-repeaters 个请求各返回一个后继，其余 repeater 按行交错重复 max-repetitions 次；游标按返回顺序前进，防止重复或回退。",
    "对端模拟器将 MIB 条目按 OID 字典序（逐弧整数比较）排序；GetNext 返回严格大于请求 OID 且在子树内的第一条，没有则返回 0x82 0x00。",
    "v1 没有 GetBulk / endOfMibView，只能用 GetNext 并以 noSuchName 结束；本示例面向 v2c（version=1）。",
    "示例 MIB 子树使用 sysDescr.0 ~ sysServices.0（1.3.6.1.2.1.1.x.0），可以直接替换为你的真实 MIB 数据。",
  ];

  const CODE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4l-3 16"/></svg>';

  function outputName(lang, role) {
    if (lang.id === "java") {
      const names = { trapNms: "TrapReceiver", trapSim: "TrapSender", subtreeNms: "SubtreeWalk", subtreeSim: "SubtreeAgent" };
      return (names[role.id] || "SnmpSample") + ".java";
    }
    if (lang.id === "csharp") return "Program.cs";
    return role.file + "." + lang.ext;
  }

  function renderCodegen(container, kind, notify) {
    const roles = ROLE_DEFS[kind];
    const fields = kind === "trap" ? TRAP_FIELDS : SUBTREE_FIELDS;
    const defaults = kind === "trap" ? TRAP_DEFAULTS : SUBTREE_DEFAULTS;
    const state = { role: roles[0].id, lang: LANGS[0].id, params: Object.assign({}, defaults) };

    const wrap = h("div", { class: "plug-wrap" });

    const heroIcon = h("div", { class: "plug-hero-icon" });
    heroIcon.innerHTML = CODE_ICON;
    const heroCopy = h("div");
    heroCopy.appendChild(h("h3", null, kind === "trap" ? "Trap 多语言编码" : "SUBTREE 多语言编码"));
    heroCopy.appendChild(
      h(
        "p",
        null,
        kind === "trap"
          ? "选择角色与后端语言，生成可直接运行的 SNMP Trap 编码逻辑：网络管理端负责接收解析，对端模拟端负责 BER 编码发送（v1 / v2c）。"
          : "选择角色与后端语言，生成 SUBTREE 遍历编码逻辑：网络管理端用 GetBulk / GetNext 遍历子树，对端模拟端作为 Agent 响应请求并返回 endOfMibView。"
      )
    );
    wrap.appendChild(h("div", { class: "plug-hero" }, heroIcon, heroCopy));

    const paramsPanel = h("div", { class: "plug-panel" });
    paramsPanel.appendChild(h("strong", { style: "font-size:12.5px;color:var(--text)", text: "参数（修改后代码实时更新）" }));
    const paramGrid = h("div", { class: "codegen-params" });
    for (const f of fields) {
      const ctl = document.createElement(f.type === "select" ? "select" : "input");
      if (f.type !== "select") ctl.type = f.type;
      if (f.type === "select") {
        for (const opt of f.options) {
          const o = document.createElement("option");
          o.value = opt;
          o.textContent = opt;
          ctl.appendChild(o);
        }
      }
      ctl.value = state.params[f.key];
      ctl.spellcheck = false;
      ctl.addEventListener(f.type === "select" ? "change" : "input", () => {
        state.params[f.key] = f.type === "number" ? parseInt(ctl.value, 10) || 0 : ctl.value;
        update();
      });
      paramGrid.appendChild(h("label", { class: "codegen-field" }, h("span", { text: f.label }), ctl));
    }
    paramsPanel.appendChild(paramGrid);
    wrap.appendChild(paramsPanel);

    const roleBar = h("div", { class: "codegen-tabs" });
    roleBar.appendChild(h("span", { class: "codegen-tabs-label", text: "角色" }));
    for (const role of roles) {
      roleBar.appendChild(
        h(
          "button",
          {
            type: "button",
            class: "codegen-tab",
            dataset: { role: role.id },
            on: { click: () => { state.role = role.id; update(); } },
          },
          role.name
        )
      );
    }
    const langBar = h("div", { class: "codegen-tabs" });
    langBar.appendChild(h("span", { class: "codegen-tabs-label", text: "语言" }));
    for (const lang of LANGS) {
      langBar.appendChild(
        h(
          "button",
          {
            type: "button",
            class: "codegen-tab",
            dataset: { lang: lang.id },
            on: { click: () => { state.lang = lang.id; update(); } },
          },
          lang.name
        )
      );
    }
    wrap.append(roleBar, langBar);

    const codeEl = h("code");
    const codeTitle = h("span", { class: "mono" });
    const codeMeta = h("span", { class: "muted small" });
    const actions = h("div", { class: "plug-actions" });
    actions.append(
      h(
        "button",
        {
          type: "button",
          class: "primary",
          on: {
            click: () => {
              if (!codeEl.textContent) return;
              U.copyText(codeEl.textContent, "已复制 " + currentLang().name + " 代码");
            },
          },
        },
        "复制代码"
      ),
      h(
        "button",
        {
          type: "button",
          class: "ghost-sm",
          on: {
            click: () => {
              const lang = currentLang();
              U.saveFile(outputName(lang, currentRole()), codeEl.textContent);
            },
          },
        },
        "下载源码"
      )
    );
    const codeWrap = h(
      "div",
      { class: "codegen-code-wrap" },
      h("div", { class: "codegen-code-head" }, codeTitle, codeMeta),
      h("pre", { class: "codegen-code" }, codeEl)
    );
    wrap.append(actions, codeWrap);

    const notesPanel = h("div", { class: "plug-panel" });
    notesPanel.appendChild(h("strong", { style: "font-size:12.5px;color:var(--text)", text: kind === "trap" ? "Trap 编码要点" : "SUBTREE 编码要点" }));
    const noteList = h("ul", { class: "codegen-notes" });
    for (const note of kind === "trap" ? TRAP_NOTES : SUBTREE_NOTES) noteList.appendChild(h("li", null, note));
    notesPanel.appendChild(noteList);
    wrap.appendChild(notesPanel);

    function currentLang() {
      return LANGS.find((l) => l.id === state.lang) || LANGS[0];
    }
    function currentRole() {
      return roles.find((r) => r.id === state.role) || roles[0];
    }
    function update() {
      const lang = currentLang();
      const role = currentRole();
      const code = fill(lang.snippets[state.role](state.params), state.params);
      codeEl.textContent = code;
      codeTitle.textContent = outputName(lang, role);
      codeMeta.textContent = lang.name + " · " + role.name + " · " + code.split("\n").length + " 行";
      for (const btn of roleBar.querySelectorAll("button")) btn.classList.toggle("active", btn.dataset.role === state.role);
      for (const btn of langBar.querySelectorAll("button")) btn.classList.toggle("active", btn.dataset.lang === state.lang);
    }

    container.appendChild(wrap);
    update();
  }

  App.codegen = {
    renderTrap: (container, notify) => renderCodegen(container, "trap", notify),
    renderSubtree: (container, notify) => renderCodegen(container, "subtree", notify),
    languages: LANGS.map((l) => ({ id: l.id, name: l.name })),
    roles: ROLE_DEFS,
    generate: (kind, langId, roleId, params) => {
      const lang = LANGS.find((l) => l.id === langId);
      if (!lang) throw new Error("unknown language: " + langId);
      const defaults = kind === "trap" ? TRAP_DEFAULTS : SUBTREE_DEFAULTS;
      const p = Object.assign({}, defaults, params || {});
      if (typeof lang.snippets[roleId] !== "function") throw new Error("unknown role: " + roleId);
      return fill(lang.snippets[roleId](p), p);
    },
  };
})();
