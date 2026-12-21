// Tauri IPC. With no bundler we can call the same internal invoke used by
// @tauri-apps/api, or the global API when withGlobalTauri is enabled.
function getInvoke() {
  if (window.__TAURI__ && window.__TAURI__.invoke) return window.__TAURI__.invoke;
  if (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) {
    return window.__TAURI__.core.invoke;
  }
  if (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) {
    return window.__TAURI_INTERNALS__.invoke;
  }
  throw new Error("Tauri IPC is not available. Run this app with 'npm run tauri dev'.");
}

const invoke = getInvoke();

const el = (id) => document.getElementById(id);
const treeEl = el("tree");
const detailsEl = el("details");
const statusEl = el("status");
const treeCountEl = el("treeCount");

function setStatus(message, isError = false) {
  statusEl.textContent = message || "";
  statusEl.className = "status" + (isError ? " error" : "");
}

function clearNode(node) {
  for (const key of Object.keys(node)) {
    if (key === "children") delete node[key];
  }
  return node;
}

function renderDetails(node) {
  if (!node) {
    detailsEl.innerHTML = '<p class="muted">Node not found.</p>';
    return;
  }
  const fields = [
    ["Name", node.name],
    ["OID", node.oid],
    ["Kind", node.kind],
    ["Parent", node.parent],
    ["Sub-ID", node.subid],
    ["Syntax", node.syntax],
    ["Access", node.access],
    ["Status", node.status],
    ["Description", node.description],
  ];
  detailsEl.innerHTML = "";
  const table = document.createElement("table");
  for (const [label, value] of fields) {
    const row = document.createElement("tr");
    const th = document.createElement("th");
    th.textContent = label;
    const td = document.createElement("td");
    td.textContent = value && value.length ? value : "-";
    td.className = label === "OID" ? "mono" : "";
    row.appendChild(th);
    row.appendChild(td);
    table.appendChild(row);
  }
  detailsEl.appendChild(table);
}

async function showDetails(key) {
  try {
    const node = await invoke("get_node_details", { key });
    renderDetails(node);
  } catch (err) {
    setStatus(String(err), true);
  }
}

function renderTreeNode(node) {
  const details = document.createElement("details");
  details.className = "tree-node";

  const summary = document.createElement("summary");

  const label = document.createElement("span");
  label.className = "node-label";
  label.textContent = node.name;
  label.title = "Click for details";
  label.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showDetails(node.name);
  });

  const oid = document.createElement("span");
  oid.className = "node-oid mono";
  oid.textContent = node.oid;

  summary.appendChild(label);
  summary.appendChild(oid);
  details.appendChild(summary);

  if (node.children && node.children.length) {
    const children = document.createElement("div");
    children.className = "tree-children";
    for (const child of node.children) {
      children.appendChild(renderTreeNode(child));
    }
    details.appendChild(children);
  }
  return details;
}

function renderTree(nodes, count) {
  treeEl.innerHTML = "";
  if (!nodes || !nodes.length) {
    treeEl.innerHTML = '<p class="muted">No nodes found.</p>';
  } else {
    for (const node of nodes) {
      treeEl.appendChild(renderTreeNode(node));
    }
  }
  treeCountEl.textContent = count != null ? `(${count} nodes)` : "";
}

function renderSearchResults(nodes) {
  treeEl.innerHTML = "";
  treeCountEl.textContent = `(${nodes.length} results)`;
  if (!nodes.length) {
    treeEl.innerHTML = '<p class="muted">No matching nodes.</p>';
    return;
  }
  for (const node of nodes) {
    const row = document.createElement("div");
    row.className = "search-result";
    const label = document.createElement("span");
    label.className = "node-label";
    label.textContent = node.name;
    const oid = document.createElement("span");
    oid.className = "node-oid mono";
    oid.textContent = node.oid;
    const kind = document.createElement("span");
    kind.className = "node-kind";
    kind.textContent = node.kind;
    row.appendChild(label);
    row.appendChild(oid);
    row.appendChild(kind);
    row.addEventListener("click", () => showDetails(node.name));
    treeEl.appendChild(row);
  }
}

function applyLoadResult(result, label) {
  renderTree(result.tree, result.total);
  detailsEl.innerHTML = '<p class="muted">Select a node to see its details.</p>';
  el("searchBox").value = "";
  setStatus(`Loaded ${result.total} nodes from ${label}${result.module ? " (" + result.module + ")" : ""}.`);
}

el("loadBtn").addEventListener("click", async () => {
  const path = el("mibPath").value.trim();
  if (!path) {
    setStatus("Enter a MIB file path first.", true);
    return;
  }
  try {
    setStatus("Loading...");
    const result = await invoke("load_mib_file", { path });
    applyLoadResult(result, path);
  } catch (err) {
    setStatus(String(err), true);
  }
});

el("loadTextBtn").addEventListener("click", async () => {
  const text = el("mibText").value;
  if (!text.trim()) {
    setStatus("Paste some MIB content first.", true);
    return;
  }
  try {
    setStatus("Parsing...");
    const result = await invoke("load_mib_text", { text });
    applyLoadResult(result, "pasted text");
  } catch (err) {
    setStatus(String(err), true);
  }
});

el("searchBtn").addEventListener("click", async () => {
  const query = el("searchBox").value.trim();
  if (!query) {
    setStatus("Enter a search term.", true);
    return;
  }
  try {
    const nodes = await invoke("search_nodes", { query });
    renderSearchResults(nodes);
    setStatus(`Search for "${query}" returned ${nodes.length} result(s).`);
  } catch (err) {
    setStatus(String(err), true);
  }
});

el("searchBox").addEventListener("keydown", (e) => {
  if (e.key === "Enter") el("searchBtn").click();
});

el("mibPath").addEventListener("keydown", (e) => {
  if (e.key === "Enter") el("loadBtn").click();
});
