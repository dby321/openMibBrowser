mod ber;
mod mib;
mod snmp;
mod trap;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use mib::{LoadSummary, MibNode, MibStore, ModuleInfo};
use snmp::{SetVarBindInput, SnmpConfig, SnmpResponse};
use trap::{TrapConfig, TrapEvent, TrapState, TrapStatus};

#[derive(Default)]
pub struct WalkState {
    pub cancel: AtomicBool,
    pub active: AtomicBool,
}

type SharedStore = Arc<Mutex<MibStore>>;

fn store_lock(store: &SharedStore) -> Result<std::sync::MutexGuard<'_, MibStore>, String> {
    store
        .lock()
        .map_err(|_| "MIB store lock is poisoned".to_string())
}

fn store_snapshot(store: &SharedStore) -> Result<MibStore, String> {
    Ok(store_lock(store)?.clone())
}

fn file_path_string(fp: tauri_plugin_dialog::FilePath) -> Option<String> {
    fp.into_path()
        .ok()
        .map(|p| p.to_string_lossy().to_string())
}

// ---------------------------------------------------------------------------
// MIB management commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn pick_mib_files(app: AppHandle) -> Vec<String> {
    let files = app
        .dialog()
        .file()
        .add_filter("MIB Files", &["mib", "my", "txt", "asn1", "asn", "smi", "myi"])
        .add_filter("All Files", &["*"])
        .blocking_pick_files();
    files
        .unwrap_or_default()
        .into_iter()
        .filter_map(file_path_string)
        .collect()
}

#[tauri::command]
async fn pick_mib_directory(app: AppHandle) -> Option<String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .and_then(file_path_string)
}

#[tauri::command]
async fn load_mib_paths(paths: Vec<String>, store: State<'_, SharedStore>) -> Result<LoadSummary, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<LoadSummary, String> {
        let mut guard = store_lock(&store)?;
        Ok(guard.load_paths(&paths))
    })
    .await
    .map_err(|e| format!("load task failed: {}", e))?
}

#[tauri::command]
async fn load_mib_text(
    text: String,
    name: Option<String>,
    store: State<'_, SharedStore>,
) -> Result<LoadSummary, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<LoadSummary, String> {
        let mut guard = store_lock(&store)?;
        Ok(guard.load_text(&text, name.as_deref()))
    })
    .await
    .map_err(|e| format!("load task failed: {}", e))?
}

#[tauri::command]
async fn remove_module(module: String, store: State<'_, SharedStore>) -> Result<LoadSummary, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<LoadSummary, String> {
        let mut guard = store_lock(&store)?;
        Ok(guard.remove_module(&module))
    })
    .await
    .map_err(|e| format!("remove task failed: {}", e))?
}

#[tauri::command]
async fn clear_mibs(store: State<'_, SharedStore>) -> Result<LoadSummary, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<LoadSummary, String> {
        let mut guard = store_lock(&store)?;
        Ok(guard.clear())
    })
    .await
    .map_err(|e| format!("clear task failed: {}", e))?
}

#[tauri::command]
async fn get_mib_summary(store: State<'_, SharedStore>) -> Result<LoadSummary, String> {
    let snapshot = store_snapshot(store.inner())?;
    Ok(snapshot.summary())
}

#[tauri::command]
async fn get_tree(store: State<'_, SharedStore>) -> Result<Vec<MibNode>, String> {
    let snapshot = store_snapshot(store.inner())?;
    Ok(snapshot.tree())
}

#[tauri::command]
async fn get_modules(store: State<'_, SharedStore>) -> Result<Vec<ModuleInfo>, String> {
    let snapshot = store_snapshot(store.inner())?;
    Ok(snapshot.modules())
}

#[tauri::command]
async fn search_nodes(query: String, store: State<'_, SharedStore>) -> Result<Vec<MibNode>, String> {
    let snapshot = store_snapshot(store.inner())?;
    Ok(snapshot.search(&query))
}

#[tauri::command]
async fn get_node_details(key: String, store: State<'_, SharedStore>) -> Result<Option<MibNode>, String> {
    let snapshot = store_snapshot(store.inner())?;
    Ok(snapshot.node_details(&key))
}

#[tauri::command]
async fn resolve_oid(input: String, store: State<'_, SharedStore>) -> Result<String, String> {
    let snapshot = store_snapshot(store.inner())?;
    let arcs = snapshot.resolve_oid(&input)?;
    Ok(mib::oid_string(&arcs))
}

// ---------------------------------------------------------------------------
// SNMP operation commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn snmp_get(
    config: SnmpConfig,
    oids: Vec<String>,
    store: State<'_, SharedStore>,
) -> Result<SnmpResponse, String> {
    let snapshot = store_snapshot(store.inner())?;
    tauri::async_runtime::spawn_blocking(move || snmp::snmp_get(&config, &oids, &snapshot))
        .await
        .map_err(|e| format!("SNMP task failed: {}", e))?
}

#[tauri::command]
async fn snmp_get_next(
    config: SnmpConfig,
    oids: Vec<String>,
    store: State<'_, SharedStore>,
) -> Result<SnmpResponse, String> {
    let snapshot = store_snapshot(store.inner())?;
    tauri::async_runtime::spawn_blocking(move || snmp::snmp_get_next(&config, &oids, &snapshot))
        .await
        .map_err(|e| format!("SNMP task failed: {}", e))?
}

