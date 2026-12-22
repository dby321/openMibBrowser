//! SNMP v1/v2c/v3 client (USM) with BER encoding, MIB resolution and
//! privacy/authentication support, plus shared packet decoding for traps.

use std::collections::HashMap;
use std::net::{SocketAddr, ToSocketAddrs, UdpSocket};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use aes::{Aes128, Aes256};
use cipher::generic_array::GenericArray;
use cipher::{BlockDecrypt, BlockEncrypt, KeyInit};
use cipher::generic_array::typenum::U16;
use des::Des;
use hmac::{Hmac, Mac};
use md5::Md5;
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sha2::{Digest, Sha224, Sha256, Sha384, Sha512};

use crate::ber::{
    concat, decode_i64, decode_oid_content, decode_u64, encode_integer, encode_octet_string,
    encode_oid, encode_sequence, encode_tlv, encode_unsigned_tagged, from_hex, hex, parse_children,
    read_tlv, Tlv,
};
use crate::mib::{oid_string, MibStore};

// ---------------------------------------------------------------------------
// Public data types
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnmpConfig {
    /// "v1", "v2c" or "v3"
    pub version: String,
    pub host: String,
    pub port: u16,
    pub community: String,
    pub timeout_ms: u64,
    pub retries: u32,
    pub username: String,
    /// "noAuthNoPriv", "authNoPriv" or "authPriv"
    pub security_level: String,
    /// "MD5", "SHA1", "SHA256", "SHA512"
    pub auth_protocol: String,
    pub auth_password: String,
    /// "DES", "AES128", "AES256"
    pub priv_protocol: String,
    pub priv_password: String,
    pub context_name: String,
    /// Optional hex contextEngineID; empty means authoritative engine ID.
    pub context_engine_id: String,
}

