#!/usr/bin/env node
/**
 * UI component invariant guard — enforces shared UI primitives on changed files
 * (so rules live in executable checks, not only in prose docs).
 *
 * Usage:
 *   node scripts/agent-gates/check-ui-components.mjs              # changed files vs main + untracked
 *   node scripts/agent-gates/check-ui-components.mjs <file...>    # explicit files
 *   node scripts/agent-gates/check-ui-components.mjs --all        # full apps/web/src scan (audit)
 *
 * Escape hatch (rare, justified only):
 *   // ui-guard-ignore: <rule-id> <short reason>
 *
 * Exit 1 with file:line: [rule-id] message on violation. Run by `gate.sh check`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = process.cwd();
const WEB_SRC_PREFIX = 'apps/web/src/';

const ALLOW_BARE_SELECT = new Set([
  'apps/web/src/components/ui/NativeSelect.tsx',
]);

const ALLOW_BARE_TEXT_INPUT_PREFIXES = [
  'apps/web/src/components/ui/',
];

const ALLOW_MODAL_BACKDROP = new Set([
  'apps/web/src/components/ui/Modal.tsx',
  'apps/web/src/components/ui/ConfirmModal.tsx',
  'apps/web/src/components/ui/PromptModal.tsx',
  'apps/web/src/components/ui/ReasonConfirmDialog.tsx',
  'apps/web/src/components/ui/PasswordConfirmDialog.tsx',
  'apps/web/src/components/menu/CustomerMenuBottomSheet.tsx',
  'apps/web/src/components/menu/CustomerMenuItemDetailSheet.tsx',
  'apps/web/src/components/menu/CustomerStorefrontBand.tsx',
]);

const ALLOW_BOTTOM_DOCK = new Set([
  'apps/web/src/lib/customer-menu-bottom-bar-layout.ts',
]);

const ALLOW_RAW_TAKEAWAY_PRICE = new Set([
  'apps/web/src/lib/instore-takeaway.ts',
]);

const COMPONENT_SRC_PREFIX = 'apps/web/src/components/';
const MAX_COMPONENT_LINES = 400;
const MAX_COMPONENT_USESTATE = 6;
const LEGACY_LINE_GROWTH_ALLOWANCE = 20;

function countLines(text) {
  if (!text) return 0;
  return text.replace(/\r?\n$/, '').split('\n').length;
}

function countUseStateCalls(text) {
  const withoutComments = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  return (withoutComments.match(/\buseState\s*[<(]/g) || []).length;
}

function readGitBaseText(base, rel) {
  try {
    return execFileSync('git', ['show', `${base}:${rel}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function hasFileIgnore(lines, ruleId) {
  const re = new RegExp(`ui-guard-ignore:\\s*${ruleId}\\b`);
  return lines.slice(0, 10).some((l) => re.test(l));
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'node_modules' || name.startsWith('.next')) continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(relative(root, p));
    }
  }
  return out;
}

function gitLines(args) {
  try {
    const out = execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function resolveTargetFiles(argv) {
  if (argv.includes('--all')) {
    const webSrc = join(root, 'apps/web/src');
    return existsSync(webSrc) ? walk(webSrc) : [];
  }
  const explicit = argv.filter((a) => !a.startsWith('--'));
  if (explicit.length > 0) {
    return explicit
      .map((p) => relative(root, resolve(root, p)))
      .filter((rel) => rel.startsWith(WEB_SRC_PREFIX) && /\.(ts|tsx)$/.test(rel) && !/\.test\.tsx?$/.test(rel));
  }
  const baseLines = gitLines(['merge-base', 'main', 'HEAD']);
  const base = baseLines[0] || 'HEAD';
  const changed = new Set([
    ...gitLines(['diff', '--name-only', base]),
    ...gitLines(['ls-files', '--others', '--exclude-standard']),
  ]);
  return [...changed].filter(
    (rel) =>
      rel.startsWith(WEB_SRC_PREFIX) &&
      /\.(ts|tsx)$/.test(rel) &&
      !/\.test\.tsx?$/.test(rel) &&
      existsSync(join(root, rel)),
  );
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function isIgnored(lines, lineNum, ruleId) {
  const current = lines[lineNum - 1] ?? '';
  const prev = lines[lineNum - 2] ?? '';
  const re = new RegExp(`ui-guard-ignore:\\s*${ruleId}\\b`);
  return re.test(current) || re.test(prev);
}

/** Find matching `>` of a JSX opening tag, respecting nested `{...}` and quotes. */
function findJsxTagEnd(text, startIdx) {
  let depth = 0;
  let quote = null;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
      continue;
    }
    if (ch === '}') {
      if (depth > 0) depth -= 1;
      continue;
    }
    if (ch === '>' && depth === 0) {
      return i;
    }
  }
  return -1;
}

