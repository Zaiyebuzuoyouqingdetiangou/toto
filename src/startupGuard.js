const MUTE_KEY = 'rabbit_mirror_startup_guard_mute:v1';
const EVALUATED_AT = (() => { try {
    return globalThis.performance?.now?.() ?? 0;
}
catch {
    return 0;
} })();
const SELF_URL = String(import.meta.url || '');
const RUNTIME_VERSION = (/[?&]rmv=([^&#]+)/.exec(SELF_URL) || [])[1] || '';
const BASE_URL = SELF_URL.replace(/[?#].*$/, '').replace(/src\/startupGuard\.js$/, '').replace(/[^/]+\.js$/, '');
const EXTENSION_PATH_RE = /\/scripts\/extensions\/(third-party\/)?([^/?#:\s)]+)\//g;
const SELF_FOLDER = folderOf(BASE_URL);
const PATH_FROM_BASE = (() => { try {
    return new URL(BASE_URL).pathname;
}
catch {
    return BASE_URL;
} })();
const steps = [];
const reportedFailures = new Set();
let evaluated = false;
let disposed = false;
let opener = null;
let evalErrorTimer = 0;
let evalWindowTimer = 0;
const activeToasts = new Set();
let commandAvailable = false;
const nameCache = new Map();
function folderOf(url) {
    EXTENSION_PATH_RE.lastIndex = 0;
    const match = EXTENSION_PATH_RE.exec(String(url || ''));
    return match ? `${match[1] ? 'third-party/' : ''}${match[2]}` : '';
}
function isOwnUrl(text) {
    const value = String(text || '');
    return !!value && (value.includes(BASE_URL) || (!!PATH_FROM_BASE && PATH_FROM_BASE !== '/' && value.includes(PATH_FROM_BASE)));
}
export function foreignExtensionsInStack(stack) {
    const found = [];
    EXTENSION_PATH_RE.lastIndex = 0;
    const text = String(stack || '');
    let match;
    while ((match = EXTENSION_PATH_RE.exec(text))) {
        const folder = `${match[1] ? 'third-party/' : ''}${match[2]}`;
        if (folder === SELF_FOLDER || !match[1] || found.includes(folder))
            continue;
        found.push(folder);
    }
    return found;
}
function shortPath(text) {
    return String(text || '')
        .split(BASE_URL).join('兔子镜/')
        .replace(/(?:https?|tauri|app|file|blob|asset):\/\/[^\s)]*?\/scripts\/extensions\//g, 'extensions/')
        .replace(/(?:https?|tauri|app|file|blob|asset):\/\/[^/\s)]*/g, '');
}
function maskQuoted(text) {
    return String(text || '').replace(/"[^\n]*"/g, '"…"').replace(/'[^'\n]{9,400}'/g, "'…'").slice(0, 400);
}
function errorText(error) {
    if (error instanceof Error)
        return maskQuoted(`${error.name || 'Error'}: ${error.message || ''}`.trim().replace(/\s*\n\s*/g, ' '));
    if (error && typeof error === 'object' && 'message' in error)
        return maskQuoted(String(error.message));
    return maskQuoted(String(error ?? '未知错误'));
}
function errorStack(error) {
    const stack = error instanceof Error ? String(error.stack || '') : '';
    return stack.split('\n').slice(0, 14).map(line => (/^\s*at\s|@\S+:\d+/.test(line) ? line : maskQuoted(line))).join('\n');
}
function readMuted() {
    try {
        const list = JSON.parse(globalThis.localStorage?.getItem(MUTE_KEY) || '[]');
        return Array.isArray(list) ? list : [];
    }
    catch {
        return [];
    }
}
function isMuted(signature) { return readMuted().includes(signature); }
export function rabbitMirrorEntryRemovalMuted() { return readMuted().some(item => String(item).startsWith('hidden:removed:')); }
function mute(signature) {
    try {
        const list = readMuted().filter(item => item !== signature);
        list.push(signature);
        globalThis.localStorage?.setItem(MUTE_KEY, JSON.stringify(list.slice(-30)));
    }
    catch { }
}
async function displayNameOf(folder) {
    if (nameCache.has(folder))
        return nameCache.get(folder);
    let name = folder.replace(/^third-party\//, '');
    try {
        name = decodeURIComponent(name);
    }
    catch { }
    const display = String((await readManifest(folder))?.display_name || '').trim();
    if (display)
        name = display;
    nameCache.set(folder, name);
    return name;
}
function loadedExtensionFolders() {
    const folders = new Set();
    try {
        for (const node of document.querySelectorAll('script[src*="/scripts/extensions/"], link[href*="/scripts/extensions/"]')) {
            const folder = folderOf(node.src || node.href);
            if (folder.startsWith('third-party/'))
                folders.add(folder);
        }
    }
    catch { }
    return [...folders];
}
export function otherRabbitMirrorInstalls() {
    const others = new Set();
    try {
        for (const node of document.querySelectorAll('script[src*="/scripts/extensions/third-party/"]')) {
            const src = node.src || '';
            if (!/\/index\.js\?rmv=/.test(src))
                continue;
            const folder = folderOf(src);
            if (folder && folder !== SELF_FOLDER)
                others.add(folder);
        }
    }
    catch { }
    return [...others];
}
const manifestCache = new Map();
async function readManifest(folder) {
    if (manifestCache.has(folder))
        return manifestCache.get(folder);
    let manifest = null;
    try {
        const at = BASE_URL.indexOf('/scripts/extensions/');
        if (at >= 0) {
            const base = BASE_URL.slice(0, at + '/scripts/extensions/'.length);
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = setTimeout(() => controller?.abort(), 2500);
            const response = await fetch(`${base}${folder}/manifest.json`, { cache: 'no-store', signal: controller?.signal });
            clearTimeout(timer);
            if (response.ok)
                manifest = await response.json();
        }
    }
    catch { }
    manifestCache.set(folder, manifest);
    return manifest;
}
function hostLabel() {
    if (globalThis.__TAURITAVERN__)
        return 'TauriTavern';
    return globalThis.SillyTavern ? 'SillyTavern' : '未知宿主';
}
export function buildRabbitMirrorStartupDiagnostic(extra = '') {
    const lines = [];
    lines.push(`兔子镜启动自检 ${RUNTIME_VERSION} ${new Date().toISOString()}`);
    lines.push(`宿主=${hostLabel()} 安装文件夹=${SELF_FOLDER || shortPath(BASE_URL) || '-'}`);
    try {
        lines.push(`浏览器=${navigator.userAgent}`);
    }
    catch { }
    try {
        lines.push(`窗口=${innerWidth}x${innerHeight} 触屏=${matchMedia('(pointer: coarse)').matches ? '是' : '否'}`);
    }
    catch { }
    lines.push('（不含聊天内容和设置内容）');
    lines.push('');
    lines.push('启动步骤：');
    if (!steps.length)
        lines.push('  （启动文件没有跑到第一步）');
    steps.forEach((step, index) => lines.push(`  ${index + 1}. ${step.label}：${step.ok ? '好' : `没成功 —— ${shortPath(step.error)}`}`));
    const others = otherRabbitMirrorInstalls();
    if (others.length)
        lines.push(`入口写法像兔子镜的其他扩展（没核实）：${others.join("、")}`);
    lines.push('');
    lines.push(`这次页面里加载了的第三方扩展（${loadedExtensionFolders().length}）：`);
    lines.push(`  ${loadedExtensionFolders().map(item => { const name = item.replace(/^third-party\//, ''); try {
        return decodeURIComponent(name);
    }
    catch {
        return name;
    } }).join('、') || '（没读到）'}`);
    const entry = document.getElementById('rabbit_mirror_wand_entry') || document.getElementById('rabbit_mirror_wand_bootstrap');
    lines.push(`魔法棒菜单=${document.getElementById('extensionsMenu') ? '有' : '没有'} 兔子镜入口=${entry ? (entry.isConnected ? '在' : '不在页面上') : '没有'} 设置界面=${document.getElementById('rabbit_mirror_theater_settings') ? '已挂上' : typeof globalThis.__rabbitMirrorSettingsWorkbench === 'function' ? '打开时再搭' : '没挂上'}`);
    if (extra) {
        lines.push('');
        lines.push(shortPath(extra));
    }
    return lines.join('\n');
}
async function copyText(text, host = document.body) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    }
    catch { }
    try {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px';
        (host || document.body).append(area);
        area.focus({ preventScroll: true });
        area.select();
        area.setSelectionRange(0, text.length);
        const ok = document.execCommand('copy');
        area.remove();
        return ok;
    }
    catch {
        return false;
    }
}
function closeToast(toast) {
    if (!toast)
        return;
    activeToasts.delete(toast);
    try {
        if (globalThis.toastr?.clear && toast.jquery)
            globalThis.toastr.clear(toast, { force: true });
    }
    catch { }
    try {
        (toast.jquery ? toast[0] : toast)?.remove?.();
    }
    catch { }
}
function closeAllToasts() { for (const toast of [...activeToasts])
    closeToast(toast); }
function fallbackStack() {
    let stack = document.querySelector('[data-rm-startup-notice-stack]');
    if (stack)
        return stack;
    stack = document.createElement('div');
    stack.dataset.rmStartupNoticeStack = 'true';
    stack.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:2147483000;max-width:420px;margin:0 auto;display:flex;flex-direction:column;gap:8px;pointer-events:none';
    document.body.append(stack);
    return stack;
}
function showNotice({ title, lines, actions }) {
    if (disposed || typeof document === 'undefined' || !document.body)
        return null;
    const body = document.createElement('div');
    body.className = 'rabbit-mirror-startup-notice';
    body.style.cssText = 'line-height:1.5;overflow-wrap:anywhere';
    for (const text of lines.filter(Boolean)) {
        const p = document.createElement('div');
        p.textContent = text;
        p.style.margin = '0 0 4px';
        body.append(p);
    }
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.style.cssText = 'min-height:0;font-size:.9em;opacity:.85';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:6px';
    let toast = null;
    for (const action of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.dataset.rmStartupAction = action.id;
        button.style.cssText = 'min-height:36px;padding:4px 10px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;font:inherit;cursor:pointer;touch-action:manipulation';
        button.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            const keep = await action.run({ status });
            if (keep !== true)
                closeToast(toast);
        });
        row.append(button);
    }
    body.append(row, status);
    const toastr = globalThis.toastr;
    if (typeof toastr?.warning === 'function') {
        try {
            toast = toastr.warning(' ', title, { timeOut: 0, extendedTimeOut: 0, closeButton: true, tapToDismiss: false, preventDuplicates: false, escapeHtml: true });
            const message = toast?.find?.('.toast-message');
            if (message?.length) {
                message.empty().append(body);
                activeToasts.add(toast);
                return toast;
            }
            try {
                toast?.remove?.();
            }
            catch { }
        }
        catch { }
    }
    const box = document.createElement('div');
    box.dataset.rmStartupNotice = 'true';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'pointer-events:auto;padding:12px 14px;border-radius:12px;background:#3b2f1d;color:#fff4e0;box-shadow:0 6px 24px rgba(0,0,0,.35);font:14px/1.5 system-ui,sans-serif';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;gap:8px;font-weight:700;margin-bottom:4px';
    const strong = document.createElement('span');
    strong.textContent = title;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', '关闭');
    close.style.cssText = 'border:0;background:transparent;color:inherit;font-size:20px;line-height:1;cursor:pointer;min-width:32px;min-height:32px';
    close.addEventListener('click', () => closeToast(toast));
    head.append(strong, close);
    box.append(head, body);
    fallbackStack().append(box);
    toast = box;
    activeToasts.add(box);
    return box;
}
const copyAction = (extra = '') => ({
    id: 'copy',
    label: '复制诊断',
    run: async ({ status }) => {
        const text = buildRabbitMirrorStartupDiagnostic(extra);
        const ok = await copyText(text, status.parentElement);
        if (ok) {
            status.textContent = '已复制，发给作者就行。';
            return true;
        }
        status.textContent = '这台设备不让网页直接复制。长按下面的框全选，再复制：';
        let box = status.parentElement?.querySelector('textarea[data-rm-startup-diagnostic]');
        if (!box) {
            box = document.createElement('textarea');
            box.dataset.rmStartupDiagnostic = 'true';
            box.readOnly = true;
            box.rows = 6;
            box.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-top:4px;font:12px/1.4 monospace;color:inherit;background:rgba(0,0,0,.25);border:1px solid currentColor;border-radius:6px';
            status.after(box);
        }
        box.value = text;
        return true;
    },
});
const openAction = () => (opener ? {
    id: 'open',
    label: '打开兔子镜设置',
    run: async ({ status }) => {
        status.textContent = '正在打开…';
        try {
            await opener('startup-notice');
            return false;
        }
        catch (error) {
            status.textContent = `没打开：${errorText(error)}`;
            return true;
        }
    },
} : null);
const closeAction = { id: 'close', label: '关闭', run: async () => false };
export function rabbitMirrorSystemTooOld(RegExpCtor = globalThis.RegExp) {
    try {
        new RegExpCtor('(?<=a)b');
        new RegExpCtor('(?<!a)b');
        return false;
    }
    catch {
        return true;
    }
}
function isAppleMobile(ua, touchPoints) {
    return /\b(?:iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && touchPoints > 1);
}
export function rabbitMirrorSystemTooOldLines(ua = '', touchPoints = 0) {
    return isAppleMobile(String(ua || ''), Number(touchPoints) || 0)
        ? ['需要 iOS 16.4 以上。', '请到「设置 → 通用 → 软件更新」把系统升级到 16.4 或更新的版本，再刷新酒馆。', '停在 iOS 15 的旧机器（比如 iPhone 6s、7、初代 SE）升级不了，用不了兔子镜。']
        : ['这个浏览器太旧了，兔子镜用不了。', '请把浏览器（或酒馆 App）更新到最新版，再刷新酒馆。iPhone、iPad 需要 iOS 16.4 以上。'];
}
export const RABBIT_MIRROR_TOO_OLD = 'rabbitMirrorSystemTooOld';
let tooOldShown = false;
export function reportRabbitMirrorSystemTooOld({ again = false } = {}) {
    steps.push({ label: '系统支持', ok: false, error: 'too-old' });
    console.warn('[RabbitMirror] 启动自检：系统太旧（不支持正则后行断言），不加载兔子镜主体');
    if (disposed || (tooOldShown && !again))
        return;
    tooOldShown = true;
    let ua = '', touchPoints = 0;
    try {
        ua = navigator.userAgent;
        touchPoints = navigator.maxTouchPoints;
    }
    catch { }
    showNotice({ title: '兔子镜用不了：系统太旧', lines: rabbitMirrorSystemTooOldLines(ua, touchPoints), actions: [copyAction('系统太旧：不支持正则后行断言'), closeAction] });
}
export function rabbitMirrorSystemTooOldError() {
    return Object.assign(new Error('系统太旧，需要 iOS 16.4 以上'), { [RABBIT_MIRROR_TOO_OLD]: true });
}
const muteAction = signature => ({ id: 'mute', label: '不再提醒', run: async () => { mute(signature); return false; } });
export function setRabbitMirrorStartupOpener(fn) { opener = typeof fn === 'function' ? fn : null; }
export function setRabbitMirrorOpenCommandAvailable(value) { commandAvailable = value === true; }
const COMMAND_HINT = '以后找不到入口，在聊天输入框打 /兔子镜 回车。';
export function markRabbitMirrorBootstrapEvaluated() {
    if (evaluated)
        return;
    evaluated = true;
    steps.push({ label: '启动文件跑完', ok: true });
    removeEvalListeners();
}
export function runRabbitMirrorStartupStep(label, fn) {
    try {
        const result = fn();
        steps.push({ label, ok: true });
        return result;
    }
    catch (error) {
        reportRabbitMirrorStartupFailure(label, error);
        return undefined;
    }
}
const LOAD_FAILURE_RE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to load module script|NetworkError when attempting to fetch/i;
export function reportRabbitMirrorStartupFailure(label, error, { quiet = false, canOpen = evaluated, opening = false } = {}) {
    if (error?.[RABBIT_MIRROR_TOO_OLD]) {
        if (!quiet)
            reportRabbitMirrorSystemTooOld({ again: opening });
        return;
    }
    const message = errorText(error);
    const stack = errorStack(error);
    console.warn(`[RabbitMirror] 启动自检：${label} 没成功`, error);
    const existing = steps.find(step => step.label === label && !step.ok);
    if (!existing)
        steps.push({ label, ok: false, error: message });
    const signature = `${message}\u0000${stack.split('\n').find(line => /\bat\b|@/.test(line)) || ''}`;
    if (quiet || reportedFailures.has(signature) || disposed)
        return;
    reportedFailures.add(signature);
    const stepNumber = steps.findIndex(step => step.label === label && !step.ok) + 1;
    const foreign = foreignExtensionsInStack(`${stack}\n${error?.fileName || ''}`);
    void Promise.all(foreign.slice(0, 3).map(displayNameOf)).then(names => {
        const culprit = LOAD_FAILURE_RE.test(message)
            ? '是兔子镜的文件没下载下来（网络不稳，或者更新后还没刷新）。刷新网页再试；一直这样就重新更新一次兔子镜。'
            : names.length
                ? `报错经过了「${names.join('」「')}」的代码，可能和${names.length > 1 ? '它们' : '它'}冲突。可以先在「管理扩展」里暂时关掉${names.length > 1 ? '它们' : '它'}，刷新网页再看兔子镜。`
                : stack ? '报错里没看到别的插件的代码，点「复制诊断」发给作者就行。'
                    : '看不出是哪里出的错，点「复制诊断」发给作者就行。';
        const hint = canOpen && commandAvailable ? '魔法棒里找不到兔子镜时，可以在聊天输入框打 /兔子镜 回车。' : '';
        const what = shortPath(message).slice(0, 160);
        showNotice({
            title: opening ? '兔子镜打不开' : '兔子镜启动出错',
            lines: [opening ? `${label}没成功：${what}` : `第 ${stepNumber} 步「${label}」没成功：${what}`, culprit, hint],
            actions: [copyAction(`报错位置：\n${stack || message}`), canOpen ? openAction() : null, closeAction].filter(Boolean),
        });
    });
}
const LISTENER_FRAME_RE = /^\s*at\s+(?:HTML\w*|SVG\w*|Document|Window|Element|Node|EventTarget|XMLHttpRequest|MediaQueryList|MessagePort|Worker)\.\S*\s+\((.+?)\)\s*$/;
export function errorThrownInForeignListener(stack) {
    const first = String(stack || '').split('\n').find(line => /^\s*at\s/.test(line));
    const match = first ? LISTENER_FRAME_RE.exec(first) : null;
    return !!match && !isOwnUrl(match[1]);
}
function onWindowError(event) {
    const error = event?.error;
    const where = `${event?.filename || ''}\n${errorStack(error)}`;
    if (!isOwnUrl(where))
        return;
    if (errorThrownInForeignListener(error?.stack))
        return;
    const ownFrame = errorStack(error).split('\n').find(line => isOwnUrl(line)) || (isOwnUrl(event?.filename) ? event.filename : '');
    const ownFile = (/(?:https?|tauri|app|file):\/\/[^\s)]+?\.js/.exec(ownFrame) || [])[0] || '';
    pendingEvalError ??= { error: error || new Error(String(event?.message || '加载出错')), file: ownFile };
    clearTimeout(evalErrorTimer);
    evalErrorTimer = setTimeout(flushEvalError, 1500);
}
let pendingEvalError = null;
function flushEvalError() {
    evalErrorTimer = 0;
    const pending = pendingEvalError;
    pendingEvalError = null;
    if (!pending || evaluated || disposed)
        return;
    if (reportMixedVersion())
        return;
    const file = shortPath(pending.file).replace(/\?.*$/, '');
    reportRabbitMirrorStartupFailure(`加载启动文件${file ? `（${file}）` : ''}`, pending.error);
}
function runningOtherVersion() {
    try {
        const mark = String(document?.documentElement?.getAttribute?.(BOOT_MARK_ATTRIBUTE) || '');
        return mark && mark !== '1' && RUNTIME_VERSION && mark !== RUNTIME_VERSION ? mark : '';
    }
    catch {
        return '';
    }
}
let mixedReported = false;
function reportMixedVersion() {
    const other = runningOtherVersion();
    if (!other || mixedReported || disposed)
        return !!other;
    mixedReported = true;
    console.warn(`[RabbitMirror] 启动自检：入口是 ${RUNTIME_VERSION}，跑起来的是 ${other}（文件新旧混在一起）`);
    steps.push({ label: '文件版本一致', ok: false, error: `入口 ${RUNTIME_VERSION}，跑起来的是 ${other}` });
    showNotice({
        title: '兔子镜的文件新旧混在一起',
        lines: [
            `兔子镜已经更新到 ${RUNTIME_VERSION}，但这次跑起来的还是旧的 ${other}：用的是以前缓存下来的文件。`,
            '先强制刷新网页（电脑上按 Ctrl+Shift+R；手机上清一下浏览器或 App 的缓存再打开）。还是这样，可能是酒馆前面的代理、加速服务缓存了旧文件，要在那边清缓存。',
        ],
        actions: [copyAction(`入口版本 ${RUNTIME_VERSION}，实际运行 ${other}`), closeAction],
    });
    return true;
}
function removeEvalListeners() {
    if (!evaluated)
        reportMixedVersion();
    try {
        globalThis.removeEventListener?.('error', onWindowError);
    }
    catch { }
    clearTimeout(evalWindowTimer);
    evalWindowTimer = 0;
    if (evaluated) {
        clearTimeout(evalErrorTimer);
        evalErrorTimer = 0;
        pendingEvalError = null;
    }
}
export const BOOT_MARK_ATTRIBUTE = 'data-rabbit-mirror-boot';
try {
    document?.documentElement?.setAttribute?.(BOOT_MARK_ATTRIBUTE, RUNTIME_VERSION || '1');
}
catch { }
if (typeof globalThis.addEventListener === 'function' && typeof document !== 'undefined') {
    globalThis.addEventListener('error', onWindowError);
    evalWindowTimer = setTimeout(removeEvalListeners, 30000);
}
function hiddenBy(node) {
    if (!node || node.nodeType !== 1)
        return null;
    if (node.hidden)
        return { node, prop: 'hidden', inline: true };
    if (node.classList?.contains('displayNone'))
        return { node, prop: 'displayNone', inline: true };
    const style = globalThis.getComputedStyle?.(node);
    if (!style)
        return null;
    if (style.display === 'none')
        return { node, prop: 'display', inline: node.style?.display === 'none' };
    if (style.visibility === 'hidden' || style.visibility === 'collapse') {
        const parent = node.parentElement && globalThis.getComputedStyle?.(node.parentElement);
        if (parent && parent.visibility !== 'visible')
            return null;
        return { node, prop: 'visibility', inline: /hidden|collapse/.test(node.style?.visibility || '') };
    }
    if (Number(style.opacity) === 0)
        return { node, prop: 'opacity', inline: node.style?.opacity === '0' };
    return null;
}
function ruleHides(rule, prop) {
    const style = rule.style;
    if (!style)
        return false;
    if (prop === 'display')
        return style.getPropertyValue('display').trim() === 'none';
    if (prop === 'visibility')
        return /hidden|collapse/.test(style.getPropertyValue('visibility'));
    if (prop === 'opacity')
        return style.getPropertyValue('opacity').trim() === '0';
    return false;
}
function* walkRules(rules) {
    for (const rule of rules || []) {
        if (rule.selectorText !== undefined)
            yield rule;
        if (rule.cssRules)
            yield* walkRules(rule.cssRules);
    }
}
export function findHidingStylesheet(node, prop) {
    const hits = [];
    for (const sheet of document.styleSheets || []) {
        let rules;
        try {
            rules = sheet.cssRules;
        }
        catch {
            continue;
        }
        for (const rule of walkRules(rules)) {
            if (!ruleHides(rule, prop))
                continue;
            let matches = false;
            try {
                matches = node.matches(rule.selectorText);
            }
            catch { }
            if (!matches)
                continue;
            const href = sheet.href || '';
            const owner = sheet.ownerNode;
            hits.push({
                folder: folderOf(href),
                own: isOwnUrl(href),
                source: href ? shortPath(href).replace(/\?.*$/, '') : `页面里的 <style${owner?.id ? ` id="${owner.id}"` : ''}>`,
                userCss: !href && owner?.id === 'custom-style',
                selector: String(rule.selectorText).slice(0, 160),
            });
        }
    }
    return hits.filter(hit => !hit.own);
}
function wandEntry() {
    return document.getElementById('rabbit_mirror_wand_entry') || document.getElementById('rabbit_mirror_wand_bootstrap');
}
function visibleNow(node) {
    try {
        return !!node && node.getClientRects().length > 0;
    }
    catch {
        return false;
    }
}
export async function checkRabbitMirrorEntryVisibility({ menuOpen = false } = {}) {
    if (disposed || typeof document === 'undefined')
        return null;
    const menu = document.getElementById('extensionsMenu');
    if (!menu)
        return null;
    if (menuOpen && !visibleNow(menu))
        return null;
    const entry = wandEntry();
    if (!entry)
        return notifyHidden({ kind: 'removed', culprits: [], detail: '入口不在页面上' });
    if (!entry.isConnected)
        return notifyHidden({ kind: 'removed', culprits: [], detail: '入口不在页面上' });
    if (!menu.contains(entry))
        return { ok: true, moved: true };
    const hit = hiddenBy(entry);
    if (!hit)
        return { ok: true };
    const sheets = hit.prop === 'display' || hit.prop === 'visibility' || hit.prop === 'opacity' ? findHidingStylesheet(hit.node, hit.prop) : [];
    const folders = [...new Set(sheets.map(item => item.folder).filter(folder => folder.startsWith('third-party/') && folder !== SELF_FOLDER))];
    const userCss = !folders.length && sheets.some(item => item.userCss);
    const detail = sheets.length
        ? sheets.slice(0, 4).map(item => `${item.source} → ${item.selector}`).join('\n')
        : `${hit.inline ? '节点上直接写了隐藏（脚本改的）' : '看不出来源'}：${hit.prop}`;
    return notifyHidden({ kind: userCss ? 'user-css' : sheets.length ? 'stylesheet' : 'script', culprits: folders, detail, styleSources: sheets.map(item => item.source) });
}
async function notifyHidden({ kind, culprits, detail, styleSources = [] }) {
    const signature = `hidden:${kind}:${culprits.join(',') || styleSources[0] || '-'}`;
    const result = { ok: false, kind, culprits, detail, signature };
    if (isMuted(signature) || reportedFailures.has(signature))
        return result;
    reportedFailures.add(signature);
    const names = await Promise.all(culprits.slice(0, 3).map(displayNameOf));
    const cause = names.length
        ? `是「${names.join('」「')}」的样式把它藏了。`
        : kind === 'user-css' ? '是「用户设置 → 自定义 CSS」或美化主题里的样式把它藏了。'
            : kind === 'stylesheet' ? `是一段页面样式把它藏了（${styleSources[0] || '来源不明'}），看不出是哪个插件加的。`
                : kind === 'removed' ? '入口被别的插件从页面上拿掉了，看不出是哪个。'
                    : '是别的插件用脚本藏的，看不出是哪个。';
    showNotice({
        title: '兔子镜',
        lines: [
            '魔法棒里的兔子镜入口被藏起来了。',
            cause,
            `${kind === 'user-css' ? '如果是你故意写的' : '如果是你自己在那个插件里关掉的'}，点「不再提醒」。${commandAvailable ? COMMAND_HINT : ''}`,
        ],
        actions: [openAction(), copyAction(`入口检测：${detail}`), muteAction(signature), closeAction].filter(Boolean),
    });
    return result;
}
const STYLE_MARKS = [['--rm-style-ready', 'style.css'], ['--rm-settings-style-ready', 'settings-ui.css']];
let styleHealing = null;
function styleMarked(name) {
    try {
        return !!globalThis.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    }
    catch {
        return true;
    }
}
export function rabbitMirrorStylesMissing() {
    if (typeof document === 'undefined' || !document.documentElement)
        return [];
    return STYLE_MARKS.filter(([name]) => !styleMarked(name)).map(([, file]) => file);
}
function ownStyleLinks(file) {
    const links = [];
    for (const link of document.querySelectorAll('link[rel~="stylesheet"]')) {
        const href = String(link.href || '').replace(/[?#].*$/, '');
        if (isOwnUrl(link.href) && href.endsWith(`/${file}`))
            links.push(link);
    }
    return links;
}
function linkSettled(link) {
    try {
        return !!link.sheet;
    }
    catch {
        return true;
    }
}
function waitStyleLink(link, ms) {
    return new Promise(resolve => {
        if (linkSettled(link)) {
            resolve();
            return;
        }
        let timer = 0;
        const done = () => { clearTimeout(timer); link.removeEventListener('load', done); link.removeEventListener('error', done); resolve(); };
        timer = setTimeout(done, ms);
        link.addEventListener('load', done);
        link.addEventListener('error', done);
    });
}
export function ensureRabbitMirrorStyles({ timeoutMs = 8000 } = {}) {
    if (disposed || !rabbitMirrorStylesMissing().length)
        return Promise.resolve({ ok: true });
    if (styleHealing)
        return styleHealing;
    styleHealing = (async () => {
        const pending = STYLE_MARKS.flatMap(([, file]) => ownStyleLinks(file)).filter(link => !linkSettled(link));
        await Promise.all(pending.map(link => waitStyleLink(link, timeoutMs)));
        let missing = rabbitMirrorStylesMissing();
        if (!missing.length || disposed)
            return { ok: true };
        const files = missing.includes('style.css') ? STYLE_MARKS.map(([, file]) => file) : missing;
        const stamp = Date.now().toString(36);
        const links = files.map(file => {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = `${BASE_URL}${file}?rmv=${encodeURIComponent(RUNTIME_VERSION)}&rmfix=${stamp}`;
            link.dataset.rabbitMirrorStyleFix = file;
            (document.head || document.documentElement).append(link);
            return link;
        });
        await Promise.all(links.map(link => waitStyleLink(link, timeoutMs)));
        missing = rabbitMirrorStylesMissing();
        return missing.length ? { ok: false, reloaded: files, missing } : { ok: true, reloaded: files };
    })().finally(() => { styleHealing = null; });
    return styleHealing;
}
export async function checkRabbitMirrorStyles(options = {}) {
    const result = await ensureRabbitMirrorStyles(options);
    if (result.ok || disposed)
        return result;
    const signature = 'styles:missing';
    const shown = (globalThis.__rabbitMirrorStartupNoticesShown ??= new Set());
    if (reportedFailures.has(signature) || shown.has(signature))
        return result;
    reportedFailures.add(signature);
    shown.add(signature);
    showNotice({
        title: '兔子镜',
        lines: [
            '兔子镜的样式没加载上，所以界面是一片白框、图标特别大。',
            '请刷新一下网页（TT 里可以把 App 彻底关掉再打开）。还是这样的话，到「管理扩展」里更新或重装兔子镜。',
        ],
        actions: [copyAction(`样式没加载上：${(result.missing || []).join('、')}`), closeAction],
    });
    return result;
}
export async function checkRabbitMirrorDuplicateInstall() {
    if (disposed)
        return null;
    const candidates = otherRabbitMirrorInstalls();
    const manifests = await Promise.all(candidates.map(readManifest));
    const others = candidates.filter((_, index) => manifests[index]?.generate_interceptor === 'rabbitMirrorGenerateInterceptor');
    if (disposed || !others.length)
        return { ok: true };
    const signature = `duplicate:${[SELF_FOLDER, ...others].sort().join(',')}`;
    const shown = (globalThis.__rabbitMirrorStartupNoticesShown ??= new Set());
    if (isMuted(signature) || reportedFailures.has(signature) || shown.has(signature))
        return { ok: false, others };
    reportedFailures.add(signature);
    shown.add(signature);
    const folders = [SELF_FOLDER, ...others].filter(Boolean).map(item => { const name = item.replace(/^third-party\//, ''); try {
        return decodeURIComponent(name);
    }
    catch {
        return name;
    } });
    showNotice({
        title: '兔子镜',
        lines: [
            `检测到同时开着 ${folders.length} 份兔子镜（文件夹：${folders.join('、')}）。`,
            '两份一起开会互相抢着处理同一层，常见表现是重复、闪烁或者不显示。请在「管理扩展」里只留一份勾着，刷新网页。',
        ],
        actions: [copyAction(`重复安装：${folders.join('、')}`), muteAction(signature), closeAction],
    });
    return { ok: false, others };
}
const DELETE_MARK_KEY = 'rabbit_mirror_delete_pending:v1';
const DELETE_MARK_TTL_MS = 30 * 60 * 1000;
const DELETE_RELOAD_WINDOW_MS = 2 * 60 * 1000;
const STARTUP_LOAD_WINDOW_MS = 30 * 1000;
function selfFolderName() {
    const name = SELF_FOLDER.replace(/^third-party\//, '');
    try {
        return decodeURIComponent(name);
    }
    catch {
        return name;
    }
}
function readDeleteMark() {
    try {
        const value = JSON.parse(globalThis.localStorage?.getItem(DELETE_MARK_KEY) || 'null');
        return value && typeof value === 'object' ? value : null;
    }
    catch {
        return null;
    }
}
function writeDeleteMark(value) {
    try {
        if (value)
            globalThis.localStorage?.setItem(DELETE_MARK_KEY, JSON.stringify(value));
        else
            globalThis.localStorage?.removeItem(DELETE_MARK_KEY);
    }
    catch { }
}
const sameFolderName = (a, b) => String(a || '').replace(/^\/+/, '').replace(/^third-party\//, '') === String(b || '').replace(/^\/+/, '').replace(/^third-party\//, '');
export function leftoverDeleteHint(folder = selfFolderName()) {
    return `到酒馆的文件夹里手动删掉「${folder}」这个文件夹（只给自己装的在 data/你的用户名/extensions/ 下面，给所有用户装的在 public/scripts/extensions/third-party/ 下面），删完刷新网页，再重新安装。`;
}
function deleteRequestFor(input, init) {
    try {
        const url = typeof input === 'string' ? input : input?.url || String(input || '');
        if (!/\/api\/extensions\/delete(?:[?#]|$)/.test(new URL(url, globalThis.location?.href || 'http://localhost/').pathname + ''))
            return null;
        const method = String(init?.method || input?.method || 'GET').toUpperCase();
        if (method !== 'POST')
            return null;
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
        return body && typeof body === 'object' ? body : null;
    }
    catch {
        return null;
    }
}
export function noteRabbitMirrorDeleting({ alertFn = text => globalThis.alert?.(text), timeoutMs = 60000 } = {}) {
    const folder = selfFolderName();
    const mark = { folder, at: Date.now(), version: RUNTIME_VERSION };
    writeDeleteMark(mark);
    const original = globalThis.fetch;
    if (typeof original !== 'function')
        return mark;
    let done = false;
    const release = () => {
        if (done)
            return;
        done = true;
        clearTimeout(timer);
        if (globalThis.fetch === watcher)
            globalThis.fetch = original;
    };
    const report = (status, text) => {
        writeDeleteMark({ ...mark, ok: false, status, text: String(text || '').slice(0, 300) });
        const reason = text ? `酒馆说：${String(text).trim().slice(0, 160)}` : (status ? `酒馆回的是 HTTP ${status}` : '请求没有发出去');
        try {
            alertFn(`兔子镜没删干净（${reason}）。\n\n酒馆照样会说「已删除」并刷新网页，但兔子镜的文件夹可能还留着一部分：这时再安装会提示「Directory already exists」（目录已存在），装不上。\n\n请${leftoverDeleteHint(folder)}`);
        }
        catch { }
    };
    const watcher = async function rabbitMirrorDeleteWatcher(input, init) {
        if (done)
            return original.apply(this, arguments);
        const body = deleteRequestFor(input, init);
        if (!body || !sameFolderName(body.extensionName, folder))
            return original.apply(this, arguments);
        release();
        let response;
        try {
            response = await original.apply(this, arguments);
        }
        catch (error) {
            report(0, String(error?.message || error || ''));
            throw error;
        }
        try {
            if (response?.ok)
                writeDeleteMark({ ...mark, ok: true });
            else {
                let text = '';
                try {
                    text = await response.clone().text();
                }
                catch { }
                report(Number(response?.status) || 0, text);
            }
        }
        catch { }
        return response;
    };
    const timer = setTimeout(release, timeoutMs);
    try {
        globalThis.fetch = watcher;
    }
    catch {
        release();
    }
    return mark;
}
export function clearRabbitMirrorDeleteMark() { writeDeleteMark(null); }
export function checkRabbitMirrorLeftoverAfterDelete({ now = Date.now(), pageStartedAt = globalThis.performance?.timeOrigin ?? 0, evaluatedAt = EVALUATED_AT } = {}) {
    const mark = readDeleteMark();
    if (!mark)
        return null;
    const age = now - Number(mark.at || 0);
    if (!(age >= 0) || age > DELETE_MARK_TTL_MS) {
        writeDeleteMark(null);
        return null;
    }
    if (pageStartedAt && pageStartedAt < Number(mark.at || 0))
        return null;
    writeDeleteMark(null);
    const reloadedRightAfter = !pageStartedAt || pageStartedAt - Number(mark.at || 0) <= DELETE_RELOAD_WINDOW_MS;
    const loadedAtStartup = Number(evaluatedAt) <= STARTUP_LOAD_WINDOW_MS;
    if (!reloadedRightAfter || !loadedAtStartup)
        return { kind: 'stale' };
    const folder = selfFolderName();
    let kind = '';
    if (!sameFolderName(mark.folder, folder))
        kind = 'other-copy';
    else if (mark.ok === false || mark.ok === undefined)
        kind = 'leftover';
    else
        kind = 'same-name-copy';
    if (disposed)
        return { kind };
    const failed = mark.ok === false;
    const lines = kind === 'other-copy'
        ? [`刚才删掉的是「${mark.folder}」，但还有一份兔子镜装在「${folder}」，所以刷新后兔子镜还在。`, '要彻底删掉的话，在「管理扩展」里把这一份也删掉。',
            ...(failed ? [`另外，刚才删「${mark.folder}」也没删干净${mark.status ? `（HTTP ${mark.status}）` : ''}，它的文件夹可能还在，重新安装会提示「Directory already exists」（目录已存在）；还是删不掉的话，` + leftoverDeleteHint(mark.folder)] : [])]
        : kind === 'same-name-copy'
            ? ['刚才在「管理扩展」里删掉了兔子镜，酒馆也说删好了，但刷新后兔子镜还在：可能还有一份同名的兔子镜（比如「给所有用户安装」的那一份）。', '要彻底删掉，用管理员账号在「管理扩展」里再删一次。']
            : [`刚才在「管理扩展」里删除兔子镜没删干净${mark.status ? `（HTTP ${mark.status}${mark.text ? `：${String(mark.text).slice(0, 80)}` : ''}）` : ''}，兔子镜的文件夹还在，所以刷新后它又加载了。`,
                '这时重新安装会提示「Directory already exists」（目录已存在）。可以在「管理扩展」里再删一次；还是删不掉的话，' + leftoverDeleteHint(folder)];
    showNotice({ title: '兔子镜', lines, actions: [copyAction(`删除后还在：${kind}${mark.status ? ` HTTP ${mark.status}` : ''}`), closeAction] });
    return { kind };
}
export function disposeRabbitMirrorStartupGuard() {
    disposed = true;
    removeEvalListeners();
    clearTimeout(evalErrorTimer);
    evalErrorTimer = 0;
    closeAllToasts();
    opener = null;
}
export const startupGuardForTests = {
    shortPath,
    errorText,
    errorStack,
    steps,
    reset() { steps.length = 0; reportedFailures.clear(); evaluated = false; disposed = false; closeAllToasts(); },
    get selfFolder() { return SELF_FOLDER; },
    get baseUrl() { return BASE_URL; },
    muteKey: MUTE_KEY,
};
