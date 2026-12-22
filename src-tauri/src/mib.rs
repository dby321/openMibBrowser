//! ASN.1 SMIv1/SMIv2 MIB parser and multi-module registry.
//!
//! Parses MIB modules (OBJECT-TYPE, MODULE-IDENTITY, OBJECT IDENTIFIER,
//! NOTIFICATION-TYPE, OBJECT-GROUP, NOTIFICATION-GROUP, MODULE-COMPLIANCE,
//! AGENT-CAPABILITIES, TEXTUAL-CONVENTION and type assignments), resolves
//! cross-module IMPORTS references, builds a unified OID tree and provides
//! search / symbol lookup for the UI and the SNMP engine.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde::Serialize;

#[derive(Clone, Debug, Serialize, Default)]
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
    #[serde(default)]
    pub module: String,
    #[serde(default)]
    pub units: String,
    #[serde(default)]
    pub reference: String,
    #[serde(default)]
    pub index: String,
    #[serde(default)]
    pub augments: String,
    #[serde(default)]
    pub defval: String,
    #[serde(default)]
    pub objects: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub unresolved: bool,
    #[serde(default)]
    pub children: Vec<MibNode>,
}

#[derive(Clone, Debug, Serialize, Default)]
pub struct ModuleInfo {
    pub name: String,
    pub source: String,
    pub nodes: usize,
    pub unresolved: usize,
    pub imports: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Default)]
pub struct LoadSummary {
    pub modules: Vec<ModuleInfo>,
    pub total: usize,
    pub unresolved: usize,
    pub files: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Clone, Debug)]
struct SourceFile {
    text: String,
    hint: String,
}

#[derive(Clone, Debug, Default)]
struct Compiled {
    modules: Vec<ModuleInfo>,
    tree: Vec<MibNode>,
    flat: Vec<MibNode>,
    builtin_nodes: Vec<MibNode>,
    /// Lowercase symbol name -> OID arcs (resolved definitions + standard roots).
    symbols: HashMap<String, Vec<u32>>,
    /// OID nodes sorted for longest-prefix lookups, longest prefix first.
    oid_table: Vec<(Vec<u32>, String, String)>,
    files: Vec<String>,
    total: usize,
    unresolved: usize,
    warnings: Vec<String>,
}

#[derive(Clone, Default)]
pub struct MibStore {
    sources: BTreeMap<String, SourceFile>,
    compiled: Compiled,
}

// ---------------------------------------------------------------------------
// Standard OID roots
// ---------------------------------------------------------------------------

fn builtin_roots() -> Vec<(&'static str, Vec<u32>, &'static str)> {
    vec![
        ("itu-t", vec![0], ""),
        ("iso", vec![1], ""),
        ("joint-iso-itu-t", vec![2], ""),
        ("org", vec![1, 3], "iso"),
        ("dod", vec![1, 3, 6], "org"),
        ("internet", vec![1, 3, 6, 1], "dod"),
        ("directory", vec![1, 3, 6, 1, 1], "internet"),
        ("mgmt", vec![1, 3, 6, 1, 2], "internet"),
        ("mib-2", vec![1, 3, 6, 1, 2, 1], "mgmt"),
        ("system", vec![1, 3, 6, 1, 2, 1, 1], "mib-2"),
        ("interfaces", vec![1, 3, 6, 1, 2, 1, 2], "mib-2"),
        ("at", vec![1, 3, 6, 1, 2, 1, 3], "mib-2"),
        ("ip", vec![1, 3, 6, 1, 2, 1, 4], "mib-2"),
        ("icmp", vec![1, 3, 6, 1, 2, 1, 5], "mib-2"),
        ("tcp", vec![1, 3, 6, 1, 2, 1, 6], "mib-2"),
        ("udp", vec![1, 3, 6, 1, 2, 1, 7], "mib-2"),
        ("egp", vec![1, 3, 6, 1, 2, 1, 8], "mib-2"),
        ("cmot", vec![1, 3, 6, 1, 2, 1, 9], "mib-2"),
        ("transmission", vec![1, 3, 6, 1, 2, 1, 10], "mib-2"),
        ("snmp", vec![1, 3, 6, 1, 2, 1, 11], "mib-2"),
        ("host", vec![1, 3, 6, 1, 2, 1, 25], "mib-2"),
        ("experimental", vec![1, 3, 6, 1, 3], "internet"),
        ("private", vec![1, 3, 6, 1, 4], "internet"),
        ("enterprises", vec![1, 3, 6, 1, 4, 1], "private"),
        ("security", vec![1, 3, 6, 1, 5], "internet"),
        ("snmpV2", vec![1, 3, 6, 1, 6], "internet"),
        ("snmpDomains", vec![1, 3, 6, 1, 6, 1], "snmpV2"),
        ("snmpProxys", vec![1, 3, 6, 1, 6, 2], "snmpV2"),
        ("snmpModules", vec![1, 3, 6, 1, 6, 3], "snmpV2"),
        ("snmpMIB", vec![1, 3, 6, 1, 6, 3, 1], "snmpModules"),
        ("snmpMIBObjects", vec![1, 3, 6, 1, 6, 3, 1, 1], "snmpMIB"),
        ("zeroDotZero", vec![0, 0], "itu-t"),
    ]
}

pub fn oid_string(arcs: &[u32]) -> String {
    arcs.iter()
        .map(|a| a.to_string())
        .collect::<Vec<_>>()
        .join(".")
}

pub fn parse_oid_dotted(input: &str) -> Result<Vec<u32>, String> {
    let s = input.trim().trim_start_matches('.');
    if s.is_empty() {
        return Err("empty OID".to_string());
    }
    let mut arcs = Vec::new();
    for part in s.split('.') {
        if part.is_empty() {
            return Err(format!("invalid OID '{}'", input));
        }
        let v: u32 = part
            .parse()
            .map_err(|_| format!("invalid OID component '{}'", part))?;
        arcs.push(v);
    }
    Ok(arcs)
}

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Eq)]
enum TokKind {
    Ident,
    Number,
    Str,
    Sym,
    Eof,
}

#[derive(Clone, Debug)]
struct Token {
    kind: TokKind,
    text: String,
}

impl Token {
    fn is_ident(&self, word: &str) -> bool {
        self.kind == TokKind::Ident && self.text.eq_ignore_ascii_case(word)
    }
    fn is_sym(&self, sym: &str) -> bool {
        self.kind == TokKind::Sym && self.text == sym
    }
}

