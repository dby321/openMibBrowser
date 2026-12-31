//! SNMPv1/v2c/v3 Trap receiver and decoder.

use std::collections::VecDeque;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::ber::{
    decode_i64, decode_oid_content, hex, parse_children, read_tlv, read_tlv_bounded,
};
use crate::mib::MibStore;
use crate::snmp::{
    decorate, localized_key, parse_community_packet, parse_v3_raw, privacy_decrypt, verify_auth,
    AuthAlg, PrivProto, Pdu, SnmpValue, SnmpVarBind,
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrapConfig {
    pub bind_host: String,
    pub port: u16,
    /// Community filter for v1/v2c traps. Empty accepts any community.
    pub community: String,
    /// Optional SNMPv3 user credentials used to authenticate/decrypt v3 traps.
    pub v3_username: String,
    pub v3_security_level: String,
    pub v3_auth_protocol: String,
    pub v3_auth_password: String,
    pub v3_priv_protocol: String,
    pub v3_priv_password: String,
}

impl Default for TrapConfig {
    fn default() -> Self {
        TrapConfig {
            bind_host: "0.0.0.0".to_string(),
            port: 162,
            community: String::new(),
            v3_username: String::new(),
            v3_security_level: "noAuthNoPriv".to_string(),
            v3_auth_protocol: "SHA1".to_string(),
            v3_auth_password: String::new(),
            v3_priv_protocol: "AES128".to_string(),
            v3_priv_password: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrapEvent {
    pub id: u64,
    pub received_at: u64,
    pub source: String,
    pub version: String,
    pub community: String,
    pub trap_oid: String,
    pub trap_name: String,
    pub category: String,
    pub uptime: String,
    pub warning: String,
    /// Raw UDP payload as lowercase hex so no received packet is ever lost.
    pub raw_hex: String,
    pub varbinds: Vec<SnmpVarBind>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TrapStatus {
    pub running: bool,
    pub bind: String,
    pub port: u16,
    pub count: usize,
    pub error: Option<String>,
}

pub struct TrapState {
    pub running: AtomicBool,
    pub stop: AtomicBool,
    pub bound: Mutex<Option<String>>,
    pub events: Mutex<VecDeque<TrapEvent>>,
    pub next_id: AtomicU64,
    pub thread: Mutex<Option<JoinHandle<()>>>,
}

impl TrapState {
    pub fn new() -> Self {
        TrapState {
            running: AtomicBool::new(false),
            stop: AtomicBool::new(false),
            bound: Mutex::new(None),
            events: Mutex::new(VecDeque::new()),
            next_id: AtomicU64::new(1),
            thread: Mutex::new(None),
        }
    }

    pub fn status(&self) -> TrapStatus {
        let running = self.running.load(Ordering::SeqCst);
        let count = self.events.lock().map(|e| e.len()).unwrap_or(0);
        let (bind, port) = match self.bound.lock().ok().and_then(|b| b.clone()) {
            Some(addr) => {
                if let Some((h, p)) = addr.rsplit_once(':') {
                    (h.to_string(), p.parse::<u16>().unwrap_or(162))
                } else {
                    (addr, 162)
                }
            }
            None => (String::new(), 0),
        };
        TrapStatus {
            running,
            bind,
            port,
            count,
            error: None,
        }
    }

    /// Assigns the event id in place so the live-emitted copy and the stored
    /// copy share the same id (the frontend deduplicates by id).
    pub fn push_event(&self, event: &mut TrapEvent) {
        event.id = self.next_id.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut events) = self.events.lock() {
            events.push_back(event.clone());
            while events.len() > 5000 {
                events.pop_front();
            }
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn v1_trap_category(generic: i64) -> &'static str {
    match generic {
        0 => "coldStart",
        1 => "warmStart",
        2 => "linkDown",
        3 => "linkUp",
        4 => "authenticationFailure",
        5 => "egpNeighborLoss",
        6 => "enterpriseSpecific",
        _ => "unknown",
    }
}

fn v1_trap_oid(enterprise: &[u32], generic: i64, specific: i64) -> Vec<u32> {
    if (0..=5).contains(&generic) {
        // RFC 2576: map standard v1 traps to snmpTraps.x (snmpTraps = 1.3.6.1.6.3.1.1.5)
        vec![1, 3, 6, 1, 6, 3, 1, 1, 5, (generic + 1) as u32]
    } else {
        let mut oid = enterprise.to_vec();
        if oid.len() < 2 {
            oid = vec![1, 3, 6, 1, 4, 1];
        }
        oid.push(0);
        oid.push(if specific < 0 { 0 } else { specific as u32 });
        oid
    }
}

struct TrapDetails {
    version: String,
    community: String,
    trap_oid: String,
    category: String,
    uptime: String,
    varbinds: Vec<(Vec<u32>, SnmpValue)>,
    warning: String,
}

fn decode_value_lenient(
    tag: u8,
    content: &[u8],
    oid: &[u32],
    warnings: &mut Vec<String>,
) -> SnmpValue {
    match SnmpValue::decode(tag, content) {
        Ok(v) => v,
        Err(err) => {
            warnings.push(format!(
                "varbind {}: {} (raw value shown as hex)",
                crate::mib::oid_string(oid),
                err
            ));
            SnmpValue::Opaque(content.to_vec())
        }
    }
}

fn parse_varbinds_lenient(
    data: &[u8],
    list_start: usize,
    list_end: usize,
    warnings: &mut Vec<String>,
) -> Vec<(Vec<u32>, SnmpValue)> {
    let mut varbinds = Vec::new();
    let mut pos = list_start;
    while pos < list_end {
        let item = match read_tlv_bounded(data, &mut pos, list_end) {
            Ok(t) => t,
            Err(err) => {
                warnings.push(format!("truncated varbind list: {}", err));
                break;
            }
        };
        if item.tag != 0x30 {
            warnings.push(format!(
                "skipped non-sequence varbind (tag 0x{:02x})",
                item.tag
            ));
            continue;
        }
        let parts = match parse_children(
            data,
            item.content_start,
            item.content_start + item.content.len(),
        ) {
            Ok(p) => p,
            Err(err) => {
                warnings.push(format!("skipped malformed varbind: {}", err));
                continue;
            }
        };
        if parts.len() < 2 || parts[0].tag != 0x06 {
            warnings.push("skipped varbind without OID/value".to_string());
            continue;
        }
        let oid = match decode_oid_content(parts[0].content) {
            Ok(o) => o,
            Err(err) => {
                warnings.push(format!("skipped varbind with invalid OID: {}", err));
                continue;
            }
        };
        let value = decode_value_lenient(parts[1].tag, parts[1].content, &oid, warnings);
        varbinds.push((oid, value));
    }
    varbinds
}

/// Like `parse_pdu_content`, but a single unsupported varbind value or malformed
/// varbind no longer discards the whole trap.
fn parse_pdu_lenient(tag: u8, content: &[u8]) -> Result<(Pdu, Vec<String>), String> {
    if tag == 0xA4 {
        return Err("SNMPv1 Trap PDU requires the trap decoder".to_string());
    }
    let mut pos = 0usize;
    let mut children = Vec::new();
    while pos < content.len() {
        children.push(read_tlv(content, &mut pos)?);
    }
    if children.len() < 3 {
        return Err("PDU too short".to_string());
    }
    let request_id = decode_i64(children[0].content).unwrap_or(0);
    let error_status = decode_i64(children[1].content).unwrap_or(0);
    let error_index = decode_i64(children[2].content).unwrap_or(0);
    let mut warnings = Vec::new();
    let mut varbinds = Vec::new();
    if children.len() >= 4 {
        let vb_tlv = &children[3];
        if vb_tlv.tag == 0x30 {
            varbinds = parse_varbinds_lenient(
                content,
                vb_tlv.content_start,
                vb_tlv.content_start + vb_tlv.content.len(),
                &mut warnings,
            );
        } else {
            warnings.push(format!(
                "varbind list is not a sequence (tag 0x{:02x})",
                vb_tlv.tag
            ));
        }
    } else {
        warnings.push("PDU has no varbind list".to_string());
    }
    Ok((
        Pdu { tag, request_id, error_status, error_index, varbinds },
        warnings,
    ))
}

fn extract_v2_trap(pdu: &Pdu) -> (Option<Vec<u32>>, Option<String>, Vec<(Vec<u32>, SnmpValue)>) {
    let mut trap_oid: Option<Vec<u32>> = None;
    let mut uptime: Option<String> = None;
    let mut rest = Vec::new();
    for (oid, value) in &pdu.varbinds {
        let arcs = oid.as_slice();
        if arcs == [1, 3, 6, 1, 2, 1, 1, 3, 0] {
            uptime = Some(value.display());
        } else if arcs == [1, 3, 6, 1, 6, 3, 1, 1, 4, 1, 0] {
            if let SnmpValue::Oid(v) = value {
                trap_oid = Some(v.clone());
            } else {
                // Some agents encode snmpTrapOID as an octet string; try raw parse.
                if let SnmpValue::OctetString(bytes) = value {
                    if let Ok(oid) = decode_oid_content(bytes) {
                        trap_oid = Some(oid);
                    }
                }
            }
        } else {
            rest.push((oid.clone(), value.clone()));
        }
    }
    (trap_oid, uptime, rest)
}

fn decode_v2_trap(pkt: &crate::snmp::CommunityPacket) -> Result<TrapDetails, String> {
    if pkt.pdu_tag == 0xA4 {
        return Err("not a v2 trap".to_string());
    }
    let (pdu, warnings) = parse_pdu_lenient(pkt.pdu_tag, &pkt.pdu_content)?;
    let (trap_oid, uptime, rest) = extract_v2_trap(&pdu);
    Ok(TrapDetails {
        version: "v2c".to_string(),
        community: String::from_utf8_lossy(&pkt.community).to_string(),
        trap_oid: trap_oid.as_deref().map(crate::mib::oid_string).unwrap_or_default(),
        category: String::new(),
        uptime: uptime.unwrap_or_default(),
        varbinds: rest,
        warning: warnings.join("; "),
    })
}

fn parse_v1_trap_content(content: &[u8], community: &[u8]) -> Result<TrapDetails, String> {
    let mut pos = 0usize;
    let mut fields = Vec::new();
    while pos < content.len() {
        fields.push(read_tlv(content, &mut pos)?);
    }
    if fields.len() < 6 {
        return Err("SNMPv1 trap PDU too short".to_string());
    }
    if fields[0].tag != 0x06 {
        return Err("SNMPv1 trap enterprise is not an OID".to_string());
    }
    let enterprise = decode_oid_content(fields[0].content)?;
    let agent = if fields[1].tag == 0x40 && fields[1].content.len() == 4 {
        format!(
            "{}.{}.{}.{}",
            fields[1].content[0], fields[1].content[1], fields[1].content[2], fields[1].content[3]
        )
    } else {
        String::new()
    };
    let generic = decode_i64(fields[2].content)?;
    let specific = decode_i64(fields[3].content)?;
    let uptime = if fields[4].tag == 0x43 {
        SnmpValue::decode(fields[4].tag, fields[4].content)?.display()
    } else {
        String::new()
    };
    let mut warnings = Vec::new();
    let mut varbinds = Vec::new();
    if fields[5].tag == 0x30 {
        varbinds = parse_varbinds_lenient(
            content,
            fields[5].content_start,
            fields[5].content_start + fields[5].content.len(),
            &mut warnings,
        );
    } else {
        warnings.push(format!(
            "varbind list is not a sequence (tag 0x{:02x})",
            fields[5].tag
        ));
    }
    let oid = v1_trap_oid(&enterprise, generic, specific);
    if !agent.is_empty() {
        warnings.insert(0, format!("agent-addr: {}", agent));
    }
    Ok(TrapDetails {
        version: "v1".to_string(),
        community: String::from_utf8_lossy(community).to_string(),
        trap_oid: crate::mib::oid_string(&oid),
        category: v1_trap_category(generic).to_string(),
        uptime,
        varbinds,
        warning: warnings.join("; "),
    })
}

fn decode_v3_trap(
    raw: &[u8],
    config: &TrapConfig,
) -> Result<TrapDetails, String> {
    let parsed = parse_v3_raw(raw)?;
    let username = String::from_utf8_lossy(&parsed.usm.username).to_string();
    if !config.v3_username.is_empty() && username != config.v3_username {
        return Err(format!("ignored SNMPv3 trap for unknown user '{}'", username));
    }
    let msg_auth = parsed.flags & 0x01 != 0;
    let msg_priv = parsed.flags & 0x02 != 0;
    let mut warning = String::new();

    if msg_auth {
        let range = parsed
            .auth_range
            .ok_or_else(|| "SNMPv3 trap has no auth parameters".to_string())?;
        let alg = AuthAlg::parse(&config.v3_auth_protocol)?;
        if config.v3_auth_password.is_empty() {
            return Err("SNMPv3 trap is authenticated but no v3 auth password is configured".to_string());
        }
        let key = localized_key(&config.v3_auth_password, &parsed.usm.engine_id, alg);
        if !verify_auth(raw, range, &key, alg, &parsed.usm.auth_params) {
            return Err("SNMPv3 trap authentication failed (check username/auth protocol/password)".to_string());
        }
        warning.push_str("authenticated; ");
    } else if !config.v3_username.is_empty() {
        // configured user expects security; accept but flag it
        warning.push_str("unauthenticated trap; ");
    }

    let scoped_bytes: Vec<u8> = if msg_priv {
        if config.v3_priv_password.is_empty() {
            return Err("SNMPv3 trap is encrypted but no v3 privacy password is configured".to_string());
        }
        let alg = AuthAlg::parse(&config.v3_auth_protocol)?;
        let proto = PrivProto::parse(&config.v3_priv_protocol)?;
        let key = localized_key(&config.v3_priv_password, &parsed.usm.engine_id, alg);
        if parsed.msg_data_tag != 0x04 {
            return Err("encrypted SNMPv3 trap has invalid msgData".to_string());
        }
        warning.push_str("encrypted; ");
        privacy_decrypt(
            proto,
            &key,
            &parsed.msg_data_content,
            parsed.usm.engine_boots.max(0) as u32,
            parsed.usm.engine_time.max(0) as u32,
            &parsed.usm.priv_params,
        )?
    } else {
        if parsed.msg_data_tag != 0x30 {
            return Err("SNMPv3 trap has unexpected plaintext msgData".to_string());
        }
        parsed.msg_data_tlv.clone()
    };
    let (pdu, warnings) = parse_scoped_pdu_lenient(&scoped_bytes)?;
    if pdu.tag != 0xA7 && pdu.tag != 0xA6 {
        return Err(format!("SNMPv3 message is not a trap (PDU tag 0x{:02x})", pdu.tag));
    }
    let (trap_oid, uptime, rest) = extract_v2_trap(&pdu);
    if !warnings.is_empty() {
        warning.push_str(&warnings.join("; "));
        warning.push_str("; ");
    }
    Ok(TrapDetails {
        version: "v3".to_string(),
        community: username,
        trap_oid: trap_oid.as_deref().map(crate::mib::oid_string).unwrap_or_default(),
        category: String::new(),
        uptime: uptime.unwrap_or_default(),
        varbinds: rest,
        warning: warning.trim_end_matches("; ").to_string(),
    })
}

fn parse_scoped_pdu_lenient(data: &[u8]) -> Result<(Pdu, Vec<String>), String> {
    let mut pos = 0usize;
    let seq = read_tlv(data, &mut pos)?;
    if seq.tag != 0x30 {
        return Err("scopedPDU is not a sequence".to_string());
    }
    let children = parse_children(data, seq.content_start, seq.content_start + seq.content.len())?;
    if children.len() < 3 {
        return Err("scopedPDU too short".to_string());
    }
    if children[0].tag != 0x04 || children[1].tag != 0x04 {
        return Err("scopedPDU context fields are not octet strings".to_string());
    }
    parse_pdu_lenient(children[2].tag, children[2].content)
}

fn event_from_details(
    details: TrapDetails,
    source: SocketAddr,
    raw_hex: String,
    store: &MibStore,
) -> TrapEvent {
    let trap_arcs = if details.trap_oid.is_empty() {
        Vec::new()
    } else {
        crate::mib::parse_oid_dotted(&details.trap_oid).unwrap_or_default()
    };
    let trap_name = if trap_arcs.is_empty() {
        String::new()
    } else {
        store.name_for_oid(&trap_arcs).unwrap_or_default()
    };
    let varbinds = decorate(details.varbinds, store);
    TrapEvent {
        id: 0,
        received_at: now_millis(),
        source: source.to_string(),
        version: details.version,
        community: details.community,
        trap_oid: details.trap_oid,
        trap_name,
        category: details.category,
        uptime: details.uptime,
        warning: details.warning,
        raw_hex,
        varbinds,
    }
}

fn raw_event(
    source: SocketAddr,
    version: &str,
    community: String,
    warning: String,
    raw_hex: String,
) -> TrapEvent {
    TrapEvent {
        id: 0,
        received_at: now_millis(),
        source: source.to_string(),
        version: version.to_string(),
        community,
        trap_oid: String::new(),
        trap_name: String::new(),
        category: String::new(),
        uptime: String::new(),
        warning,
        raw_hex,
        varbinds: Vec::new(),
    }
}

fn sniff_version(data: &[u8]) -> String {
    let mut pos = 0usize;
    let outer = match read_tlv(data, &mut pos) {
        Ok(t) if t.tag == 0x30 => t,
        _ => return String::new(),
    };
    let mut cpos = outer.content_start;
    let version = match read_tlv(data, &mut cpos) {
        Ok(t) if t.tag == 0x02 => decode_i64(t.content).ok(),
        _ => None,
    };
    match version {
        Some(0) => "v1".to_string(),
        Some(1) => "v2c".to_string(),
        Some(3) => "v3".to_string(),
        _ => String::new(),
    }
}

/// Decode one UDP datagram into a trap event. Returns `None` only when the packet
/// is a v1/v2c trap whose community is explicitly excluded by configuration.
/// Any other packet that reaches the listener produces an event (with `warning`
/// and `raw_hex`) so data is never silently discarded.
pub fn decode_to_event(
    buf: &[u8],
    source: SocketAddr,
    config: &TrapConfig,
    store: &MibStore,
) -> Option<TrapEvent> {
    let raw_hex = hex(buf);
    match parse_community_packet(buf) {
        Ok(pkt) => {
            let community = String::from_utf8_lossy(&pkt.community).to_string();
            if !config.community.is_empty() && config.community != community {
                return None;
            }
            let version = if pkt.version == 0 { "v1" } else { "v2c" };
            let decoded = if pkt.pdu_tag == 0xA4 {
                parse_v1_trap_content(&pkt.pdu_content, &pkt.community)
            } else if pkt.pdu_tag == 0xA7 || pkt.pdu_tag == 0xA6 {
                decode_v2_trap(&pkt)
            } else {
                Err(format!("unsupported PDU tag 0x{:02x}", pkt.pdu_tag))
            };
            Some(match decoded {
                Ok(details) => event_from_details(details, source, raw_hex, store),
                Err(err) => raw_event(
                    source,
                    version,
                    community,
                    format!("failed to decode {} trap: {}", version, err),
                    raw_hex,
                ),
            })
        }
        Err(community_err) => {
            if let Ok(parsed) = parse_v3_raw(buf) {
                let username = String::from_utf8_lossy(&parsed.usm.username).to_string();
                return Some(match decode_v3_trap(buf, config) {
                    Ok(details) => event_from_details(details, source, raw_hex, store),
                    Err(err) => raw_event(
                        source,
                        "v3",
                        username,
                        format!("SNMPv3 trap not accepted: {}", err),
                        raw_hex,
                    ),
                });
            }
            let version = sniff_version(buf);
            let warning = if version == "v1" || version == "v2c" {
                format!("failed to parse {} SNMP message: {}", version, community_err)
            } else if version == "v3" {
                format!("failed to parse SNMPv3 message: {}", community_err)
            } else {
                "unrecognized packet on trap port (not valid SNMP)".to_string()
            };
            Some(raw_event(source, &version, String::new(), warning, raw_hex))
        }
    }
}

/// Core UDP receive loop, factored out so tests can exercise the real socket
/// path without a Tauri AppHandle. Each decoded packet is stored with a unique
/// id and passed to `on_event` (the live event emitted to the frontend).
fn run_listener_loop(
    socket: UdpSocket,
    config: TrapConfig,
    state: Arc<TrapState>,
    store: Arc<Mutex<MibStore>>,
    on_event: impl Fn(&TrapEvent),
) {
    let mut buf = vec![0u8; 65535];
    loop {
        if state.stop.load(Ordering::SeqCst) {
            break;
        }
        match socket.recv_from(&mut buf) {
            Ok((n, src)) => {
                if n == 0 {
                    continue;
                }
                let snapshot = store
                    .lock()
                    .map(|guard| guard.clone())
                    .unwrap_or_else(|_| MibStore::new());
                if let Some(mut event) = decode_to_event(&buf[..n], src, &config, &snapshot) {
                    if event.trap_oid.is_empty() && !event.warning.is_empty() {
                        eprintln!(
                            "[trap] rejected packet from {}: {}",
                            event.source, event.warning
                        );
                    }
                    state.push_event(&mut event);
                    on_event(&event);
                }
            }
            Err(e) => {
                if state.stop.load(Ordering::SeqCst) {
                    break;
                }
                let kind = e.kind();
                if kind == std::io::ErrorKind::TimedOut
                    || kind == std::io::ErrorKind::WouldBlock
                {
                    continue;
                }
                // Transient socket errors should not kill the listener.
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
    state.running.store(false, Ordering::SeqCst);
    if let Ok(mut bound) = state.bound.lock() {
        *bound = None;
    }
}

pub fn start_listener(
    app: AppHandle,
    config: TrapConfig,
    state: Arc<TrapState>,
    store: Arc<Mutex<MibStore>>,
) -> Result<TrapStatus, String> {
    if state.running.load(Ordering::SeqCst) {
        stop_listener(&state);
    }
    let host = if config.bind_host.trim().is_empty() {
        "0.0.0.0"
    } else {
        config.bind_host.trim()
    };
    let port = if config.port == 0 { 162 } else { config.port };
    let addr = format!("{}:{}", host, port);
    let socket = UdpSocket::bind(&addr).map_err(|e| {
        format!(
            "failed to bind trap listener on {}: {} (port 162 may require administrator privileges or another port may be free)",
            addr, e
        )
    })?;
    let local = socket
        .local_addr()
        .map(|a| a.to_string())
        .unwrap_or_else(|_| addr.clone());
    socket
        .set_read_timeout(Some(Duration::from_millis(250)))
        .map_err(|e| format!("failed to configure trap socket: {}", e))?;
    if let Ok(mut bound) = state.bound.lock() {
        *bound = Some(local.clone());
    }
    state.stop.store(false, Ordering::SeqCst);
    state.running.store(true, Ordering::SeqCst);

    let state_thread = state.clone();
    let app_thread = app.clone();
    let config_thread = config.clone();
    let handle = std::thread::Builder::new()
        .name("snmp-trap-listener".to_string())
        .spawn(move || {
            run_listener_loop(socket, config_thread, state_thread.clone(), store, |event| {
                let _ = app_thread.emit("trap-received", event);
            });
            let status = state_thread.status();
            let _ = app_thread.emit("trap-status", &status);
        })
        .map_err(|e| format!("failed to spawn trap listener thread: {}", e))?;
    if let Ok(mut guard) = state.thread.lock() {
        *guard = Some(handle);
    }
    Ok(state.status())
}

pub fn stop_listener(state: &TrapState) -> TrapStatus {
    state.stop.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = state.thread.lock() {
        if let Some(handle) = guard.take() {
            let _ = handle.join();
        }
    }
    state.running.store(false, Ordering::SeqCst);
    if let Ok(mut bound) = state.bound.lock() {
        *bound = None;
    }
    state.status()
}

pub fn trap_status(state: &TrapState) -> TrapStatus {
    state.status()
}

pub fn get_traps(state: &TrapState) -> Vec<TrapEvent> {
    state
        .events
        .lock()
        .map(|e| e.iter().cloned().collect())
        .unwrap_or_default()
}

pub fn clear_traps(state: &TrapState) {
    if let Ok(mut events) = state.events.lock() {
        events.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ber::{encode_integer, encode_oid, encode_sequence, encode_tlv, encode_unsigned_tagged, concat};

    #[test]
    fn decodes_v2c_trap() {
        let vb = vec![
            (
                vec![1, 3, 6, 1, 2, 1, 1, 3, 0],
                SnmpValue::TimeTicks(12345),
            ),
            (
                vec![1, 3, 6, 1, 6, 3, 1, 1, 4, 1, 0],
                SnmpValue::Oid(vec![1, 3, 6, 1, 4, 1, 999, 1, 1]),
            ),
            (
                vec![1, 3, 6, 1, 2, 1, 1, 5, 0],
                SnmpValue::OctetString(b"test".to_vec()),
            ),
        ];
        let mut vb_items = Vec::new();
        for (oid, value) in &vb {
            vb_items.push(encode_sequence(&[encode_oid(oid).unwrap(), value.encode()]));
        }
        let pdu = encode_tlv(
            0xA7,
            &concat(&[
                encode_integer(1),
                encode_integer(0),
                encode_integer(0),
                encode_sequence(&vb_items),
            ]),
        );
        let msg = encode_sequence(&[
            encode_integer(1),
            crate::ber::encode_octet_string(b"public"),
            pdu,
        ]);
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let cfg = TrapConfig::default();
        let store = MibStore::new();
        let ev = decode_to_event(&msg, src, &cfg, &store).unwrap();
        assert_eq!(ev.version, "v2c");
        assert_eq!(ev.community, "public");
        assert_eq!(ev.trap_oid, "1.3.6.1.4.1.999.1.1");
        assert_eq!(ev.uptime, "12345");
        assert_eq!(ev.varbinds.len(), 1);
        assert_eq!(ev.varbinds[0].value, "test");
    }

    #[test]
    fn decodes_v1_trap() {
        let enterprise = encode_oid(&[1, 3, 6, 1, 4, 1, 999]).unwrap();
        let address = encode_tlv(0x40, &[192, 168, 1, 10]);
        let generic = encode_integer(6);
        let specific = encode_integer(42);
        let ts = encode_unsigned_tagged(0x43, 555);
        let empty_vb = encode_sequence(&[]);
        let pdu_content = concat(&[enterprise, address, generic, specific, ts, empty_vb]);
        let pdu = encode_tlv(0xA4, &pdu_content);
        let msg = encode_sequence(&[
            encode_integer(0),
            crate::ber::encode_octet_string(b"public"),
            pdu,
        ]);
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let cfg = TrapConfig::default();
        let store = MibStore::new();
        let ev = decode_to_event(&msg, src, &cfg, &store).unwrap();
        assert_eq!(ev.version, "v1");
        assert_eq!(ev.category, "enterpriseSpecific");
        assert_eq!(ev.trap_oid, "1.3.6.1.4.1.999.0.42");
        assert_eq!(ev.uptime, "555");
        assert!(ev.warning.contains("192.168.1.10"));
        assert!(!ev.raw_hex.is_empty());
    }

    fn v2c_trap_with_extra_value(tag: u8, content: &[u8]) -> Vec<u8> {
        let meta = encode_sequence(&[
            encode_oid(&[1, 3, 6, 1, 2, 1, 1, 3, 0]).unwrap(),
            SnmpValue::TimeTicks(100).encode(),
        ]);
        let trap_oid = encode_sequence(&[
            encode_oid(&[1, 3, 6, 1, 6, 3, 1, 1, 4, 1, 0]).unwrap(),
            encode_oid(&[1, 3, 6, 1, 4, 1, 999, 1, 5]).unwrap(),
        ]);
        let extra = encode_sequence(&[
            encode_oid(&[1, 3, 6, 1, 4, 1, 999, 1, 10]).unwrap(),
            encode_tlv(tag, content),
        ]);
        let pdu = encode_tlv(
            0xA7,
            &concat(&[
                encode_integer(1),
                encode_integer(0),
                encode_integer(0),
                encode_sequence(&[meta, trap_oid, extra]),
            ]),
        );
        encode_sequence(&[
            encode_integer(1),
            crate::ber::encode_octet_string(b"public"),
            pdu,
        ])
    }

    #[test]
    fn keeps_trap_with_unsupported_varbind_tag() {
        let msg = v2c_trap_with_extra_value(0x45, &[0xde, 0xad, 0xbe, 0xef]);
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let ev = decode_to_event(&msg, src, &TrapConfig::default(), &MibStore::new()).unwrap();
        assert_eq!(ev.version, "v2c");
        assert_eq!(ev.trap_oid, "1.3.6.1.4.1.999.1.5");
        assert_eq!(ev.varbinds.len(), 1);
        assert_eq!(ev.varbinds[0].oid, "1.3.6.1.4.1.999.1.10");
        assert_eq!(ev.varbinds[0].value, "0xdeadbeef");
        assert!(ev.warning.contains("unsupported SNMP value tag"));
        assert!(!ev.raw_hex.is_empty());
    }

    #[test]
    fn malformed_packet_is_kept_as_raw_event() {
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        // SEQUENCE { INTEGER 1, OCTET STRING "" } - truncated SNMPv2c message.
        let junk = [0x30u8, 0x05, 0x02, 0x01, 0x01, 0x04, 0x00];
        let ev = decode_to_event(&junk, src, &TrapConfig::default(), &MibStore::new())
            .expect("raw event must be produced");
        assert_eq!(ev.version, "v2c");
        assert!(ev.warning.contains("failed to parse"));
        assert_eq!(ev.raw_hex, "30050201010400");
        assert!(ev.varbinds.is_empty());
    }

    #[test]
    fn community_filter_still_drops_other_communities() {
        let msg = v2c_trap_with_extra_value(0x45, &[1]);
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let mut cfg = TrapConfig::default();
        cfg.community = "private".to_string();
        assert!(decode_to_event(&msg, src, &cfg, &MibStore::new()).is_none());
    }

    #[test]
    fn decodes_v3_no_auth_no_priv_trap() {
        let meta = encode_sequence(&[
            encode_oid(&[1, 3, 6, 1, 2, 1, 1, 3, 0]).unwrap(),
            SnmpValue::TimeTicks(321).encode(),
        ]);
        let trap_oid = encode_sequence(&[
            encode_oid(&[1, 3, 6, 1, 6, 3, 1, 1, 4, 1, 0]).unwrap(),
            encode_oid(&[1, 3, 6, 1, 4, 1, 999, 2, 1]).unwrap(),
        ]);
        let pdu = encode_tlv(
            0xA7,
            &concat(&[
                encode_integer(7),
                encode_integer(0),
                encode_integer(0),
                encode_sequence(&[meta, trap_oid]),
            ]),
        );
        let scoped = encode_sequence(&[
            crate::ber::encode_octet_string(b""),
            crate::ber::encode_octet_string(b""),
            pdu,
        ]);
        let usm_params = encode_sequence(&[
            crate::ber::encode_octet_string(&[0x80, 0x00, 0x1f, 0x88, 0x04, 1, 2, 3, 4]),
            encode_integer(1),
            encode_integer(50),
            crate::ber::encode_octet_string(b"trapuser"),
            crate::ber::encode_octet_string(&[0u8; 12]),
            crate::ber::encode_octet_string(b""),
        ]);
        let header = encode_sequence(&[
            encode_integer(100),
            encode_integer(65507),
            crate::ber::encode_octet_string(&[0x00]),
            encode_integer(3),
        ]);
        let msg = encode_sequence(&[
            encode_integer(3),
            header,
            crate::ber::encode_octet_string(&usm_params),
            scoped,
        ]);
        let src: SocketAddr = "127.0.0.1:40000".parse().unwrap();
        let ev = decode_to_event(&msg, src, &TrapConfig::default(), &MibStore::new()).unwrap();
        assert_eq!(ev.version, "v3");
        assert_eq!(ev.community, "trapuser");
        assert_eq!(ev.trap_oid, "1.3.6.1.4.1.999.2.1");
        assert_eq!(ev.uptime, "321");
        assert!(ev.warning.is_empty());
        assert!(!ev.raw_hex.is_empty());
    }

    fn build_v1_packet() -> Vec<u8> {
        let pdu_content = concat(&[
            encode_oid(&[1, 3, 6, 1, 4, 1, 999]).unwrap(),
            encode_tlv(0x40, &[192, 168, 1, 10]),
            encode_integer(6),
            encode_integer(42),
            encode_unsigned_tagged(0x43, 555),
            encode_sequence(&[]),
        ]);
        encode_sequence(&[
            encode_integer(0),
            crate::ber::encode_octet_string(b"public"),
            encode_tlv(0xA4, &pdu_content),
        ])
    }

    #[test]
    fn udp_listener_end_to_end_receives_every_trap_with_unique_ids() {
        use std::net::UdpSocket;
        use std::time::Instant;

        let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
        let addr = socket.local_addr().unwrap();
        socket
            .set_read_timeout(Some(Duration::from_millis(100)))
            .unwrap();
        let state = Arc::new(TrapState::new());
        state.running.store(true, Ordering::SeqCst);
        if let Ok(mut bound) = state.bound.lock() {
            *bound = Some(addr.to_string());
        }
        let config = TrapConfig {
            bind_host: "127.0.0.1".to_string(),
            port: addr.port(),
            ..TrapConfig::default()
        };
        let store = Arc::new(Mutex::new(MibStore::new()));
        let captured: Arc<Mutex<Vec<TrapEvent>>> = Arc::new(Mutex::new(Vec::new()));
        let handle = {
            let state = state.clone();
            let store = store.clone();
            let captured = captured.clone();
            std::thread::spawn(move || {
                run_listener_loop(socket, config, state, store, |event| {
                    captured.lock().unwrap().push(event.clone());
                });
            })
        };

        let sender = UdpSocket::bind("127.0.0.1:0").unwrap();
        let v2 = v2c_trap_with_extra_value(0x45, &[0xde, 0xad]);
        let v1 = build_v1_packet();
        let junk = [0x30u8, 0x05, 0x02, 0x01, 0x01, 0x04, 0x00];
        sender.send_to(&v2, addr).unwrap();
        sender.send_to(&v1, addr).unwrap();
        sender.send_to(&junk, addr).unwrap();

        let deadline = Instant::now() + Duration::from_secs(3);
        while captured.lock().unwrap().len() < 3 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        state.stop.store(true, Ordering::SeqCst);
        handle.join().unwrap();

        let events = captured.lock().unwrap().clone();
        assert_eq!(events.len(), 3);
        assert_eq!(events.iter().map(|e| e.id).collect::<Vec<_>>(), vec![1, 2, 3]);
        assert_eq!(events[0].version, "v2c");
        assert_eq!(events[0].trap_oid, "1.3.6.1.4.1.999.1.5");
        assert_eq!(events[0].varbinds.len(), 1);
        assert_eq!(events[1].version, "v1");
        assert_eq!(events[1].category, "enterpriseSpecific");
        assert!(events[2].warning.contains("failed to parse"));

        let stored = get_traps(&state);
        assert_eq!(stored.len(), 3);
        assert_eq!(stored.iter().map(|e| e.id).collect::<Vec<_>>(), vec![1, 2, 3]);
        let status = trap_status(&state);
        assert!(!status.running);
        assert_eq!(status.count, 3);
    }
}
