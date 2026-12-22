//! Minimal BER/DER encoder and decoder for SNMP messages.

#[derive(Clone, Debug)]
pub struct Tlv<'a> {
    pub tag: u8,
    pub content: &'a [u8],
    /// Absolute offset of `content` inside the buffer passed to read_tlv.
    pub content_start: usize,
    /// Absolute offset of the TLV tag byte.
    pub start: usize,
    /// Total encoded length (header + content).
    pub total_len: usize,
}

pub fn encode_len(len: usize) -> Vec<u8> {
    if len < 0x80 {
        vec![len as u8]
    } else {
        let mut bytes = Vec::new();
        let mut n = len;
        while n > 0 {
            bytes.insert(0, (n & 0xff) as u8);
            n >>= 8;
        }
        let mut out = vec![0x80 | bytes.len() as u8];
        out.extend(bytes);
        out
    }
}

pub fn encode_tlv(tag: u8, content: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + 4 + content.len());
    out.push(tag);
    out.extend(encode_len(content.len()));
    out.extend_from_slice(content);
    out
}

pub fn concat(items: &[Vec<u8>]) -> Vec<u8> {
    let mut out = Vec::new();
    for item in items {
        out.extend_from_slice(item);
    }
    out
}

pub fn encode_sequence(items: &[Vec<u8>]) -> Vec<u8> {
    encode_tlv(0x30, &concat(items))
}

pub fn encode_integer_content(v: i64) -> Vec<u8> {
    let bytes = v.to_be_bytes();
    let mut start = 0usize;
    while start < 7 {
        let b = bytes[start];
        let next = bytes[start + 1];
        let redundant = (b == 0x00 && next & 0x80 == 0) || (b == 0xff && next & 0x80 != 0);
        if redundant {
            start += 1;
        } else {
            break;
        }
    }
    bytes[start..].to_vec()
}

pub fn encode_integer(v: i64) -> Vec<u8> {
    encode_tlv(0x02, &encode_integer_content(v))
}

/// Encode a non-negative integer using the supplied tag (application types included).
pub fn encode_unsigned_tagged(tag: u8, v: u64) -> Vec<u8> {
    let bytes = v.to_be_bytes();
    let mut start = 0usize;
    while start < 7 && bytes[start] == 0 {
        start += 1;
    }
    let mut content = bytes[start..].to_vec();
    if content[0] & 0x80 != 0 {
        content.insert(0, 0);
    }
    encode_tlv(tag, &content)
}

pub fn encode_octet_string(bytes: &[u8]) -> Vec<u8> {
    encode_tlv(0x04, bytes)
}

pub fn encode_null() -> Vec<u8> {
    vec![0x05, 0x00]
}

pub fn encode_oid_content(arcs: &[u32]) -> Result<Vec<u8>, String> {
    if arcs.len() < 2 {
        return Err("OID must contain at least two arcs".to_string());
    }
    let first = arcs[0]
        .checked_mul(40)
        .and_then(|v| v.checked_add(arcs[1]))
        .ok_or_else(|| "OID first arcs overflow".to_string())?;
    let mut out = Vec::new();
    push_base128(&mut out, first);
    for &arc in &arcs[2..] {
        push_base128(&mut out, arc);
    }
    Ok(out)
}

fn push_base128(out: &mut Vec<u8>, mut v: u32) {
    let mut tmp = [0u8; 5];
    let mut i = 4;
    tmp[i] = (v & 0x7f) as u8;
    v >>= 7;
    while v > 0 {
        i -= 1;
        tmp[i] = ((v & 0x7f) as u8) | 0x80;
        v >>= 7;
    }
    out.extend_from_slice(&tmp[i..=4]);
}

pub fn encode_oid(arcs: &[u32]) -> Result<Vec<u8>, String> {
    Ok(encode_tlv(0x06, &encode_oid_content(arcs)?))
}

pub fn decode_oid_content(content: &[u8]) -> Result<Vec<u32>, String> {
    if content.is_empty() {
        return Err("empty OID".to_string());
    }
    let mut arcs = Vec::new();
    let mut value: u64 = 0;
    let mut first = true;
    for &b in content {
        if value > (u32::MAX as u64) {
            return Err("OID arc too large".to_string());
        }
        value = (value << 7) | ((b & 0x7f) as u64);
        if b & 0x80 == 0 {
            if first {
                let v = value;
                if v < 40 {
                    arcs.push(0);
                    arcs.push(v as u32);
                } else if v < 80 {
                    arcs.push(1);
                    arcs.push((v - 40) as u32);
                } else {
                    arcs.push(2);
                    arcs.push((v - 80) as u32);
                }
                first = false;
            } else {
                arcs.push(value as u32);
            }
            value = 0;
        }
    }
    if value != 0 || content[content.len() - 1] & 0x80 != 0 {
        return Err("truncated OID".to_string());
    }
    Ok(arcs)
}

