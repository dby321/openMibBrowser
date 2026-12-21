mod mib;

use std::sync::Mutex;

use serde::Serialize;
use tauri::State;

use mib::{parse_mib, MibNode, ParsedMib};

/// Payload returned to the frontend after a MIB is loaded.
#[derive(Serialize)]
pub struct LoadResult {
    pub module: String,
    pub source: String,
    pub total: usize,
    pub tree: Vec<MibNode>,
}

/// Application state: the currently loaded MIB.
pub struct MibStore {
    pub current: Option<ParsedMib>,
}

fn snapshot(p: &ParsedMib) -> LoadResult {
    LoadResult {
        module: p.module.clone(),
        source: p.source.clone(),
        total: p.total,
        tree: p.tree.clone(),
    }
}

/// Load a MIB from an absolute file path.
#[tauri::command]
fn load_mib_file(path: String, store: State<'_, Mutex<MibStore>>) -> Result<LoadResult, String> {
    let text =
        std::fs::read_to_string(&path).map_err(|e| format!("Failed to read '{}': {}", path, e))?;
    let parsed = parse_mib(&text, &path);
    let result = snapshot(&parsed);
    let mut guard = store.lock().map_err(|e| e.to_string())?;
    guard.current = Some(parsed);
    Ok(result)
}

/// Parse MIB content pasted directly into the app.
#[tauri::command]
fn load_mib_text(text: String, store: State<'_, Mutex<MibStore>>) -> Result<LoadResult, String> {
    let parsed = parse_mib(&text, "pasted text");
    let result = snapshot(&parsed);
    let mut guard = store.lock().map_err(|e| e.to_string())?;
    guard.current = Some(parsed);
    Ok(result)
}

/// Return the full hierarchy of the currently loaded MIB.
#[tauri::command]
fn get_tree(store: State<'_, Mutex<MibStore>>) -> Result<Vec<MibNode>, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    Ok(guard
        .current
        .as_ref()
        .map(|p| p.tree.clone())
        .unwrap_or_default())
}

/// Search nodes by name (case-insensitive substring) or numeric OID.
#[tauri::command]
fn search_nodes(query: String, store: State<'_, Mutex<MibStore>>) -> Result<Vec<MibNode>, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    let parsed = guard
        .current
        .as_ref()
        .ok_or_else(|| "No MIB loaded yet".to_string())?;
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut found: Vec<MibNode> = parsed
        .nodes
        .iter()
        .filter(|n| n.name.to_ascii_lowercase().contains(&q) || n.oid.contains(&q))
        .cloned()
        .collect();
    found.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    found.truncate(200);
    Ok(found)
}

/// Return the details of a single node, looked up by name or exact OID.
#[tauri::command]
fn get_node_details(
    key: String,
    store: State<'_, Mutex<MibStore>>,
) -> Result<Option<MibNode>, String> {
    let guard = store.lock().map_err(|e| e.to_string())?;
    let parsed = guard
        .current
        .as_ref()
        .ok_or_else(|| "No MIB loaded yet".to_string())?;
    let k = key.trim();
    let lower = k.to_ascii_lowercase();
    Ok(parsed
        .nodes
        .iter()
        .find(|n| n.name.to_ascii_lowercase() == lower || n.oid == k)
        .cloned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(MibStore { current: None }))
        .invoke_handler(tauri::generate_handler![
            load_mib_file,
            load_mib_text,
            get_tree,
            search_nodes,
            get_node_details
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