impl Default for SnmpConfig {
    fn default() -> Self {
        SnmpConfig {
            version: "v2c".to_string(),
            host: "127.0.0.1".to_string(),
            port: 161,
            community: "public".to_string(),
            timeout_ms: 3000,
            retries: 1,
            username: String::new(),
            security_level: "noAuthNoPriv".to_string(),
            auth_protocol: "SHA1".to_string(),
            auth_password: String::new(),
            priv_protocol: "AES128".to_string(),
            priv_password: String::new(),
            context_name: String::new(),
            context_engine_id: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SnmpVarBind {
    pub oid: String,
    pub name: String,
    pub module: String,
    pub value_type: String,
    pub value: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SnmpResponse {
    pub varbinds: Vec<SnmpVarBind>,
    pub elapsed_ms: u64,
    pub notice: Option<String>,
    pub endpoint: String,
    pub version: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetVarBindInput {
    pub oid: String,
    pub value_type: String,
    pub value: String,
}

// ---------------------------------------------------------------------------
// SNMP values
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
pub enum SnmpValue {
    Integer(i64),
    OctetString(Vec<u8>),
    Null,
    Oid(Vec<u32>),
    IpAddress([u8; 4]),
    Counter32(u32),
    Gauge32(u32),
    TimeTicks(u32),
    Opaque(Vec<u8>),
    Counter64(u64),
    NoSuchObject,
    NoSuchInstance,
    EndOfMibView,
}

impl SnmpValue {
    pub fn encode(&self) -> Vec<u8> {
        match self {
            SnmpValue::Integer(v) => encode_integer(*v),
            SnmpValue::OctetString(b) => encode_octet_string(b),
            SnmpValue::Null => vec![0x05, 0x00],
            SnmpValue::Oid(arcs) => encode_oid(arcs).unwrap_or_else(|_| vec![0x06, 0x00]),
            SnmpValue::IpAddress(b) => encode_tlv(0x40, b),
            SnmpValue::Counter32(v) => encode_unsigned_tagged(0x41, *v as u64),
            SnmpValue::Gauge32(v) => encode_unsigned_tagged(0x42, *v as u64),
            SnmpValue::TimeTicks(v) => encode_unsigned_tagged(0x43, *v as u64),
            SnmpValue::Opaque(b) => encode_tlv(0x44, b),
            SnmpValue::Counter64(v) => encode_unsigned_tagged(0x46, *v),
            SnmpValue::NoSuchObject => vec![0x80, 0x00],
            SnmpValue::NoSuchInstance => vec![0x81, 0x00],
            SnmpValue::EndOfMibView => vec![0x82, 0x00],
        }
    }

    pub fn decode(tag: u8, content: &[u8]) -> Result<SnmpValue, String> {
        Ok(match tag {
            0x02 => SnmpValue::Integer(decode_i64(content)?),
            0x04 => SnmpValue::OctetString(content.to_vec()),
            0x05 => SnmpValue::Null,
            0x06 => SnmpValue::Oid(decode_oid_content(content)?),
            0x40 => {
                if content.len() != 4 {
                    return Err("invalid IpAddress length".to_string());
                }
                SnmpValue::IpAddress([content[0], content[1], content[2], content[3]])
            }
            0x41 => SnmpValue::Counter32(decode_u64(content)? as u32),
            0x42 => SnmpValue::Gauge32(decode_u64(content)? as u32),
            0x43 => SnmpValue::TimeTicks(decode_u64(content)? as u32),
            0x44 => SnmpValue::Opaque(content.to_vec()),
            0x46 => SnmpValue::Counter64(decode_u64(content)?),
            0x80 => SnmpValue::NoSuchObject,
            0x81 => SnmpValue::NoSuchInstance,
            0x82 => SnmpValue::EndOfMibView,
            other => return Err(format!("unsupported SNMP value tag 0x{:02x}", other)),
        })
    }

    pub fn type_name(&self) -> &'static str {
        match self {
            SnmpValue::Integer(_) => "Integer",
            SnmpValue::OctetString(_) => "OctetString",
            SnmpValue::Null => "Null",
            SnmpValue::Oid(_) => "OID",
            SnmpValue::IpAddress(_) => "IpAddress",
            SnmpValue::Counter32(_) => "Counter32",
            SnmpValue::Gauge32(_) => "Gauge32",
            SnmpValue::TimeTicks(_) => "TimeTicks",
            SnmpValue::Opaque(_) => "Opaque",
            SnmpValue::Counter64(_) => "Counter64",
            SnmpValue::NoSuchObject => "NoSuchObject",
            SnmpValue::NoSuchInstance => "NoSuchInstance",
            SnmpValue::EndOfMibView => "EndOfMibView",
        }
    }

    pub fn is_exception(&self) -> bool {
        matches!(
            self,
            SnmpValue::NoSuchObject | SnmpValue::NoSuchInstance | SnmpValue::EndOfMibView
        )
    }

    pub fn display(&self) -> String {
        match self {
            SnmpValue::Integer(v) => v.to_string(),
            SnmpValue::OctetString(bytes) => display_octets(bytes),
            SnmpValue::Null => "NULL".to_string(),
            SnmpValue::Oid(arcs) => {
                if arcs.is_empty() {
                    String::new()
                } else {
                    oid_string(arcs)
                }
            }
            SnmpValue::IpAddress(b) => format!("{}.{}.{}.{}", b[0], b[1], b[2], b[3]),
            SnmpValue::Counter32(v) | SnmpValue::Gauge32(v) | SnmpValue::TimeTicks(v) => v.to_string(),
            SnmpValue::Opaque(bytes) => format!("0x{}", hex(bytes)),
            SnmpValue::Counter64(v) => v.to_string(),
            SnmpValue::NoSuchObject => "No Such Object".to_string(),
            SnmpValue::NoSuchInstance => "No Such Instance".to_string(),
            SnmpValue::EndOfMibView => "End of MIB View".to_string(),
        }
    }
}

fn display_octets(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        if s.chars().all(|c| !c.is_control() || c == '\n' || c == '\r' || c == '\t') {
            let trimmed = s.trim_end_matches('\0');
            if trimmed == s {
                return s.to_string();
            }
        }
    }
    format!("0x{}", hex(bytes))
}

// ---------------------------------------------------------------------------
// PDU / message structures
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct Pdu {
    pub tag: u8,
    pub request_id: i64,
    pub error_status: i64,
    pub error_index: i64,
    pub varbinds: Vec<(Vec<u32>, SnmpValue)>,
}

#[derive(Clone, Debug)]
pub struct ScopedPdu {
    pub context_engine_id: Vec<u8>,
    pub context_name: Vec<u8>,
    pub pdu: Pdu,
}

#[derive(Clone, Debug, Default)]
pub struct UsmParams {
    pub engine_id: Vec<u8>,
    pub engine_boots: i64,
    pub engine_time: i64,
    pub username: Vec<u8>,
    pub auth_params: Vec<u8>,
    pub priv_params: Vec<u8>,
}

#[derive(Clone, Debug)]
pub struct V3Raw {
    pub msg_id: i64,
    pub max_size: i64,
    pub flags: u8,
    pub security_model: i64,
    pub usm: UsmParams,
    pub auth_range: Option<(usize, usize)>,
    pub msg_data_tag: u8,
    pub msg_data_content: Vec<u8>,
    pub msg_data_tlv: Vec<u8>,
}

#[derive(Clone, Debug)]
pub struct CommunityPacket {
    pub version: i64,
    pub community: Vec<u8>,
    pub pdu_tag: u8,
    pub pdu_content: Vec<u8>,
}

fn tlv_children<'a>(data: &'a [u8], tlv: &Tlv<'a>) -> Result<Vec<Tlv<'a>>, String> {
    parse_children(data, tlv.content_start, tlv.content_start + tlv.content.len())
}

pub fn parse_pdu_content(tag: u8, content: &[u8]) -> Result<Pdu, String> {
    if tag == 0xA4 {
        return Err("SNMPv1 Trap PDU requires the trap decoder".to_string());
    }
    let mut pos = 0usize;
    let mut children: Vec<Tlv> = Vec::new();
    while pos < content.len() {
        children.push(read_tlv(content, &mut pos)?);
    }
    if children.len() < 4 {
        return Err("PDU too short".to_string());
    }
    let request_id = decode_i64(children[0].content)?;
    let error_status = decode_i64(children[1].content)?;
    let error_index = decode_i64(children[2].content)?;
    let vb_tlv = &children[3];
    if vb_tlv.tag != 0x30 {
        return Err("varbind list is not a sequence".to_string());
    }
    let mut varbinds = Vec::new();
    for item in parse_children(content, vb_tlv.content_start, vb_tlv.content_start + vb_tlv.content.len())? {
        if item.tag != 0x30 {
            return Err("varbind is not a sequence".to_string());
        }
        let fields = parse_children(content, item.content_start, item.content_start + item.content.len())?;
        if fields.len() < 2 {
            return Err("varbind missing name/value".to_string());
        }
        if fields[0].tag != 0x06 {
            return Err("varbind name is not an OID".to_string());
        }
        let oid = decode_oid_content(fields[0].content)?;
        let value = SnmpValue::decode(fields[1].tag, fields[1].content)?;
        varbinds.push((oid, value));
    }
    Ok(Pdu { tag, request_id, error_status, error_index, varbinds })
}

pub fn encode_pdu(
    tag: u8,
    request_id: i64,
    field1: i64,
    field2: i64,
    varbinds: &[(Vec<u32>, SnmpValue)],
) -> Result<Vec<u8>, String> {
    let mut items = Vec::new();
    for (oid, value) in varbinds {
        items.push(encode_sequence(&[encode_oid(oid)?, value.encode()]));
    }
    let vb_list = encode_sequence(&items);
    Ok(encode_tlv(
        tag,
        &concat(&[
            encode_integer(request_id),
            encode_integer(field1),
            encode_integer(field2),
            vb_list,
        ]),
    ))
}

pub fn parse_scoped_pdu(data: &[u8]) -> Result<ScopedPdu, String> {
    let mut pos = 0usize;
    let seq = read_tlv(data, &mut pos)?;
    if seq.tag != 0x30 {
        return Err("scopedPDU is not a sequence".to_string());
    }
    let children = tlv_children(data, &seq)?;
    if children.len() < 3 {
        return Err("scopedPDU too short".to_string());
    }
    if children[0].tag != 0x04 || children[1].tag != 0x04 {
        return Err("scopedPDU context fields are not octet strings".to_string());
    }
    let pdu_tag = children[2].tag;
    let pdu = parse_pdu_content(pdu_tag, children[2].content)?;
    Ok(ScopedPdu {
        context_engine_id: children[0].content.to_vec(),
        context_name: children[1].content.to_vec(),
        pdu,
    })
}

pub fn parse_community_packet(data: &[u8]) -> Result<CommunityPacket, String> {
    let mut pos = 0usize;
    let outer = read_tlv(data, &mut pos)?;
    if outer.tag != 0x30 {
        return Err("SNMP message is not a sequence".to_string());
    }
    let children = tlv_children(data, &outer)?;
    if children.len() < 3 {
        return Err("SNMP message too short".to_string());
    }
    if children[0].tag != 0x02 || children[1].tag != 0x04 {
        return Err("unexpected SNMP message header".to_string());
    }
    let version = decode_i64(children[0].content)?;
    if version != 0 && version != 1 {
        return Err(format!("not an SNMPv1/v2c message (version {})", version));
    }
    let pdu_tag = children[2].tag;
    if !(0xA0..=0xA8).contains(&pdu_tag) {
        return Err("unexpected PDU tag".to_string());
    }
    Ok(CommunityPacket {
        version,
        community: children[1].content.to_vec(),
        pdu_tag,
        pdu_content: children[2].content.to_vec(),
    })
}

pub fn parse_v3_raw(data: &[u8]) -> Result<V3Raw, String> {
    let mut pos = 0usize;
    let outer = read_tlv(data, &mut pos)?;
    if outer.tag != 0x30 {
        return Err("SNMPv3 message is not a sequence".to_string());
    }
    let children = tlv_children(data, &outer)?;
    if children.len() < 4 {
        return Err("SNMPv3 message too short".to_string());
    }
    if children[0].tag != 0x02 || decode_i64(children[0].content)? != 3 {
        return Err("not an SNMPv3 message".to_string());
    }
    if children[1].tag != 0x30 {
        return Err("SNMPv3 global data is not a sequence".to_string());
    }
    let g = tlv_children(data, &children[1])?;
    if g.len() < 4 {
        return Err("SNMPv3 global data too short".to_string());
    }
    let msg_id = decode_i64(g[0].content)?;
    let max_size = decode_i64(g[1].content)?;
    if g[2].tag != 0x04 || g[2].content.is_empty() {
        return Err("SNMPv3 msgFlags missing".to_string());
    }
    let flags = g[2].content[0];
    let security_model = decode_i64(g[3].content)?;
    if children[2].tag != 0x04 {
        return Err("SNMPv3 security parameters must be an octet string".to_string());
    }
    let usm_children = tlv_children(data, &children[2])?;
    if usm_children.is_empty() || usm_children[0].tag != 0x30 {
        return Err("SNMPv3 USM security parameters are not a sequence".to_string());
    }
    let u = tlv_children(data, &usm_children[0])?;
    if u.len() < 6 {
        return Err("SNMPv3 USM parameters too short".to_string());
    }
    if u[0].tag != 0x04
        || u[1].tag != 0x02
        || u[2].tag != 0x02
        || u[3].tag != 0x04
        || u[4].tag != 0x04
        || u[5].tag != 0x04
    {
        return Err("SNMPv3 USM parameter types are invalid".to_string());
    }
    let usm = UsmParams {
        engine_id: u[0].content.to_vec(),
        engine_boots: decode_i64(u[1].content)?,
        engine_time: decode_i64(u[2].content)?,
        username: u[3].content.to_vec(),
        auth_params: u[4].content.to_vec(),
        priv_params: u[5].content.to_vec(),
    };
    let auth_range = Some((u[4].content_start, u[4].content.len()));
    let msg_data = &children[3];
    let msg_data_tag = msg_data.tag;
    let msg_data_content = msg_data.content.to_vec();
    let msg_data_tlv = data[msg_data.start..msg_data.start + msg_data.total_len].to_vec();
    Ok(V3Raw {
        msg_id,
        max_size,
        flags,
        security_model,
        usm,
        auth_range,
        msg_data_tag,
        msg_data_content,
        msg_data_tlv,
    })
}

// ---------------------------------------------------------------------------
// USM crypto
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AuthAlg {
    Md5,
    Sha1,
    Sha224,
    Sha256,
    Sha384,
    Sha512,
}

impl AuthAlg {
    pub fn parse(name: &str) -> Result<Self, String> {
        let n = name.to_ascii_uppercase().replace(['-', '_', ' '], "");
        match n.as_str() {
            "MD5" | "HMACMD596" => Ok(AuthAlg::Md5),
            "SHA" | "SHA1" | "HMACSHA96" | "HMACSHA196" => Ok(AuthAlg::Sha1),
            "SHA224" => Ok(AuthAlg::Sha224),
            "SHA256" | "SHA2" | "SHA2256" => Ok(AuthAlg::Sha256),
            "SHA384" => Ok(AuthAlg::Sha384),
            "SHA512" | "SHA2512" => Ok(AuthAlg::Sha512),
            other => Err(format!("unsupported authentication protocol '{}'", other)),
        }
    }

    pub fn digest(self, data: &[u8]) -> Vec<u8> {
        match self {
            AuthAlg::Md5 => Md5::digest(data).to_vec(),
            AuthAlg::Sha1 => Sha1::digest(data).to_vec(),
            AuthAlg::Sha224 => Sha224::digest(data).to_vec(),
            AuthAlg::Sha256 => Sha256::digest(data).to_vec(),
            AuthAlg::Sha384 => Sha384::digest(data).to_vec(),
            AuthAlg::Sha512 => Sha512::digest(data).to_vec(),
        }
    }

    /// Number of octets in msgAuthenticationParameters.
    pub fn param_len(self) -> usize {
        match self {
            AuthAlg::Md5 | AuthAlg::Sha1 => 12,
            AuthAlg::Sha224 => 16,
            AuthAlg::Sha256 => 24,
            AuthAlg::Sha384 => 32,
            AuthAlg::Sha512 => 48,
        }
    }
}

pub fn hmac_full(alg: AuthAlg, key: &[u8], data: &[u8]) -> Vec<u8> {
    macro_rules! calc {
        ($h:ty) => {{
            let mut mac = <Hmac<$h> as Mac>::new_from_slice(key).expect("hmac accepts any key length");
            mac.update(data);
            mac.finalize().into_bytes().to_vec()
        }};
    }
    match alg {
        AuthAlg::Md5 => calc!(Md5),
        AuthAlg::Sha1 => calc!(Sha1),
        AuthAlg::Sha224 => calc!(Sha224),
        AuthAlg::Sha256 => calc!(Sha256),
        AuthAlg::Sha384 => calc!(Sha384),
        AuthAlg::Sha512 => calc!(Sha512),
    }
}

pub fn hmac_trunc(alg: AuthAlg, key: &[u8], data: &[u8]) -> Vec<u8> {
    let full = hmac_full(alg, key, data);
    let n = alg.param_len();
    full.into_iter().take(n).collect()
}

fn password_to_key(password: &str, alg: AuthAlg) -> Vec<u8> {
    let pass = password.as_bytes();
    if pass.is_empty() {
        return Vec::new();
    }
    const LEN: usize = 1_048_576;
    let mut buf = vec![0u8; LEN];
    let mut i = 0usize;
    while i < LEN {
        let n = std::cmp::min(pass.len(), LEN - i);
        buf[i..i + n].copy_from_slice(&pass[..n]);
        i += n;
    }
    alg.digest(&buf)
}

/// Password-to-key + localization (RFC 3414 section 2.6 / RFC 7860).
pub fn localized_key(password: &str, engine_id: &[u8], alg: AuthAlg) -> Vec<u8> {
    let ku = password_to_key(password, alg);
    if ku.is_empty() {
        return Vec::new();
    }
    let mut buf = Vec::with_capacity(ku.len() * 2 + engine_id.len());
    buf.extend_from_slice(&ku);
    buf.extend_from_slice(engine_id);
    buf.extend_from_slice(&ku);
    alg.digest(&buf)
}

pub fn usm_localized_key(password: &str, engine_id: &[u8], protocol: &str) -> Result<Vec<u8>, String> {
    let alg = AuthAlg::parse(protocol)?;
    Ok(localized_key(password, engine_id, alg))
}

/// HMAC over the whole message with msgAuthenticationParameters zeroed.
pub fn compute_auth(raw: &[u8], auth_range: (usize, usize), key: &[u8], alg: AuthAlg) -> Vec<u8> {
    let (start, len) = auth_range;
    if start + len > raw.len() {
        return Vec::new();
    }
    let mut copy = raw.to_vec();
    for b in &mut copy[start..start + len] {
        *b = 0;
    }
    hmac_trunc(alg, key, &copy)
}

pub fn verify_auth(
    raw: &[u8],
    auth_range: (usize, usize),
    key: &[u8],
    alg: AuthAlg,
    received: &[u8],
) -> bool {
    if received.len() != alg.param_len() || received.len() != auth_range.1 {
        return false;
    }
    let expected = compute_auth(raw, auth_range, key, alg);
    expected.len() == received.len() && expected == received
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PrivProto {
    Des,
    Aes128,
    Aes256,
}

impl PrivProto {
    pub fn parse(name: &str) -> Result<Self, String> {
        let n = name.to_ascii_uppercase().replace(['-', '_', ' '], "");
        match n.as_str() {
            "DES" | "DESCBC" => Ok(PrivProto::Des),
            "AES" | "AES128" => Ok(PrivProto::Aes128),
            "AES192" => Err("AES-192 privacy is not supported; choose DES, AES128 or AES256".to_string()),
            "AES256" => Ok(PrivProto::Aes256),
            other => Err(format!("unsupported privacy protocol '{}'", other)),
        }
    }

    pub fn key_len(self) -> usize {
        match self {
            PrivProto::Des => 16,
            PrivProto::Aes128 => 16,
            PrivProto::Aes256 => 32,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SecurityLevel {
    NoAuthNoPriv,
    AuthNoPriv,
    AuthPriv,
}

impl SecurityLevel {
    pub fn parse(name: &str) -> Result<Self, String> {
        let n = name.to_ascii_lowercase().replace(['-', '_', ' '], "");
        match n.as_str() {
            "noauthnopriv" | "none" | "" => Ok(SecurityLevel::NoAuthNoPriv),
            "authnopriv" => Ok(SecurityLevel::AuthNoPriv),
            "authpriv" => Ok(SecurityLevel::AuthPriv),
            other => Err(format!("unsupported security level '{}'", other)),
        }
    }
    pub fn needs_auth(self) -> bool {
        matches!(self, SecurityLevel::AuthNoPriv | SecurityLevel::AuthPriv)
    }
    pub fn needs_priv(self) -> bool {
        matches!(self, SecurityLevel::AuthPriv)
    }
}

fn des_encrypt_block(key: &[u8], iv: &[u8; 8], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    if key.len() < 8 {
        return Err("DES privacy key is too short".to_string());
    }
    let cipher = Des::new_from_slice(&key[..8]).map_err(|_| "invalid DES key".to_string())?;
    let mut prev = *iv;
    let mut out = Vec::with_capacity(plaintext.len());
    for chunk in plaintext.chunks(8) {
        let mut block = [0u8; 8];
        for (i, b) in chunk.iter().enumerate() {
            block[i] = *b ^ prev[i];
        }
        let mut ga = GenericArray::<u8, _>::clone_from_slice(&block);
        cipher.encrypt_block(&mut ga);
        out.extend_from_slice(ga.as_slice());
        prev.copy_from_slice(ga.as_slice());
    }
    Ok(out)
}

fn des_decrypt_block(key: &[u8], iv: &[u8; 8], ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    if key.len() < 8 {
        return Err("DES privacy key is too short".to_string());
    }
    let cipher = Des::new_from_slice(&key[..8]).map_err(|_| "invalid DES key".to_string())?;
    let mut prev = *iv;
    let mut out = Vec::with_capacity(ciphertext.len());
    for chunk in ciphertext.chunks(8) {
        if chunk.len() < 8 {
            return Err("DES ciphertext is not block aligned".to_string());
        }
        let mut ga = GenericArray::<u8, _>::clone_from_slice(chunk);
        let ct = ga.clone();
        cipher.decrypt_block(&mut ga);
        for (i, b) in ga.as_slice().iter().enumerate() {
            out.push(b ^ prev[i]);
        }
        prev.copy_from_slice(ct.as_slice());
    }
    Ok(out)
}

fn cfb_encrypt<C>(cipher: &C, iv: &[u8; 16], plaintext: &[u8]) -> Vec<u8>
where
    C: BlockEncrypt<BlockSize = U16>,
{
    let mut shift = *iv;
    let mut out = Vec::with_capacity(plaintext.len());
    let mut pos = 0usize;
    while pos < plaintext.len() {
        let mut ks = GenericArray::<u8, U16>::clone_from_slice(&shift);
        cipher.encrypt_block(&mut ks);
        let n = std::cmp::min(16, plaintext.len() - pos);
        let mut ct = [0u8; 16];
        for i in 0..n {
            ct[i] = plaintext[pos + i] ^ ks[i];
            out.push(ct[i]);
        }
        if n == 16 {
            shift = ct;
        }
        pos += n;
    }
    out
}

fn cfb_decrypt<C>(cipher: &C, iv: &[u8; 16], ciphertext: &[u8]) -> Vec<u8>
where
    C: BlockEncrypt<BlockSize = U16>,
{
    let mut shift = *iv;
    let mut out = Vec::with_capacity(ciphertext.len());
    let mut pos = 0usize;
    while pos < ciphertext.len() {
        let mut ks = GenericArray::<u8, U16>::clone_from_slice(&shift);
        cipher.encrypt_block(&mut ks);
        let n = std::cmp::min(16, ciphertext.len() - pos);
        let mut block = [0u8; 16];
        for i in 0..n {
            block[i] = ciphertext[pos + i] ^ ks[i];
            out.push(block[i]);
        }
        if n == 16 {
            shift.copy_from_slice(&ciphertext[pos..pos + 16]);
        }
        pos += n;
    }
    out
}

pub fn privacy_encrypt(
    proto: PrivProto,
    key: &[u8],
    plaintext: &[u8],
    boots: u32,
    time: u32,
    salt: &[u8; 8],
) -> Result<Vec<u8>, String> {
    if key.len() < proto.key_len() {
        return Err(format!(
            "privacy key is too short for {:?} ({} bytes, need {})",
            proto,
            key.len(),
            proto.key_len()
        ));
    }
    match proto {
        PrivProto::Des => {
            let pre_key = &key[..8];
            let pre_iv = &key[8..16];
            let mut iv = [0u8; 8];
            for i in 0..8 {
                iv[i] = pre_iv[i] ^ salt[i];
            }
            let mut padded = plaintext.to_vec();
            while padded.len() % 8 != 0 {
                padded.push(0);
            }
            des_encrypt_block(pre_key, &iv, &padded)
        }
        PrivProto::Aes128 | PrivProto::Aes256 => {
            let mut iv = [0u8; 16];
            iv[..4].copy_from_slice(&boots.to_be_bytes());
            iv[4..8].copy_from_slice(&time.to_be_bytes());
            iv[8..16].copy_from_slice(salt);
            if proto == PrivProto::Aes128 {
                let cipher = Aes128::new_from_slice(&key[..16])
                    .map_err(|_| "invalid AES-128 key".to_string())?;
                Ok(cfb_encrypt(&cipher, &iv, plaintext))
            } else {
                let cipher = Aes256::new_from_slice(&key[..32])
                    .map_err(|_| "invalid AES-256 key".to_string())?;
                Ok(cfb_encrypt(&cipher, &iv, plaintext))
            }
        }
    }
}

pub fn privacy_decrypt(
    proto: PrivProto,
    key: &[u8],
    ciphertext: &[u8],
    boots: u32,
    time: u32,
    priv_params: &[u8],
) -> Result<Vec<u8>, String> {
    if key.len() < proto.key_len() {
        return Err(format!(
            "privacy key is too short for {:?} ({} bytes, need {})",
            proto,
            key.len(),
            proto.key_len()
        ));
    }
    if priv_params.len() != 8 {
        return Err("SNMPv3 privacy parameters must be 8 octets".to_string());
    }
    match proto {
        PrivProto::Des => {
            let pre_key = &key[..8];
            let pre_iv = &key[8..16];
            let mut iv = [0u8; 8];
            for i in 0..8 {
                iv[i] = pre_iv[i] ^ priv_params[i];
            }
            des_decrypt_block(pre_key, &iv, ciphertext)
        }
        PrivProto::Aes128 | PrivProto::Aes256 => {
            let mut iv = [0u8; 16];
            iv[..4].copy_from_slice(&boots.to_be_bytes());
            iv[4..8].copy_from_slice(&time.to_be_bytes());
            iv[8..16].copy_from_slice(priv_params);
            if proto == PrivProto::Aes128 {
                let cipher = Aes128::new_from_slice(&key[..16])
                    .map_err(|_| "invalid AES-128 key".to_string())?;
                Ok(cfb_decrypt(&cipher, &iv, ciphertext))
            } else {
                let cipher = Aes256::new_from_slice(&key[..32])
                    .map_err(|_| "invalid AES-256 key".to_string())?;
                Ok(cfb_decrypt(&cipher, &iv, ciphertext))
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

struct Transport {
    socket: UdpSocket,
    addr: SocketAddr,
    timeout: Duration,
    retries: u32,
    endpoint: String,
}

impl Transport {
    fn new(config: &SnmpConfig) -> Result<Self, String> {
        let host = config.host.trim();
        if host.is_empty() {
            return Err("target host is empty".to_string());
        }
        let port = if config.port == 0 { 161 } else { config.port };
        let addr = (host, port)
            .to_socket_addrs()
            .map_err(|e| format!("failed to resolve '{}:{}': {}", host, port, e))?
            .next()
            .ok_or_else(|| format!("no address found for '{}:{}'", host, port))?;
        let bind_addr = if addr.is_ipv6() { "[::]:0" } else { "0.0.0.0:0" };
        let socket = UdpSocket::bind(bind_addr)
            .map_err(|e| format!("failed to open UDP socket: {}", e))?;
        socket
            .connect(addr)
            .map_err(|e| format!("failed to connect UDP socket: {}", e))?;
        let timeout_ms = if config.timeout_ms == 0 { 3000 } else { config.timeout_ms };
        Ok(Transport {
            socket,
            addr,
            timeout: Duration::from_millis(timeout_ms.clamp(50, 120_000)),
            retries: config.retries.min(10),
            endpoint: format!("{}:{}", host, port),
        })
    }

    fn exchange_raw<F>(&self, data: &[u8], accept: F) -> Result<Vec<u8>, String>
    where
        F: Fn(&[u8]) -> bool,
    {
        let mut buf = vec![0u8; 65535];
        for _attempt in 0..=self.retries {
            self.socket
                .send(data)
                .map_err(|e| format!("UDP send to {} failed: {}", self.addr, e))?;
            let deadline = Instant::now() + self.timeout;
            loop {
                let now = Instant::now();
                if now >= deadline {
                    break;
                }
                let remain = deadline.saturating_duration_since(now);
                let _ = self.socket.set_read_timeout(Some(remain.max(Duration::from_millis(10))));
                match self.socket.recv(&mut buf) {
                    Ok(n) => {
                        if n > 0 && accept(&buf[..n]) {
                            return Ok(buf[..n].to_vec());
                        }
                    }
                    Err(e) => {
                        let kind = e.kind();
                        if kind == std::io::ErrorKind::TimedOut
                            || kind == std::io::ErrorKind::WouldBlock
                        {
                            break;
                        }
                        if kind == std::io::ErrorKind::ConnectionReset
                            || kind == std::io::ErrorKind::ConnectionRefused
                        {
                            std::thread::sleep(Duration::from_millis(30));
                            if Instant::now() >= deadline {
                                break;
                            }
                            continue;
                        }
                        return Err(format!("UDP receive failed: {}", e));
                    }
                }
            }
        }
        Err(format!(
            "SNMP request to {} timed out after {} attempt(s) of {} ms",
            self.endpoint,
            self.retries + 1,
            self.timeout.as_millis()
        ))
    }
}

// ---------------------------------------------------------------------------
// SNMP client
// ---------------------------------------------------------------------------

static V3_ENGINE_CACHE: OnceLock<Mutex<HashMap<String, V3Engine>>> = OnceLock::new();

#[derive(Clone)]
struct V3Engine {
    id: Vec<u8>,
    boots: u32,
    time: u32,
    updated: Instant,
}

fn engine_cache() -> &'static Mutex<HashMap<String, V3Engine>> {
    V3_ENGINE_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

struct SnmpClient {
    config: SnmpConfig,
    version: String,
    transport: Transport,
    request_id: i64,
    msg_id: i64,
    salt_counter: u64,
    v3_engine: Option<V3Engine>,
    cached_key_engine: Vec<u8>,
    cached_auth_key: Option<Vec<u8>>,
    cached_priv_key: Option<Vec<u8>>,
    cached_key_alg: Option<AuthAlg>,
}

impl SnmpClient {
    fn new(config: &SnmpConfig) -> Result<Self, String> {
        let version = config.version.trim().to_ascii_lowercase();
        let version = match version.as_str() {
            "v1" | "1" | "snmpv1" => "v1".to_string(),
            "v2" | "v2c" | "2" | "snmpv2c" | "" => "v2c".to_string(),
            "v3" | "3" | "snmpv3" => "v3".to_string(),
            other => return Err(format!("unsupported SNMP version '{}'", other)),
        };
        if version == "v1" || version == "v2c" {
            if config.host.trim().is_empty() {
                return Err("target host is empty".to_string());
            }
        } else {
            let level = SecurityLevel::parse(&config.security_level)?;
            if config.username.trim().is_empty() {
                return Err("SNMPv3 username is required".to_string());
            }
            if level.needs_auth() && config.auth_password.is_empty() {
                return Err("SNMPv3 authentication password is required for this security level".to_string());
            }
            if level.needs_priv() && config.priv_password.is_empty() {
                return Err("SNMPv3 privacy password is required for authPriv".to_string());
            }
            let auth_alg = AuthAlg::parse(&config.auth_protocol)?;
            if level.needs_priv() {
                let priv_proto = PrivProto::parse(&config.priv_protocol)?;
                if priv_proto == PrivProto::Aes256 && alg_output_len(auth_alg) < 32 {
                    return Err(
                        "AES-256 privacy requires SHA-256 or SHA-512 authentication protocol".to_string()
                    );
                }
            }
        }
        let transport = Transport::new(config)?;
        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x1234_5678);
        Ok(SnmpClient {
            config: config.clone(),
            version,
            transport,
            request_id: ((seed & 0x3fff_ffff) as i64) | 1,
            msg_id: 1,
            salt_counter: seed,
            v3_engine: None,
            cached_key_engine: Vec::new(),
            cached_auth_key: None,
            cached_priv_key: None,
            cached_key_alg: None,
        })
    }

    fn next_request_id(&mut self) -> i64 {
        let v = self.request_id;
        self.request_id = if self.request_id >= 0x7fff_fffe { 1 } else { self.request_id + 1 };
        v
    }

    fn next_msg_id(&mut self) -> i64 {
        let v = self.msg_id;
        self.msg_id = if self.msg_id >= 0x7fff_fffe { 1 } else { self.msg_id + 1 };
        v
    }

    fn next_salt(&mut self, boots: u32, proto: PrivProto) -> [u8; 8] {
        let c = self.salt_counter;
        self.salt_counter = self.salt_counter.wrapping_add(1);
        match proto {
            PrivProto::Des => {
                let mut salt = [0u8; 8];
                salt[..4].copy_from_slice(&boots.to_be_bytes());
                salt[4..].copy_from_slice(&(c as u32).to_be_bytes());
                salt
            }
            _ => c.to_be_bytes(),
        }
    }

    fn endpoint(&self) -> String {
        self.transport.endpoint.clone()
    }

    fn check_error(&self, pdu: &Pdu) -> Result<(), String> {
        if pdu.error_status == 0 {
            return Ok(());
        }
        let name = error_status_name(pdu.error_status);
        let detail = if pdu.error_index > 0 && (pdu.error_index as usize) <= pdu.varbinds.len() {
            let idx = (pdu.error_index as usize) - 1;
            let (oid, _) = &pdu.varbinds[idx];
            format!(" at index {} ({})", pdu.error_index, oid_string(oid))
        } else {
            String::new()
        };
        Err(format!("SNMP error {}: {}{}", pdu.error_status, name, detail))
    }

    fn exchange(
        &mut self,
        pdu_tag: u8,
        field1: i64,
        field2: i64,
        varbinds: &[(Vec<u32>, SnmpValue)],
    ) -> Result<Pdu, String> {
        if self.version == "v3" {
            self.exchange_v3(pdu_tag, field1, field2, varbinds)
        } else {
            self.exchange_v1v2(pdu_tag, field1, field2, varbinds)
        }
    }

    fn exchange_v1v2(
        &mut self,
        pdu_tag: u8,
        field1: i64,
        field2: i64,
        varbinds: &[(Vec<u32>, SnmpValue)],
    ) -> Result<Pdu, String> {
        let request_id = self.next_request_id();
        let pdu = encode_pdu(pdu_tag, request_id, field1, field2, varbinds)?;
        let version_num: i64 = if self.version == "v1" { 0 } else { 1 };
        let community = self.config.community.as_bytes().to_vec();
        let message = encode_sequence(&[
            encode_integer(version_num),
            encode_octet_string(&community),
            pdu,
        ]);
        let expected_community = community.clone();
        let raw = self.transport.exchange_raw(&message, |data| {
            match parse_community_packet(data) {
                Ok(pkt) => {
                    pkt.version == version_num
                        && pkt.community == expected_community
                        && pkt.pdu_tag == 0xA2
                        && parse_pdu_content(pkt.pdu_tag, &pkt.pdu_content)
                            .map(|p| p.request_id == request_id)
                            .unwrap_or(false)
                }
                Err(_) => false,
            }
        })?;
        let pkt = parse_community_packet(&raw)?;
        if pkt.version != version_num {
            return Err("SNMP response version mismatch".to_string());
        }
        if pkt.community != community {
            return Err("SNMP response community mismatch".to_string());
        }
        if pkt.pdu_tag != 0xA2 {
            return Err(format!("unexpected response PDU tag 0x{:02x}", pkt.pdu_tag));
        }
        let response = parse_pdu_content(pkt.pdu_tag, &pkt.pdu_content)?;
        if response.request_id != request_id {
            return Err("SNMP response request-id mismatch".to_string());
        }
        self.check_error(&response)?;
        Ok(response)
    }

    fn exchange_v3(
        &mut self,
        pdu_tag: u8,
        field1: i64,
        field2: i64,
        varbinds: &[(Vec<u32>, SnmpValue)],
    ) -> Result<Pdu, String> {
        let level = SecurityLevel::parse(&self.config.security_level)?;
        let auth_alg = AuthAlg::parse(&self.config.auth_protocol)?;
        let priv_proto = PrivProto::parse(&self.config.priv_protocol)?;
        self.ensure_v3_engine()?;

        let mut time_sync_attempts = 0usize;
        let mut rediscover_attempts = 0usize;

        loop {
            let engine = self
                .v3_engine
                .clone()
                .ok_or_else(|| "SNMPv3 engine discovery failed".to_string())?;
            let elapsed = engine.updated.elapsed().as_secs().min(u32::MAX as u64) as u32;
            let boots = engine.boots;
            let time = engine.time.saturating_add(elapsed).min(0x7fff_ffff);

            let request_id = self.next_request_id();
            let msg_id = self.next_msg_id();
            let pdu = encode_pdu(pdu_tag, request_id, field1, field2, varbinds)?;

            let context_engine_id: Vec<u8> = if self.config.context_engine_id.trim().is_empty() {
                engine.id.clone()
            } else {
                let cleaned = self.config.context_engine_id.trim().trim_start_matches("0x");
                from_hex(cleaned).map_err(|e| format!("invalid contextEngineID hex: {}", e))?
            };
            let scoped = encode_sequence(&[
                encode_octet_string(&context_engine_id),
                encode_octet_string(self.config.context_name.as_bytes()),
                pdu,
            ]);

            let (auth_key, priv_key) = self.derive_v3_keys(&engine.id, level, auth_alg, priv_proto)?;

            let (msg_data, priv_params) = if level.needs_priv() {
                let pk = priv_key.as_ref().ok_or_else(|| "missing privacy key".to_string())?;
                let salt = self.next_salt(boots, priv_proto);
                let ct = privacy_encrypt(priv_proto, pk, &scoped, boots, time, &salt)?;
                (encode_octet_string(&ct), salt.to_vec())
            } else {
                (scoped.clone(), Vec::new())
            };

            let flags: u8 = 0x04
                | if level.needs_auth() { 0x01 } else { 0 }
                | if level.needs_priv() { 0x02 } else { 0 };
            let auth_placeholder_len = if level.needs_auth() { auth_alg.param_len() } else { 0 };
            let auth_zeros = vec![0u8; auth_placeholder_len];
            let usm = encode_sequence(&[
                encode_octet_string(&engine.id),
                encode_integer(boots as i64),
                encode_integer(time as i64),
                encode_octet_string(self.config.username.as_bytes()),
                encode_octet_string(&auth_zeros),
                encode_octet_string(&priv_params),
            ]);
            let global = encode_sequence(&[
                encode_integer(msg_id),
                encode_integer(65507),
                encode_octet_string(&[flags]),
                encode_integer(3),
            ]);
            let mut whole = encode_sequence(&[
                encode_integer(3),
                global,
                encode_octet_string(&usm),
                msg_data,
            ]);

            if level.needs_auth() {
                let key = auth_key.as_ref().ok_or_else(|| "missing authentication key".to_string())?;
                let parsed = parse_v3_raw(&whole)?;
                let range = parsed
                    .auth_range
                    .ok_or_else(|| "unable to locate authentication parameters".to_string())?;
                let mac = compute_auth(&whole, range, key, auth_alg);
                if mac.len() < range.1 {
                    return Err("authentication digest is shorter than expected".to_string());
                }
                whole[range.0..range.0 + range.1].copy_from_slice(&mac[..range.1]);
            }

            let raw_response = self.transport.exchange_raw(&whole, |data| {
                match parse_v3_raw(data) {
                    Ok(r) => r.security_model == 3 && r.msg_id == msg_id,
                    Err(_) => false,
                }
            })?;
            let parsed = parse_v3_raw(&raw_response)?;
            if parsed.security_model != 3 {
                return Err(format!("unexpected SNMPv3 security model {}", parsed.security_model));
            }
            if parsed.msg_id != msg_id {
                return Err("SNMPv3 response msgID mismatch".to_string());
            }

            let resp_auth = parsed.flags & 0x01 != 0;
            let resp_priv = parsed.flags & 0x02 != 0;
            let resp_engine_id = parsed.usm.engine_id.clone();

            if resp_auth {
                let range = parsed
                    .auth_range
                    .ok_or_else(|| "SNMPv3 response has no authentication field".to_string())?;
                if !level.needs_auth() {
                    return Err("received authenticated SNMPv3 response while authentication is disabled".to_string());
                }
                let key = localized_key(&self.config.auth_password, &resp_engine_id, auth_alg);
                if !verify_auth(&raw_response, range, &key, auth_alg, &parsed.usm.auth_params) {
                    return Err("SNMPv3 authentication failed: check username, auth protocol and auth password".to_string());
                }
            }

            let scoped_bytes: Vec<u8> = if resp_priv {
                if !level.needs_priv() {
                    return Err("received encrypted SNMPv3 response while privacy is disabled".to_string());
                }
                if parsed.msg_data_tag != 0x04 {
                    return Err("encrypted SNMPv3 response has invalid msgData".to_string());
                }
                let pkey = localized_key(&self.config.priv_password, &resp_engine_id, auth_alg);
                privacy_decrypt(
                    priv_proto,
                    &pkey,
                    &parsed.msg_data_content,
                    parsed.usm.engine_boots.max(0) as u32,
                    parsed.usm.engine_time.max(0) as u32,
                    &parsed.usm.priv_params,
                )?
            } else {
                if parsed.msg_data_tag != 0x30 {
                    return Err(format!("unexpected SNMPv3 msgData tag 0x{:02x}", parsed.msg_data_tag));
                }
                parsed.msg_data_tlv.clone()
            };

            let scoped = parse_scoped_pdu(&scoped_bytes)?;
            let response_pdu = scoped.pdu;

            if parsed.usm.engine_id == engine.id || !parsed.usm.engine_id.is_empty() {
                let new_boots = parsed.usm.engine_boots.max(0).min(u32::MAX as i64) as u32;
                let new_time = parsed.usm.engine_time.max(0).min(u32::MAX as i64) as u32;
                if !parsed.usm.engine_id.is_empty() {
                    self.update_v3_engine(
                        &parsed.usm.engine_id,
                        new_boots,
                        new_time,
                    );
                }
            }

            if response_pdu.tag == 0xA8 {
                // Report PDU
                let report_oid = response_pdu
                    .varbinds
                    .first()
                    .map(|(o, _)| o.clone())
                    .unwrap_or_default();
                let report_str = oid_string(&report_oid);
                match report_str.as_str() {
                    "1.3.6.1.6.3.15.1.1.2.0" => {
                        // usmStatsNotInTimeWindows
                        if time_sync_attempts < 2 {
                            time_sync_attempts += 1;
                            self.update_v3_engine(
                                &parsed.usm.engine_id,
                                parsed.usm.engine_boots.max(0) as u32,
                                parsed.usm.engine_time.max(0) as u32,
                            );
                            continue;
                        }
                        return Err("SNMPv3 agent reported a time window error (notInTimeWindow)".to_string());
                    }
                    "1.3.6.1.6.3.15.1.1.4.0" => {
                        // usmStatsUnknownEngineIDs
                        if rediscover_attempts < 2 {
                            rediscover_attempts += 1;
                            if let Ok(mut cache) = engine_cache().lock() {
                                cache.remove(&self.transport.endpoint);
                            }
                            self.v3_engine = None;
                            self.ensure_v3_engine()?;
                            continue;
                        }
                        return Err("SNMPv3 agent rejected the engine ID (unknownEngineID)".to_string());
                    }
                    "1.3.6.1.6.3.15.1.1.5.0" => {
                        return Err("SNMPv3 authentication failed: wrong digest (check auth password/protocol)".to_string());
                    }
                    "1.3.6.1.6.3.15.1.1.3.0" => {
                        return Err(format!(
                            "SNMPv3 unknown user '{}'",
                            self.config.username
                        ));
                    }
                    "1.3.6.1.6.3.15.1.1.6.0" => {
                        return Err("SNMPv3 decryption failed (check privacy protocol/password)".to_string());
                    }
                    "1.3.6.1.6.3.15.1.1.1.0" => {
                        return Err("SNMPv3 unsupported security level".to_string());
                    }
                    _ => {
                        let extra = response_pdu
                            .varbinds
                            .first()
                            .map(|(_, v)| v.display())
                            .unwrap_or_default();
                        return Err(format!("SNMPv3 report {}: {}", report_str, extra));
                    }
                }
            }

            if response_pdu.tag != 0xA2 {
                return Err(format!("unexpected SNMPv3 response PDU tag 0x{:02x}", response_pdu.tag));
            }
            if level.needs_auth() && !resp_auth {
                return Err("unauthenticated SNMPv3 response rejected".to_string());
            }
            if level.needs_priv() && !resp_priv {
                return Err("unencrypted SNMPv3 response rejected".to_string());
            }
            if response_pdu.request_id != request_id {
                return Err("SNMPv3 response request-id mismatch".to_string());
            }
            self.check_error(&response_pdu)?;
            return Ok(response_pdu);
        }
    }

    fn derive_v3_keys(
        &mut self,
        engine_id: &[u8],
        level: SecurityLevel,
        alg: AuthAlg,
        priv_proto: PrivProto,
    ) -> Result<(Option<Vec<u8>>, Option<Vec<u8>>), String> {
        let cache_hit = self.cached_key_engine == engine_id && self.cached_key_alg == Some(alg);
        if !cache_hit {
            let auth_key = if level.needs_auth() {
                Some(localized_key(&self.config.auth_password, engine_id, alg))
            } else {
                None
            };
            let priv_key = if level.needs_priv() {
                let key = localized_key(&self.config.priv_password, engine_id, alg);
                if key.len() < priv_proto.key_len() {
                    return Err(format!(
                        "privacy protocol {:?} needs a {}-byte localized key, but auth protocol produced {} bytes (use SHA-256 or SHA-512 for AES-256)",
                        priv_proto,
                        priv_proto.key_len(),
                        key.len()
                    ));
                }
                Some(key)
            } else {
                None
            };
            self.cached_key_engine = engine_id.to_vec();
            self.cached_key_alg = Some(alg);
            self.cached_auth_key = auth_key;
            self.cached_priv_key = priv_key;
        }
        let auth_key = if level.needs_auth() { self.cached_auth_key.clone() } else { None };
        let priv_key = if level.needs_priv() { self.cached_priv_key.clone() } else { None };
        Ok((auth_key, priv_key))
    }

    fn update_v3_engine(&mut self, engine_id: &[u8], boots: u32, time: u32) {
        if engine_id.is_empty() {
            return;
        }
        let engine = V3Engine {
            id: engine_id.to_vec(),
            boots,
            time,
            updated: Instant::now(),
        };
        self.v3_engine = Some(engine.clone());
        if let Ok(mut cache) = engine_cache().lock() {
            cache.insert(self.transport.endpoint.clone(), engine);
        }
    }

    fn ensure_v3_engine(&mut self) -> Result<(), String> {
        if let Some(engine) = &self.v3_engine {
            if !engine.id.is_empty() {
                return Ok(());
            }
        }
        if let Ok(cache) = engine_cache().lock() {
            if let Some(engine) = cache.get(&self.transport.endpoint) {
                if !engine.id.is_empty() {
                    self.v3_engine = Some(engine.clone());
                    return Ok(());
                }
            }
        }
        let _ = self
            .discover_v3(true)
            .or_else(|first_err| self.discover_v3(false).map_err(|_| first_err))?;
        Ok(())
    }

    fn discover_v3(&mut self, empty_user: bool) -> Result<Vec<u8>, String> {
        let msg_id = self.next_msg_id();
        let request_id = self.next_request_id();
        let username = if empty_user {
            Vec::new()
        } else {
            self.config.username.as_bytes().to_vec()
        };
        let vb = vec![(
            vec![1, 3, 6, 1, 2, 1, 1, 1, 0],
            SnmpValue::Null,
        )];
        let pdu = encode_pdu(0xA0, request_id, 0, 0, &vb)?;
        let scoped = encode_sequence(&[
            encode_octet_string(&[]),
            encode_octet_string(&[]),
            pdu,
        ]);
        let usm = encode_sequence(&[
            encode_octet_string(&[]),
            encode_integer(0),
            encode_integer(0),
            encode_octet_string(&username),
            encode_octet_string(&[]),
            encode_octet_string(&[]),
        ]);
        let global = encode_sequence(&[
            encode_integer(msg_id),
            encode_integer(65507),
            encode_octet_string(&[0x04]),
            encode_integer(3),
        ]);
        let msg = encode_sequence(&[
            encode_integer(3),
            global,
            encode_octet_string(&usm),
            scoped,
        ]);
        let raw = self.transport.exchange_raw(&msg, |data| {
            match parse_v3_raw(data) {
                Ok(r) => r.security_model == 3 && r.msg_id == msg_id,
                Err(_) => false,
            }
        })?;
        let parsed = parse_v3_raw(&raw)?;
        if parsed.usm.engine_id.is_empty() {
            return Err("SNMPv3 discovery response did not contain an engine ID".to_string());
        }
        let boots = parsed.usm.engine_boots.max(0).min(u32::MAX as i64) as u32;
        let time = parsed.usm.engine_time.max(0).min(u32::MAX as i64) as u32;
        let engine = V3Engine {
            id: parsed.usm.engine_id.clone(),
            boots,
            time,
            updated: Instant::now(),
        };
        self.v3_engine = Some(engine.clone());
        if let Ok(mut cache) = engine_cache().lock() {
            cache.insert(self.transport.endpoint.clone(), engine);
        }
        Ok(parsed.usm.engine_id)
    }
}

fn alg_output_len(alg: AuthAlg) -> usize {
    match alg {
        AuthAlg::Md5 => 16,
        AuthAlg::Sha1 => 20,
        AuthAlg::Sha224 => 28,
        AuthAlg::Sha256 => 32,
        AuthAlg::Sha384 => 48,
        AuthAlg::Sha512 => 64,
    }
}

fn error_status_name(status: i64) -> &'static str {
    match status {
        0 => "noError",
        1 => "tooBig",
        2 => "noSuchName",
        3 => "badValue",
        4 => "readOnly",
        5 => "genErr",
        6 => "noAccess",
        7 => "wrongType",
        8 => "wrongLength",
        9 => "wrongEncoding",
        10 => "wrongValue",
        11 => "noCreation",
        12 => "inconsistentValue",
        13 => "resourceUnavailable",
        14 => "commitFailed",
        15 => "undoFailed",
        16 => "authorizationError",
        17 => "notWritable",
        18 => "inconsistentName",
        _ => "unknownError",
    }
}

// ---------------------------------------------------------------------------
// High level operations
// ---------------------------------------------------------------------------

pub(crate) fn decorate(varbinds: Vec<(Vec<u32>, SnmpValue)>, store: &MibStore) -> Vec<SnmpVarBind> {
    varbinds
        .into_iter()
        .map(|(oid, value)| {
            let oid_str = oid_string(&oid);
            let full_name = store.name_for_oid(&oid);
            let base_name = store
                .name_for_oid(&oid)
                .unwrap_or_default();
            let (name, module) = if base_name.is_empty() {
                (String::new(), String::new())
            } else {
                let base = base_name.split('.').next().unwrap_or("").to_string();
                let module = store
                    .node_details(&base)
                    .map(|n| n.module)
                    .unwrap_or_default();
                (full_name.unwrap_or_default(), module)
            };
            let mut value_str = value.display();
            if let SnmpValue::Oid(arcs) = &value {
                if let Some(resolved) = store.name_for_oid(arcs) {
                    if !resolved.is_empty() {
                        value_str = format!("{} ({})", oid_string(arcs), resolved);
                    }
                }
            }
            SnmpVarBind {
                oid: oid_str,
                name,
                module,
                value_type: value.type_name().to_string(),
                value: value_str,
            }
        })
        .collect()
}

fn resolve_oid_inputs(store: &MibStore, inputs: &[String]) -> Result<Vec<Vec<u32>>, String> {
    if inputs.is_empty() {
        return Err("enter at least one OID or node name".to_string());
    }
    let mut out = Vec::with_capacity(inputs.len());
    for raw in inputs {
        let s = raw.trim();
        if s.is_empty() {
            continue;
        }
        out.push(store.resolve_oid(s).map_err(|e| format!("{}: {}", e, s))?);
    }
    if out.is_empty() {
        return Err("enter at least one OID or node name".to_string());
    }
    Ok(out)
}

fn parse_set_value(kind: &str, value: &str) -> Result<SnmpValue, String> {
    let k = kind.to_ascii_lowercase().replace(['-', '_', ' '], "");
    let v = value.trim();
    match k.as_str() {
        "integer" | "int" | "integer32" | "int32" => {
            let n: i64 = v.parse().map_err(|_| format!("invalid integer '{}'", value))?;
            Ok(SnmpValue::Integer(n))
        }
        "string" | "octetstring" | "displaystring" | "octets" => {
            Ok(SnmpValue::OctetString(value.as_bytes().to_vec()))
        }
        "hex" | "hexstring" | "octetshex" => {
            Ok(SnmpValue::OctetString(from_hex(value)?))
        }
        "oid" | "objectid" | "objectidentifier" => {
            Ok(SnmpValue::Oid(crate::mib::parse_oid_dotted(v)?))
        }
        "ipaddress" | "ip" => {
            let parts: Vec<&str> = v.split('.').collect();
            if parts.len() != 4 {
                return Err(format!("invalid IPv4 address '{}'", value));
            }
            let mut b = [0u8; 4];
            for (i, p) in parts.iter().enumerate() {
                b[i] = p.trim().parse::<u8>().map_err(|_| format!("invalid IPv4 address '{}'", value))?;
            }
            Ok(SnmpValue::IpAddress(b))
        }
        "counter32" | "counter" => {
            let n: u32 = v.parse().map_err(|_| format!("invalid Counter32 '{}'", value))?;
            Ok(SnmpValue::Counter32(n))
        }
        "gauge32" | "gauge" | "unsigned32" | "unsigned" => {
            let n: u32 = v.parse().map_err(|_| format!("invalid Gauge32 '{}'", value))?;
            Ok(SnmpValue::Gauge32(n))
        }
        "timeticks" | "timetick" => {
            let n: u32 = v.parse().map_err(|_| format!("invalid TimeTicks '{}'", value))?;
            Ok(SnmpValue::TimeTicks(n))
        }
        "counter64" => {
            let n: u64 = v.parse().map_err(|_| format!("invalid Counter64 '{}'", value))?;
            Ok(SnmpValue::Counter64(n))
        }
        "opaque" => Ok(SnmpValue::Opaque(from_hex(value)?)),
        "null" => Ok(SnmpValue::Null),
        other => Err(format!("unsupported SET value type '{}'", other)),
    }
}

fn resolve_set_inputs(store: &MibStore, vars: &[SetVarBindInput]) -> Result<Vec<(Vec<u32>, SnmpValue)>, String> {
    if vars.is_empty() {
        return Err("add at least one SET row".to_string());
    }
    let mut out = Vec::with_capacity(vars.len());
    for v in vars {
        let oid = store
            .resolve_oid(&v.oid)
            .map_err(|e| format!("{}: {}", e, v.oid))?;
        let value = parse_set_value(&v.value_type, &v.value)?;
        out.push((oid, value));
    }
    Ok(out)
}

fn make_config(cfg: &SnmpConfig) -> SnmpConfig {
    cfg.clone()
}

pub fn snmp_get(config: &SnmpConfig, oids: &[String], store: &MibStore) -> Result<SnmpResponse, String> {
    let cfg = make_config(config);
    let arcs = resolve_oid_inputs(store, oids)?;
    let varbinds: Vec<(Vec<u32>, SnmpValue)> = arcs.into_iter().map(|a| (a, SnmpValue::Null)).collect();
    let mut client = SnmpClient::new(&cfg)?;
    let started = Instant::now();
    let response = client.exchange(0xA0, 0, 0, &varbinds)?;
    Ok(SnmpResponse {
        varbinds: decorate(response.varbinds, store),
        elapsed_ms: started.elapsed().as_millis() as u64,
        notice: None,
        endpoint: client.endpoint(),
        version: client.version.clone(),
    })
}

pub fn snmp_get_next(config: &SnmpConfig, oids: &[String], store: &MibStore) -> Result<SnmpResponse, String> {
    let cfg = make_config(config);
    let arcs = resolve_oid_inputs(store, oids)?;
    let varbinds: Vec<(Vec<u32>, SnmpValue)> = arcs.into_iter().map(|a| (a, SnmpValue::Null)).collect();
    let mut client = SnmpClient::new(&cfg)?;
    let started = Instant::now();
    let response = client.exchange(0xA1, 0, 0, &varbinds)?;
    Ok(SnmpResponse {
        varbinds: decorate(response.varbinds, store),
        elapsed_ms: started.elapsed().as_millis() as u64,
        notice: None,
        endpoint: client.endpoint(),
        version: client.version.clone(),
    })
}

pub fn snmp_get_bulk(
    config: &SnmpConfig,
    oids: &[String],
    non_repeaters: u32,
    max_repetitions: u32,
    store: &MibStore,
) -> Result<SnmpResponse, String> {
    let cfg = make_config(config);
    let arcs = resolve_oid_inputs(store, oids)?;
    let varbinds: Vec<(Vec<u32>, SnmpValue)> = arcs.into_iter().map(|a| (a, SnmpValue::Null)).collect();
    let mut client = SnmpClient::new(&cfg)?;
    let started = Instant::now();
    let max_rep = max_repetitions.clamp(1, 200);
    let response = client.exchange(0xA5, non_repeaters as i64, max_rep as i64, &varbinds)?;
    Ok(SnmpResponse {
        varbinds: decorate(response.varbinds, store),
        elapsed_ms: started.elapsed().as_millis() as u64,
        notice: None,
        endpoint: client.endpoint(),
        version: client.version.clone(),
    })
}

pub fn snmp_set(
    config: &SnmpConfig,
    vars: &[SetVarBindInput],
    store: &MibStore,
) -> Result<SnmpResponse, String> {
    let cfg = make_config(config);
    let varbinds = resolve_set_inputs(store, vars)?;
    let mut client = SnmpClient::new(&cfg)?;
    let started = Instant::now();
    let response = client.exchange(0xA3, 0, 0, &varbinds)?;
    Ok(SnmpResponse {
        varbinds: decorate(response.varbinds, store),
        elapsed_ms: started.elapsed().as_millis() as u64,
        notice: None,
        endpoint: client.endpoint(),
        version: client.version.clone(),
    })
}

pub fn snmp_walk(
    config: &SnmpConfig,
    root_input: &str,
    store: &MibStore,
    cancel: &std::sync::atomic::AtomicBool,
    max_results: usize,
) -> Result<SnmpResponse, String> {
    let cfg = make_config(config);
    let root = store
        .resolve_oid(root_input.trim())
        .map_err(|e| format!("{}: {}", e, root_input))?;
    if root.len() < 2 {
        return Err("walk root OID is too short".to_string());
    }
    let mut client = SnmpClient::new(&cfg)?;
    let started = Instant::now();
    let max_results = if max_results == 0 { 10000 } else { max_results };
    let use_bulk = client.version != "v1";
    let mut results: Vec<(Vec<u32>, SnmpValue)> = Vec::new();
    let mut current = root.clone();
    let mut notice: Option<String> = None;
    let mut guard_count = 0usize;

    loop {
        if cancel.load(std::sync::atomic::Ordering::SeqCst) {
            notice = Some("walk cancelled".to_string());
            break;
        }
        if results.len() >= max_results {
            notice = Some(format!("walk truncated at {} results", max_results));
            break;
        }
        guard_count += 1;
        if guard_count > max_results + 5000 {
            notice = Some("walk stopped: too many requests".to_string());
            break;
        }
        let response = if use_bulk {
            let vb = vec![(current.clone(), SnmpValue::Null)];
            let max_rep = 20u32;
            client.exchange(0xA5, 0, max_rep as i64, &vb)?
        } else {
            let vb = vec![(current.clone(), SnmpValue::Null)];
            client.exchange(0xA1, 0, 0, &vb)?
        };
        if response.varbinds.is_empty() {
            break;
        }
        let mut moved = false;
        let mut done = false;
        for (oid, value) in response.varbinds {
            if value.is_exception() {
                done = true;
                break;
            }
            if oid.len() < root.len() || !oid.starts_with(&root) {
                done = true;
                break;
            }
            if oid.as_slice() <= current.as_slice() {
                // Agent returned a non-increasing OID; stop to avoid an infinite loop.
                done = true;
                break;
            }
            current = oid.clone();
            results.push((oid, value));
            moved = true;
            if results.len() >= max_results {
                break;
            }
        }
        if done || !moved {
            break;
        }
        if results.len() >= max_results {
            notice = Some(format!("walk truncated at {} results", max_results));
            break;
        }
    }
    Ok(SnmpResponse {
        varbinds: decorate(results, store),
        elapsed_ms: started.elapsed().as_millis() as u64,
        notice,
        endpoint: client.endpoint(),
        version: client.version.clone(),
    })
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn value_roundtrip() {
        let values = vec![
            SnmpValue::Integer(-42),
            SnmpValue::OctetString(b"hello".to_vec()),
            SnmpValue::Null,
            SnmpValue::Oid(vec![1, 3, 6, 1, 2, 1, 1, 1, 0]),
            SnmpValue::IpAddress([192, 168, 1, 1]),
            SnmpValue::Counter32(123),
            SnmpValue::Gauge32(456),
            SnmpValue::TimeTicks(789),
            SnmpValue::Counter64(1234567890123),
            SnmpValue::NoSuchObject,
            SnmpValue::NoSuchInstance,
            SnmpValue::EndOfMibView,
        ];
        for v in values {
            let enc = v.encode();
            let mut pos = 0;
            let tlv = read_tlv(&enc, &mut pos).unwrap();
            let decoded = SnmpValue::decode(tlv.tag, tlv.content).unwrap();
            assert_eq!(decoded, v);
        }
    }

    #[test]
    fn rfc3414_localization_vector() {
        // RFC 3414 A.3: password "maplesyrup", engineID 000000000000000000000002
        let engine_id = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2];
        let md5 = localized_key("maplesyrup", &engine_id, AuthAlg::Md5);
        assert_eq!(hex(&md5), "526f5eed9fcce26f8964c2930787d82b");
        let sha1 = localized_key("maplesyrup", &engine_id, AuthAlg::Sha1);
        assert_eq!(hex(&sha1), "6695febc9288e36282235fc7151f128497b38f3f");
    }

    #[test]
    fn des_privacy_roundtrip() {
        let key: Vec<u8> = (0u8..16).collect();
        let salt = [1u8, 2, 3, 4, 5, 6, 7, 8];
        let plain = b"the quick brown fox jumps over the lazy dog";
        let ct = privacy_encrypt(PrivProto::Des, &key, plain, 7, 100, &salt).unwrap();
        let pt = privacy_decrypt(PrivProto::Des, &key, &ct, 7, 100, &salt).unwrap();
        assert_eq!(&pt[..plain.len()], plain);
    }

    #[test]
    fn aes128_privacy_roundtrip() {
        let key: Vec<u8> = (0u8..16).collect();
        let salt = [9u8, 8, 7, 6, 5, 4, 3, 2];
        let plain = b"scoped-pdu payload for aes cfb test";
        let ct = privacy_encrypt(PrivProto::Aes128, &key, plain, 7, 100, &salt).unwrap();
        let pt = privacy_decrypt(PrivProto::Aes128, &key, &ct, 7, 100, &salt).unwrap();
        assert_eq!(&pt[..], &plain[..]);
    }

    #[test]
    fn aes256_privacy_roundtrip() {
        let key: Vec<u8> = (0u8..32).collect();
        let salt = [1u8; 8];
        let plain = b"another test";
        let ct = privacy_encrypt(PrivProto::Aes256, &key, plain, 2, 33, &salt).unwrap();
        let pt = privacy_decrypt(PrivProto::Aes256, &key, &ct, 2, 33, &salt).unwrap();
        assert_eq!(&pt[..], &plain[..]);
    }

    #[test]
    fn hmac_lengths() {
        for (alg, len) in [
            (AuthAlg::Md5, 12),
            (AuthAlg::Sha1, 12),
            (AuthAlg::Sha256, 24),
            (AuthAlg::Sha512, 48),
        ] {
            let mac = hmac_trunc(alg, b"key", b"data");
            assert_eq!(mac.len(), len);
        }
    }
}