pub fn parse_children(data: &[u8], start: usize, end: usize) -> Result<Vec<Tlv<'_>>, String> {
    let mut items = Vec::new();
    let mut pos = start;
    while pos < end {
        let tlv = read_tlv_bounded(data, &mut pos, end)?;
        items.push(tlv);
    }
    Ok(items)
}

pub fn read_tlv_bounded<'a>(data: &'a [u8], pos: &mut usize, end: usize) -> Result<Tlv<'a>, String> {
    if *pos >= end || *pos >= data.len() {
        return Err("unexpected end of BER data".to_string());
    }
    let start = *pos;
    let tag = data[*pos];
    *pos += 1;
    if *pos >= end {
        return Err("truncated BER length".to_string());
    }
    let first_len = data[*pos];
    *pos += 1;
    let len: usize;
    if first_len & 0x80 == 0 {
        len = first_len as usize;
    } else {
        let count = (first_len & 0x7f) as usize;
        if count == 0 || count > 4 {
            return Err("invalid BER length encoding".to_string());
        }
        if *pos + count > end {
            return Err("truncated BER length".to_string());
        }
        let mut l = 0usize;
        for _ in 0..count {
            l = (l << 8) | data[*pos] as usize;
            *pos += 1;
        }
        len = l;
    }
    let content_start = *pos;
    let content_end = content_start
        .checked_add(len)
        .ok_or_else(|| "BER length overflow".to_string())?;
    if content_end > end || content_end > data.len() {
        return Err("BER content exceeds buffer".to_string());
    }
    *pos = content_end;
    Ok(Tlv {
        tag,
        content: &data[content_start..content_end],
        content_start,
        start,
        total_len: content_end - start,
    })
}

pub fn read_tlv<'a>(data: &'a [u8], pos: &mut usize) -> Result<Tlv<'a>, String> {
    read_tlv_bounded(data, pos, data.len())
}

pub fn decode_i64(content: &[u8]) -> Result<i64, String> {
    if content.is_empty() || content.len() > 8 {
        return Err("invalid integer length".to_string());
    }
    let negative = content[0] & 0x80 != 0;
    let mut v: i128 = if negative { -1 } else { 0 };
    for &b in content {
        v = (v << 8) | b as i128;
    }
    Ok(v as i64)
}

pub fn decode_u64(content: &[u8]) -> Result<u64, String> {
    if content.is_empty() || content.len() > 9 {
        return Err("invalid unsigned integer length".to_string());
    }
    if content.len() == 9 && content[0] != 0 {
        return Err("unsigned integer too large".to_string());
    }
    let mut v: u128 = 0;
    for &b in content {
        v = (v << 8) | b as u128;
    }
    if v > u64::MAX as u128 {
        return Err("unsigned integer too large".to_string());
    }
    Ok(v as u64)
}

pub fn hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(s, "{:02x}", b);
    }
    s
}

pub fn from_hex(s: &str) -> Result<Vec<u8>, String> {
    let clean: String = s.chars().filter(|c| !c.is_whitespace() && *c != ':' && *c != '-').collect();
    if clean.len() % 2 != 0 {
        return Err("hex string must have an even number of digits".to_string());
    }
    let mut out = Vec::with_capacity(clean.len() / 2);
    let bytes = clean.as_bytes();
    for i in (0..bytes.len()).step_by(2) {
        let hi = hex_val(bytes[i]).ok_or_else(|| "invalid hex character".to_string())?;
        let lo = hex_val(bytes[i + 1]).ok_or_else(|| "invalid hex character".to_string())?;
        out.push((hi << 4) | lo);
    }
    Ok(out)
}

fn hex_val(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn integer_roundtrip() {
        for v in [0i64, 1, 127, 128, 255, 256, -1, -128, -129, i64::MIN, i64::MAX] {
            let enc = encode_integer(v);
            let mut pos = 0;
            let tlv = read_tlv(&enc, &mut pos).unwrap();
            assert_eq!(tlv.tag, 0x02);
            assert_eq!(decode_i64(tlv.content).unwrap(), v);
        }
    }

    #[test]
    fn oid_roundtrip() {
        let oid = vec![1, 3, 6, 1, 2, 1, 1, 1, 0];
        let enc = encode_oid(&oid).unwrap();
        let mut pos = 0;
        let tlv = read_tlv(&enc, &mut pos).unwrap();
        assert_eq!(tlv.tag, 0x06);
        assert_eq!(decode_oid_content(tlv.content).unwrap(), oid);
    }

    #[test]
    fn long_form_length() {
        let data = vec![0x55u8; 300];
        let enc = encode_octet_string(&data);
        let mut pos = 0;
        let tlv = read_tlv(&enc, &mut pos).unwrap();
        assert_eq!(tlv.tag, 0x04);
        assert_eq!(tlv.content.len(), 300);
    }
}