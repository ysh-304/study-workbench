import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(APP_ROOT, 'src');
const JAVA_MAIN_DIR = join(APP_ROOT, 'android', 'app', 'src', 'main', 'java');

const FRONTEND_DEFAULT_MAX_LINES = 450;
const FRONTEND_FROZEN_LIMITS = new Map([
  ['src/core/wallpapers.ts', 560],
  ['src/core/mpkgParser.ts', 510],
  ['src/context/FocusContext.tsx', 495],
  ['src/modules/focus/SceneAudioDrawer.tsx', 470],
]);

const JAVA_DEFAULT_MAX_LINES = 500;
const JAVA_FROZEN_LIMITS = new Map([
  ['FocusGuardService.java', 650],
  ['ApkUpdaterPlugin.java', 645],
  ['MpkgContainerParser.java', 540],
]);

const PURE_LAYER_PREFIXES = ['src/core/', 'src/utils/', 'src/native/'];
const FORBIDDEN_REVERSE_TARGETS = [
  'src/modules/',
  'src/context/',
  'src/components/',
  'src/hooks/',
];

function walkFiles(dir, exts) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function toPosix(pathStr) {
  return pathStr.replace(/\\/g, '/');
}

function countLines(text) {
  if (text.length === 0) return 0;
  return text.split(/\r?\n/).length;
}

/** 剥离 JS/TS 单行与块注释（保留字符串字面量，防止注释里的“零 innerHTML”误报） */
function stripComments(code) {
  return code.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g,
    (match) => (match.startsWith('//') || match.startsWith('/*') ? '' : match),
  );
}

function resolveImportTarget(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null;
  return toPosix(relative(APP_ROOT, resolve(dirname(fromFile), specifier)));
}

const violations = [];
const tsFiles = walkFiles(SRC_DIR, ['.ts', '.tsx']).filter(
  (file) => !/\.test\.(ts|tsx)$/.test(file),
);
const javaFiles = walkFiles(JAVA_MAIN_DIR, ['.java']);

for (const file of tsFiles) {
  const rel = toPosix(relative(APP_ROOT, file));
  const raw = readFileSync(file, 'utf8');
  const code = stripComments(raw);
  const lines = countLines(raw);

  // 规则 1：零 HTML 注入风险 API
  if (/\b(?:innerHTML|outerHTML|dangerouslySetInnerHTML)\b/.test(code)) {
    violations.push(`[安全] ${rel}: 检测到禁止使用的 innerHTML / outerHTML / dangerouslySetInnerHTML`);
  }

  // 规则 2：原生桥接统一收口至 src/native/
  if (!rel.startsWith('src/native/')) {
    if (/from\s+['"]@capacitor\//.test(code) || /import\s+['"]@capacitor\//.test(code)) {
      violations.push(`[分层] ${rel}: 禁止在 src/native/ 之外直接导入 @capacitor/*`);
    }
    if (/\bregisterPlugin\s*(?:<[^>]*>)?\s*\(/.test(code)) {
      violations.push(`[分层] ${rel}: 禁止在 src/native/ 之外直接调用 registerPlugin()`);
    }
  }

  // 规则 3：core/utils/native 单向依赖守卫（严禁反向依赖上层 UI/Context/Modules/Hooks）
  if (PURE_LAYER_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
    const importRe = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    let m;
    while ((m = importRe.exec(code)) !== null) {
      const target = resolveImportTarget(file, m[1]);
      if (!target) continue;
      if (FORBIDDEN_REVERSE_TARGETS.some((bad) => target === bad.slice(0, -1) || target.startsWith(bad))) {
        violations.push(`[循环依赖] ${rel}: 底层模块禁止反向依赖 ${target}`);
      }
    }
  }

  // 规则 5a：前端业务文件行数预算
  const limit = FRONTEND_FROZEN_LIMITS.get(rel) ?? FRONTEND_DEFAULT_MAX_LINES;
  if (lines > limit) {
    violations.push(
      `[体积] ${rel}: 当前 ${lines} 行，超过上限 ${limit} 行${FRONTEND_FROZEN_LIMITS.has(rel) ? '（冻结白名单）' : ''}`,
    );
  }
}

// 规则 4：Context 拆分防退化
const legacyContext = join(SRC_DIR, 'context', 'ThemeWallpaperContext.tsx');
if (existsSync(legacyContext)) {
  violations.push('[状态] src/context/ThemeWallpaperContext.tsx 不应再存在，请使用 ThemeSettingsContext 与 WallpaperLibraryContext');
}
const workbenchContext = join(SRC_DIR, 'context', 'WorkbenchContext.tsx');
if (existsSync(workbenchContext)) {
  const wbCode = stripComments(readFileSync(workbenchContext, 'utf8'));
  if (/export\s+function\s+useWorkbench\b/.test(wbCode)) {
    violations.push('[状态] src/context/WorkbenchContext.tsx 禁止恢复聚合 Hook useWorkbench()');
  }
}

// 规则 5b：Android Java 主源码行数预算
for (const file of javaFiles) {
  const rel = toPosix(relative(APP_ROOT, file));
  const baseName = rel.split('/').pop();
  const lines = countLines(readFileSync(file, 'utf8'));
  const limit = JAVA_FROZEN_LIMITS.get(baseName) ?? JAVA_DEFAULT_MAX_LINES;
  if (lines > limit) {
    violations.push(
      `[体积] ${rel}: 当前 ${lines} 行，超过上限 ${limit} 行${JAVA_FROZEN_LIMITS.has(baseName) ? '（冻结白名单）' : ''}`,
    );
  }
}

if (violations.length > 0) {
  console.error(`arch-check 未通过（发现 ${violations.length} 项违规）：`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(
  `arch-check 通过：已检查前端 ${tsFiles.length} 个 TS/TSX 文件、Android ${javaFiles.length} 个 Java 文件，0 项违规。`,
);