fn tokenize(text: &str) -> Vec<Token> {
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut i = 0usize;
    let mut tokens: Vec<Token> = Vec::new();
    while i < len {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '-' && i + 1 < len && chars[i + 1] == '-' {
            i += 2;
            while i < len {
                if chars[i] == '\n' {
                    break;
                }
                if chars[i] == '-' && i + 1 < len && chars[i + 1] == '-' {
                    i += 2;
                    break;
                }
                i += 1;
            }
            continue;
        }
        if c == '"' {
            i += 1;
            let mut s = String::new();
            while i < len {
                let ch = chars[i];
                if ch == '"' {
                    if i + 1 < len && chars[i + 1] == '"' {
                        s.push('"');
                        i += 2;
                        continue;
                    }
                    i += 1;
                    break;
                }
                if ch == '\\' && i + 1 < len {
                    s.push(ch);
                    s.push(chars[i + 1]);
                    i += 2;
                    continue;
                }
                s.push(ch);
                i += 1;
            }
            tokens.push(Token { kind: TokKind::Str, text: s });
            continue;
        }
        if c == '\'' {
            let mut s = String::new();
            s.push(c);
            i += 1;
            while i < len {
                let ch = chars[i];
                s.push(ch);
                i += 1;
                if ch == '\'' {
                    if i < len && matches!(chars[i], 'B' | 'H' | 'b' | 'h') {
                        s.push(chars[i]);
                        i += 1;
                    }
                    break;
                }
            }
            tokens.push(Token { kind: TokKind::Str, text: s });
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' {
            let start = i;
            while i < len
                && (chars[i].is_ascii_alphanumeric() || chars[i] == '-' || chars[i] == '_')
            {
                i += 1;
            }
            let word: String = chars[start..i].iter().collect();
            tokens.push(Token { kind: TokKind::Ident, text: word });
            continue;
        }
        if c.is_ascii_digit() {
            let start = i;
            while i < len && chars[i].is_ascii_digit() {
                i += 1;
            }
            tokens.push(Token {
                kind: TokKind::Number,
                text: chars[start..i].iter().collect(),
            });
            continue;
        }
        if c == ':' && i + 2 < len && chars[i + 1] == ':' && chars[i + 2] == '=' {
            tokens.push(Token { kind: TokKind::Sym, text: "::=".to_string() });
            i += 3;
            continue;
        }
        if c == '.' && i + 1 < len && chars[i + 1] == '.' {
            tokens.push(Token { kind: TokKind::Sym, text: "..".to_string() });
            i += 2;
            continue;
        }
        tokens.push(Token { kind: TokKind::Sym, text: c.to_string() });
        i += 1;
    }
    tokens
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
enum OidComp {
    Number(u32),
    Named { name: String, number: Option<u32> },
}

#[derive(Clone, Debug, Default)]
struct RawDef {
    name: String,
    module: String,
    kind: String,
    comps: Vec<OidComp>,
    syntax: String,
    access: String,
    status: String,
    description: String,
    units: String,
    reference: String,
    index: String,
    augments: String,
    defval: String,
    objects: String,
}

#[derive(Clone, Debug, Default)]
struct ParsedModule {
    name: String,
    imports: Vec<(String, String)>,
    defs: Vec<RawDef>,
    types: HashMap<String, String>,
    warnings: Vec<String>,
}

fn is_clause_keyword(text: &str) -> bool {
    matches!(
        text.to_ascii_uppercase().as_str(),
        "SYNTAX"
            | "UNITS"
            | "MAX-ACCESS"
            | "ACCESS"
            | "STATUS"
            | "DESCRIPTION"
            | "REFERENCE"
            | "INDEX"
            | "AUGMENTS"
            | "DEFVAL"
            | "OBJECTS"
            | "NOTIFICATIONS"
            | "LAST-UPDATED"
            | "ORGANIZATION"
            | "CONTACT-INFO"
            | "REVISION"
            | "DISPLAY-HINT"
            | "MODULE"
            | "SUPPORTS"
            | "INCLUDES"
            | "VARIATION"
            | "WRITE-SYNTAX"
            | "MIN-ACCESS"
            | "PRODUCT-RELEASE"
            | "ENTERPRISE"
            | "MANDATORY-GROUPS"
            | "GROUP"
            | "OBJECT"
            | "CREATION-REQUIRES"
            | "TRAP-TYPE"
    )
}

fn tokens_text(tokens: &[Token]) -> String {
    let mut out = String::new();
    let mut prev: Option<&Token> = None;
    for t in tokens {
        let is_str = t.kind == TokKind::Str;
        let piece = if is_str {
            format!("\"{}\"", t.text)
        } else {
            t.text.clone()
        };
        if let Some(p) = prev {
            let ptext = p.text.as_str();
            let ctext = t.text.as_str();
            let no_space_before = matches!(ctext, "," | ")" | "]" | "}" | ";" | ".." | ".")
                || (ctext == "(" && !matches!(ptext.to_ascii_uppercase().as_str(), "SIZE" | "SYNTAX"));
            let no_space_after =
                matches!(ptext, "(" | "[" | "." | ".." | "-") || matches!(ptext, "{") && false;
            let brace_space_close = ctext == "}" && !matches!(ptext, "{");
            let add = !no_space_before && !no_space_after && !brace_space_close;
            if add {
                out.push(' ');
            }
        }
        if t.is_sym("{") {
            // opening brace already separated from previous token by normal spacing
        }
        out.push_str(&piece);
        if t.is_sym(",") {
            out.push(' ');
        }
        prev = Some(t);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clause_value(clauses: &BTreeMap<String, Vec<Token>>, keys: &[&str]) -> String {
    for key in keys {
        if let Some(toks) = clauses.get(*key) {
            if !toks.is_empty() {
                return tokens_text(toks);
            }
        }
    }
    String::new()
}

fn clause_quoted(clauses: &BTreeMap<String, Vec<Token>>, keys: &[&str]) -> String {
    for key in keys {
        if let Some(toks) = clauses.get(*key) {
            let parts: Vec<String> = toks
                .iter()
                .filter(|t| t.kind == TokKind::Str)
                .map(|t| t.text.clone())
                .collect();
            if !parts.is_empty() {
                return parts.join("\n").trim().to_string();
            }
            let text = tokens_text(toks);
            if !text.is_empty() {
                return text;
            }
        }
    }
    String::new()
}

fn split_clauses(header: &[Token], macro_kw: &str) -> BTreeMap<String, Vec<Token>> {
    let mut out: BTreeMap<String, Vec<Token>> = BTreeMap::new();
    let mut current: Option<String> = None;
    let mut depth = 0i32;
    let mut started = false;
    for tok in header {
        if !started {
            if tok.is_ident(macro_kw) {
                started = true;
            }
            continue;
        }
        if tok.kind == TokKind::Sym {
            match tok.text.as_str() {
                "{" | "(" | "[" => depth += 1,
                "}" | ")" | "]" => depth -= 1,
                _ => {}
            }
        }
        if depth == 0 && tok.kind == TokKind::Ident && is_clause_keyword(&tok.text) {
            let key = tok.text.to_ascii_uppercase();
            out.entry(key.clone()).or_default();
            current = Some(key);
            continue;
        }
        if let Some(key) = &current {
            out.entry(key.clone()).or_default().push(tok.clone());
        }
    }
    out
}

fn parse_oid_components(tokens: &[Token]) -> Vec<OidComp> {
    let mut comps = Vec::new();
    let mut i = 0usize;
    while i < tokens.len() {
        let t = &tokens[i];
        match t.kind {
            TokKind::Number => {
                if let Ok(n) = t.text.parse::<u32>() {
                    comps.push(OidComp::Number(n));
                }
                i += 1;
            }
            TokKind::Ident => {
                let name = t.text.clone();
                let mut number = None;
                if i + 3 < tokens.len()
                    && tokens[i + 1].is_sym("(")
                    && tokens[i + 2].kind == TokKind::Number
                    && tokens[i + 3].is_sym(")")
                {
                    number = tokens[i + 2].text.parse::<u32>().ok();
                    i += 4;
                } else if i + 1 < tokens.len() && tokens[i + 1].is_sym("(") {
                    // name ( 123 ) with unexpected spacing / missing close: scan ahead
                    let mut j = i + 2;
                    if j < tokens.len() && tokens[j].kind == TokKind::Number {
                        number = tokens[j].text.parse::<u32>().ok();
                        j += 1;
                        if j < tokens.len() && tokens[j].is_sym(")") {
                            j += 1;
                            i = j;
                        } else {
                            i += 1;
                        }
                    } else {
                        i += 1;
                    }
                } else {
                    i += 1;
                }
                comps.push(OidComp::Named { name, number });
            }
            _ => {
                i += 1;
            }
        }
    }
    comps
}

fn collect_balanced(tokens: &[Token], pos: &mut usize, open: &str, close: &str) -> Vec<Token> {
    let mut out = Vec::new();
    if *pos >= tokens.len() || !tokens[*pos].is_sym(open) {
        return out;
    }
    *pos += 1;
    let mut depth = 1i32;
    while *pos < tokens.len() {
        let t = &tokens[*pos];
        *pos += 1;
        if t.is_sym(open) {
            depth += 1;
        } else if t.is_sym(close) {
            depth -= 1;
            if depth == 0 {
                break;
            }
        }
        out.push(t.clone());
    }
    out
}

fn consume_type_expr(tokens: &[Token], pos: &mut usize) -> Vec<Token> {
    let mut out = Vec::new();
    if *pos >= tokens.len() {
        return out;
    }
    if tokens[*pos].is_sym("[") {
        out.push(tokens[*pos].clone());
        *pos += 1;
        out.extend(collect_balanced(tokens, pos, "[", "]"));
        if *pos < tokens.len() && tokens[*pos].is_sym("]") {
            out.push(tokens[*pos].clone());
            *pos += 1;
        }
    }
    let mut want_type_after_of = false;
    let mut first = true;
    loop {
        if *pos >= tokens.len() {
            break;
        }
        let t = &tokens[*pos];
        if t.kind == TokKind::Ident {
            let up = t.text.to_ascii_uppercase();
            let continuation = matches!(
                up.as_str(),
                "STRING" | "IDENTIFIER" | "OF" | "IMPLICIT" | "EXPLICIT" | "DEFINED" | "BY"
            );
            if first || continuation || want_type_after_of {
                if up == "OF" {
                    want_type_after_of = true;
                } else {
                    want_type_after_of = false;
                }
                out.push(t.clone());
                *pos += 1;
                first = false;
                continue;
            }
            break;
        }
        if t.is_sym("{") || t.is_sym("(") {
            let open = if t.is_sym("{") { "{" } else { "(" };
            let close = if open == "{" { "}" } else { ")" };
            let inner = collect_balanced(tokens, pos, open, close);
            out.push(Token { kind: TokKind::Sym, text: open.to_string() });
            out.extend(inner);
            out.push(Token { kind: TokKind::Sym, text: close.to_string() });
            first = false;
            continue;
        }
        if t.is_sym("|") {
            out.push(t.clone());
            *pos += 1;
            out.extend(consume_type_expr(tokens, pos));
            break;
        }
        if t.is_sym("..") || t.kind == TokKind::Number {
            // range constraint without parentheses, consume until comma/brace
            out.push(t.clone());
            *pos += 1;
            continue;
        }
        if t.kind == TokKind::Str && out.is_empty() {
            out.push(t.clone());
            *pos += 1;
            break;
        }
        break;
    }
    out
}

fn skip_begin_end(tokens: &[Token], pos: &mut usize) {
    let mut depth = 0i32;
    while *pos < tokens.len() {
        let t = &tokens[*pos];
        *pos += 1;
        if t.is_ident("BEGIN") {
            depth += 1;
        } else if t.is_ident("END") {
            depth -= 1;
            if depth <= 0 {
                break;
            }
        }
    }
}

fn parse_imports(tokens: &[Token], pos: &mut usize) -> Vec<(String, String)> {
    let mut imports = Vec::new();
    *pos += 1; // IMPORTS
    let mut pending: Vec<String> = Vec::new();
    while *pos < tokens.len() {
        let t = &tokens[*pos];
        if t.is_sym(";") {
            *pos += 1;
            break;
        }
        if t.is_ident("FROM") {
            *pos += 1;
            if *pos < tokens.len() && tokens[*pos].kind == TokKind::Ident {
                let module = tokens[*pos].text.clone();
                *pos += 1;
                for sym in pending.drain(..) {
                    imports.push((sym, module.clone()));
                }
                if *pos < tokens.len() && tokens[*pos].is_sym("{") {
                    collect_balanced(tokens, pos, "{", "}");
                }
            }
            continue;
        }
        if t.kind == TokKind::Ident {
            pending.push(t.text.clone());
        }
        *pos += 1;
    }
    imports
}

fn parse_textual_convention(tokens: &[Token], pos: &mut usize) -> (String, HashMap<String, String>) {
    let mut syntax = String::new();
    let mut all_types: HashMap<String, String> = HashMap::new();
    // pos points just after TEXTUAL-CONVENTION
    loop {
        if *pos >= tokens.len() {
            break;
        }
        let t = &tokens[*pos];
        if t.kind != TokKind::Ident {
            break;
        }
        let key = t.text.to_ascii_uppercase();
        match key.as_str() {
            "DISPLAY-HINT" | "STATUS" | "DESCRIPTION" | "REFERENCE" => {
                *pos += 1;
                let mut collected: Vec<Token> = Vec::new();
                while *pos < tokens.len() {
                    let nt = &tokens[*pos];
                    if nt.kind == TokKind::Sym && nt.text == "}" {
                        break;
                    }
                    if nt.kind == TokKind::Ident && is_clause_keyword(&nt.text) {
                        let up = nt.text.to_ascii_uppercase();
                        if up == "SYNTAX"
                            || up == "STATUS"
                            || up == "DESCRIPTION"
                            || up == "REFERENCE"
                            || up == "DISPLAY-HINT"
                        {
                            break;
                        }
                    }
                    collected.push(nt.clone());
                    *pos += 1;
                }
                if !collected.is_empty() {
                    let text = clause_from_tokens(&collected);
                    all_types.insert(key, text);
                }
            }
            "SYNTAX" => {
                *pos += 1;
                let expr = consume_type_expr(tokens, pos);
                syntax = tokens_text(&expr);
            }
            _ => break,
        }
    }
    (syntax, all_types)
}

fn clause_from_tokens(tokens: &[Token]) -> String {
    let parts: Vec<String> = tokens
        .iter()
        .filter(|t| t.kind == TokKind::Str)
        .map(|t| t.text.clone())
        .collect();
    if !parts.is_empty() {
        parts.join("\n").trim().to_string()
    } else {
        tokens_text(tokens)
    }
}

fn parse_module(text: &str, fallback: &str) -> ParsedModule {
    let tokens = tokenize(text);
    let mut module = ParsedModule::default();
    let mut pos = 0usize;
    let mut module_name = fallback.to_string();

    if let Some(di) = tokens.iter().position(|t| t.is_ident("DEFINITIONS")) {
        if di > 0 && tokens[di - 1].kind == TokKind::Ident {
            module_name = tokens[di - 1].text.clone();
        }
        if let Some(bi) = tokens[di..].iter().position(|t| t.is_ident("BEGIN")) {
            pos = di + bi + 1;
        }
    }
    if module_name.is_empty() {
        module_name = "UNKNOWN-MIB".to_string();
    }
    module.name = module_name;

    while pos < tokens.len() {
        let t = &tokens[pos];
        if t.is_ident("END") {
            break;
        }
        if t.is_ident("IMPORTS") {
            module.imports.extend(parse_imports(&tokens, &mut pos));
            continue;
        }
        if t.is_ident("EXPORTS") {
            while pos < tokens.len() && !tokens[pos].is_sym(";") {
                pos += 1;
            }
            if pos < tokens.len() {
                pos += 1;
            }
            continue;
        }
        if t.kind != TokKind::Ident {
            pos += 1;
            continue;
        }
        let stmt_name = t.text.clone();
        if stmt_name.eq_ignore_ascii_case("END") {
            break;
        }
        pos += 1;

        // Collect header tokens until the top-level ::=
        let mut header: Vec<Token> = Vec::new();
        let mut depth = 0i32;
        let mut found_assign = false;
        while pos < tokens.len() {
            let tk = &tokens[pos];
            if depth == 0 && tk.is_sym("::=") {
                pos += 1;
                found_assign = true;
                break;
            }
            if depth == 0 && tk.is_ident("END") {
                break;
            }
            if tk.kind == TokKind::Sym {
                match tk.text.as_str() {
                    "{" | "(" | "[" => depth += 1,
                    "}" | ")" | "]" => {
                        if depth > 0 {
                            depth -= 1
                        }
                    }
                    _ => {}
                }
            }
            header.push(tk.clone());
            pos += 1;
        }
        if !found_assign {
            continue;
        }

        // MACRO definitions (base MIBs) contain a BEGIN ... END block.
        if header.iter().any(|h| h.is_ident("MACRO")) {
            if pos < tokens.len() && tokens[pos].is_ident("BEGIN") {
                skip_begin_end(&tokens, &mut pos);
            }
            continue;
        }

        // Textual convention: \`Name ::= TEXTUAL-CONVENTION ...\`
        if pos < tokens.len() && tokens[pos].is_ident("TEXTUAL-CONVENTION") {
            pos += 1;
            let (syntax, meta) = parse_textual_convention(&tokens, &mut pos);
            module.types.insert(stmt_name.clone(), syntax.clone());
            if let Some(desc) = meta.get("DESCRIPTION") {
                let _ = desc;
            }
            continue;
        }

        let upper: Vec<String> = header.iter().map(|h| h.text.to_ascii_uppercase()).collect();
        let contains = |kw: &str| upper.iter().any(|u| u == kw);
        let mut kind = String::new();
        let mut macro_kw = String::new();
        for candidate in [
            "OBJECT-TYPE",
            "MODULE-IDENTITY",
            "OBJECT-IDENTITY",
            "NOTIFICATION-TYPE",
            "OBJECT-GROUP",
            "NOTIFICATION-GROUP",
            "MODULE-COMPLIANCE",
            "AGENT-CAPABILITIES",
        ] {
            if contains(candidate) {
                kind = candidate.to_string();
                macro_kw = candidate.to_string();
                break;
            }
        }
        if kind.is_empty() && contains("OBJECT") && contains("IDENTIFIER") {
            kind = "OBJECT IDENTIFIER".to_string();
        }
        let header_is_empty = header.is_empty();
        let next_is_brace = pos < tokens.len() && tokens[pos].is_sym("{");

        if kind.is_empty() && header_is_empty && next_is_brace {
            kind = "OBJECT IDENTIFIER".to_string();
        }

        let is_oid_macro = matches!(
            kind.as_str(),
            "OBJECT-TYPE"
                | "MODULE-IDENTITY"
                | "OBJECT-IDENTITY"
                | "NOTIFICATION-TYPE"
                | "OBJECT-GROUP"
                | "NOTIFICATION-GROUP"
                | "MODULE-COMPLIANCE"
                | "AGENT-CAPABILITIES"
                | "OBJECT IDENTIFIER"
        );

        if is_oid_macro && next_is_brace {
            let oid_tokens = collect_balanced(&tokens, &mut pos, "{", "}");
            let comps = parse_oid_components(&oid_tokens);
            let mut def = RawDef {
                name: stmt_name.clone(),
                module: module.name.clone(),
                kind: kind.clone(),
                comps,
                ..Default::default()
            };
            if !macro_kw.is_empty() {
                let clauses = split_clauses(&header, &macro_kw);
                if macro_kw == "OBJECT-TYPE" {
                    def.syntax = clause_value(&clauses, &["SYNTAX"]);
                    def.units = clause_quoted(&clauses, &["UNITS"]);
                    def.access = clause_value(&clauses, &["MAX-ACCESS", "ACCESS"]);
                    def.status = clause_value(&clauses, &["STATUS"]);
                    def.description = clause_quoted(&clauses, &["DESCRIPTION"]);
                    def.reference = clause_quoted(&clauses, &["REFERENCE"]);
                    def.index = clause_value(&clauses, &["INDEX"]);
                    def.augments = clause_value(&clauses, &["AUGMENTS"]);
                    def.defval = clause_value(&clauses, &["DEFVAL"]);
                } else if macro_kw == "NOTIFICATION-TYPE" || macro_kw == "OBJECT-GROUP" || macro_kw == "NOTIFICATION-GROUP" {
                    def.status = clause_value(&clauses, &["STATUS"]);
                    def.description = clause_quoted(&clauses, &["DESCRIPTION"]);
                    def.reference = clause_quoted(&clauses, &["REFERENCE"]);
                    def.objects = clause_value(&clauses, &["OBJECTS", "NOTIFICATIONS"]);
                } else {
                    // MODULE-IDENTITY, MODULE-COMPLIANCE, AGENT-CAPABILITIES, OBJECT-IDENTITY
                    def.status = clause_value(&clauses, &["STATUS"]);
                    def.description = clause_quoted(&clauses, &["DESCRIPTION"]);
                    def.reference = clause_quoted(&clauses, &["REFERENCE"]);
                    def.objects = clause_value(&clauses, &["OBJECTS", "INCLUDES", "SUPPORTS"]);
                }
            }
            if def.comps.is_empty() {
                module.warnings.push(format!(
                    "{} {} has an unparsable OID assignment",
                    kind, stmt_name
                ));
            }
            module.defs.push(def);
            continue;
        }

        // Type or value assignment (not an OID-bearing definition)
        if pos < tokens.len() {
            let tk = &tokens[pos];
            let mut rhs: Vec<Token> = Vec::new();
            if tk.is_sym("{") {
                rhs.push(tk.clone());
                let inner = collect_balanced(&tokens, &mut pos, "{", "}");
                rhs.extend(inner);
                rhs.push(Token { kind: TokKind::Sym, text: "}".to_string() });
            } else if tk.kind == TokKind::Number || tk.kind == TokKind::Str {
                rhs.push(tk.clone());
                pos += 1;
            } else if tk.is_sym("-") && pos + 1 < tokens.len() && tokens[pos + 1].kind == TokKind::Number {
                rhs.push(tk.clone());
                rhs.push(tokens[pos + 1].clone());
                pos += 2;
            } else {
                rhs = consume_type_expr(&tokens, &mut pos);
                // A value assignment may reference another constant: \`foo INTEGER ::= bar\`
                if header.len() == 1 && pos < tokens.len() && tokens[pos].is_sym(".") {
                    // qualified name Module.symbol
                    rhs.push(tokens[pos].clone());
                    pos += 1;
                    if pos < tokens.len() {
                        rhs.push(tokens[pos].clone());
                        pos += 1;
                    }
                }
            }
            if header_is_empty || header.iter().all(|h| h.kind == TokKind::Ident) && header.len() <= 2 {
                let text = tokens_text(&rhs);
                if !text.is_empty() {
                    module.types.insert(stmt_name.clone(), text);
                }
            }
        }
    }

    let _ = module.types.len();
    module
}

// ---------------------------------------------------------------------------
// OID resolution and compilation
// ---------------------------------------------------------------------------

fn all_comp_names(comps: &[OidComp]) -> Vec<String> {
    comps
        .iter()
        .filter_map(|c| match c {
            OidComp::Named { name, .. } => Some(name.clone()),
            _ => None,
        })
        .collect()
}

fn first_named(comps: &[OidComp]) -> String {
    comps
        .iter()
        .find_map(|c| match c {
            OidComp::Named { name, .. } => Some(name.clone()),
            _ => None,
        })
        .unwrap_or_default()
}

/// Resolve an OID component list using lookups. Also returns inline named
/// prefix mappings (so \`{ iso(1) org(3) dod(6) ... }\` teaches those names).
fn resolve_components<F>(comps: &[OidComp], lookup: &F) -> Option<(Vec<u32>, Vec<(String, Vec<u32>)>)>
where
    F: Fn(&str) -> Option<Vec<u32>>,
{
    if comps.is_empty() {
        return None;
    }
    let mut arcs: Vec<u32> = Vec::new();
    let mut learned: Vec<(String, Vec<u32>)> = Vec::new();

    match &comps[0] {
        OidComp::Number(n) => arcs.push(*n),
        OidComp::Named { name, number } => {
            let base = lookup(name)?;
            arcs = base;
            if let Some(n) = number {
                if arcs.last() != Some(n) {
                    // The inline number should match the last arc of the named root.
                    // If it does not, still append only when the base was not found,
                    // which cannot happen here; keep the canonical root OID.
                    let _ = n;
                }
            }
            learned.push((name.clone(), arcs.clone()));
        }
    }

    for comp in &comps[1..] {
        match comp {
            OidComp::Number(n) => arcs.push(*n),
            OidComp::Named { name, number } => {
                if let Some(n) = number {
                    arcs.push(*n);
                    learned.push((name.clone(), arcs.clone()));
                } else if let Some(base) = lookup(name) {
                    if base.len() >= arcs.len() && base[..arcs.len()] == arcs[..] {
                        arcs.extend_from_slice(&base[arcs.len()..]);
                    } else {
                        arcs = base;
                    }
                    learned.push((name.clone(), arcs.clone()));
                } else {
                    return None;
                }
            }
        }
    }
    Some((arcs, learned))
}

fn compile(sources: &BTreeMap<String, SourceFile>) -> Compiled {
    let mut compiled = Compiled::default();
    let builtin_roots_list = builtin_roots();

    // 1. Parse every source file.
    let mut parsed_modules: Vec<ParsedModule> = Vec::new();
    let mut module_sources: Vec<String> = Vec::new();
    let mut seen_module_names: HashSet<String> = HashSet::new();
    for (key, src) in sources {
        compiled.files.push(src.hint.clone());
        let hint_name = Path::new(&src.hint)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("PASTED-MIB")
            .to_string();
        let mut parsed = parse_module(&src.text, &hint_name);
        if parsed.name.is_empty() {
            parsed.name = hint_name;
        }
        if !seen_module_names.insert(parsed.name.clone()) {
            compiled.warnings.push(format!(
                "duplicate module '{}' from {} ignored (first loaded definition wins)",
                parsed.name, src.hint
            ));
            let _ = key;
            continue;
        }
        module_sources.push(src.hint.clone());
        parsed_modules.push(parsed);
    }

    // 2. Collect work definitions.
    let mut work_defs: Vec<RawDef> = Vec::new();
    let mut import_meta: Vec<(String, Vec<String>, Vec<String>, String)> = Vec::new();
    for pm in &parsed_modules {
        for def in &pm.defs {
            work_defs.push(def.clone());
        }
        let imports: Vec<String> = pm.imports.iter().map(|(s, m)| format!("{} from {}", s, m)).collect();
        let imported_modules: Vec<String> = {
            let mut mods: Vec<String> = pm.imports.iter().map(|(_, m)| m.clone()).collect();
            mods.sort();
            mods.dedup();
            mods
        };
        import_meta.push((pm.name.clone(), imports.clone(), imported_modules, String::new()));
    }

    // 3. Seed symbol table with standard roots.
    let mut symbols: HashMap<String, Vec<u32>> = HashMap::new();
    for (name, arcs, _parent) in &builtin_roots_list {
        symbols.insert(name.to_ascii_lowercase(), arcs.clone());
    }

    // 4. Resolve OIDs iteratively (handles forward references and cross-module imports).
    let mut resolved: Vec<Option<Vec<u32>>> = vec![None; work_defs.len()];
    let mut module_defs: HashMap<String, HashMap<String, Vec<u32>>> = HashMap::new();
    for pm in &parsed_modules {
        module_defs.insert(pm.name.clone(), HashMap::new());
    }

    let mut progress = true;
    while progress {
        progress = false;
        for (idx, def) in work_defs.iter().enumerate() {
            if resolved[idx].is_some() {
                continue;
            }
            let module_scope = module_defs.get(&def.module);
            let lookup = |name: &str| -> Option<Vec<u32>> {
                let lower = name.to_ascii_lowercase();
                if let Some(scope) = module_scope {
                    if let Some(v) = scope.get(&lower) {
                        return Some(v.clone());
                    }
                }
                symbols.get(&lower).cloned()
            };
            if def.comps.is_empty() {
                continue;
            }
            if let Some((arcs, learned)) = resolve_components(&def.comps, &lookup) {
                resolved[idx] = Some(arcs.clone());
                if let Some(scope) = module_defs.get_mut(&def.module) {
                    scope.insert(def.name.to_ascii_lowercase(), arcs.clone());
                }
                for (name, oid) in learned {
                    symbols
                        .entry(name.to_ascii_lowercase())
                        .or_insert_with(|| oid.clone());
                }
                symbols
                    .entry(def.name.to_ascii_lowercase())
                    .or_insert_with(|| arcs);
                progress = true;
            }
        }
    }

    // 5. Build flat definition nodes.
    let mut flat: Vec<MibNode> = Vec::new();
    let mut unresolved_count = 0usize;
    let mut module_node_counts: HashMap<String, usize> = HashMap::new();
    let mut module_unresolved: HashMap<String, usize> = HashMap::new();
    for (idx, def) in work_defs.iter().enumerate() {
        let oid_arcs = resolved[idx].clone();
        let oid_str = match &oid_arcs {
            Some(a) => oid_string(a),
            None => String::new(),
        };
        let unresolved = oid_arcs.is_none();
        if unresolved {
            unresolved_count += 1;
        }
        *module_node_counts.entry(def.module.clone()).or_insert(0) += 1;
        if unresolved {
            *module_unresolved.entry(def.module.clone()).or_insert(0) += 1;
        }
        let parent = if let Some(arcs) = &oid_arcs {
            if arcs.len() > 1 {
                // Prefer the textual parent name if it exists, else previous arc.
                let textual = first_named(&def.comps);
                if textual.is_empty() {
                    arcs[arcs.len() - 2].to_string()
                } else {
                    textual
                }
            } else {
                String::new()
            }
        } else {
            first_named(&def.comps)
        };
        let subid = if let Some(arcs) = &oid_arcs {
            arcs.last().map(|a| a.to_string()).unwrap_or_default()
        } else {
            def.comps
                .last()
                .and_then(|c| match c {
                    OidComp::Number(n) => Some(n.to_string()),
                    OidComp::Named { number, .. } => number.map(|n| n.to_string()),
                })
                .unwrap_or_default()
        };
        let aliases = all_comp_names(&def.comps)
            .into_iter()
            .filter(|n| !n.eq_ignore_ascii_case(&def.name))
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        flat.push(MibNode {
            name: def.name.clone(),
            oid: oid_str,
            kind: def.kind.clone(),
            parent,
            subid,
            syntax: def.syntax.clone(),
            access: def.access.clone(),
            status: def.status.clone(),
            description: def.description.clone(),
            module: def.module.clone(),
            units: def.units.clone(),
            reference: def.reference.clone(),
            index: def.index.clone(),
            augments: def.augments.clone(),
            defval: def.defval.clone(),
            objects: def.objects.clone(),
            aliases,
            unresolved,
            children: Vec::new(),
        });
    }

    // 6. Build built-in root nodes (used in tree and search).
    for (name, arcs, parent) in &builtin_roots_list {
        let subid = arcs.last().map(|a| a.to_string()).unwrap_or_default();
        compiled.builtin_nodes.push(MibNode {
            name: name.to_string(),
            oid: oid_string(arcs),
            kind: "ROOT".to_string(),
            parent: parent.to_string(),
            subid,
            syntax: String::new(),
            access: String::new(),
            status: String::new(),
            description: "Built-in standard OID root".to_string(),
            module: "BUILTIN".to_string(),
            units: String::new(),
            reference: String::new(),
            index: String::new(),
            augments: String::new(),
            defval: String::new(),
            objects: String::new(),
            aliases: Vec::new(),
            unresolved: false,
            children: Vec::new(),
        });
    }

    // 7. Primary node per OID + aliases.
    struct TrieNode {
        def: Option<MibNode>,
        synthetic_name: Option<String>,
    }
    let mut trie: BTreeMap<Vec<u32>, TrieNode> = BTreeMap::new();
    let mut primary_by_oid: BTreeMap<Vec<u32>, MibNode> = BTreeMap::new();
    let mut oid_names: HashMap<Vec<u32>, Vec<String>> = HashMap::new();
    for node in &flat {
        if node.unresolved || node.oid.is_empty() {
            continue;
        }
        if let Ok(arcs) = parse_oid_dotted(&node.oid) {
            oid_names.entry(arcs.clone()).or_default().push(node.name.clone());
            primary_by_oid.entry(arcs).or_insert_with(|| node.clone());
        }
    }
    for (name, arcs, _parent) in &builtin_roots_list {
        oid_names.entry(arcs.clone()).or_default().push(name.to_string());
        primary_by_oid
            .entry(arcs.clone())
            .or_insert_with(|| {
                MibNode {
                    name: name.to_string(),
                    oid: oid_string(arcs),
                    kind: "ROOT".to_string(),
                    parent: String::new(),
                    subid: arcs.last().map(|a| a.to_string()).unwrap_or_default(),
                    description: "Built-in standard OID root".to_string(),
                    module: "BUILTIN".to_string(),
                    ..Default::default()
                }
            });
    }
    // Ensure ancestor OIDs exist so the tree is connected.
    let existing_keys: Vec<Vec<u32>> = primary_by_oid.keys().cloned().collect();
    for arcs in &existing_keys {
        for l in 1..arcs.len() {
            let prefix = arcs[..l].to_vec();
            if !primary_by_oid.contains_key(&prefix) {
                let label = prefix
                    .last()
                    .map(|a| a.to_string())
                    .unwrap_or_default();
                trie.entry(prefix.clone()).or_insert(TrieNode {
                    def: None,
                    synthetic_name: Some(label),
                });
            }
        }
    }
    // Populate trie with primary definitions and record aliases.
    for (arcs, mut node) in primary_by_oid {
        if let Some(names) = oid_names.get(&arcs) {
            let mut aliases: Vec<String> = names
                .iter()
                .filter(|n| !n.eq_ignore_ascii_case(&node.name))
                .cloned()
                .collect();
            aliases.sort();
            aliases.dedup();
            node.aliases = aliases;
        }
        trie.insert(arcs, TrieNode { def: Some(node), synthetic_name: None });
    }
    // Fill trie entries that only existed as synthetic entries but now have real primary
    // (handled by insert above). Also record unresolved nodes under pseudo root.

    // 8. Convert trie into MibNode tree.
    fn build_trie_children(
        trie: &BTreeMap<Vec<u32>, TrieNode>,
        prefix: &[u32],
        parent_name: &str,
    ) -> Vec<MibNode> {
        let mut out = Vec::new();
        let mut arcs_iter: Vec<Vec<u32>> = trie
            .keys()
            .filter(|k| k.len() == prefix.len() + 1 && k.starts_with(prefix))
            .cloned()
            .collect();
        arcs_iter.sort();
        for arcs in arcs_iter {
            let entry = trie.get(&arcs).unwrap();
            let mut node = if let Some(def) = &entry.def {
                def.clone()
            } else {
                MibNode {
                    name: entry
                        .synthetic_name
                        .clone()
                        .unwrap_or_else(|| arcs.last().map(|a| a.to_string()).unwrap_or_default()),
                    oid: oid_string(&arcs),
                    kind: "OID".to_string(),
                    parent: String::new(),
                    subid: arcs.last().map(|a| a.to_string()).unwrap_or_default(),
                    description: String::new(),
                    module: String::new(),
                    ..Default::default()
                }
            };
            node.parent = parent_name.to_string();
            node.subid = arcs.last().map(|a| a.to_string()).unwrap_or_default();
            node.oid = oid_string(&arcs);
            node.children = build_trie_children(trie, &arcs, &node.name);
            // A pure synthetic placeholder that got no children should still be hidden? keep.
            out.push(node);
        }
        out
    }
    let mut tree = build_trie_children(&trie, &[], "");
    // Add unresolved pseudo-root if any.
    let unresolved_nodes: Vec<MibNode> = flat
        .iter()
        .filter(|n| n.unresolved)
        .cloned()
        .collect();
    if !unresolved_nodes.is_empty() {
        let mut pseudo = MibNode {
            name: "Unresolved".to_string(),
            oid: String::new(),
            kind: "UNRESOLVED".to_string(),
            parent: String::new(),
            subid: String::new(),
            description: "Definitions whose parent OID could not be resolved with the currently loaded MIB modules.".to_string(),
            module: "SYSTEM".to_string(),
            children: unresolved_nodes.into_iter().map(|mut n| { n.children.clear(); n }).collect(),
            unresolved: true,
            ..Default::default()
        };
        pseudo.children.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        tree.push(pseudo);
    }
    // Clean empty placeholder roots (e.g. root arcs 0/2 with no children).
    tree.retain(|n| !n.children.is_empty() || n.kind != "OID");

    // 9. Module metadata.
    for (i, pm) in parsed_modules.iter().enumerate() {
        let name = pm.name.clone();
        let imports = import_meta
            .iter()
            .find(|(m, _, _, _)| m == &name)
            .map(|(_, i2, _, _)| i2.clone())
            .unwrap_or_default();
        compiled.modules.push(ModuleInfo {
            name: name.clone(),
            source: module_sources.get(i).cloned().unwrap_or_default(),
            nodes: *module_node_counts.get(&name).unwrap_or(&0),
            unresolved: *module_unresolved.get(&name).unwrap_or(&0),
            imports,
            warnings: pm.warnings.clone(),
        });
    }

    // 10. Symbol and OID lookup tables.
    let mut oid_table: Vec<(Vec<u32>, String, String)> = Vec::new();
    for (arcs, node) in &trie {
        if let Some(def) = &node.def {
            if def.kind != "ROOT" || !def.module.is_empty() {
                oid_table.push((arcs.clone(), def.name.clone(), def.module.clone()));
            }
        }
    }
    oid_table.sort_by(|a, b| b.0.len().cmp(&a.0.len()).then_with(|| a.1.cmp(&b.1)));

    let mut symbols_out: HashMap<String, Vec<u32>> = HashMap::new();
    for (name, arcs, _) in &builtin_roots_list {
        symbols_out.insert(name.to_ascii_lowercase(), arcs.clone());
    }
    for (idx, def) in work_defs.iter().enumerate() {
        if let Some(arcs) = &resolved[idx] {
            symbols_out
                .entry(def.name.to_ascii_lowercase())
                .or_insert_with(|| arcs.clone());
            for comp in &def.comps {
                if let OidComp::Named { name, .. } = comp {
                    if let Some(sym) = symbols.get(&name.to_ascii_lowercase()) {
                        symbols_out
                            .entry(name.to_ascii_lowercase())
                            .or_insert_with(|| sym.clone());
                    }
                }
            }
        }
    }

    compiled.flat = flat;
    compiled.tree = tree;
    compiled.symbols = symbols_out;
    compiled.oid_table = oid_table;
    compiled.total = work_defs.len();
    compiled.unresolved = unresolved_count;
    for info in &compiled.modules {
        compiled.warnings.extend(info.warnings.iter().cloned());
    }
    compiled
}

impl MibStore {
    pub fn new() -> Self {
        let mut store = MibStore::default();
        store.compiled = compile(&store.sources);
        store
    }

    fn rebuild(&mut self) {
        self.compiled = compile(&self.sources);
    }

    pub fn summary(&self) -> LoadSummary {
        LoadSummary {
            modules: self.compiled.modules.clone(),
            total: self.compiled.total,
            unresolved: self.compiled.unresolved,
            files: self.compiled.files.clone(),
            warnings: self.compiled.warnings.clone(),
        }
    }

    pub fn tree(&self) -> Vec<MibNode> {
        self.compiled.tree.clone()
    }

    pub fn modules(&self) -> Vec<ModuleInfo> {
        self.compiled.modules.clone()
    }

    pub fn search(&self, query: &str) -> Vec<MibNode> {
        let q = query.trim().to_ascii_lowercase();
        if q.is_empty() {
            return Vec::new();
        }
        let mut results: Vec<MibNode> = Vec::new();
        let mut seen: HashSet<(String, String)> = HashSet::new();
        for node in self.compiled.flat.iter().chain(self.compiled.builtin_nodes.iter()) {
            let name_match = node.name.to_ascii_lowercase().contains(&q)
                || node.aliases.iter().any(|a| a.to_ascii_lowercase().contains(&q));
            let oid_match = !node.oid.is_empty() && node.oid.contains(&q);
            if name_match || oid_match {
                if seen.insert((node.name.to_ascii_lowercase(), node.oid.clone())) {
                    let mut n = node.clone();
                    n.children.clear();
                    results.push(n);
                }
            }
        }
        results.sort_by(|a, b| {
            let ax = a.name.eq_ignore_ascii_case(&q);
            let bx = b.name.eq_ignore_ascii_case(&q);
            bx.cmp(&ax)
                .then_with(|| a.name.len().cmp(&b.name.len()))
                .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
        });
        results.truncate(500);
        results
    }

    pub fn node_details(&self, key: &str) -> Option<MibNode> {
        let k = key.trim();
        if k.is_empty() {
            return None;
        }
        let lower = k.to_ascii_lowercase();
        for node in self.compiled.flat.iter().chain(self.compiled.builtin_nodes.iter()) {
            if node.name.to_ascii_lowercase() == lower {
                return Some(node.clone());
            }
        }
        if let Ok(arcs) = parse_oid_dotted(k) {
            let oid = oid_string(&arcs);
            for node in self.compiled.flat.iter().chain(self.compiled.builtin_nodes.iter()) {
                if node.oid == oid {
                    return Some(node.clone());
                }
            }
            // Instance OID: find longest matching prefix.
            let mut best: Option<&MibNode> = None;
            let mut best_len = 0usize;
            for node in self.compiled.flat.iter().chain(self.compiled.builtin_nodes.iter()) {
                if node.oid.is_empty() {
                    continue;
                }
                if let Ok(node_arcs) = parse_oid_dotted(&node.oid) {
                    if node_arcs.len() <= arcs.len() && arcs.starts_with(&node_arcs) && node_arcs.len() > best_len {
                        best_len = node_arcs.len();
                        best = Some(node);
                    }
                }
            }
            if let Some(base) = best {
                let suffix = arcs[best_len..]
                    .iter()
                    .map(|a| a.to_string())
                    .collect::<Vec<_>>();
                let mut node = base.clone();
                node.name = if suffix.is_empty() {
                    base.name.clone()
                } else {
                    format!("{}.{}", base.name, suffix.join("."))
                };
                node.oid = oid;
                node.subid = suffix.last().cloned().unwrap_or_else(|| base.subid.clone());
                node.parent = base.name.clone();
                node.children.clear();
                return Some(node);
            }
        }
        None
    }

    pub fn resolve_oid(&self, input: &str) -> Result<Vec<u32>, String> {
        let s = input.trim();
        if s.is_empty() {
            return Err("empty OID or name".to_string());
        }
        let numeric = s.trim_start_matches('.').chars().all(|c| c.is_ascii_digit() || c == '.');
        if numeric {
            return parse_oid_dotted(s);
        }
        // Try full name (case-insensitive), then strip numeric instance suffix.
        let parts: Vec<&str> = s.split('.').collect();
        for take in (1..=parts.len()).rev() {
            let candidate = parts[..take].join(".");
            if let Some(base) = self.compiled.symbols.get(&candidate.to_ascii_lowercase()) {
                let mut arcs = base.clone();
                let mut ok = true;
                for p in &parts[take..] {
                    match p.parse::<u32>() {
                        Ok(n) => arcs.push(n),
                        Err(_) => {
                            ok = false;
                            break;
                        }
                    }
                }
                if ok {
                    return Ok(arcs);
                }
            }
        }
        // Allow dotted OID prefixed by a symbol: e.g. "sysDescr.0" handled above;
        // also names that were defined inside OID arcs (aliases).
        Err(format!("unknown OID or symbol '{}'", input))
    }

    /// Resolve an OID to a symbolic name with instance suffix (longest prefix match).
    pub fn name_for_oid(&self, arcs: &[u32]) -> Option<String> {
        let mut best: Option<(Vec<u32>, String)> = None;
        for (node_arcs, name, _module) in &self.compiled.oid_table {
            if node_arcs.len() <= arcs.len() && arcs.starts_with(node_arcs.as_slice()) {
                if best
                    .as_ref()
                    .map(|(b, _)| node_arcs.len() > b.len())
                    .unwrap_or(true)
                {
                    best = Some((node_arcs.clone(), name.clone()));
                }
            }
        }
        if best.is_none() {
            for (name, node_arcs, _) in builtin_roots() {
                if node_arcs.len() <= arcs.len() && arcs.starts_with(&node_arcs) {
                    if best
                        .as_ref()
                        .map(|(b, _)| node_arcs.len() > b.len())
                        .unwrap_or(true)
                    {
                        best = Some((node_arcs, name.to_string()));
                    }
                }
            }
        }
        best.map(|(base, name)| {
            let suffix = &arcs[base.len()..];
            if suffix.is_empty() {
                name
            } else {
                format!(
                    "{}.{}",
                    name,
                    suffix
                        .iter()
                        .map(|a| a.to_string())
                        .collect::<Vec<_>>()
                        .join(".")
                )
            }
        })
    }

    pub fn has_symbol(&self, name: &str) -> bool {
        self.compiled.symbols.contains_key(&name.to_ascii_lowercase())
    }

    pub fn load_paths(&mut self, paths: &[String]) -> LoadSummary {
        let mut warnings: Vec<String> = Vec::new();
        let mut collected: Vec<std::path::PathBuf> = Vec::new();
        for raw in paths {
            let p = Path::new(raw.trim());
            if !p.exists() {
                warnings.push(format!("path not found: {}", raw));
                continue;
            }
            if p.is_dir() {
                match fs::read_dir(p) {
                    Ok(entries) => {
                        let mut dir_files: Vec<std::path::PathBuf> = Vec::new();
                        for e in entries.flatten() {
                            let ep = e.path();
                            if ep.is_file() {
                                let ext = ep
                                    .extension()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or("")
                                    .to_ascii_lowercase();
                                let name_lower = ep
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or("")
                                    .to_ascii_lowercase();
                                let candidate = matches!(
                                    ext.as_str(),
                                    "mib" | "txt" | "my" | "asn1" | "asn" | "smi" | "myi"
                                ) || name_lower.contains("mib");
                                if candidate {
                                    dir_files.push(ep);
                                }
                            }
                        }
                        dir_files.sort();
                        collected.extend(dir_files);
                    }
                    Err(e) => warnings.push(format!("failed to read directory {}: {}", raw, e)),
                }
            } else {
                collected.push(p.to_path_buf());
            }
        }

        // Parse and add each file; replace an existing source with the same module name.
        for file in collected {
            let path_str = file.to_string_lossy().to_string();
            match fs::read(&file) {
                Ok(bytes) => {
                    let text = String::from_utf8_lossy(&bytes).to_string();
                    if text.trim().is_empty() || !text.to_ascii_lowercase().contains("definitions")
                        && !text.contains("::=")
                    {
                        warnings.push(format!("skipped (not a MIB module): {}", path_str));
                        continue;
                    }
                    let hint = file
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("MIB")
                        .to_string();
                    let parsed_name = parse_module(&text, &hint).name;
                    // Remove other source that declares the same module name.
                    let mut remove_keys = Vec::new();
                    for (k, existing) in &self.sources {
                        if k == &path_str {
                            continue;
                        }
                        let existing_name = parse_module(&existing.text, &existing.hint).name;
                        if existing_name.eq_ignore_ascii_case(&parsed_name) {
                            remove_keys.push(k.clone());
                        }
                    }
                    for k in remove_keys {
                        self.sources.remove(&k);
                    }
                    self.sources.insert(
                        path_str.clone(),
                        SourceFile { text, hint },
                    );
                }
                Err(e) => warnings.push(format!("failed to read {}: {}", path_str, e)),
            }
        }
        self.rebuild();
        self.compiled.warnings.splice(0..0, warnings);
        self.summary()
    }

    pub fn load_text(&mut self, text: &str, name: Option<&str>) -> LoadSummary {
        if text.trim().is_empty() {
            let mut s = self.summary();
            s.warnings.insert(0, "no MIB text provided".to_string());
            return s;
        }
        let hint = name
            .map(|s| s.to_string())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "PASTED-MIB.txt".to_string());
        let parsed_name = parse_module(text, &hint).name;
        let key = format!("pasted:{}", parsed_name);
        // Replace existing pasted module with the same module name, and any file source defining it.
        let mut remove_keys = Vec::new();
        for (k, existing) in &self.sources {
            if k.starts_with("pasted:") {
                let existing_name = parse_module(&existing.text, &existing.hint).name;
                if existing_name.eq_ignore_ascii_case(&parsed_name) || k == &key {
                    remove_keys.push(k.clone());
                }
            }
        }
        for k in remove_keys {
            self.sources.remove(&k);
        }
        self.sources.insert(key, SourceFile { text: text.to_string(), hint });
        self.rebuild();
        self.summary()
    }

    pub fn remove_module(&mut self, module: &str) -> LoadSummary {
        let mut remove_keys = Vec::new();
        for (k, existing) in &self.sources {
            let existing_name = parse_module(&existing.text, &existing.hint).name;
            if existing_name.eq_ignore_ascii_case(module) {
                remove_keys.push(k.clone());
            }
        }
        for k in remove_keys {
            self.sources.remove(&k);
        }
        self.rebuild();
        self.summary()
    }

    pub fn clear(&mut self) -> LoadSummary {
        self.sources.clear();
        self.rebuild();
        self.summary()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"
SAMPLE-MIB DEFINITIONS ::= BEGIN

IMPORTS
    OBJECT-TYPE, MODULE-IDENTITY, Integer32, Counter32
        FROM SNMPv2-SMI
    DisplayString
        FROM SNMPv2-TC;

sampleMib MODULE-IDENTITY
    LAST-UPDATED "202601010000Z"
    ORGANIZATION "Example Org"
    DESCRIPTION "A sample module."
    ::= { mib-2 999 }

sampleRoot OBJECT IDENTIFIER ::= { sampleMib 1 }

deviceStatus OBJECT-TYPE
    SYNTAX      INTEGER { up(1), down(2) }
    MAX-ACCESS  read-only
    STATUS      current
    DESCRIPTION "Status of the device."
    ::= { sampleRoot 1 }

deviceName OBJECT-TYPE
    SYNTAX      DisplayString (SIZE (0..255))
    MAX-ACCESS  read-write
    STATUS      current
    DESCRIPTION "A name."
    ::= { sampleRoot 2 }

deviceTable OBJECT-TYPE
    SYNTAX      SEQUENCE OF DeviceEntry
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "A table."
    ::= { sampleRoot 4 }

deviceEntry OBJECT-TYPE
    SYNTAX      DeviceEntry
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "An entry."
    INDEX { deviceIndex }
    ::= { deviceTable 1 }

deviceIndex OBJECT-TYPE
    SYNTAX      Integer32 (1..65535)
    MAX-ACCESS  not-accessible
    STATUS      current
    DESCRIPTION "Index."
    ::= { deviceEntry 1 }

END
"#;

    const DEP_MIB: &str = r#"
BASE-MIB DEFINITIONS ::= BEGIN
IMPORTS MODULE-IDENTITY, OBJECT-TYPE FROM SNMPv2-SMI;
baseMib MODULE-IDENTITY
    LAST-UPDATED "202601010000Z"
    ORGANIZATION "Org"
    DESCRIPTION "Base module."
    ::= { enterprises 4242 }
baseRoot OBJECT IDENTIFIER ::= { baseMib 1 }
baseVal OBJECT-TYPE
    SYNTAX INTEGER
    MAX-ACCESS read-only
    STATUS current
    DESCRIPTION "Value."
    ::= { baseRoot 1 }
END
"#;

    const USES_BASE: &str = r#"
USES-BASE DEFINITIONS ::= BEGIN
IMPORTS OBJECT-TYPE FROM SNMPv2-SMI
        baseRoot FROM BASE-MIB;
leafVal OBJECT-TYPE
    SYNTAX INTEGER
    MAX-ACCESS read-write
    STATUS current
    DESCRIPTION "Leaf."
    ::= { baseRoot 5 }
END
"#;

    #[test]
    fn parses_sample_module() {
        let mut store = MibStore::new();
        let summary = store.load_text(SAMPLE, Some("SAMPLE-MIB.txt"));
        assert_eq!(summary.total, 7);
        assert_eq!(summary.unresolved, 0);
        let root = store.node_details("sampleMib").unwrap();
        assert_eq!(root.oid, "1.3.6.1.2.1.999");
        assert!(root.description.contains("sample module"));
        let status = store.node_details("deviceStatus").unwrap();
        assert_eq!(status.oid, "1.3.6.1.2.1.999.1.1");
        assert_eq!(status.access, "read-only");
        assert_eq!(status.status, "current");
        assert!(status.syntax.contains("INTEGER"));
        assert!(status.syntax.contains("up(1)"));
        assert_eq!(status.parent, "sampleRoot");
        assert_eq!(status.subid, "1");
        let entry = store.node_details("deviceEntry").unwrap();
        assert!(entry.index.contains("deviceIndex"));
        let name = store.node_details("deviceName").unwrap();
        assert!(name.syntax.contains("DisplayString"));
        assert!(name.syntax.contains("0..255"));
    }

    #[test]
    fn resolves_cross_module_imports_and_names() {
        let mut store = MibStore::new();
        store.load_text(DEP_MIB, Some("BASE-MIB.mib"));
        let s = store.load_text(USES_BASE, Some("USES-BASE.mib"));
        assert_eq!(s.unresolved, 0, "{:?}", s);
        let leaf = store.node_details("leafVal").unwrap();
        assert_eq!(leaf.oid, "1.3.6.1.4.1.4242.1.5");
        let resolved = store.resolve_oid("leafVal").unwrap();
        assert_eq!(resolved, vec![1, 3, 6, 1, 4, 1, 4242, 1, 5]);
        assert_eq!(store.resolve_oid("leafVal.0").unwrap(), vec![1, 3, 6, 1, 4, 1, 4242, 1, 5, 0]);
        assert_eq!(
            store.name_for_oid(&[1, 3, 6, 1, 4, 1, 4242, 1, 5, 3]).as_deref(),
            Some("leafVal.3")
        );
    }

    #[test]
    fn full_numeric_oid_assignment_and_search() {
        let mib = r#"
NUM-MIB DEFINITIONS ::= BEGIN
numeric OBJECT IDENTIFIER ::= { iso org(3) dod(6) 1 4 1 777 1 }
alpha OBJECT-TYPE
    SYNTAX INTEGER
    MAX-ACCESS read-only
    STATUS current
    DESCRIPTION "Alpha."
    ::= { numeric 2 }
END
"#;
        let mut store = MibStore::new();
        let s = store.load_text(mib, None);
        assert_eq!(s.unresolved, 0);
        let n = store.node_details("numeric").unwrap();
        assert_eq!(n.oid, "1.3.6.1.4.1.777.1");
        let res = store.search("alph");
        assert_eq!(res.len(), 1);
        assert_eq!(res[0].oid, "1.3.6.1.4.1.777.1.2");
        assert_eq!(store.search("777.1.2").len(), 1);
    }

    #[test]
    fn tree_contains_hierarchy() {
        let mut store = MibStore::new();
        store.load_text(SAMPLE, Some("SAMPLE-MIB.txt"));
        let tree = store.tree();
        let iso = tree.iter().find(|n| n.name == "iso").unwrap();
        let mib2 = iso.children[0].children[0].children[0]
            .children.iter()
            .find(|n| n.name == "mgmt")
            .unwrap()
            .children
            .iter()
            .find(|n| n.name == "mib-2")
            .unwrap();
        assert!(mib2.children.iter().any(|n| n.name == "sampleMib"));
    }

    #[test]
    fn unresolved_nodes_are_reported() {
        let mib = r#"
ORPHAN-MIB DEFINITIONS ::= BEGIN
orphan OBJECT-TYPE
    SYNTAX INTEGER
    MAX-ACCESS read-only
    STATUS current
    DESCRIPTION "Orphan."
    ::= { missingParent 1 }
END
"#;
        let mut store = MibStore::new();
        let s = store.load_text(mib, None);
        assert_eq!(s.total, 1);
        assert_eq!(s.unresolved, 1);
        let details = store.node_details("orphan").unwrap();
        assert!(details.unresolved);
        assert!(store.tree().iter().any(|n| n.kind == "UNRESOLVED"));
    }
}
