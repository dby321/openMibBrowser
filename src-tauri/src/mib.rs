//! Minimal ASN.1 / SMI MIB parser.
//!
//! It extracts node definitions of the form
//!   `name OBJECT-TYPE ... ::= { parent subid }`
//! and `name OBJECT IDENTIFIER ::= { parent subid }`,
//! resolves numeric OIDs with a small built-in table of standard roots,
//! and builds a hierarchy for the UI.

use std::collections::{HashMap, HashSet};

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct MibNode {
    pub name: String,
    pub oid: String,
    pub kind: String,
    pub parent: String,
    pub subid: String,
    pub syntax: String,
    pub access: String,
    pub status: String,
    pub description: String,
    pub children: Vec<MibNode>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ParsedMib {
    pub source: String,
    pub module: String,
    pub nodes: Vec<MibNode>,
    pub tree: Vec<MibNode>,
    pub total: usize,
}

struct RawDef {
    name: String,
    kind: String,
    parent: String,
    subids: Vec<u32>,
    header: String,
}

/// Standard OID roots: (name, parent name, sub-id).
fn standard_roots() -> Vec<(&'static str, &'static str, &'static str)> {
    vec![
        ("iso", "", "1"),
        ("org", "iso", "3"),
        ("dod", "org", "6"),
        ("internet", "dod", "1"),
        ("directory", "internet", "1"),
        ("mgmt", "internet", "2"),
        ("mib-2", "mgmt", "1"),
        ("experimental", "internet", "3"),
        ("private", "internet", "4"),
        ("enterprises", "private", "1"),
        ("snmpV2", "internet", "6"),
        ("snmpModules", "snmpV2", "3"),
        ("security", "internet", "5"),
        ("transmission", "mib-2", "10"),
    ]
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        let cleaned = match line.find("--") {
            Some(i) => &line[..i],
            None => line,
        };
        out.push_str(cleaned);
        out.push('\n');
    }
    out
}

/// Remove the IMPORTS clause (from `IMPORTS` to the first `;`).
fn strip_imports(text: &str) -> String {
    let lower = text.to_ascii_lowercase();
    if let Some(start) = find_word(&lower, "imports") {
        if let Some(end_rel) = text[start..].find(';') {
            let end = start + end_rel + 1;
            let mut out = String::with_capacity(text.len());
            out.push_str(&text[..start]);
            out.push('\n');
            out.push_str(&text[end..]);
            return out;
        }
    }
    text.to_string()
}

/// Case-insensitive substring search with word-boundary checks.
fn find_word(lower: &str, word: &str) -> Option<usize> {
    let mut from = 0usize;
    while let Some(idx) = lower[from..].find(word) {
        let p = from + idx;
        let before_ok = p == 0
            || {
                let c = lower[..p].chars().next_back().unwrap();
                !(c.is_ascii_alphanumeric() || c == '-' || c == '_')
            };
        let after = p + word.len();
        let after_ok = after >= lower.len()
            || {
                let c = lower[after..].chars().next().unwrap();
                !(c.is_ascii_alphanumeric() || c == '-' || c == '_')
            };
        if before_ok && after_ok {
            return Some(p);
        }
        from = p + word.len();
    }
    None
}

fn extract_name_before(text: &str, pos: usize) -> (String, usize) {
    let before = &text[..pos];
    let trimmed = before.trim_end();
    let end = trimmed.len();
    let mut start = end;
    for (i, c) in trimmed.char_indices().rev() {
        if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
            start = i;
        } else {
            break;
        }
    }
    (trimmed[start..end].to_string(), start)
}

fn line_prefix_is_whitespace(text: &str, pos: usize) -> bool {
    let line_start = text[..pos].rfind('\n').map(|i| i + 1).unwrap_or(0);
    text[line_start..pos].trim().is_empty()
}