#[tauri::command]
async fn snmp_get_bulk(
    config: SnmpConfig,
    oids: Vec<String>,
    non_repeaters: u32,
    max_repetitions: u32,
    store: State<'_, SharedStore>,
) -> Result<SnmpResponse, String> {
    let snapshot = store_snapshot(store.inner())?;
    tauri::async_runtime::spawn_blocking(move || {
        snmp::snmp_get_bulk(&config, &oids, non_repeaters, max_repetitions, &snapshot)
    })
    .await
    .map_err(|e| format!("SNMP task failed: {}", e))?
}

#[tauri::command]
async fn snmp_set(
    config: SnmpConfig,
    varbinds: Vec<SetVarBindInput>,
    store: State<'_, SharedStore>,
) -> Result<SnmpResponse, String> {
    let snapshot = store_snapshot(store.inner())?;
    tauri::async_runtime::spawn_blocking(move || snmp::snmp_set(&config, &varbinds, &snapshot))
        .await
        .map_err(|e| format!("SNMP task failed: {}", e))?
}

#[tauri::command]
async fn snmp_walk(
    config: SnmpConfig,
    root: String,
    store: State<'_, SharedStore>,
    walk: State<'_, Arc<WalkState>>,
) -> Result<SnmpResponse, String> {
    let snapshot = store_snapshot(store.inner())?;
    let walk = walk.inner().clone();
    if walk.active.swap(true, Ordering::SeqCst) {
        return Err("another walk is already running".to_string());
    }
    walk.cancel.store(false, Ordering::SeqCst);
    let cancel_handle = walk.clone();
    let handle = tauri::async_runtime::spawn_blocking(move || -> Result<SnmpResponse, String> {
        snmp::snmp_walk(&config, &root, &snapshot, &cancel_handle.cancel, 20000)
    });
    let joined = handle.await.map_err(|e| format!("walk task failed: {}", e));
    walk.active.store(false, Ordering::SeqCst);
    joined?
}

#[tauri::command]
fn snmp_walk_cancel(walk: State<'_, Arc<WalkState>>) -> bool {
    walk.cancel.store(true, Ordering::SeqCst);
    walk.active.load(Ordering::SeqCst)
}

// ---------------------------------------------------------------------------
// Trap receiver commands
// ---------------------------------------------------------------------------

#[tauri::command]
async fn start_trap_listener(
    app: AppHandle,
    config: TrapConfig,
    state: State<'_, Arc<TrapState>>,
    store: State<'_, SharedStore>,
) -> Result<TrapStatus, String> {
    trap::start_listener(app, config, state.inner().clone(), store.inner().clone())
}

#[tauri::command]
fn stop_trap_listener(state: State<'_, Arc<TrapState>>) -> TrapStatus {
    trap::stop_listener(state.inner())
}

#[tauri::command]
fn get_trap_status(state: State<'_, Arc<TrapState>>) -> TrapStatus {
    trap::trap_status(state.inner())
}

#[tauri::command]
fn get_traps(state: State<'_, Arc<TrapState>>) -> Vec<TrapEvent> {
    trap::get_traps(state.inner())
}

#[tauri::command]
fn clear_traps(state: State<'_, Arc<TrapState>>) {
    trap::clear_traps(state.inner())
}

// ---------------------------------------------------------------------------
// File export
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportResult {
    saved: bool,
    path: Option<String>,
}

#[tauri::command]
async fn export_text_file(
    app: AppHandle,
    default_name: String,
    content: String,
) -> Result<ExportResult, String> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .blocking_save_file();
    match picked.and_then(file_path_string) {
        None => Ok(ExportResult {
            saved: false,
            path: None,
        }),
        Some(path_str) => {
            std::fs::write(&path_str, content.as_bytes())
                .map_err(|e| format!("failed to write '{}': {}", path_str, e))?;
            Ok(ExportResult {
                saved: true,
                path: Some(path_str),
            })
        }
    }
}

// ---------------------------------------------------------------------------
// Application info, external links and updates
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: String,
    version: String,
    tauri_version: String,
    platform: String,
    arch: String,
    repo: String,
    license: String,
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        name: "openMibBrowser".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        tauri_version: tauri::VERSION.to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        repo: "https://github.com/dby321/openMibBrowser".to_string(),
        license: "MIT".to_string(),
    }
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("only http(s) URLs can be opened".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("failed to open browser: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("failed to open browser: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("failed to open browser: {}", e))?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Arc::new(Mutex::new(MibStore::new())))
        .manage(Arc::new(WalkState::default()))
        .manage(Arc::new(TrapState::new()))
        .invoke_handler(tauri::generate_handler![
            pick_mib_files,
            pick_mib_directory,
            load_mib_paths,
            load_mib_text,
            remove_module,
            clear_mibs,
            get_mib_summary,
            get_tree,
            get_modules,
            search_nodes,
            get_node_details,
            resolve_oid,
            snmp_get,
            snmp_get_next,
            snmp_get_bulk,
            snmp_set,
            snmp_walk,
            snmp_walk_cancel,
            start_trap_listener,
            stop_trap_listener,
            get_trap_status,
            get_traps,
            clear_traps,
            export_text_file,
            get_app_info,
            open_external,
        ])
        .run(tauri::generate_context!())
        .expect("error while running openMibBrowser");
}
