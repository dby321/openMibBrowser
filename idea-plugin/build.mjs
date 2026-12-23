// Build the openMibBrowser IntelliJ IDEA plugin without network access.
// Requires a local IntelliJ IDEA installation (for compiling against the platform SDK).
// Usage: node idea-plugin/build.mjs   (IDEA_HOME env or --idea <path>; default locates common installs)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const version = pkg.version;

function findIdeaHome() {
  const argIdx = process.argv.indexOf('--idea');
  const candidates = [];
  if (argIdx >= 0 && process.argv[argIdx + 1]) candidates.push(process.argv[argIdx + 1]);
  if (process.env.IDEA_HOME) candidates.push(process.env.IDEA_HOME);
  if (process.platform === 'win32') {
    candidates.push('E:/IntelliJ IDEA 2026.3.1', 'C:/Program Files/JetBrains/IntelliJ IDEA 2026.3.1');
    const toolbox = path.join(os.homedir(), 'AppData/Local/JetBrains/Toolbox/apps');
    if (fs.existsSync(toolbox)) {
      for (const dir of fs.readdirSync(toolbox)) {
        const apps = path.join(toolbox, dir);
        if (!fs.existsSync(apps)) continue;
        for (const sub of fs.readdirSync(apps)) {
          for (const candidate of [path.join(apps, sub), path.join(apps, sub, 'ch-0')]) {
            if (fs.existsSync(path.join(candidate, 'build.txt'))) candidates.push(candidate);
          }
        }
      }
    }
    if (process.env['IntelliJ IDEA']) candidates.push(path.dirname(process.env['IntelliJ IDEA']));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/IntelliJ IDEA.app/Contents');
  } else {
    candidates.push('/opt/idea', '/usr/local/idea');
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    const buildFile = path.join(candidate, 'build.txt');
    if (fs.existsSync(buildFile)) return path.resolve(candidate);
  }
  throw new Error('IntelliJ IDEA installation not found. Set IDEA_HOME or pass --idea <path>.');
}

function findJdk(ideaHome) {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'javac'));
  const jbrJavac = path.join(ideaHome, 'jbr', 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac');
  candidates.push(jbrJavac);
  const jdks = path.join(os.homedir(), '.jdks');
  if (fs.existsSync(jdks)) {
    for (const dir of fs.readdirSync(jdks)) {
      candidates.push(path.join(jdks, dir, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'));
    }
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('javac not found. Set JAVA_HOME or install the IntelliJ bundled JBR.');
}

function findJarTool(ideaHome) {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'jar'));
  candidates.push(path.join(ideaHome, 'jbr', 'bin', 'jar'));
  candidates.push(path.join(ideaHome, 'jbr', 'bin', 'jar.exe'));
  const jdks = path.join(os.homedir(), '.jdks');
  if (fs.existsSync(jdks)) {
    for (const dir of fs.readdirSync(jdks)) candidates.push(path.join(jdks, dir, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar'));
  }
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error('jar tool not found. Install a full JDK (not only JBR runtime).');
}

function collectJars(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJars(full));
    else if (entry.name.endsWith('.jar')) out.push(full);
  }
  return out;
}

const ideaHome = findIdeaHome();
const javac = findJdk(ideaHome);
const jarTool = findJarTool(ideaHome);
const cp = [
  ...collectJars(path.join(ideaHome, 'lib')),
  ...collectJars(path.join(ideaHome, 'plugins', 'jcef-plugin', 'lib')),
].join(path.delimiter);

const buildDir = path.join(__dirname, 'build');
const classesDir = path.join(buildDir, 'classes');
fs.rmSync(classesDir, { recursive: true, force: true });
fs.mkdirSync(classesDir, { recursive: true });

const sources = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.java')) sources.push(full);
  }
})(path.join(__dirname, 'src', 'main', 'java'));

const toPosix = (p) => p.replace(/\\/g, '/');
const argsFile = path.join(buildDir, 'javac.args');
const cpArg = cp.split(path.delimiter).map(toPosix).join(path.delimiter);
const argLines = [
  '--release 17',
  '-encoding UTF-8',
  '-cp "' + cpArg + '"',
  '-d "' + toPosix(classesDir) + '"',
  ...sources.map((s) => '"' + toPosix(s) + '"'),
];
fs.writeFileSync(argsFile, argLines.join('\n'), 'utf8');
execFileSync(javac, ['@' + argsFile], { stdio: 'inherit' });

// Bundle the shared companion web assets into the plugin jar.
const webOut = path.join(classesDir, 'web');
fs.mkdirSync(path.join(webOut, 'data'), { recursive: true });
for (const file of ['app.html', 'app.css', 'core.js', 'theme.js', 'guide.js', 'quiz.js', 'tools.js', 'main.js']) {
  fs.copyFileSync(path.join(repoRoot, 'companion', file), path.join(webOut, file));
}
for (const file of ['knowledge-data.js', 'quiz-data.js', 'themes-data.js']) {
  fs.copyFileSync(path.join(repoRoot, 'companion', 'data', file), path.join(webOut, 'data', file));
}
fs.cpSync(path.join(__dirname, 'src', 'main', 'resources'), classesDir, { recursive: true });

const pluginName = 'openmibrowser-idea';
const jarName = pluginName + '-' + version + '.jar';
const jarPath = path.join(buildDir, jarName);
fs.rmSync(jarPath, { force: true });
execFileSync(jarTool, ['cfM', jarPath, '-C', classesDir, '.'], { stdio: 'inherit' });

// Build the IntelliJ plugin distribution zip.
const distDir = path.join(repoRoot, 'release-assets');
fs.mkdirSync(distDir, { recursive: true });
const stageRoot = path.join(buildDir, pluginName);
fs.rmSync(stageRoot, { recursive: true, force: true });
fs.mkdirSync(path.join(stageRoot, 'lib'), { recursive: true });
fs.copyFileSync(jarPath, path.join(stageRoot, 'lib', jarName));

const zipPath = path.join(distDir, pluginName + '.zip');
fs.rmSync(zipPath, { force: true });
execFileSync(jarTool, ['cfM', zipPath, pluginName], { cwd: buildDir, stdio: 'inherit' });

console.log('Built IntelliJ plugin:');
console.log('  jar:', jarPath);
console.log('  zip:', zipPath);
