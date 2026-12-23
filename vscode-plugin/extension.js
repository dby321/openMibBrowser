// VS Code extension: shows the offline openMibBrowser SNMP Companion
// (knowledge guide, 32-question quiz, 37 themes and toolbox) in a webview.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const VIEW_ID = 'openmibrowser.companion';
let editorPanel = null;

function buildHtml(webview, extensionUri) {
  const mediaRoot = vscode.Uri.joinPath(extensionUri, 'media');
  const htmlPath = path.join(mediaRoot.fsPath, 'app.html');
  let html = fs.readFileSync(htmlPath, 'utf8');

  const resolveAsset = (value) => {
    if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value;
    const clean = value.replace(/^\.\//, '').replace(/^\/+/, '');
    return webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, clean)).toString();
  };

  html = html.replace(/\b(href|src)="([^"]+)"/g, (match, attr, value) => {
    const resolved = resolveAsset(value);
    return resolved === value ? match : attr + '="' + resolved + '"';
  });

  const csp = [
    "default-src 'none'",
    'img-src ' + webview.cspSource + ' data:',
    "style-src 'unsafe-inline' " + webview.cspSource,
    'font-src ' + webview.cspSource,
    'script-src ' + webview.cspSource,
  ].join('; ');
  html = html.replace(
    '<head>',
    '<head>\n    <meta http-equiv="Content-Security-Policy" content="' + csp + '" />'
  );
  return html;
}

class CompanionViewProvider {
  constructor(extensionUri) {
    this.extensionUri = extensionUri;
  }

  resolveWebviewView(webviewView) {
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    webviewView.webview.html = buildHtml(webviewView.webview, this.extensionUri);
  }
}

function openInEditor(context) {
  if (editorPanel) {
    editorPanel.reveal(undefined, false);
    return;
  }
  editorPanel = vscode.window.createWebviewPanel(
    'openmibrowser.companion.editor',
    'SNMP Companion',
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
    }
  );
  editorPanel.webview.html = buildHtml(editorPanel.webview, context.extensionUri);
  editorPanel.onDidDispose(() => {
    editorPanel = null;
  });
}

function activate(context) {
  const provider = new CompanionViewProvider(context.extensionUri);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('openmibrowser.open', () => openInEditor(context))
  );
}

function deactivate() {
  if (editorPanel) {
    editorPanel.dispose();
    editorPanel = null;
  }
}

module.exports = { activate, deactivate, buildHtml };