/// Parse the `::= { parent subid ... }` value assignment following `from`.
fn parse_assignment(text: &str, from: usize) -> Option<(String, Vec<u32>)> {
    let rel = text[from..].find("::=")?;
    let after = &text[from + rel + 3..];
    let open = after.find('{')?;
    let close = after[open..].find('}')? + open;
    let inner = &after[open + 1..close];
    let tokens: Vec<&str> = inner.split_whitespace().collect();
    let parent = tokens
        .first()
        .map(|t| t.split('(').next().unwrap_or(t).trim().to_string())
        .unwrap_or_default();
    let mut subids = Vec::new();
    for t in tokens.iter().skip(1) {
        let token = t.trim_matches(|c: char| c == ',' || c == '(' || c == ')');
        if let Ok(v) = token.parse::<u32>() {
            subids.push(v);
        } else if let (Some(l), Some(r)) = (t.find('('), t.find(')')) {
            if let Ok(v) = t[l + 1..r].parse::<u32>() {
                subids.push(v);
            }
        }
    }
    Some((parent, subids))
}

/// Read a clause value (e.g. SYNTAX, MAX-ACCESS, STATUS) up to the next
/// well-known clause keyword.
fn extract_clause_value(header: &str, keyword: &str) -> String {
    let lower = header.to_ascii_lowercase();
    let pos = match find_word(&lower, keyword) {
        Some(p) => p,
        None => return String::new(),
    };
    let rest = &header[pos + keyword.len()..];
    let rest_lower = rest.to_ascii_lowercase();
    let terminators = ["max-access", "status", "description", "reference", "::="];
    let mut end = rest.len();
    for t in terminators {
        if let Some(idx) = rest_lower.find(t) {
            if idx < end {
                end = idx;
            }
        }
    }
    collapse_ws(&rest[..end])
}

fn extract_quoted_after(text: &str, pos: usize) -> String {
    let rest = &text[pos..];
    let start = match rest.find('"') {
        Some(s) => s + 1,
        None => return String::new(),
    };
    let content = &rest[start..];
    let bytes = content.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            if i > 0 && bytes[i - 1] == b'\\' {
                i += 1;
                continue;
            }
            return collapse_ws(&content[..i]);
        }
        i += 1;
    }
    String::new()
}

fn extract_description(header: &str) -> String {
    let lower = header.to_ascii_lowercase();
    match find_word(&lower, "description") {
        Some(p) => extract_quoted_after(header, p),
        None => String::new(),
    }
}

fn extract_module_name(text: &str) -> String {
    let lower = text.to_ascii_lowercase();
    if let Some(pos) = lower.find("definitions") {
        let (name, _) = extract_name_before(text, pos);
        return name;
    }
    String::new()
}

fn definition_kinds() -> [&'static str; 6] {
    [
        "OBJECT-TYPE",
        "OBJECT IDENTIFIER",
        "MODULE-IDENTITY",
        "NOTIFICATION-TYPE",
        "OBJECT-GROUP",
        "NOTIFICATION-GROUP",
    ]
}

fn oid_string(arcs: &[u32]) -> String {
    arcs.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(".")
}

fn build_tree(
    key: &str,
    map: &HashMap<String, Vec<MibNode>>,
    visited: &mut HashSet<String>,
) -> Vec<MibNode> {
    let mut out = Vec::new();
    if let Some(list) = map.get(key) {
        for mut node in list.clone() {
            if visited.contains(&node.name) {
                continue;
            }
            visited.insert(node.name.clone());
            node.children = build_tree(&node.name, map, visited);
            out.push(node);
        }
    }
    out
}

