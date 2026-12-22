//! SNMPv1/v2c/v3 Trap receiver and decoder.

use std::collections::VecDeque;
use std::net::{SocketAddr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::ber::{decode_i64, decode_oid_content, read_tlv};
use crate::mib::MibStore;
use crate::snmp::{
    decorate, localized_key, parse_community_packet, parse_pdu_content, parse_scoped_pdu,
    parse_v3_raw, privacy_decrypt, verify_auth, AuthAlg, PrivProto, Pdu, SnmpValue, SnmpVarBind,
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

    pub fn push_event(&self, mut event: TrapEvent) {
        event.id = self.next_id.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut events) = self.events.lock() {
            events.push_back(event);
            while events.len() > 2000 {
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
    let pdu = parse_pdu_content(pkt.pdu_tag, &pkt.pdu_content)?;
    let (trap_oid, uptime, rest) = extract_v2_trap(&pdu);
    Ok(TrapDetails {
        version: "v2c".to_string(),
        community: String::from_utf8_lossy(&pkt.community).to_string(),
        trap_oid: trap_oid.as_deref().map(crate::mib::oid_string).unwrap_or_default(),
        category: String::new(),
        uptime: uptime.unwrap_or_default(),
        varbinds: rest,
        warning: String::new(),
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
    let mut varbinds = Vec::new();
    if fields[5].tag == 0x30 {
        for item in crate::ber::parse_children(content, fields[5].content_start, fields[5].content_start + fields[5].content.len())? {
            if item.tag != 0x30 {
                continue;
            }
            let parts = crate::ber::parse_children(content, item.content_start, item.content_start + item.content.len())?;
            if parts.len() >= 2 && parts[0].tag == 0x06 {
                let oid = decode_oid_content(parts[0].content)?;
                let value = SnmpValue::decode(parts[1].tag, parts[1].content)?;
                varbinds.push((oid, value));
            }
        }
    }
    let oid = v1_trap_oid(&enterprise, generic, specific);
    let mut warning = String::new();
    if !agent.is_empty() {
        warning.push_str(&format!("agent-addr: {}; ", agent));
    }
    Ok(TrapDetails {
        version: "v1".to_string(),
        community: String::from_utf8_lossy(community).to_string(),
        trap_oid: crate::mib::oid_string(&oid),
        category: v1_trap_category(generic).to_string(),
        uptime,
        varbinds,
        warning: warning.trim_end_matches("; ").to_string(),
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
    let scoped = parse_scoped_pdu(&scoped_bytes)?;
    let pdu = scoped.pdu;
    if pdu.tag != 0xA7 && pdu.tag != 0xA6 {
        return Err(format!("SNMPv3 message is not a trap (PDU tag 0x{:02x})", pdu.tag));
    }
    let (trap_oid, uptime, rest) = extract_v2_trap(&pdu);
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

fn decode_trap_packet(buf: &[u8], source: SocketAddr, config: &TrapConfig) -> Option<(TrapDetails, Vec<u8>)> {
    // v1 / v2c
    if let Ok(pkt) = parse_community_packet(buf) {
        let community_str = String::from_utf8_lossy(&pkt.community).to_string();
        if !config.community.is_empty() && config.community != community_str {
            return None;
        }
        let details = if pkt.pdu_tag == 0xA4 {
            parse_v1_trap_content(&pkt.pdu_content, &pkt.community).ok()?
        } else if pkt.pdu_tag == 0xA7 || pkt.pdu_tag == 0xA6 {
            decode_v2_trap(&pkt).ok()?
        } else {
            return None;
        };
        let _ = source;
        return Some((details, pkt.community));
    }
    // v3
    if let Ok(parsed) = parse_v3_raw(buf) {
        let _ = parsed;
        if let Ok(details) = decode_v3_trap(buf, config) {
            return Some((details, Vec::new()));
        }
    }
    None
}

pub fn decode_to_event(
    buf: &[u8],
    source: SocketAddr,
    config: &TrapConfig,
    store: &MibStore,
) -> Option<TrapEvent> {
    let (details, _) = decode_trap_packet(buf, source, config)?;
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
    Some(TrapEvent {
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
        varbinds,
    })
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
            let mut buf = vec![0u8; 65535];
            loop {
                if state_thread.stop.load(Ordering::SeqCst) {
                    break;
                }
                match socket.recv_from(&mut buf) {
                    Ok((n, src)) => {
                        if n == 0 {
                            continue;
                        }
                        let store_snapshot = store.lock().ok().map(|guard| guard.clone());
                        if let Some(snapshot) = store_snapshot {
                            if let Some(event) = decode_to_event(&buf[..n], src, &config_thread, &snapshot) {
                                state_thread.push_event(event.clone());
                                let _ = app_thread.emit("trap-received", &event);
                            }
                        }
                    }
                    Err(e) => {
                        if state_thread.stop.load(Ordering::SeqCst) {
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
            state_thread.running.store(false, Ordering::SeqCst);
            if let Ok(mut bound) = state_thread.bound.lock() {
                *bound = None;
            }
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
    }
}