const violations = [];
function report(rel, lines, lineNum, ruleId, message) {
  if (isIgnored(lines, lineNum, ruleId)) return;
  violations.push(`${rel}:${lineNum}: [${ruleId}] ${message}`);
}

const isAuditAll = process.argv.slice(2).includes('--all');
const mergeBase = gitLines(['merge-base', 'main', 'HEAD'])[0] || 'HEAD';
const targets = resolveTargetFiles(process.argv.slice(2));

for (const rel of targets) {
  const full = join(root, rel);
  if (!existsSync(full)) continue;
  const text = readFileSync(full, 'utf8');
  const lines = text.split('\n');

  // 1. Bare <select>
  if (!ALLOW_BARE_SELECT.has(rel)) {
    const re = /<select(?:\s|>)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      report(rel, lines, lineNumberAt(text, m.index), 'no-bare-select', '裸写 <select>；请改用 NativeSelect（@/components/ui/NativeSelect）');
    }
  }

  // 2. Bare <input type="text|email|tel|url">
  if (!ALLOW_BARE_TEXT_INPUT_PREFIXES.some((p) => rel.startsWith(p))) {
    const re = /<input\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = findJsxTagEnd(text, m.index);
      if (end < 0) continue;
      const tag = text.slice(m.index, end + 1);
      if (/\btype\s*=\s*["'](text|email|tel|url)["']/.test(tag)) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-bare-text-input',
          '裸写 <input type="text|email|tel|url">；请改用 Input 或 PhoneInput（@/components/ui）',
        );
      }
      if (/\btype\s*=\s*["']time["']/.test(tag)) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-bare-time-input',
          '裸写 <input type="time">；请改用 TimeHmInput（@/components/ui/TimeHmInput）统一 24h 格式',
        );
      }
    }
  }

  // 2b. <Input type="time"> outside components/ui/ (always use TimeHmInput for 24h HH:MM)
  if (!ALLOW_BARE_TEXT_INPUT_PREFIXES.some((p) => rel.startsWith(p))) {
    const re = /<Input\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = findJsxTagEnd(text, m.index);
      if (end < 0) continue;
      const tag = text.slice(m.index, end + 1);
      if (/\btype\s*=\s*["']time["']/.test(tag)) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-bare-time-input',
          '使用 <Input type="time"> 会显示浏览器 AM/PM 控件；请改用 TimeHmInput（@/components/ui/TimeHmInput）',
        );
      }
    }
  }

  // 2c. <IntegerInput> / <DecimalInput> without explicit className (they only emit font-size, no border/bg/padding)
  if (!ALLOW_BARE_TEXT_INPUT_PREFIXES.some((p) => rel.startsWith(p))) {
    const re = /<(IntegerInput|DecimalInput)\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = findJsxTagEnd(text, m.index);
      if (end < 0) continue;
      const tag = text.slice(m.index, end + 1);
      if (!/\bclassName\s*=/.test(tag)) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-unstyled-number-input',
          `<${m[1]}> 未传 className（本身无边框/背景/内边距，会变成裸白框）；请传 FORM_CONTROL_SURFACE_CLASS border-brand-border 或对应的紧凑样式常量`,
        );
      }
    }
  }

  // 3. Hand-rolled modal/sheet backdrop overlay
  if (!ALLOW_MODAL_BACKDROP.has(rel)) {
    lines.forEach((l, i) => {
      if (/\bfixed\b/.test(l) && /\binset-0\b/.test(l) && /\bz-/.test(l) && /\bbg-black\//.test(l)) {
        report(
          rel,
          lines,
          i + 1,
          'no-hand-rolled-modal',
          '手写 fixed inset-0 遮罩弹窗；请改用 Modal / ConfirmModal / CustomerMenuBottomSheet',
        );
      }
    });
  }

  // 4. Hand-rolled bottom dock
  if (!ALLOW_BOTTOM_DOCK.has(rel)) {
    lines.forEach((l, i) => {
      if (/\bfixed\b/.test(l) && /\binset-x-0\b/.test(l) && /\bbottom-0\b/.test(l)) {
        report(
          rel,
          lines,
          i + 1,
          'no-hand-rolled-bottom-dock',
          '手写 fixed inset-x-0 bottom-0 底栏；请改用 customerBottomDockSurfaceClass（@/lib/customer-menu-bottom-bar-layout）',
        );
      }
    });
  }

  // 5. Hand-rolled gold selection chip (interactive <button> with rounded-full + bg-brand-gold/15|20 without mesaSelectionChip)
  if (rel !== 'apps/web/src/lib/mesa-selection-chip.ts') {
    const re = /<button\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = findJsxTagEnd(text, m.index);
      if (end < 0) continue;
      const tag = text.slice(m.index, end + 1);
      if (
        /\brounded-full\b/.test(tag) &&
        /\bbg-brand-gold\/(15|20)\b/.test(tag) &&
        !/mesaSelectionChip/.test(tag)
      ) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-hand-rolled-gold-chip',
          '手写金色选中态胶囊按钮；请改用 mesaSelectionChipShellClass + mesaSelectionChipSoftClass/StrongClass（@/lib/mesa-selection-chip）',
        );
      }
    }
  }

  // 6. <Button ... disabled={...}> without loading={...} (reminds async actions to show spinner)
  if (rel !== 'apps/web/src/components/ui/Button.tsx') {
    const re = /<Button\b/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = findJsxTagEnd(text, m.index);
      if (end < 0) continue;
      const tag = text.slice(m.index, end + 1);
      if (/\bdisabled\s*=/.test(tag) && !/\bloading\s*=/.test(tag)) {
        report(
          rel,
          lines,
          lineNumberAt(text, m.index),
          'no-button-disabled-without-loading',
          '<Button> 传了 disabled 但没传 loading；异步操作请改用 loading={busy}（若为纯前置条件禁用可加 // ui-guard-ignore: no-button-disabled-without-loading 原因）',
        );
      }
    }
  }

  // 7. Raw takeaway price fallback outside instore-takeaway.ts
  if (!ALLOW_RAW_TAKEAWAY_PRICE.has(rel)) {
    lines.forEach((l, i) => {
      if (/\.takeaway_price\s*\?\?/.test(l)) {
        report(
          rel,
          lines,
          i + 1,
          'no-raw-takeaway-price',
          '直接读 takeaway_price ?? ...；请改用 menuItemUnitPriceForChannel / menuItemWithChannelDisplayPrice（@/lib/instore-takeaway）',
        );
      }
    });
  }

  // 8. Dynamic max-w-* ternary on tab/view/mode switches causes whole-page horizontal shift
  lines.forEach((l, i) => {
    const m = l.match(/\?\s*['"`][^'"`]*\b(max-w-[a-z0-9\[\].]+)\b[^'"`]*['"`]\s*:\s*['"`][^'"`]*\b(max-w-[a-z0-9\[\].]+)\b[^'"`]*['"`]/);
    if (m && m[1] !== m[2] && /\b(view|viewMode|tab|activeTab|mode|section|filter)\b/i.test(l)) {
      report(
        rel,
        lines,
        i + 1,
        'no-tab-width-shift',
        `切换标签/视图时动态改变容器宽度（${m[1]} ⇄ ${m[2]}）会导致整页左右晃动；请固定外层 max-w-* 宽度`,
      );
    }
  });

  // 9. Native browser dialogs (window.confirm / window.alert / window.prompt)
  lines.forEach((l, i) => {
    const trimmed = l.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
    if (/\bwindow\.(confirm|alert|prompt)\s*\(/.test(l)) {
      report(
        rel,
        lines,
        i + 1,
        'no-native-dialog',
        '禁止使用浏览器原生 window.confirm / alert / prompt；请改用 @/components/ui/ConfirmModal 或 @/components/ui/PromptModal',
      );
    }
  });

  // 9b. Native date input (must use shared DatePicker for consistent theming & readability)
  if (!rel.startsWith('apps/web/src/components/ui/')) {
    lines.forEach((l, i) => {
      const trimmed = l.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      if (/\btype\s*=\s*["']date["']/.test(l)) {
        report(
          rel,
          lines,
          i + 1,
          'no-native-date-input',
          '禁止直接使用原生 type="date"；请改用 @/components/ui/DatePicker（基于 react-day-picker，主题一致且支持今天/明天快捷选择）',
        );
      }
    });
  }

  // 10. Component size & useState ratchet (industry line: 400 lines / 6 useState; legacy: +20 lines max, useState non-increasing)
  if (!isAuditAll && rel.startsWith(COMPONENT_SRC_PREFIX) && rel.endsWith('.tsx') && !hasFileIgnore(lines, 'no-oversized-component')) {
    const currentLines = countLines(text);
    const currentStates = countUseStateCalls(text);
    const baseText = readGitBaseText(mergeBase, rel);

    if (baseText === null) {
      if (currentLines > MAX_COMPONENT_LINES) {
        report(
          rel,
          lines,
          1,
          'no-oversized-component',
          `新组件 ${currentLines} 行超过 ${MAX_COMPONENT_LINES} 行上限（约等于 ESLint 300 纯代码行）；请拆分为纯逻辑 / 子组件 / 主壳`,
        );
      }
      if (currentStates > MAX_COMPONENT_USESTATE) {
        report(
          rel,
          lines,
          1,
          'no-oversized-component',
          `新组件含 ${currentStates} 个 useState，超过 ${MAX_COMPONENT_USESTATE} 个上限；请把局部状态收回子组件或抽成 hook/useReducer`,
        );
      }
    } else {
      const baseLines = countLines(baseText);
      const baseStates = countUseStateCalls(baseText);

      if (currentLines > MAX_COMPONENT_LINES) {
        if (baseLines <= MAX_COMPONENT_LINES) {
          report(
            rel,
            lines,
            1,
            'no-oversized-component',
            `组件从 ${baseLines} 行增长到 ${currentLines} 行，越过 ${MAX_COMPONENT_LINES} 行上限；请先拆出子组件再继续加功能`,
          );
        } else if (currentLines - baseLines > LEGACY_LINE_GROWTH_ALLOWANCE) {
          report(
            rel,
            lines,
            1,
            'no-oversized-component',
            `既有大组件净增 ${currentLines - baseLines} 行（${baseLines} → ${currentLines}），超过棘轮宽限 +${LEGACY_LINE_GROWTH_ALLOWANCE} 行；请先拆出子组件再加新功能`,
          );
        }
      }

      if (currentStates > MAX_COMPONENT_USESTATE) {
        if (baseStates <= MAX_COMPONENT_USESTATE) {
          report(
            rel,
            lines,
            1,
            'no-oversized-component',
            `组件 useState 从 ${baseStates} 个增至 ${currentStates} 个，越过 ${MAX_COMPONENT_USESTATE} 个上限；请把状态收回子组件或抽 hook/useReducer`,
          );
        } else if (currentStates > baseStates) {
          report(
            rel,
            lines,
            1,
            'no-oversized-component',
            `既有多状态组件 useState 只降不升（${baseStates} → ${currentStates}）；新增状态请拆入子组件或自定义 hook`,
          );
        }
      }
    }
  }
}

if (violations.length) {
  console.error(`UI 组件规范检查失败（${violations.length} 处）：`);
  for (const v of violations) console.error(`  ${v}`);
  process.exit(1);
}
console.log(`UI 组件规范检查通过（已扫描 ${targets.length} 个改动文件）`);
