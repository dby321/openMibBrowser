// SNMP protocol knowledge base content for the built-in SNMP Guide.
// Content is authored in Chinese with English protocol terms; every entry is
// offline-searchable and rendered by js/knowledge.js.
(function () {
  const App = (window.App = window.App || {});

  const p = (text) => ({ type: "p", text });
  const list = (...items) => ({ type: "bullets", items });
  const checks = (...items) => ({ type: "checks", items });
  const steps = (...items) => ({ type: "steps", items });
  const kv = (...items) => ({ type: "kv", items });
  const table = (head, rows) => ({ type: "table", head, rows });
  const code = (label, text) => ({ type: "code", label, text });
  const diagram = (text) => ({ type: "diagram", text });
  const note = (tone, title, text) => ({ type: "note", tone, title, text });

  const categories = [
    {
      id: "basics",
      name: "基础与报文",
      en: "Protocol & PDUs",
      desc: "协议模型、版本差异、报文结构、PDU、操作语义与错误码",
    },
    {
      id: "mib",
      name: "OID · MIB · BER",
      en: "Objects & Encoding",
      desc: "OID 编号树、SMI/MIB 语法、表格索引、数据类型与 BER 编码",
    },
    {
      id: "v3",
      name: "SNMPv3 安全",
      en: "USM & VACM",
      desc: "USM 认证加密、密钥本地化、引擎发现流程与 VACM 访问控制",
    },
    {
      id: "ops",
      name: "Trap 与速查",
      en: "Traps & Reference",
      desc: "Trap/Inform 报文、常用 OID、安全加固、工具命令与上手指引",
    },
  ];

  const entries = [
    // ------------------------------------------------------------------ basics
    {
      id: "overview",
      cat: "basics",
      title: "SNMP 协议总览",
      subtitle: "Manager / Agent、UDP 161/162 与「轮询 + 上报」模型",
      tags: ["SNMP", "NMS", "Manager", "Agent", "UDP", "161", "162", "MIB", "SMI", "BER"],
      sections: [
        p("SNMP（Simple Network Management Protocol，简单网络管理协议）用于管理 IP 网络设备。它把被管对象组织成树状的 MIB（管理信息库），管理站通过读取/修改对象来监控和配置设备，设备也可以通过 Trap 主动上报事件。"),
        kv(
          ["Manager（NMS）", "管理站，发起查询、配置并接收事件；本软件的 SNMP Query / Trap Receiver 即扮演这一侧。"],
          ["Agent", "运行在被管设备上的代理，监听 UDP 161，解析请求、访问 MIB 并返回响应。"],
          ["MIB", "Management Information Base，描述被管对象名称、OID、类型、访问权限与语义的规范化文本。"],
          ["OID", "对象标识符，用点分数字唯一标识 MIB 中的节点与实例，如 `1.3.6.1.2.1.1.1.0`。"],
          ["SMI", "Structure of Management Information，规定 MIB 的书写规则和数据类型（SMIv1 / SMIv2）。"],
          ["BER", "Basic Encoding Rules，SNMP 报文在 UDP 上的 TLV 二进制编码规则。"]
        ),
        diagram("Manager (NMS)                               Agent (被管设备)\n  |  UDP 161  Get / GetNext / GetBulk / Set  -->  |  读取或修改 MIB\n  |  <--  Response（GetResponse）                 |\n  |                                               |\n  |  <--  Trap / Inform（UDP 162）                |  事件上报，无需先轮询"),
        list(
          "**请求-响应模式**：轮询由 Manager 发起，Agent 无状态应答；每个请求都携带自己的 request-id。",
          "**事件驱动模式**：设备在链路变化、重启、认证失败等情况下主动发 Trap（不可靠）或 Inform（带确认）。",
          "**传输层是 UDP**：不保证送达与顺序，客户端依靠超时 + 重试保证可靠性；标准端口 161（请求）与 162（Trap/Inform）。",
          "**MIB 定义对象，SNMP 定义读写方式**：对象不可见或无权限时，Agent 可能返回异常值或错误码，而不是超时。"
        ),
        note("info", "记住", "SNMP 是轻量的监控/管理协议：MIB 定义对象，BER 负责编码，轮询 + Trap 负责交互。需要事务化配置下发或强一致语义时，应考虑 NETCONF 等协议。"),
      ],
    },
    {
      id: "versions",
      cat: "basics",
      title: "v1 / v2c / v3 版本对比",
      subtitle: "报文 version 字段、能力差异与兼容性边界",
      tags: ["v1", "v2c", "v3", "version", "community", "USM", "VACM", "兼容性"],
      sections: [
        table(["版本", "version 字段值", "安全机制", "关键能力与限制"], [
          ["SNMPv1", "`0`", "Community 明文，仅作口令式标识", "Get / GetNext / Set / Trap；无 GetBulk、Counter64、InformRequest、SNMPv2-Trap"],
          ["SNMPv2c", "`1`", "Community 明文（c = community）", "新增 GetBulk、Counter64、InformRequest、SNMPv2-Trap、noSuchObject/endOfMibView 异常；日常 LAN 监控最常见"],
          ["SNMPv2u", "`2`", "基于用户的安全模型（历史草案）", "几乎未部署，仅作协议历史了解"],
          ["SNMPv3", "`3`", "USM（用户认证 + 加密）+ VACM（视图访问控制）", "noAuthNoPriv / authNoPriv / authPriv；有 engineID、时间窗、Context 等概念；合规场景首选"],
        ]),
        list(
          "**Community 不是加密**：v1/v2c 的 community 与报文内容都在 UDP 中明文传输，可被嗅探和重放。",
          "**能力兼容看对端**：Manager 访问 v1 Agent 时只能使用 v1 PDU 与 32 位类型；访问 v2c/v3 Agent 才能使用 GetBulk、Counter64、Inform。",
          "**v3 报头完全不同**：v3 使用 msgGlobalData + msgSecurityParameters + scopedPDU 结构，必须由客户端按版本解析，不能与 v1/v2c 混用。",
          "**v3 Trap 与 v2c Trap 的 PDU 相同（SNMPv2-Trap）**，区别在外层 SNMPv3 消息头与 USM 安全参数。",
          "**本工具支持 v1 / v2c / v3**：在 SNMP Query 顶部选择版本；v1 的 WALK 会回退为逐条 GetNext，v2c/v3 使用 GetBulk 加速。"
        ),
        note("warn", "选型建议", "新部署统一用 SNMPv3 authPriv；老设备只能 v2c 时，用独立只读 community 配合网络 ACL 隔离，不要把 community 当作安全边界。"),
      ],
    },
    {
      id: "message-format",
      cat: "basics",
      title: "报文结构与公共字段",
      subtitle: "v1/v2c 三段式、v3 三层结构、request-id 与 VarBind",
      tags: ["Message", "PDU", "VarBind", "request-id", "error-status", "error-index", "msgID", "msgFlags", "ScopedPDU"],
      sections: [
        p("v1 / v2c 报文非常紧凑：版本号 + 团体名 + 一个 PDU，所有字段都用 BER 编码。"),
        code("v1 / v2c 报文结构（ASN.1 定义）", `Message ::= SEQUENCE {
  version             INTEGER { version-1(0), version-2c(1) },
  community           OCTET STRING,
  data                ANY                              -- 一个 PDU
}

PDU ::= SEQUENCE {
  request-id          INTEGER,
  error-status        INTEGER,
  error-index         INTEGER,
  variable-bindings   SEQUENCE OF VarBind
}

VarBind ::= SEQUENCE {
  name                OBJECT IDENTIFIER,              -- OID
  value               ANY                              -- 值或异常标记
}`),
        p("**v3 报文**在 PDU 外增加三层，只有 ScopedPDU 会被加密（authPriv），外层安全参数仍可被中间设备看到。"),
        diagram("SNMPv3 Message\n├─ msgVersion = 3\n├─ msgGlobalData\n│    ├─ msgID               本次消息唯一标识（响应回显，用于匹配）\n│    ├─ msgMaxSize          发送方可接收的最大报文（字节，最小 484）\n│    ├─ msgFlags            0x01 auth | 0x02 priv | 0x04 reportable\n│    └─ msgSecurityModel    3 = USM\n├─ msgSecurityParameters（USM）\n│    ├─ msgAuthoritativeEngineID / Boots / Time\n│    ├─ msgUserName\n│    ├─ msgAuthenticationParameters（认证摘要；未认证时长度 0）\n│    └─ msgPrivacyParameters（加密 salt；未加密时长度 0）\n└─ msgData\n     ├─ scopedPDU（明文：noAuthNoPriv / authNoPriv）\n     │    ├─ contextEngineID\n     │    ├─ contextName\n     │    └─ PDU（与 v2c 相同的 PDU 编码）\n     └─ encryptedPDU（authPriv 时加密后的 scopedPDU）"),
        list(
          "**request-id**：请求方生成，Response / Inform 确认原样回显，用于匹配请求与响应；不同请求应避免复用同一 ID。",
          "**error-status / error-index**：成功时为 `0 / 0`；出错时 error-index 指向出错的 VarBind（从 1 开始）。",
          "**GetBulk 的特殊字段复用**：GetBulkRequest 中 error-status 字段承载 non-repeaters，error-index 字段承载 max-repetitions。",
          "**VarBind 顺序有意义**：响应的变量绑定顺序与请求对应；Trap 依赖固定顺序约定（见 Trap 章节）。",
          "**报文大小**：UDP 负载上限约 65 KB，但设备常保守限制（484 / 1472 / 4096 字节等）；过大响应会被拆包、返回 tooBig 或直接丢弃。",
          "**msgID vs request-id**：msgID 匹配 v3 消息级响应（含 Report），request-id 匹配 PDU 级请求与响应；排查 v3 时要一起看。"
        ),
      ],
    },
    {
      id: "pdu-types",
      cat: "basics",
      title: "PDU 类型与操作语义",
      subtitle: "0xA0–0xA8 九种 PDU 标签、方向与 Response 约定",
      tags: ["PDU", "GetRequest", "GetNextRequest", "GetResponse", "SetRequest", "GetBulkRequest", "InformRequest", "Trap", "Report", "0xA0", "0xA8"],
      sections: [
        table(["PDU 类型", "上下文标签", "编码字节", "方向", "作用与要点"], [
          ["GetRequest", "[0]", "`0xA0`", "Manager → Agent", "读取一个或多个**确切实例**；OID 必须带实例后缀（如 `.0` 或索引）"],
          ["GetNextRequest", "[1]", "`0xA1`", "Manager → Agent", "返回字典序中严格大于给定 OID 的下一个对象，用于遍历未知结构与 WALK"],
          ["GetResponse", "[2]", "`0xA2`", "Agent → Manager", "正常响应，也用于对 InformRequest 的确认"],
          ["SetRequest", "[3]", "`0xA3`", "Manager → Agent", "写入一个或多个变量；要求原子执行（要么全成功，要么全不变）"],
          ["Trap (v1)", "[4]", "`0xA4`", "Agent → Manager", "SNMPv1 专用 Trap 格式，字段与 v2 Trap 完全不同"],
          ["GetBulkRequest", "[5]", "`0xA5`", "Manager → Agent", "v2c / v3 批量读取：N（non-repeaters）与 M（max-repetitions）"],
          ["InformRequest", "[6]", "`0xA6`", "Manager / Agent → Manager", "带确认的通知，接收方必须回 Response；v2c / v3 支持，v1 无"],
          ["SNMPv2-Trap", "[7]", "`0xA7`", "Agent → Manager", "v2c / v3 的无确认事件通知，使用 sysUpTime.0 + snmpTrapOID.0 约定"],
          ["Report", "[8]", "`0xA8`", "Agent → Manager", "SNMPv3 专用：引擎发现应答或安全/解析错误报告，不是业务响应"],
        ]),
        list(
          "**v1 Trap 结构特殊**：字段为 enterprise、agent-addr、generic-trap、specific-trap、time-stamp、variable-bindings；其余 PDU 共用 request-id / error-status / error-index / variable-bindings。",
          "**Response 标签只有 `0xA2`**：没有单独的 InformResponse；Inform 发送方通过相同 request-id 的 Response 判断送达。",
          "**Unconfirmed vs Confirmed**：Trap（v1 Trap、SNMPv2-Trap）不保证送达；InformRequest 需要应用层确认，配合超时重试提高可靠性。",
          "**Report 的典型场景**：v3 发现阶段的 usmStatsUnknownEngineIDs、时间窗/认证/解密失败、未知 context 或无法处理 PDU。收到 Report 说明协议栈可达，但安全参数或上下文不匹配。",
          "**v1 没有 GetBulk / Inform / SNMPv2-Trap / Report**：在 v1 连接中使用这些能力会直接失败。"
        ),
      ],
    },
    {
      id: "operations",
      cat: "basics",
      title: "GET / GETNEXT / GETBULK / WALK / SET",
      subtitle: "操作语义、GetBulk 顺序、WALK 终止条件与 SET 原子性",
      tags: ["GET", "GETNEXT", "GETBULK", "WALK", "SET", "non-repeaters", "max-repetitions", "endOfMibView", "原子性"],
      sections: [
        table(["操作", "本质", "典型用法", "关键细节"], [
          ["GET", "读确切实例", "`sysUpTime.0`、`ifOperStatus.3`", "OID 必须包含完整实例后缀；对象不存在返回 noSuchObject/noSuchInstance（v1 为 noSuchName）"],
          ["GETNEXT", "读下一个对象", "遍历未知 MIB、实现 WALK", "按 OID 子标识数值比较字典序，不是字符串比较；到末尾返回 endOfMibView"],
          ["GETBULK", "一次取多个后续对象", "v2c/v3 快速 WALK 大表", "N = non-repeaters（前 N 个变量只取一次后继）；M = max-repetitions（其余变量各重复 M 次）；响应可能不足 M×R 条"],
          ["WALK", "循环调用 GETNEXT / GETBULK", "抓取某子树下全部变量", "不是独立 PDU；当返回 OID 不再属于 root 子树或出现异常值时结束"],
          ["SET", "写变量", "修改 `sysName.0`、配置表项", "整个 SET 原子提交；error-index 指出失败变量；需 read-write / read-create 权限并可能涉及 RowStatus"],
        ]),
        p("**WALK 伪代码**（也是各类 SNMP 库与本工具 WALK 的基本逻辑）："),
        code("对 root 子树执行 WALK", `current = root
repeat:
    if version == v1:
        resp = GetNext(current)                # 一次取一个
    else:
        resp = GetBulk(current, N=0, M=20)     # 一次取一批
    for (oid, value) in resp.varbinds:
        if oid 不在 root 子树内 or value 是异常值(noSuchObject/noSuchInstance/endOfMibView):
            stop
        if oid <= current:                      # 防止设备返回非递增 OID 造成死循环
            stop
        output(oid, value)
        current = oid`),
        p("**GETBULK 返回顺序**：假设请求 varbind 为 v1、v2，N=0、M=3，则响应依次为 v1 的第 1 个后继、v2 的第 1 个后继、v1 的第 2 个后继、v2 的第 2 个后继……即每个重复轮次横向遍历所有 repeater。"),
        list(
          "**多变量 GET 的失败语义**：只要部分对象无实例，Agent 可能为对应 VarBind 返回异常值，其余对象仍正常返回，而不是整包报错。",
          "**GETBULK 参数选择**：M 太小请求多，M 太大会触发 tooBig 或丢包；常见从 10~25 起调，并配合非 0 的超时。",
          "**WALK 表格**：对表入口 OID（如 `ifEntry` = `1.3.6.1.2.1.2.2.1`）WALK，会按列主序返回所有行的所有列；对列 OID WALK 则遍历该列所有索引。",
          "**SET 注意事项**：先 GET 确认类型与当前值；多 varbind 的 SET 要求 Agent 原子执行；生产环境应限制写权限与可写视图。",
          "**取消与超时**：WALK 可能持续很久；本工具提供 Cancel walk，v2c/v3 每轮 GetBulk 取 20 条，达到上限会自动截断并提示。"
        ),
      ],
    },
    {
      id: "errors",
      cat: "basics",
      title: "错误状态码与异常值",
      subtitle: "error-status 0–18 全表、error-index 与 noSuchObject/endOfMibView",
      tags: ["error-status", "error-index", "noError", "tooBig", "noSuchName", "genErr", "authorizationError", "notWritable", "noSuchObject", "noSuchInstance", "endOfMibView", "异常值"],
      sections: [
        p("error-status 位于 PDU 头部，表示整次请求的协议级错误；error-index 是从 1 开始的序号，指向具体出错的 VarBind（无错误时为 0）。"),
        table(["值", "名称", "含义 / 常见原因"], [
          ["0", "`noError`", "成功（error-index 应为 0）"],
          ["1", "`tooBig`", "响应超过最大报文长度；减少变量数或 GetBulk 的 M"],
          ["2", "`noSuchName`", "仅 v1：对象不存在或不可访问；v2c/v3 用异常值或更细错误码替代"],
          ["3", "`badValue`", "仅 v1：Set 的值类型或范围不合法"],
          ["4", "`readOnly`", "仅 v1：Set 只读对象"],
          ["5", "`genErr`", "其他通用错误"],
          ["6", "`noAccess`", "对象对本次操作/用户不可访问（多见于 SET 或视图限制）"],
          ["7", "`wrongType`", "Set 提供的值类型与 MIB 定义不符"],
          ["8", "`wrongLength`", "Set 的 OCTET STRING 等长度不符"],
          ["9", "`wrongEncoding`", "Set 的值编码不是该类型允许的 BER 编码"],
          ["10", "`wrongValue`", "类型正确但值不在允许范围（如枚举值非法）"],
          ["11", "`noCreation`", "Set 要创建的实例不存在且不允许创建"],
          ["12", "`inconsistentValue`", "值之间矛盾或与当前状态不一致"],
          ["13", "`resourceUnavailable`", "设备资源不足，无法完成操作"],
          ["14", "`commitFailed`", "Set 提交阶段失败"],
          ["15", "`undoFailed`", "Set 回滚失败（严重，可能处于不一致状态）"],
          ["16", "`authorizationError`", "权限/授权失败（VACM 拒绝、认证不足等）"],
          ["17", "`notWritable`", "对象存在但不可写（MAX-ACCESS 为 read-only 等）"],
          ["18", "`inconsistentName`", "Set 指定的对象名与操作不一致（如索引不可创建）"],
        ]),
        p("**异常值（Exception Values）**：v2c/v3 在 VarBind 的 value 位置返回带上下文标签的特殊值，表示「不是协议错误但取不到值」。"),
        table(["值", "标签字节", "含义"], [
          ["`noSuchObject`", "`0x80`", "该 OID 对应的对象在本设备 MIB 视图中不存在"],
          ["`noSuchInstance`", "`0x81`", "对象定义存在，但请求的实例不存在（如表格没有该行）"],
          ["`endOfMibView`", "`0x82`", "GETNEXT / GETBULK 已到达 MIB 视图末尾，没有更多对象"],
        ]),
        list(
          "**error-index 需要 1 起始**：若 SET 第二个 varbind 失败则 error-index = 2；不要把 0 当作第一个元素的索引。",
          "**GetBulk 中这两个字段被复用**：不要在 GetBulk 请求里把 error-status / error-index 解读为错误；但在响应中它们恢复为正常含义（通常为 0）。",
          "**v1 → v2c 错误映射**：v1 只有 0–5；v2c/v3 Agent 把 `noSuchName` 细化为异常值或 authorizationError 等，把 `badValue/readOnly` 细化为 wrongType/wrongValue/notWritable 等。",
        ),
        note("warn", "排障提示", "收到 tooBig 降低批量大小；收到 noSuchObject/noSuchInstance 先检查 OID 是否缺少 .0 或表索引；收到 authorizationError/notWritable 检查 MAX-ACCESS 与 VACM 配置；如果完全没有响应，则问题在网络、版本、凭据或 engineID，而不是 error-status。"),
      ],
    },

    // --------------------------------------------------------------------- mib
    {
      id: "oid",
      cat: "mib",
      title: "OID 与对象命名树",
      subtitle: "编号规则、标准根节点、字典序比较与实例后缀",
      tags: ["OID", "internet", "mib-2", "enterprises", "sysDescr", "字典序", "实例", "标量"],
      sections: [
        p("OID 是由非负整数组成的点分路径，对应一棵全局对象树。每个节点由父 OID 加一个子标识（sub-identifier）构成，兄弟节点的顺序由子标识的数值决定。"),
        code("对象 OID 与实例 OID", `对象定义（标量）：sysDescr = 1.3.6.1.2.1.1.1
标量实例：      sysDescr.0 = 1.3.6.1.2.1.1.1.0

表对象定义：    ifDescr = 1.3.6.1.2.1.2.2.1.2
表实例：        ifDescr.3 = 1.3.6.1.2.1.2.2.1.2.3   （索引 ifIndex = 3）`),
        p("**标准 OID 根与常用子树**（本工具内置的根节点也遵循同一套命名）："),
        table(["OID", "名称", "说明"], [
          ["`1`", "`iso`", "ISO 根；SNMP 对象实际位于 iso.org.dod.internet 之下"],
          ["`1.3.6.1`", "`internet`", "Internet 对象根，以下管理对象都在它下面"],
          ["`1.3.6.1.1`", "`directory`", "目录类对象（OSI Directory）"],
          ["`1.3.6.1.2`", "`mgmt`", "管理对象，包含 MIB-II"],
          ["`1.3.6.1.2.1`", "`mib-2`", "MIB-II 根：system / interfaces / ip / tcp / udp / snmp 等"],
          ["`1.3.6.1.2.1.1`", "`system`", "系统组：sysDescr、sysUpTime、sysName 等"],
          ["`1.3.6.1.3`", "`experimental`", "实验性 MIB"],
          ["`1.3.6.1.4.1`", "`enterprises`", "厂商私有 MIB 根，按企业编号划分（华为、Cisco、net-snmp 等）"],
          ["`1.3.6.1.5`", "`security`", "安全相关（历史保留）"],
          ["`1.3.6.1.6`", "`snmpV2`", "SNMPv2 管理框架根"],
          ["`1.3.6.1.6.3`", "`snmpModules`", "SNMPv2 模块：SNMPv2-MIB、USM、VACM、FRAMEWORK 等"],
          ["`1.3.6.1.6.3.1.1`", "`snmpMIBObjects`", "SNMPv2-MIB 对象，包括 Trap OID 约定与标准 Trap"],
          ["`1.3.6.1.6.3.1.1.5`", "`snmpTraps`", "标准 Trap 通知 OID（coldStart … egpNeighborLoss）"],
        ]),
        list(
          "**按数值比较**：`1.3.6.1.2.1.1.2` 在 `1.3.6.1.2.1.1.10` 之前，因为子标识 2 < 10；不要按字符串比较。",
          "**对象 OID 与实例 OID**：MIB 中 `::= { parent n }` 定义对象节点；实际查询必须访问实例（标量加 .0，表格加索引），否则通常得到 noSuchInstance / noSuchObject。",
          "**前缀判断要按子标识**：只判断字符串前缀会把 `1.3.6.1.2.1.1` 误配到 `1.3.6.1.2.1.10`；正确做法是逐个子标识比较。",
          "**点分写法**：前导点可省略，例如 `.1.3.6.1.2.1.1.1.0` 与 `1.3.6.1.2.1.1.1.0` 等价；MIB 名称（如 `sysDescr.0`）需要加载对应 MIB 才能解析。",
          "**未注册私有 OID**：厂商自定义对象都在 `1.3.6.1.4.1.<enterprise>` 下，查询前应确认企业编号与对象路径，避免凭空猜测。"
        ),
      ],
    },
    {
      id: "mib-syntax",
      cat: "mib",
      title: "MIB、SMI 与 ASN.1 结构",
      subtitle: "MIB 文件布局、IMPORTS、模块宏与解析要点",
      tags: ["MIB", "SMI", "SMIv1", "SMIv2", "ASN.1", "IMPORTS", "MODULE-IDENTITY", "OBJECT-TYPE", "NOTIFICATION-TYPE", "Trap"],
      sections: [
        p("MIB 文件用 ASN.1 的一个子集书写，由 SMI 规定宏与类型。SMIv1（RFC 1155/1212）用于 v1；SMIv2（RFC 2578/2579/2580）用于 v2c/v3。现代设备通常提供 SMIv2 MIB。"),
        code("SMIv2 MIB 的基本结构", `SAMPLE-MIB DEFINITIONS ::= BEGIN

IMPORTS
    OBJECT-TYPE, MODULE-IDENTITY, Integer32, Counter32
        FROM SNMPv2-SMI
    DisplayString
        FROM SNMPv2-TC;

sampleMib MODULE-IDENTITY
    LAST-UPDATED  "202601010000Z"
    ORGANIZATION  "Example Org"
    CONTACT-INFO  "admin@example.com"
    DESCRIPTION   "Example MIB module."
    ::= { mib-2 999 }                        -- 模块根 = 1.3.6.1.2.1.999

sampleRoot OBJECT IDENTIFIER ::= { sampleMib 1 }

deviceName OBJECT-TYPE
    SYNTAX      DisplayString (SIZE (0..255))
    MAX-ACCESS  read-write
    STATUS      current
    DESCRIPTION "A human readable name for the device."
    ::= { sampleRoot 2 }

deviceStatus OBJECT-TYPE
    SYNTAX      INTEGER { up(1), down(2), unknown(3) }
    MAX-ACCESS  read-only
    STATUS      current
    DESCRIPTION "Current operational status."
    ::= { sampleRoot 1 }

END`),
        table(["宏 / 语句", "作用"], [
          ["`MODULE-IDENTITY`", "声明模块身份、组织、修订历史并注册模块根 OID（每个模块一个）"],
          ["`OBJECT-IDENTITY`", "注册纯 OID 节点，不承载可读写值"],
          ["`OBJECT-TYPE`", "定义被管对象：语法、访问权限、状态、描述、索引等"],
          ["`NOTIFICATION-TYPE`", "SMIv2 通知（Trap / Inform）定义，注册 Trap OID 并列出 OBJECTS"],
          ["`TRAP-TYPE`", "SMIv1 Trap 定义，含 ENTERPRISE 与 TRAP-TYPE 编号"],
          ["`TEXTUAL-CONVENTION`", "定义可复用的类型别名（约束、显示格式、告警语义）"],
          ["`OBJECT-GROUP` / `NOTIFICATION-GROUP`", "一致性声明用的对象/通知分组"],
          ["`MODULE-COMPLIANCE` / `AGENT-CAPABILITIES`", "模块合规性与 Agent 能力声明"],
          ["`IMPORTS ... FROM ...`", "引入其他模块定义的类型与宏；缺少依赖时会出现未解析引用或警告"],
          ["`-- 注释`", "ASN.1 行注释，直到行尾结束"],
        ]),
        list(
          "**模块依赖**：MIB 中的 IMPORTS 常引用 SNMPv2-SMI、SNMPv2-TC、IF-MIB 等；加载时若缺少被导入模块，常见结果是部分节点无法解析或出现 warning。",
          "**一个文件一个模块**：文件名习惯与模块名一致（如 IF-MIB.mib），但解析以文件内 `DEFINITIONS ::= BEGIN` 的模块名为准。",
          "**重复定义冲突**：两个模块定义同一 OID 或重复加载不同版本时会出现冲突；只保留一个版本并清理旧模块。",
          "**MIB 只描述结构**：它不包含设备实际取值；要让 OID 可查询，设备上必须运行实现该 MIB 的 Agent。",
          "**本工具提示**：加载后在 Modules 面板查看模块与解析警告；解析失败的引用会出现在 Warnings 列表。也可以直接粘贴 ASN.1 文本验证语法。"
        ),
      ],
    },
    {
      id: "object-type",
      cat: "mib",
      title: "OBJECT-TYPE 字段速查",
      subtitle: "SYNTAX、MAX-ACCESS、STATUS、INDEX、AUGMENTS 等子句怎么读",
      tags: ["OBJECT-TYPE", "SYNTAX", "MAX-ACCESS", "ACCESS", "STATUS", "INDEX", "AUGMENTS", "DEFVAL", "UNITS", "DESCRIPTION", "REFERENCE", "DISPLAY-HINT"],
      sections: [
        p("阅读一个 MIB 节点详情，本质是阅读 OBJECT-TYPE 的各个子句。"),
        table(["子句", "含义", "常见取值 / 提示"], [
          ["`SYNTAX`", "数据类型与约束", "INTEGER、Integer32、Unsigned32、Gauge32、Counter32、Counter64、TimeTicks、OCTET STRING、OBJECT IDENTIFIER、IpAddress、BITS、文本约定或枚举"],
          ["`MAX-ACCESS`", "SMIv2 最大访问权限", "not-accessible、accessible-for-notify、read-only、read-write、read-create"],
          ["`ACCESS`", "SMIv1 访问权限（旧写法）", "read-only、read-write、write-only、not-accessible"],
          ["`STATUS`", "对象生命周期状态", "current（当前有效）、deprecated（已弃用仍可用）、obsolete（已废弃）"],
          ["`DESCRIPTION`", "语义说明", "对象含义、单位与注意事项；排障时优先阅读"],
          ["`INDEX`", "表的索引列", "按顺序列出索引对象；决定实例 OID 后缀的编码方式"],
          ["`AUGMENTS`", "扩展行", "`AUGMENTS { baseEntry }` 表示该行复用另一张表的索引"],
          ["`DEFVAL`", "默认值", "创建行或复位时的默认值"],
          ["`UNITS`", "单位", "如 milliseconds、seconds、bytes、packets"],
          ["`REFERENCE`", "参考规范", "指向 RFC、其他 MIB 对象或文档章节"],
          ["`OBJECTS`", "通知携带的对象", "NOTIFICATION-TYPE 中声明事件负载应包含哪些对象"],
          ["`DISPLAY-HINT`", "显示格式", "TEXTUAL-CONVENTION 中告诉工具如何格式化数值（日期、MAC 等）"],
          ["`LAST-UPDATED` / `REVISION`", "模块修订", "MODULE-IDENTITY 中记录最后更新时间与修订历史"],
        ]),
        p("**如何判断一个节点在 MIB 树中的角色**："),
        list(
          "**标量对象**：SYNTAX 是普通类型、无 INDEX，实例 OID 是 `<对象OID>.0`（如 `sysName.0`）。",
          "**表对象**：`SYNTAX SEQUENCE OF EntryType` 且 MAX-ACCESS 为 not-accessible，下面挂一个行（Entry）对象。",
          "**行对象**：SYNTAX 为 EntryType，含 INDEX 或 AUGMENTS，通常 not-accessible，作为列对象的父节点。",
          "**列对象**：行的子节点，有实际 SYNTAX，通常可读写；实例 OID = `列OID.索引`。",
          "**索引对象**：在 INDEX 中引用，通常 not-accessible；其值出现在其他列实例的 OID 后缀中。"
        ),
        note("info", "解读顺序建议", "先看 MAX-ACCESS 判断能否写，再看 SYNTAX 判断值类型与范围，再看 STATUS 判断是否弃用，然后用 INDEX/AUGMENTS 确定实例 OID，最后结合 DESCRIPTION 理解业务语义。"),
      ],
    },
    {
      id: "tables",
      cat: "mib",
      title: "表格、索引与实例 OID",
      subtitle: "Table / Entry / Column、INDEX 编码、AUGMENTS 与多索引",
      tags: ["Table", "Entry", "Column", "INDEX", "AUGMENTS", "IMPLIED", "ifIndex", "ifTable", "tcpConnState", "索引编码"],
      sections: [
        p("SNMP 表是逻辑二维结构：表对象 → 行（Entry）→ 列（Column）。设备不在表里额外存「行号」，而是把索引值编码进每个列实例的 OID 中。"),
        code("实例 OID = 表 / 行 / 列 OID + 索引编码", `ifTable        1.3.6.1.2.1.2.2
ifEntry        1.3.6.1.2.1.2.2.1
ifDescr        1.3.6.1.2.1.2.2.1.2          # 列对象 OID
ifDescr.3      1.3.6.1.2.1.2.2.1.2.3        # 第 3 行的 ifDescr（索引 ifIndex = 3）
ifInOctets.3   1.3.6.1.2.1.2.2.1.10.3`),
        p("**索引值如何编码进 OID**（INDEX 中多个索引按声明顺序依次拼接）："),
        table(["索引类型", "OID 中的编码方式", "示例"], [
          ["整数（INTEGER / Integer32 / Unsigned32 / Gauge32）", "直接占 1 个子标识", "索引 `3` → `.3`"],
          ["IpAddress", "固定占 4 个子标识（4 个字节）", "`192.0.2.1` → `.192.0.2.1`"],
          ["OCTET STRING（可变长度）", "先放长度子标识，再逐字节放八位组", "\`ab\` → `.2.97.98`；末尾索引可用 IMPLIED 省略长度"],
          ["OBJECT IDENTIFIER", "先是子标识个数，再逐个放子标识", "`1.3.6.1` → `.4.1.3.6.1`（末尾 IMPLIED 可省略个数）"],
          ["固定长度字符串 / BITS", "按 MIB 定义逐字节编码（依规范可能无长度前缀）", "结合 TEXTUAL-CONVENTION / DISPLAY-HINT 解读"],
        ]),
        list(
          "**IMPLIED 只能用于最后一个索引**：使用 IMPLIED 时该索引省略长度子标识，其余索引仍按规则编码。",
          "**AUGMENTS 扩展表**：扩展行通过 `AUGMENTS { baseEntry }` 复用被扩展表的索引，不再定义 INDEX；实例后缀与原表一致。",
          "**多索引示例**：`tcpConnState`（`1.3.6.1.2.1.6.13.1.1`）的索引依次为 tcpConnLocalAddress、tcpConnLocalPort、tcpConnRemAddress、tcpConnRemPort，所以 OID 后缀是「4 字节本地 IP + 本地端口 + 4 字节远端 IP + 远端端口」。",
          "**整表读取**：WALK / GETBULK `ifEntry`（`1.3.6.1.2.1.2.2.1`）会按列主序返回所有行；判断某 OID 是否属于该表只需检查其 OID 前缀（按子标识）。",
          "**行不存在**：查询某个索引列实例返回 noSuchInstance，说明该索引对应的行当前不存在（例如接口已移除）。"
        ),
      ],
    },
    {
      id: "datatypes",
      cat: "mib",
      title: "数据类型、文本约定与语义",
      subtitle: "Counter32 / Gauge32 / TimeTicks / Counter64 与常见 TC",
      tags: ["INTEGER", "OCTET STRING", "OBJECT IDENTIFIER", "NULL", "IpAddress", "Counter32", "Gauge32", "Unsigned32", "TimeTicks", "Opaque", "Counter64", "BITS", "DisplayString", "MacAddress", "RowStatus", "StorageType"],
      sections: [
        table(["类型", "BER 标签", "语义与注意点"], [
          ["`INTEGER` / `Integer32`", "`0x02`", "32 位有符号整数（-2^31..2^31-1）；枚举也是 INTEGER，只是值有命名"],
          ["`OCTET STRING`", "`0x04`", "任意字节串；文本通常为 ASCII/UTF-8，MAC 地址为 6 字节二进制"],
          ["`OBJECT IDENTIFIER`", "`0x06`", "OID 值，可出现在 VarBind 值中（如 sysObjectID）"],
          ["`NULL`", "`0x05`", "空值；GET 请求中作为 value 占位，无内容"],
          ["`IpAddress`", "`0x40`", "4 字节 IPv4 地址（应用类型 0）"],
          ["`Counter32`", "`0x41`", "32 位无符号计数器，单调递增，到 2^32-1 后回绕到 0；只读，不可 Set"],
          ["`Gauge32` / `Unsigned32`", "`0x42`", "32 位无符号数；Gauge 可增可减，达到最大值后饱和；Unsigned32 语义上是普通无符号整数，共用标签"],
          ["`TimeTicks`", "`0x43`", "以 1/100 秒为单位的计时值；sysUpTime=100 表示 1 秒，约 497 天回绕"],
          ["`Opaque`", "`0x44`", "包装任意 ASN.1 编码的字节串（浮点、自定义结构等），标准 MIB 中较少用"],
          ["`Counter64`", "`0x46`", "64 位无符号计数器；仅 v2c/v3 可用，v1 报文无法表达"],
          ["`BITS`", "`0x04`", "命名位集合，编码仍是 OCTET STRING，每个 bit 对应一个命名标志"],
        ]),
        p("**常用 TEXTUAL-CONVENTION（文本约定）**："),
        table(["约定名", "基础类型", "说明"], [
          ["`DisplayString`", "OCTET STRING", "0..255 个可显示字符（NVT ASCII 风格），用于名称、描述、位置"],
          ["`PhysAddress` / `MacAddress`", "OCTET STRING", "物理地址；MacAddress 固定 6 字节，常以十六进制显示"],
          ["`TruthValue`", "INTEGER", "`true(1)` / `false(2)`"],
          ["`RowStatus`", "INTEGER", "表项创建/删除控制：active(1)、notInService(2)、notReady(3)、createAndGo(4)、createAndWait(5)、destroy(6)"],
          ["`StorageType`", "INTEGER", "存储策略：other(1)、volatile(2)、nonVolatile(3)、permanent(4)、readOnly(5)"],
          ["`TestAndIncr` / `AutonomousType`", "INTEGER / OID", "用于并发控制或自动类型标识"],
          ["`DateAndTime`", "OCTET STRING", "8 或 11 字节日期时间：年月日时分秒十分之一秒 + 时区/夏令时信息"],
          ["`TimeStamp` / `TimeInterval`", "TimeTicks", "时间点 / 时间间隔（百分之一秒）"],
          ["`SnmpAdminString`", "OCTET STRING", "0..255 字节 UTF-8 字符串（SNMPv3 管理文本）"],
        ]),
        list(
          "**Counter 回绕**：32 位计数器约 497 天回绕一次，高速端口可能几分钟就绕一圈；计算速率要用 64 位计数器（如 ifHCInOctets）或结合 `ifCounterDiscontinuityTime`。",
          "**Gauge vs Counter**：Counter 只增不减；Gauge 表示瞬时量（温度、队列长度、速率），可能上下变化并饱和。",
          "**TimeTicks 单位是 1/100 秒**：`sysUpTime` = 100 表示 1 秒；`1.3.6.1.2.1.1.3.0` 是排查重启与事件排序的基准。",
          "**v1 兼容性**：v1 报文没有 Counter64 标签，v1 Agent 也不提供 Counter64；访问 v1 设备时速率统计需另选方案。",
          "**STRING 长度约束**：MIB 中的 `SIZE (0..255)` 等范围是约束；越界值会被 Agent 拒绝（wrongLength / wrongValue）或截断。"
        ),
      ],
    },
    {
      id: "ber",
      cat: "mib",
      title: "BER / TLV 编码速查",
      subtitle: "标签、长度、整数/OID 编码规则与完整 GET 报文示例",
      tags: ["BER", "TLV", "Tag", "Length", "INTEGER", "OCTET STRING", "OID 编码", "0x2B", "0x30", "0xA0", "十六进制", "报文示例"],
      sections: [
        p("SNMP 只使用 BER 的确定长度编码（definite length）。每个字段都是 TLV：Tag（类型）+ Length（长度）+ Value（内容）。"),
        table(["部分", "规则"], [
          ["Tag", "1 字节（SNMP 足够）：高 2 位类别（00 universal、01 application、10 context-specific、11 private），第 3 位 P/C（构造类型为 1），低 5 位标签号"],
          ["Length", "短形式 0x00–0x7F 直接表示长度；长形式首字节 0x80+n 表示后跟 n 字节长度（如 `0x81 0x80` 表示长度 128）"],
          ["Value", "基本类型为定长/变长内容；构造类型（SEQUENCE、PDU）内部继续嵌套 TLV"],
        ]),
        table(["类型", "标签字节", "示例"], [
          ["`INTEGER`", "`0x02`", "`21` → `02 01 15`；`-1` → `02 01 FF`；`128` → `02 02 00 80`"],
          ["`OCTET STRING`", "`0x04`", "`public` → `04 06 70 75 62 6C 69 63`"],
          ["`NULL`", "`0x05`", "`05 00`"],
          ["`OBJECT IDENTIFIER`", "`0x06`", "`1.3.6.1.2.1.1.1.0` → `06 08 2B 06 01 02 01 01 01 00`"],
          ["`SEQUENCE`", "`0x30`", "报文、PDU、VarBind、VarBindList 的外层"],
          ["`IpAddress`", "`0x40`", "`192.168.1.1` → `40 04 C0 A8 01 01`"],
          ["`Counter32`", "`0x41`", "应用类型 1"],
          ["`Gauge32` / `Unsigned32`", "`0x42`", "应用类型 2"],
          ["`TimeTicks`", "`0x43`", "应用类型 3"],
          ["`Opaque`", "`0x44`", "应用类型 4"],
          ["`Counter64`", "`0x46`", "应用类型 6"],
          ["异常值", "`0x80` / `0x81` / `0x82`", "noSuchObject / noSuchInstance / endOfMibView（上下文标签 0..2）"],
          ["PDU", "`0xA0`–`0xA8`", "上下文标签 [0]..[8]，见 PDU 类型"],
        ]),
        p("**OID 编码规则**：首个子标识用 `40 × 第一段 + 第二段` 合成；后续每段用 7 位一组、从高位到低位、最高位作续接标志（base-128 大端）。"),
        code("OID 编码示例", `1.3.6.1.2.1.1.1.0
  1.3      -> 40*1 + 3 = 43 = 0x2B
  6 1 2 1 1 1 0 -> 06 01 02 01 01 01 00
  编码: 06 08 2B 06 01 02 01 01 01 00

1.3.6.1.4.1.2021   (2021 = 15*128 + 101 -> 0x8F 0x65)
  编码: 2B 06 01 04 01 8F 65`),
        p("**一个完整的 GET 报文**（v2c，community=public，GET `sysDescr.0`，request-id=1）："),
        code("十六进制字节流", `30 26                                  # 整个 Message，内容长度 38
   02 01 01                             # version = 1 (v2c)
   04 06 70 75 62 6C 69 63              # community = "public"
   A0 19                                # GetRequest PDU，内容长度 25
      02 01 01                          # request-id = 1
      02 01 00                          # error-status = 0
      02 01 00                          # error-index = 0
      30 0E                             # variable-bindings，内容长度 14
         30 0C                          # VarBind，内容长度 12
            06 08 2B 06 01 02 01 01 01 00   # OID = 1.3.6.1.2.1.1.1.0
            05 00                           # value = NULL`),
        list(
          "**INTEGER 是补码最短编码**：正数最高位为 1 时需补一个 0x00 字节（如 128 → 00 80），负数确保符号位正确（如 -1 → FF，-128 → 80）。",
          "**长长度示例**：128 字节 OCTET STRING 写成 `04 81 80 <128 字节>`，而不是 `04 80`。",
          "**构造位 P/C**：SEQUENCE 标签 `0x30` = universal(00) + constructed(1) + 16；上下文 PDU 标签 `0xA0` = context(10) + constructed(1) + 0。",
          "**SNMP 不接受不定长编码**：长度字节不能是 0x80（indefinite length）；解析失败时先确认对方发送的是合法 BER 定长编码。",
          "**抓包对照**：Wireshark 会把上述字节逐层展开为 Message → PDU → VarBind；可用来核对自研编码器或设备异常报文。"
        ),
      ],
    },

    // ---------------------------------------------------------------------- v3
    {
      id: "v3-architecture",
      cat: "v3",
      title: "SNMPv3 架构：USM / VACM / ScopedPDU",
      subtitle: "引擎、权威引擎、安全级别与 Context 的作用域",
      tags: ["SNMPv3", "USM", "VACM", "ScopedPDU", "MPD", "engineID", "engineBoots", "engineTime", "Context", "安全级别", "noAuthNoPriv", "authNoPriv", "authPriv"],
      sections: [
        p("SNMPv3 在原有 PDU 外包了一层安全框架，可以理解为三块：**USM**（认证与加密）、**VACM**（访问控制）、**ScopedPDU**（上下文作用域）。"),
        table(["组件", "作用"], [
          ["SNMP Engine", "每个 SNMP 实体一个引擎，由 snmpEngineID 唯一标识；维护 engineBoots / engineTime 与统计信息"],
          ["USM（User-based Security Model）", "按用户管理认证与加密：HMAC 完整性校验、DES/AES 机密性、时间窗防重放"],
          ["VACM（View-based Access Control Model）", "按组、安全级别、上下文与 MIB 视图决定能否读 / 写 / 通知"],
          ["MPD（Message Processing & Dispatch）", "组装/解析 v3 消息，区分 scopedPDU 与加密数据并分发到应用"],
          ["ScopedPDU", "contextEngineID + contextName + PDU；把请求限定到某个引擎与上下文（默认空上下文）"],
          ["TSM（可选）", "基于传输层的安全模型（如 SSH/TLS）；标准 SNMPv3 通常使用 USM"],
        ]),
        p("**权威引擎（Authoritative Engine）**：v3 的 engineID 与时间基准由权威引擎决定。"),
        list(
          "**Get / GetNext / GetBulk / Set**：被请求的 Agent 是权威引擎，Manager 使用它的 engineID 与时间窗。",
          "**Trap / Inform**：发送通知的一方（通常是 Agent）是权威引擎，接收方使用发送方 engineID 校验与解密。",
          "**engineBoots / engineTime**：engineBoots 每次引擎重启递增，engineTime 是启动后的秒数；两者共同构成时间基准，用于判断报文是否在 150 秒时间窗内。",
          "**Context**：contextName 通常为空（默认上下文）；多实例/虚拟路由设备用 contextName 区分逻辑设备。contextEngineID 默认为权威引擎 ID，在本工具中可留空自动发现，或手动填十六进制。"
        ),
        p("**安全级别（Security Level）**："),
        table(["级别", "认证", "加密", "使用场景"], [
          ["`noAuthNoPriv`", "无", "无", "仅用户名；安全性等同 v2c，一般只用于发现或兼容"],
          ["`authNoPriv`", "HMAC 认证，保证完整性与来源", "无（内容仍明文可见）", "需要防篡改但无法加密的场景"],
          ["`authPriv`", "HMAC 认证", "DES / AES 加密 ScopedPDU", "生产推荐；用户名与认证/加密参数须与设备 usmUser 配置一致"],
        ]),
        note("warn", "本工具的 v3 设置", "SNMP Query 选择 v3 后需填写 Username、Security level、Auth protocol/password；authPriv 时再填 Priv protocol/password。Context name 默认空，Context engine ID 留空表示使用发现到的权威 engineID。Trap Receiver 的 v3 凭据用于校验/解密收到的 v3 Trap。"),
      ],
    },
    {
      id: "v3-usm-crypto",
      cat: "v3",
      title: "USM 密钥本地化、认证与加密",
      subtitle: "Ku → Kul、HMAC 截断长度、DES/AES 的密钥与 IV 构造",
      tags: ["USM", "Ku", "Kul", "localized key", "HMAC", "MD5", "SHA-1", "SHA-256", "SHA-512", "DES", "AES-128", "AES-256", "CFB", "salt", "IV", "密钥本地化"],
      sections: [
        p("USM 不直接用口令当密钥，而是经过「口令展开 → 按 engineID 本地化」两步。认证覆盖整条消息，加密只覆盖 ScopedPDU。"),
        steps(
          "**口令扩展**：把口令循环拼接成 1,048,576 字节（1 MB），用所选认证哈希 H 计算摘要得到 Ku。",
          "**密钥本地化**：`Kul = H(Ku || engineID || Ku)`，得到与引擎绑定的本地化密钥；同一口令在不同 engineID 的设备上密钥不同。",
          "**认证摘要**：把整条消息中 msgAuthenticationParameters 字段置零，计算 HMAC(Kul, 整条消息)，截断到指定长度后填入；接收方按同样方式重算并比对。",
          "**加密**：用本地化密钥的前若干字节加密 ScopedPDU；外层 v3 头、msgID、用户名和安全参数保持可见，供接收方定位密钥与校验。"
        ),
        p("**本工具支持的认证算法与摘要长度**（摘要用于认证字段，其截断长度与本地化密钥长度不同）："),
        table(["认证协议", "HMAC 算法", "认证摘要长度", "本地化密钥长度", "备注"], [
          ["`MD5`", "HMAC-MD5-96", "12 字节", "16 字节", "旧设备兼容；不再推荐"],
          ["`SHA-1`", "HMAC-SHA-96", "12 字节", "20 字节", "兼容用途；逐步淘汰"],
          ["`SHA-256`", "HMAC-SHA-256 截断", "24 字节", "32 字节", "现代推荐；可为 AES-256 提供足够密钥"],
          ["`SHA-512`", "HMAC-SHA-512 截断", "48 字节", "64 字节", "强度最高；可为 AES-256 提供足够密钥"],
          ["（其余标准算法）SHA-224 / SHA-384", "RFC 7860 对应截断", "16 / 32 字节", "28 / 48 字节", "本工具界面未提供，用于理解设备配置"],
        ]),
        p("**隐私（加密）算法**："),
        table(["加密协议", "模式", "密钥与 IV", "说明"], [
          ["`DES`", "DES-CBC", "本地化密钥前 8 字节为 DES key，后 8 字节为 pre-IV；IV = pre-IV XOR privParameters(8 字节 salt)；载荷按 8 字节零填充", "RFC 3414 基线；已过时，仅兼容旧设备"],
          ["`AES-128`", "AES-128-CFB", "取本地化密钥前 16 字节；IV = engineBoots(4) || engineTime(4) || salt(8)，salt 放在 msgPrivacyParameters", "RFC 3826；推荐默认加密"],
          ["`AES-256`", "AES-256-CFB", "取本地化密钥前 32 字节；IV 构造同 AES-128", "需要本地化密钥至少 32 字节，因此认证必须选 SHA-256 或 SHA-512；本工具会校验"],
        ]),
        code("密钥本地化伪代码（RFC 3414 / RFC 7860）", `H = 所选认证哈希 (MD5 / SHA1 / SHA256 / SHA512)

Ku  = H( 口令重复拼接，取前 1,048,576 字节 )
Kul = H( Ku || engineID || Ku )

auth = truncate( HMAC(Kul, 整条消息且认证字段置零), auth_len )

# DES:     key = Kul[0..8],  pre_iv = Kul[8..16]
# AES-128: key = Kul[0..16]
# AES-256: key = Kul[0..32]`),
        list(
          "**口令长度**：RFC 3414 要求至少 8 个八位组；认证与加密口令建议更长、彼此不同并定期轮换。",
          "**空认证字段长度为 0**：noAuthNoPriv 时 msgAuthenticationParameters / msgPrivacyParameters 是空串，不是全零填充。",
          "**认证与加密密钥相互独立**：两者分别用各自口令做本地化；认证协议同时决定本地化密钥长度。",
          "**AES-256 限制原因**：MD5 / SHA-1 的本地化密钥只有 16 / 20 字节，不足以提供 32 字节密钥；因此本工具提示 AES-256 需搭配 SHA-256 或 SHA-512。",
          "**算法不会自动协商**：v3 用户配置在 Agent 侧（认证协议、加密协议与口令）；客户端选错协议或口令会得到认证失败/解密错误 Report 或超时。",
          "**加密范围**：authPriv 只加密 ScopedPDU，不加密 msgGlobalData / msgSecurityParameters；因此抓包仍能看到 msgID、用户名和 engineID。"
        ),
      ],
    },
    {
      id: "v3-flow",
      cat: "v3",
      title: "SNMPv3 交互流程与故障定位",
      subtitle: "引擎发现、Report、150 秒时间窗与 usmStats 计数器",
      tags: ["SNMPv3", "发现", "Discovery", "Report", "usmStats", "UnknownEngineIDs", "WrongDigests", "DecryptionErrors", "NotInTimeWindows", "150", "engineBoots", "时间窗", "排障"],
      sections: [
        p("SNMPv3 第一次请求前需要发现权威引擎的 engineID 并同步 engineBoots / engineTime；调试时可按下面的流程判断问题卡在哪一步。"),
        steps(
          "**发现（Discovery）**：Manager 发送 engineID 为空、带 reportable 标志的探测请求；Agent 返回 Report PDU，携带权威 engineID、engineBoots、engineTime，以及 usmStatsUnknownEngineIDs 计数。",
          "**密钥准备**：Manager 用收到的 engineID 对口令做本地化（Ku → Kul），并记录时间基准。",
          "**正式请求**：按配置的安全级别计算认证摘要和/或加密 ScopedPDU；把 msgID、request-id、engineBoots/engineTime 写入报文后发送。",
          "**Agent 校验**：依次检查版本与安全模型、engineID 是否本机、用户名是否存在、安全级别是否满足、时间窗（默认 ±150 秒）、认证摘要、解密，最后做 VACM 授权并返回 Response。",
          "**后续维护**：Manager 缓存 engineID 与 engineTime；设备重启（engineBoots 增大）或超出时间窗时需重新同步，按 Report 中的新时间更新。"
        ),
        p("**USM 统计计数器 OID**（`1.3.6.1.6.3.15.1.1.x.0`）常用于判断 v3 失败原因："),
        table(["OID", "计数器", "含义 / 常见原因"], [
          ["`1.3.6.1.6.3.15.1.1.1.0`", "`usmStatsUnsupportedSecLevels`", "安全级别不支持：请求 authPriv 但用户没有配置认证/加密，或设备不允许该级别"],
          ["`1.3.6.1.6.3.15.1.1.2.0`", "`usmStatsNotInTimeWindows`", "时间窗失败（±150 秒）：engineBoots/engineTime 不一致、设备刚重启或时钟跳变"],
          ["`1.3.6.1.6.3.15.1.1.3.0`", "`usmStatsUnknownUserNames`", "用户名在 Agent 上不存在（注意大小写；用户还需映射到 VACM 组）"],
          ["`1.3.6.1.6.3.15.1.1.4.0`", "`usmStatsUnknownEngineIDs`", "engineID 未知或为空（发现阶段常见；也可能是客户端缓存了旧 engineID）"],
          ["`1.3.6.1.6.3.15.1.1.5.0`", "`usmStatsWrongDigests`", "认证摘要错误：认证协议或口令不一致、报文被改写"],
          ["`1.3.6.1.6.3.15.1.1.6.0`", "`usmStatsDecryptionErrors`", "解密失败：加密协议或加密口令不一致，或密文损坏"],
        ]),
        p("**引擎与时间诊断 OID**（SNMP-FRAMEWORK-MIB）："),
        table(["OID", "对象", "用途"], [
          ["`1.3.6.1.6.3.10.2.1.1.0`", "`snmpEngineID`", "查看权威引擎 ID"],
          ["`1.3.6.1.6.3.10.2.1.2.0`", "`snmpEngineBoots`", "引擎启动次数（重启递增）"],
          ["`1.3.6.1.6.3.10.2.1.3.0`", "`snmpEngineTime`", "引擎运行秒数"],
          ["`1.3.6.1.6.3.10.2.1.4.0`", "`snmpEngineMaxMessageSize`", "引擎支持的最大消息长度"],
        ]),
        list(
          "**超时（无任何响应）**：先检查 UDP 161 是否可达、防火墙/ACL、端口和版本选择；v3 用户不存在或时间窗失败时，有的设备直接丢弃而不回 Report。",
          "**收到 Report**：说明 Agent 可达且能解析 v3 报文；重点核对 username、security level、认证/加密协议与口令、时间同步和 contextName。",
          "**设备刚重启后立刻失败**：重试一次让客户端按 Report 更新 engineBoots/engineTime；同时确认客户端没有硬编码旧的 engineID。",
          "**认证成功但返回 noSuchObject**：不是 v3 加密问题，而是 VACM 视图或上下文不包含该 OID。",
          "**抓包能看到的明文**：authNoPriv 下 PDU 明文可见（只有认证）；authPriv 下 ScopedPDU 密文；最外层 v3 头始终可见。"
        ),
      ],
    },
    {
      id: "v3-vacm",
      cat: "v3",
      title: "VACM 访问控制模型",
      subtitle: "组映射、访问条目、视图子树与典型拒绝原因",
      tags: ["VACM", "securityToGroup", "vacmAccessTable", "vacmViewTreeFamily", "视图", "授权", "authorizationError", "noAccess", "notWritable", "context"],
      sections: [
        p("USM 解决「你是谁、报文是否被改」，VACM 解决「你能访问哪些 MIB 对象、能否读写」。即使认证通过，VACM 也决定最终可见的 OID 视图。"),
        p("**VACM 的核心表（概念模型）**："),
        steps(
          "**securityToGroupTable**：把 securityName（v1/v2c 中由 community 映射，v3 中是 userName）映射到 groupName。",
          "**vacmAccessTable**：按 (groupName, contextName/contextPrefix, securityModel, securityLevel) 查到一条访问条目，指定 readView、writeView、notifyView 三个视图名。",
          "**vacmViewTreeFamilyTable**：视图由若干子树条目组成，每条包含子树 OID、掩码（mask）和类型（included / excluded），决定 OID 是否在视图内。",
          "**判定**：按操作类型（读 / 写 / 通知）检查对应视图；读取被拒的对象通常表现为不可见（noSuchObject），写入被拒则返回 noAccess / notWritable / authorizationError 等错误。"
        ),
        table(["现象", "优先检查"], [
          ["能认证但读不到某些 OID（noSuchObject）", "VACM readView 是否包含该子树；是否被更具体的 excluded 条目屏蔽；contextName 是否正确"],
          ["GET 正常但 SET 返回 notWritable / noAccess / authorizationError", "对象 MAX-ACCESS 是否为 read-write / read-create；writeView 是否包含该子树；安全级别是否足够"],
          ["整个请求无响应或直接错误", "securityToGroup 是否映射了该用户/团体；vacmAccessTable 是否有匹配 securityModel（v3 为 usm）和 securityLevel 的条目"],
          ["Trap/Inform 被过滤或拒收", "notifyView 及 Trap 目标配置；v3 Trap 还取决于发送方 engineID 与用户凭据"],
          ["换了 context 就不通", "contextName 拼写、设备是否实现该 context、contextEngineID 是否需要指定"],
        ]),
        list(
          "**v1/v2c 也受 VACM 约束**：community 并不绕过授权，只是把安全名设为 community 字符串再映射到组与视图（具体映射依赖实现与 SNMP-COMMUNITY-MIB）。",
          "**最小权限**：监控账号只给只读视图；写操作单独账号并限制可写子树；避免默认 public/private 拥有大范围读写权限。",
          "**排障顺序**：先确认 USM 认证/解密成功（能收到 Response），再看 context，再看 VACM 视图；不要把 noSuchObject 都当成对象不存在。",
          "**与 MIB 文件无关**：VACM 是 Agent 侧配置；加载 MIB 只是让客户端知道对象名称与结构，不改变设备授权。"
        ),
      ],
    },

    // --------------------------------------------------------------------- ops
    {
      id: "traps",
      cat: "ops",
      title: "Trap 与 Inform：机制与区别",
      subtitle: "UDP 162、确认机制、标准 VarBind 约定与接收注意事项",
      tags: ["Trap", "Inform", "InformRequest", "162", "SNMPv2-Trap", "confirmed", "unconfirmed", "事件", "告警", "重试"],
      sections: [
        p("Trap 和 Inform 都是设备主动上报事件，目标端口默认 UDP 162。区别在于是否需要接收方确认，以及可用的 SNMP 版本。"),
        table(["对比项", "Trap", "InformRequest"], [
          ["可靠性", "不可靠：UDP 单发，无确认，丢了就丢了", "可靠：接收方必须回 Response，发送方可超时重试"],
          ["PDU 类型", "v1：Trap-PDU (`0xA4`)；v2c/v3：SNMPv2-Trap (`0xA7`)", "InformRequest (`0xA6`)；仅 v2c/v3，v1 无"],
          ["确认报文", "无", "接收方回 GetResponse (`0xA2`)，request-id 与 Inform 相同"],
          ["典型发送方", "Agent 或代理设备", "Agent / 通知发起者发送需要确认的关键事件"],
          ["对接收方要求", "只需监听 162 端口", "除监听外还需能发送 UDP 响应，并正确解析请求来源"],
          ["适用场景", "高频、可容忍少量丢失的状态/告警", "重要安全事件、需可靠留痕的告警"],
        ]),
        p("**v2c / v3 通知的标准 VarBind 约定**（v1 Trap 转换后也采用这种结构）："),
        code("SNMPv2-Trap / InformRequest 的 VarBind 顺序", `#1  sysUpTime.0     1.3.6.1.2.1.1.3.0        发送方运行时间 (TimeTicks)
#2  snmpTrapOID.0   1.3.6.1.6.3.1.1.4.1.0    通知类型 OID（coldStart / linkDown / 厂商自定义）
#3+ 事件负载         例如 ifIndex.1 等         由 NOTIFICATION-TYPE 的 OBJECTS 定义`),
        list(
          "**识别事件看 snmpTrapOID.0**：v2c/v3 不再有 generic-trap 字段，事件类型由第二个 VarBind 的值决定。",
          "**Inform 的确认细节**：Response 回显原 request-id 与 VarBind；发送方收到后停止重试。若接收端只监听不回复，发送方会持续重试，看起来像重复 Trap。",
          "**v3 Trap 的权威引擎是发送方**：报文中 msgAuthoritativeEngineID/Boots/Time 由发送设备生成，接收端需用发送方 engineID 本地化用户密钥来校验/解密。",
          "**Trap 风暴**：设备重启、链路抖动可能产生大量 Trap；应限速、聚合、去重，不要用 Trap 做高频计数。",
          "**监听 162 端口**：Linux/macOS 绑定低端口通常需要 root 或 CAP_NET_BIND_SERVICE；Windows 上可能被防火墙或 SNMP Trap 服务占用。",
          "**本工具定位**：Trap Receiver 用于接收与查看 Trap/Inform 内容，不做 Inform 应答；关键通知的可靠确认应由正式 NMS 负责。"
        ),
      ],
    },
    {
      id: "v1-trap",
      cat: "ops",
      title: "SNMPv1 Trap 报文结构",
      subtitle: "enterprise、agent-addr、generic-trap 0–6、specific-trap 与转换规则",
      tags: ["SNMPv1", "Trap", "enterprise", "agent-addr", "generic-trap", "specific-trap", "coldStart", "warmStart", "linkDown", "linkUp", "authenticationFailure", "egpNeighborLoss", "enterpriseSpecific"],
      sections: [
        p("SNMPv1 Trap-PDU 的结构与普通请求/响应完全不同：它没有 request-id / error-status / error-index，而是用固定字段描述事件来源与分类。"),
        table(["字段", "类型", "含义"], [
          ["`enterprise`", "OBJECT IDENTIFIER", "发送设备的厂商企业 OID（通常与 sysObjectID 所属企业子树对应）"],
          ["`agent-addr`", "IpAddress", "发送 Trap 的 Agent 地址（早期多宿主/代理场景使用）"],
          ["`generic-trap`", "INTEGER", "标准事件类型 0–6（见下表）"],
          ["`specific-trap`", "INTEGER", "厂商自定义事件号；generic-trap = enterpriseSpecific(6) 时有意义"],
          ["`time-stamp`", "TimeTicks", "从上次启动/初始化到事件发生的时间（百分之一秒）"],
          ["`variable-bindings`", "SEQUENCE OF VarBind", "事件附加数据（如接口索引、状态等）"],
        ]),
        table(["generic-trap", "名称", "触发场景"], [
          ["0", "`coldStart`", "Agent 冷启动，配置或实现可能已改变"],
          ["1", "`warmStart`", "Agent 重新初始化，但配置和实现未改变"],
          ["2", "`linkDown`", "某条通信链路断开（varbind 通常带 ifIndex）"],
          ["3", "`linkUp`", "某条通信链路恢复"],
          ["4", "`authenticationFailure`", "收到认证失败的报文（如 community 错误）"],
          ["5", "`egpNeighborLoss`", "EGP 邻居失效（历史遗留）"],
          ["6", "`enterpriseSpecific`", "厂商自定义事件，具体编号在 specific-trap 中"],
        ]),
        list(
          "**v1 → v2 转换**：接收端或代理通常把 v1 Trap 转为 v2 通知：`sysUpTime.0` = time-stamp，`snmpTrapOID.0` = 对应标准/企业通知 OID，原 varbinds 追加在后。",
          "**generic 0–5 的映射**：标准 Trap 映射到 snmpTraps 子树 `1.3.6.1.6.3.1.1.5.1`–`.6`（coldStart、warmStart、linkDown、linkUp、authenticationFailure、egpNeighborLoss）。",
          "**enterpriseSpecific 的映射**：传统约定使用 `enterprise.0.specific-trap` 作为通知 OID；不同实现可能不同，以实际设备 MIB/文档为准。",
          "**v1 Trap 无消息级认证**：除 community 外无保护，容易被伪造；生产环境建议发送 v3 Trap/Inform 或使用受控管理网络。",
          "**告警解析**：先看 generic-trap；若为 6，再看 enterprise + specific-trap 定位厂商事件；varbind 提供辅助上下文。"
        ),
      ],
    },
    {
      id: "v2-trap",
      cat: "ops",
      title: "SNMPv2c / v3 Trap 与 Inform 结构",
      subtitle: "统一 PDU 格式、snmpTrapOID、标准 Trap OID 表",
      tags: ["SNMPv2-Trap", "InformRequest", "snmpTrapOID", "sysUpTime", "coldStart", "linkDown", "linkUp", "authenticationFailure", "NOTIFICATION-TYPE", "v3 Trap"],
      sections: [
        p("SNMPv2c 与 SNMPv3 的 Trap/Inform 复用同一套 PDU 结构（request-id + error-status=0 + error-index=0 + varbinds），事件类型放在 VarBind 中而不是 PDU 固定字段里。"),
        code("示例：linkDown 的 SNMPv2-Trap 内容", `PDU: SNMPv2-Trap (0xA7)
  request-id    = 12345
  error-status  = 0
  error-index   = 0
  varbinds:
    sysUpTime.0     = TimeTicks 987654        # 1.3.6.1.2.1.1.3.0
    snmpTrapOID.0   = 1.3.6.1.6.3.1.1.5.3     # linkDown
    ifIndex.1       = 1                       # 1.3.6.1.2.1.2.2.1.1.1`),
        p("**标准通知 OID（SNMPv2-MIB snmpTraps）**："),
        table(["事件", "snmpTrapOID.0 值", "说明"], [
          ["coldStart", "`1.3.6.1.6.3.1.1.5.1`", "冷启动"],
          ["warmStart", "`1.3.6.1.6.3.1.1.5.2`", "热启动"],
          ["linkDown", "`1.3.6.1.6.3.1.1.5.3`", "链路断开，通常携带 ifIndex"],
          ["linkUp", "`1.3.6.1.6.3.1.1.5.4`", "链路恢复，通常携带 ifIndex"],
          ["authenticationFailure", "`1.3.6.1.6.3.1.1.5.5`", "认证失败"],
          ["egpNeighborLoss", "`1.3.6.1.6.3.1.1.5.6`", "EGP 邻居丢失（历史）"],
        ]),
        list(
          "**厂商事件 OID**：来自 MIB 中 `NOTIFICATION-TYPE` 的 `::= { parent n }` 定义，常见形式如 `1.3.6.1.4.1.<enterprise>.<subtree>.<n>`；由 v1 转换来的 enterpriseSpecific 常用 `enterprise.0.<specific>` 约定。",
          "**SNMPv2-Trap 的 request-id**：不要求与既有请求关联，很多实现填 0 或自增值；Inform 的 request-id 必须能匹配收到的 Response。",
          "**Inform 与 Trap 的 VarBind 相同**：区别在 PDU 类型（`0xA6` vs `0xA7`）与是否需要 Response；接收端可按同一方式解析事件。",
          "**v3 外层**：v3 Trap 使用 SNMPv2-Trap PDU，但消息头带 USM 安全参数；authPriv 时只有 ScopedPDU（含 VarBind）被加密，接收端需按发送方 engineID 本地化密钥。",
          "**Inform 的接收端会看到请求-source**：由于需要回 Response，接收端发送响应的源地址应使用收到请求的接口地址与端口，注意多网卡/NAT 场景。"
        ),
      ],
    },
    {
      id: "common-oids",
      cat: "ops",
      title: "常用 OID 速查",
      subtitle: "system、interfaces、IP/ARP、TCP/UDP、SNMP 统计、Host Resources 与 v3 引擎",
      tags: ["sysDescr", "sysUpTime", "sysName", "ifTable", "ifXTable", "ifInOctets", "ifOperStatus", "ifHCInOctets", "ipAdEntAddr", "ipNetToMediaTable", "tcpCurrEstab", "udpInDatagrams", "snmpInPkts", "hrSystemUptime", "snmpEngineID", "常用 OID"],
      sections: [
        p("以下 OID 可直接复制到 SNMP Query 查询（点击代码即可复制）。标量已带 `.0`；表列需要追加索引，如 `ifDescr.3`。未加载 MIB 时也能用数字 OID 访问。"),
        p("**system 组（MIB-2 1.3.6.1.2.1.1）**："),
        table(["对象", "实例 OID", "说明"], [
          ["sysDescr", "`1.3.6.1.2.1.1.1.0`", "系统描述字符串"],
          ["sysObjectID", "`1.3.6.1.2.1.1.2.0`", "设备厂商标识 OID"],
          ["sysUpTime", "`1.3.6.1.2.1.1.3.0`", "系统运行时间（TimeTicks，1/100 秒）"],
          ["sysContact", "`1.3.6.1.2.1.1.4.0`", "联系人"],
          ["sysName", "`1.3.6.1.2.1.1.5.0`", "设备名称（可写，常用于测试 SET）"],
          ["sysLocation", "`1.3.6.1.2.1.1.6.0`", "物理位置"],
          ["sysServices", "`1.3.6.1.2.1.1.7.0`", "服务层次位图"],
        ]),
        p("**interfaces 组（ifTable 1.3.6.1.2.1.2.2.1，索引 ifIndex）**："),
        table(["对象", "OID（列需加索引）", "说明"], [
          ["ifNumber", "`1.3.6.1.2.1.2.1.0`", "接口数量"],
          ["ifIndex", "`1.3.6.1.2.1.2.2.1.1`", "接口索引（唯一标识一行）"],
          ["ifDescr", "`1.3.6.1.2.1.2.2.1.2`", "接口描述"],
          ["ifType", "`1.3.6.1.2.1.2.2.1.3`", "接口类型枚举（ethernetCsmacd=6 等）"],
          ["ifMtu", "`1.3.6.1.2.1.2.2.1.4`", "最大传输单元"],
          ["ifSpeed", "`1.3.6.1.2.1.2.2.1.5`", "带宽（bps，32 位）"],
          ["ifPhysAddress", "`1.3.6.1.2.1.2.2.1.6`", "MAC 地址"],
          ["ifAdminStatus", "`1.3.6.1.2.1.2.2.1.7`", "管理状态（up=1, down=2, testing=3）"],
          ["ifOperStatus", "`1.3.6.1.2.1.2.2.1.8`", "运行状态（up=1, down=2, testing=3, unknown=4, dormant=5, notPresent=6, lowerLayerDown=7）"],
          ["ifInOctets", "`1.3.6.1.2.1.2.2.1.10`", "输入字节数（32 位 Counter）"],
          ["ifInErrors", "`1.3.6.1.2.1.2.2.1.14`", "输入错误包数"],
          ["ifOutOctets", "`1.3.6.1.2.1.2.2.1.16`", "输出字节数（32 位）"],
          ["ifOutErrors", "`1.3.6.1.2.1.2.2.1.20`", "输出错误包数"],
        ]),
        p("**ifXTable（1.3.6.1.2.1.31.1.1.1，64 位统计与扩展属性，索引 ifIndex）**："),
        table(["对象", "OID", "说明"], [
          ["ifName", "`1.3.6.1.2.1.31.1.1.1.1`", "接口短名称"],
          ["ifHCInOctets", "`1.3.6.1.2.1.31.1.1.1.6`", "输入字节数（64 位，推荐）"],
          ["ifHCOutOctets", "`1.3.6.1.2.1.31.1.1.1.10`", "输出字节数（64 位，推荐）"],
          ["ifHighSpeed", "`1.3.6.1.2.1.31.1.1.1.15`", "带宽（Mbps）"],
          ["ifAlias", "`1.3.6.1.2.1.31.1.1.1.18`", "接口别名/备注"],
          ["ifCounterDiscontinuityTime", "`1.3.6.1.2.1.31.1.1.1.19`", "计数器不连续时间（重启/复位）"],
        ]),
        p("**IP / ARP、TCP / UDP**："),
        table(["对象", "OID", "说明"], [
          ["ipForwarding", "`1.3.6.1.2.1.4.1.0`", "是否转发（1=forwarding, 2=not-forwarding）"],
          ["ipDefaultTTL", "`1.3.6.1.2.1.4.2.0`", "默认 TTL"],
          ["ipAdEntAddr", "`1.3.6.1.2.1.4.20.1.1`", "接口 IP 地址（ipAddrTable）"],
          ["ipAdEntNetMask", "`1.3.6.1.2.1.4.20.1.3`", "接口子网掩码"],
          ["ipNetToMediaPhysAddress", "`1.3.6.1.2.1.4.22.1.2`", "ARP 表：IP→MAC（索引 ifIndex + IP）"],
          ["tcpCurrEstab", "`1.3.6.1.2.1.6.9.0`", "当前 ESTABLISHED 连接数"],
          ["tcpActiveOpens", "`1.3.6.1.2.1.6.5.0`", "主动建连次数"],
          ["tcpPassiveOpens", "`1.3.6.1.2.1.6.6.0`", "被动建连次数"],
          ["tcpConnState", "`1.3.6.1.2.1.6.13.1.1`", "TCP 连接表状态（多索引）"],
          ["udpInDatagrams", "`1.3.6.1.2.1.7.1.0`", "收到的 UDP 数据报数"],
          ["udpNoPorts", "`1.3.6.1.2.1.7.2.0`", "无端口可送达的 UDP 包数"],
          ["udpOutDatagrams", "`1.3.6.1.2.1.7.4.0`", "发送的 UDP 数据报数"],
        ]),
        p("**SNMP 自身统计（SNMPv2-MIB snmp 组 1.3.6.1.2.1.11）与 Host Resources**："),
        table(["对象", "OID", "说明"], [
          ["snmpInPkts", "`1.3.6.1.2.1.11.1.0`", "收到报文总数"],
          ["snmpInBadVersions", "`1.3.6.1.2.1.11.3.0`", "版本不支持错误数"],
          ["snmpInBadCommunityNames", "`1.3.6.1.2.1.11.4.0`", "未知 community 次数"],
          ["snmpInBadCommunityUses", "`1.3.6.1.2.1.11.5.0`", "community 无权执行该操作次数"],
          ["snmpInASNParseErrs", "`1.3.6.1.2.1.11.6.0`", "ASN.1/BER 解析错误数"],
          ["snmpEnableAuthenTraps", "`1.3.6.1.2.1.11.30.0`", "认证失败 Trap 开关（可写）"],
          ["hrSystemUptime", "`1.3.6.1.2.1.25.1.1.0`", "主机运行时间（TimeTicks）"],
          ["hrSystemNumUsers", "`1.3.6.1.2.1.25.1.5.0`", "登录用户数"],
          ["hrSystemProcesses", "`1.3.6.1.2.1.25.1.6.0`", "当前进程数"],
          ["hrMemorySize", "`1.3.6.1.2.1.25.2.2.0`", "物理内存大小（KB）"],
          ["hrProcessorLoad", "`1.3.6.1.2.1.25.3.3.1.2`", "每个 CPU 的负载百分比（索引 hrDeviceIndex）"],
          ["hrSWRunName", "`1.3.6.1.2.1.25.4.2.1.2`", "运行进程名（hrSWRunIndex）"],
        ]),
        p("**SNMPv3 引擎与通知**："),
        table(["对象 / 通知", "OID", "说明"], [
          ["snmpEngineID", "`1.3.6.1.6.3.10.2.1.1.0`", "引擎 ID"],
          ["snmpEngineBoots", "`1.3.6.1.6.3.10.2.1.2.0`", "启动次数"],
          ["snmpEngineTime", "`1.3.6.1.6.3.10.2.1.3.0`", "运行秒数"],
          ["snmpTrapOID", "`1.3.6.1.6.3.1.1.4.1`", "通知类型 OID（实例 .0）"],
          ["snmpTrapEnterprise", "`1.3.6.1.6.3.1.1.4.3`", "Trap 所属企业 OID（实例 .0）"],
          ["snmpTraps（标准事件）", "`1.3.6.1.6.3.1.1.5`", "子树：coldStart .1 … egpNeighborLoss .6"],
          ["usmStats（安全统计）", "`1.3.6.1.6.3.15.1.1`", "子树：UnsupportedSecLevels .1 … DecryptionErrors .6"],
        ]),
        note("info", "使用建议", "先读 sysDescr / sysUpTime / sysName 确认设备和稳定性，再按需查询接口、ARP、TCP 或厂商私有子树；对整表使用 WALK 或 GETBULK，不要逐个索引拼 GET。"),
      ],
    },
    {
      id: "security",
      cat: "ops",
      title: "安全风险与加固清单",
      subtitle: "Community 明文、VACM 过宽、Trap 伪造与 SNMPv3 基线",
      tags: ["安全", "加固", "community", "public", "private", "ACL", "VACM", "authPriv", "SHA-256", "AES", "Trap", "Inform", "基线"],
      sections: [
        p("SNMP 的常见风险集中在三处：v1/v2c 明文 community、过宽的访问权限，以及暴露在不可信网络。"),
        table(["风险", "说明"], [
          ["Community 嗅探/猜测", "v1/v2c 的 community 明文传输；public/private 等默认值极易被扫描器猜中"],
          ["报文篡改/重放", "v1/v2c 没有完整性校验；攻击者可伪造响应或重放 GET/SET"],
          ["SET 被滥用", "可写视图过宽时，攻击者可修改配置、创建表项、关闭服务（如 snmpEnableAuthenTraps）"],
          ["信息泄露", "sysDescr、接口描述、ARP 表、运行进程暴露资产与拓扑信息"],
          ["反射/放大与 DoS", "UDP 无连接，伪造源地址的 GETBULK/GETNEXT 可被利用做放大；大响应消耗带宽"],
          ["v3 算法与口令过弱", "MD5/SHA-1 与 DES 强度不足；弱口令可被猜测"],
          ["Trap 伪造", "v1/v2c Trap 无认证，攻击者可注入假告警干扰运维"],
        ]),
        p("**加固基线清单**："),
        checks(
          "优先使用 **SNMPv3 authPriv**，认证选 SHA-256 / SHA-512，加密选 AES-128 / AES-256；淘汰 MD5、SHA-1、DES。",
          "认证口令与加密口令分开设置，长度 ≥ 8 字节（建议 16+ 随机字符），定期轮换，不同设备不复用。",
          "如必须保留 v1/v2c（老设备兼容），使用不可猜的 community（不是 public/private），并只给只读视图；可升级的设备关闭 v1/v2c。",
          "按最小权限配置 VACM：监控账号只读且限制到必要子树；写操作用独立账号并限定可写 OID；禁用匿名/默认组。",
          "网络层限制：仅允许 NMS 管理网段访问设备 UDP 161；Trap 接收端 UDP 162 也做源地址限制；管理流量走独立 VLAN/VPN。",
          "不需要远程配置的设备禁用 SET 或限制为只读；确需 SET 时先在测试环境验证 RowStatus 与回滚。",
          "监控认证失败与异常：关注 snmpInBadCommunityNames、snmpInBadCommunityUses、usmStatsWrongDigests、usmStatsUnknownUserNames 等计数增长。",
          "关键事件用 **Inform（v3 authPriv）** 而非不可靠的 Trap；对 Trap 风暴做限速与去重。",
          "关闭设备上未使用的 SNMP 功能与调试接口；审查 sysDescr/sysLocation 不泄露敏感信息。",
          "变更前备份配置，变更后验证：v3 authPriv 可读、错误口令被拒、非授权源被 ACL 丢弃。"
        ),
        note("warn", "特别提醒", "不要把 SNMPv3 当成「开了就安全」：noAuthNoPriv 几乎没有安全性；authNoPriv 只保证完整性与来源，内容仍是明文；只有 authPriv + 强口令 + 最小权限 + 网络 ACL 才构成完整防护。"),
      ],
    },
    {
      id: "tools-commands",
      cat: "ops",
      title: "net-snmp 命令与抓包模板",
      subtitle: "snmpget / snmpwalk / snmpbulkwalk / snmpset、v3 参数与 tcpdump/Wireshark",
      tags: ["net-snmp", "snmpget", "snmpwalk", "snmpbulkwalk", "snmpset", "tcpdump", "Wireshark", "抓包", "命令", "UDP 161", "UDP 162"],
      sections: [
        p("以下为 net-snmp 命令行与抓包工具的常用模板（把主机、团体名、用户名和口令替换为实际值）。本软件内置的 SNMP Query 与 Trap Receiver 可完成等价的图形化操作。"),
        code("net-snmp：v2c 查询与 SET", `# 读单个标量实例（注意 .0）
snmpget -v2c -c public 192.168.1.1 1.3.6.1.2.1.1.1.0

# 读取 system 子树
snmpwalk -v2c -c public 192.168.1.1 1.3.6.1.2.1.1

# GetBulk：non-repeaters=0, max-repetitions=25
snmpbulkwalk -v2c -c public -Cn0 -Cr25 192.168.1.1 1.3.6.1.2.1.2.2.1

# SET 字符串（s 表示 OCTET STRING）
snmpset -v2c -c private 192.168.1.1 1.3.6.1.2.1.1.5.0 s 'core-sw-01'`),
        code("net-snmp：SNMPv3 authPriv 查询", `snmpget -v3 -l authPriv -u ops -a SHA-256 -A 'Auth-Passphrase-123' -x AES-128 -X 'Priv-Passphrase-456' 192.168.1.1 1.3.6.1.2.1.1.3.0

# 指定上下文（多实例/VRF）
snmpwalk -v3 -l authPriv -u ops -a SHA-256 -A 'Auth-Passphrase-123' -x AES-128 -X 'Priv-Passphrase-456' -n ctx-a 192.168.1.1 1.3.6.1.2.1.1`),
        p("**抓包与过滤器**："),
        code("tcpdump / Wireshark", `# Linux：抓本机与 161/162 的 SNMP 流量（需要 root 或 CAP_NET_RAW）
sudo tcpdump -ni any -s0 -vv -X 'udp port 161 or udp port 162'

# 只看某台设备
sudo tcpdump -ni any -s0 -vv -X 'host 192.168.1.1 and (udp port 161 or udp port 162)'

# Wireshark 显示过滤器
snmp
udp.port == 161 || udp.port == 162`),
        list(
          "**net-snmp 认证协议**：`-a MD5` / `SHA`（SHA-1）/ `SHA-224` / `SHA-256` / `SHA-384` / `SHA-512`；不同版本命令可能有差异，以 `snmpget -h` 为准。",
          "**net-snmp 加密协议**：`-x DES` / `AES`（AES-128）/ `AES-192` / `AES-256`；AES-256 常需要足够长的本地化密钥（对应 SHA-256/512）。",
          "**超时与重试**：`-t <秒>` 设置超时，`-r <次数>` 设置重试；总等待约 `timeout × (retries + 1)`。",
          "**Windows 端口与防火墙**：确认入站 UDP 161/162 已放行；监听 162 通常需要管理员权限，且可能被 SNMP Trap 系统服务占用。",
          "**抓包看不到响应**：确认发送到正确 IP 和端口、请求从正确网卡发出（多网卡/VPN）、防火墙是否放行双向 UDP；必要时用设备本机抓包确认请求是否到达。",
          "**凭据别留在 shell 历史**：生产脚本使用配置文件或环境变量注入口令，并限制 history 权限。"
        ),
      ],
    },
    {
      id: "app-mapping",
      cat: "ops",
      title: "在 openMibBrowser 中对照使用",
      subtitle: "工作区、WALK 行为、v3 算法支持与 Trap Receiver 的能力边界",
      tags: ["openMibBrowser", "使用", "MIB Browser", "SNMP Query", "Trap Receiver", "WALK", "GETBULK", "AES-256", "Inform", "快捷键"],
      sections: [
        p("这一节把协议概念对应到 openMibBrowser 的各个工作区，方便查完资料立刻验证。"),
        table(["工作区", "对应协议能力", "使用提示"], [
          ["MIB Browser", "MIB / SMI / OID 树与节点详情", "Load files / folder / sample 或粘贴 ASN.1；按名称或 OID 搜索；Node Details 中 SYNTAX 对应类型、MAX-ACCESS 对应写权限、INDEX 决定实例 OID、STATUS/DESCRIPTION 对应可用性与语义"],
          ["SNMP Query", "GET / GETNEXT / GETBULK / WALK / SET", "v1/v2c/v3；GET 输入完整实例（如 `sysName.0` 或 `1.3.6.1.2.1.1.5.0`）；WALK 输入子树根（如 `system` 或 `1.3.6.1.2.1.1`）；GETBULK 设置 non-repeaters 与 max-repetitions"],
          ["Trap Receiver", "v1 / v2c / v3 Trap 与 InformRequest 监听", "默认端口 162，可能需要相应权限；v1/v2c 可设置 community 过滤；v3 在 SNMPv3 trap credentials 填写用户名与安全参数；支持关键字过滤与 JSON 导出"],
          ["SNMP Guide（本页）", "协议知识速查", "左侧按分类筛选，顶部搜索支持中文/英文/术语/OID；Ctrl+4 直接打开，Ctrl+F 聚焦搜索，点击 OID 复制"],
        ]),
        list(
          "**WALK 实现细节**：本工具 v2c/v3 的 WALK 使用 GetBulk（每次 max-repetitions=20），遇到异常值、离开 root 子树或 OID 非递增时停止；v1 回退为 GetNext 逐条遍历；可随时取消。",
          "**结果解析**：结果表会把 OID 映射回已加载 MIB 的节点名与枚举名；未加载对应 MIB 时显示数字 OID 与原始值，所以想看名称解析要先加载 MIB 模块。",
          "**v3 算法支持**：认证 MD5 / SHA-1 / SHA-256 / SHA-512，加密 DES / AES-128 / AES-256；界面不提供 SHA-224 / SHA-384 与 AES-192；AES-256 需搭配 SHA-256 或 SHA-512（界面会提示）。",
          "**Trap Receiver 与 Inform**：监听端可接收并解析 PDU 类型 `0xA6`（InformRequest）与 `0xA7`（SNMPv2-Trap）的内容，但只做展示，不会向发送方回送 Inform 的 Response；对端配置 Inform 时会因收不到确认而重试。",
          "**连接不上先做什么**：确认目标 UDP 161 可达（防火墙/ACL）、版本匹配、v2c community 正确、v3 用户名/协议/口令一致；v3 还要允许首次引擎发现与时间窗同步。",
          "**导出比对**：查询结果可导出 JSON / CSV，Trap 可导出 JSON，便于与抓包或设备配置比对。",
          "**快捷键**：Ctrl+O 加载 MIB 文件，Ctrl+Shift+O 加载目录，Ctrl+F 聚焦当前搜索（MIB 或知识库），Ctrl+Enter 执行查询，Ctrl+1/2/3/4 切换工作区。"
        ),
      ],
    },
  ];

  App.knowledgeData = { categories, entries };
})();