pub fn parse_mib(text: &str, source: &str) -> ParsedMib {
    let no_comments = strip_comments(text);
    let cleaned = strip_imports(&no_comments);
    let module = extract_module_name(&cleaned);
    let lower_all = cleaned.to_ascii_lowercase();

    // Collect raw definitions.
    let mut defs: Vec<RawDef> = Vec::new();
    for kind in definition_kinds() {
        let kw = kind.to_ascii_lowercase();
        let mut from = 0usize;
        while let Some(idx) = lower_all[from..].find(kw.as_str()) {
            let pos = from + idx;
            from = pos + kw.len();

            let before_ok = pos == 0
                || {
                    let c = cleaned[..pos].chars().next_back().unwrap();
                    !(c.is_ascii_alphanumeric() || c == '-' || c == '_')
                };
            let after = pos + kw.len();
            let after_ok = after >= cleaned.len()
                || {
                    let c = cleaned[after..].chars().next().unwrap();
                    !(c.is_ascii_alphanumeric() || c == '-' || c == '_')
                };
            if !before_ok || !after_ok {
                continue;
            }

            let (name, name_start) = extract_name_before(&cleaned, pos);
            if name.is_empty() || !line_prefix_is_whitespace(&cleaned, name_start) {
                continue;
            }

            let (parent, subids) = match parse_assignment(&cleaned, after) {
                Some(v) => v,
                None => continue,
            };
            let assign_rel = cleaned[after..].find("::=").unwrap_or(0);
            let header = &cleaned[pos..after + assign_rel];

            defs.push(RawDef {
                name,
                kind: kind.to_string(),
                parent,
                subids,
                header: header.to_string(),
            });
        }
    }
    let mut seen = HashSet::new();
    defs.retain(|d| seen.insert(d.name.clone()));

    // Resolve OIDs. Multiple passes allow forward references between nodes.
    let mut oid_map: HashMap<String, Vec<u32>> = HashMap::new();
    oid_map.insert("iso".to_string(), vec![1]);
    let mut pending_roots: Vec<(String, String, Vec<u32>)> = standard_roots()
        .into_iter()
        .filter(|(n, _, _)| *n != "iso")
        .map(|(n, p, s)| {
            (
                n.to_string(),
                p.to_string(),
                vec![s.parse::<u32>().unwrap_or(0)],
            )
        })
        .collect();
    let mut pending_defs = defs;
    let mut resolved_defs: Vec<RawDef> = Vec::new();

    let mut progress = true;
    while progress {
        progress = false;

        let mut next_roots = Vec::new();
        for (name, parent, sub) in pending_roots {
            if let Some(mut base) = oid_map.get(&parent).cloned() {
                base.extend(sub);
                oid_map.insert(name, base);
                progress = true;
            } else {
                next_roots.push((name, parent, sub));
            }
        }
        pending_roots = next_roots;

        let mut next_defs = Vec::new();
        for d in pending_defs {
            if let Some(mut base) = oid_map.get(&d.parent).cloned() {
                base.extend(d.subids.clone());
                oid_map.insert(d.name.clone(), base);
                resolved_defs.push(d);
                progress = true;
            } else {
                next_defs.push(d);
            }
        }
        pending_defs = next_defs;
    }
    resolved_defs.extend(pending_defs);

    // Build flat nodes (roots + parsed definitions).
    let mut nodes: Vec<MibNode> = Vec::new();

    for (name, parent, subid) in standard_roots() {
        nodes.push(MibNode {
            name: name.to_string(),
            oid: oid_map.get(name).map(|v| oid_string(v)).unwrap_or_default(),
            kind: "ROOT".to_string(),
            parent: parent.to_string(),
            subid: subid.to_string(),
            syntax: String::new(),
            access: String::new(),
            status: String::new(),
            description: "Built-in standard OID root".to_string(),
            children: Vec::new(),
        });
    }

    for d in &resolved_defs {
        let access = {
            let a = extract_clause_value(&d.header, "max-access");
            if a.is_empty() {
                extract_clause_value(&d.header, "access")
            } else {
                a
            }
        };
        nodes.push(MibNode {
            name: d.name.clone(),
            oid: oid_map.get(&d.name).map(|v| oid_string(v)).unwrap_or_default(),
            kind: d.kind.clone(),
            parent: d.parent.clone(),
            subid: d.subids.iter().map(|x| x.to_string()).collect::<Vec<_>>().join("."),
            syntax: extract_clause_value(&d.header, "syntax"),
            access,
            status: extract_clause_value(&d.header, "status"),
            description: extract_description(&d.header),
            children: Vec::new(),
        });
    }

    // Build hierarchy. Unknown parents attach to the virtual root.
    let names: HashSet<String> = nodes.iter().map(|n| n.name.clone()).collect();
    let mut children_map: HashMap<String, Vec<MibNode>> = HashMap::new();
    for n in nodes.iter().cloned() {
        let key = if n.parent.is_empty() || n.parent == n.name || !names.contains(&n.parent) {
            String::new()
        } else {
            n.parent.clone()
        };
        children_map.entry(key).or_default().push(n);
    }
    let tree = build_tree("", &children_map, &mut HashSet::new());
    let total = nodes.len();

    ParsedMib {
        source: source.to_string(),
        module,
        nodes,
        tree,
        total,
    }
}
