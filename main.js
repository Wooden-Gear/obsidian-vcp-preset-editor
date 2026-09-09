'use strict';

var obsidian = require('obsidian');

const DEFAULT_SETTINGS = {
    baseUrl: 'http://localhost:6005',
    basicUsername: '',
    basicPassword: '',
    autosaveOnChange: true,
    refChangeAutosaveIntervalS: 3,
    excludedPresets: '',
};
class VCPTavernSettingTab extends obsidian.PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }
    display() {
        const { containerEl } = this;
        containerEl.empty();
        containerEl.createEl('h2', { text: 'VCPTavern 预设编辑器 设置' });
        new obsidian.Setting(containerEl)
            .setName('后端 Base URL')
            .setDesc('例如: http://localhost:6005')
            .addText((text) => text.setValue(this.plugin.settings.baseUrl || DEFAULT_SETTINGS.baseUrl).onChange(async (value) => {
            this.plugin.settings.baseUrl = value;
            await this.plugin.saveSettings();
        }));
        new obsidian.Setting(containerEl)
            .setName('Basic 用户名')
            .addText((text) => text.setPlaceholder('用户名').setValue(this.plugin.settings.basicUsername || '').onChange(async (val) => {
            this.plugin.settings.basicUsername = val;
            await this.plugin.saveSettings();
        }));
        new obsidian.Setting(containerEl)
            .setName('Basic 密码')
            .addText((text) => text.setPlaceholder('密码').setValue(this.plugin.settings.basicPassword || '').onChange(async (val) => {
            this.plugin.settings.basicPassword = val;
            await this.plugin.saveSettings();
        }));
        new obsidian.Setting(containerEl)
            .setName('排除预设')
            .setDesc('每行一个预设名。匹配到的预设将不会从服务器获取。')
            .addTextArea((text) => text
            .setPlaceholder('预设1\n预设2')
            .setValue(this.plugin.settings.excludedPresets || '')
            .onChange(async (val) => {
            this.plugin.settings.excludedPresets = val;
            await this.plugin.saveSettings();
        }));
        new obsidian.Setting(containerEl)
            .setName('编辑时自动保存')
            .setDesc('在修改预设（新增/编辑/删除/启用/重排）后自动保存到后端（默认开启）')
            .addToggle((toggle) => toggle.setValue(!!this.plugin.settings.autosaveOnChange).onChange(async (val) => {
            this.plugin.settings.autosaveOnChange = val;
            await this.plugin.saveSettings();
        }));
        new obsidian.Setting(containerEl)
            .setName('引用变更自动保存间隔（秒）')
            .setDesc('引用文件内容变更后，间隔指定秒数触发自动保存；设为 0 表示仅在失去焦点时触发')
            .addText((text) => {
            var _a;
            const current = Number((_a = this.plugin.settings.refChangeAutosaveIntervalS) !== null && _a !== void 0 ? _a : DEFAULT_SETTINGS.refChangeAutosaveIntervalS);
            text.setValue(String(Number.isFinite(current) ? current : DEFAULT_SETTINGS.refChangeAutosaveIntervalS));
            text.inputEl.type = 'number';
            text.onChange(async (val) => {
                const parsed = Number(val);
                const next = Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : DEFAULT_SETTINGS.refChangeAutosaveIntervalS;
                this.plugin.settings.refChangeAutosaveIntervalS = next;
                await this.plugin.saveSettings();
            });
        });
    }
}
// Auto-saved settings added for autosave on change (managed by the plugin UI)

// src/api/vcptavern.ts
// Network helper for VCPTavern admin API
function stripTrailingSlash(url) {
    return url.replace(/\/+$/, '');
}
function encodeBasic(username, password) {
    const user = String(username || '');
    const pass = String(password || '');
    if (!user && !pass)
        return '';
    const raw = `${user}:${pass}`;
    // browser btoa vs Node Buffer - use globalThis to avoid TypeScript "Buffer" symbol errors
    if (typeof globalThis.btoa === 'function') {
        return globalThis.btoa(raw);
    }
    const globalBuf = globalThis.Buffer;
    if (typeof globalBuf !== 'undefined' && typeof globalBuf.from === 'function') {
        return globalBuf.from(raw).toString('base64');
    }
    throw new Error('No base64 encoder available in this environment');
}
function buildHeaders(auth, contentType) {
    const headers = { Accept: 'application/json' };
    if (contentType)
        headers['Content-Type'] = contentType;
    if (auth) {
        const token = encodeBasic(auth.username || '', auth.password || '');
        if (token)
            headers['Authorization'] = `Basic ${token}`;
    }
    return headers;
}
async function safeJson(res) {
    const text = await res.text();
    try {
        return JSON.parse(text);
    }
    catch (e) {
        return text;
    }
}
/**
 * List preset names
 */
async function listPresets(baseUrl, auth) {
    const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets`;
    const res = await fetch(url, { method: 'GET', headers: buildHeaders(auth) });
    if (!res.ok) {
        const body = await safeJson(res);
        throw new Error(`Failed to list presets: ${res.status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    }
    return await res.json();
}
/**
 * Get one preset by name
 */
async function getPreset(baseUrl, name, auth) {
    const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
    const res = await fetch(url, { method: 'GET', headers: buildHeaders(auth) });
    if (!res.ok) {
        const body = await safeJson(res);
        throw new Error(`Failed to get preset ${name}: ${res.status} ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    }
    return await res.json();
}
/**
 * Save/update a preset (POST)
 */
async function savePreset(baseUrl, name, preset, auth) {
    const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(auth, 'application/json'),
        body: JSON.stringify(preset),
    });
    const parsed = await safeJson(res);
    if (!res.ok) {
        throw new Error(`Failed to save preset ${name}: ${res.status} ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`);
    }
    return parsed;
}
/**
 * Delete a preset
 */
async function deletePreset(baseUrl, name, auth) {
    const url = `${stripTrailingSlash(baseUrl)}/admin_api/vcptavern/presets/${encodeURIComponent(name)}`;
    const res = await fetch(url, { method: 'DELETE', headers: buildHeaders(auth) });
    const parsed = await safeJson(res);
    if (!res.ok) {
        throw new Error(`Failed to delete preset ${name}: ${res.status} ${typeof parsed === 'string' ? parsed : JSON.stringify(parsed)}`);
    }
    return parsed;
}
// End of file

// Helpers for expanding Obsidian-style wiki refs ([[file]], [[file#heading]], [[file#^blockId]], [[file#xml:tag]])
// into plain text. This is used by the vcptavern preset editor to keep server-side
// presets in sync with vault content, while keeping a human-friendly raw form.
function parseWikiRefInner(inner) {
    const raw = String(inner || '').trim();
    const bar = raw.indexOf('|');
    const target = (bar >= 0 ? raw.slice(0, bar) : raw).trim();
    const alias = bar >= 0 ? raw.slice(bar + 1).trim() : null;
    let filePart = target;
    let heading = null;
    let blockId = null;
    let xmlTag = null;
    const hash = target.indexOf('#');
    if (hash >= 0) {
        filePart = target.slice(0, hash);
        const sub = target.slice(hash + 1); // heading, ^block, or heading^block
        if (sub.toLowerCase().startsWith('xml:')) {
            xmlTag = sub.slice(4).trim() || null;
        }
        else {
            const caret = sub.indexOf('^');
            if (caret >= 0) {
                heading = sub.slice(0, caret) || null;
                blockId = sub.slice(caret + 1) || null;
            }
            else {
                heading = sub || null;
            }
        }
    }
    else {
        const caret = target.indexOf('^');
        if (caret >= 0) {
            filePart = target.slice(0, caret);
            blockId = target.slice(caret + 1) || null;
        }
    }
    return {
        inner: raw,
        filePart: filePart.trim(),
        heading: heading ? heading.trim() : null,
        blockId: blockId ? blockId.trim() : null,
        xmlTag,
        alias,
    };
}
function hasSupportedRefExt(filePart) {
    const fp = String(filePart || '').trim().toLowerCase();
    if (!fp)
        return false;
    return fp.endsWith('.md') || fp.endsWith('.txt');
}
function extractWikiRefs(text) {
    var _a;
    const s = String(text || '');
    const out = [];
    const re = /!?\[\[([^\]]+?)\]\]/g; // keep simple; Obsidian also doesn't allow ']]' inside
    for (;;) {
        const m = re.exec(s);
        if (!m)
            break;
        const full = m[0];
        const inner = (_a = m[1]) !== null && _a !== void 0 ? _a : '';
        const start = m.index;
        const end = start + full.length;
        // allow escaping: \[[...]] => treat as literal
        if (start > 0 && s[start - 1] === '\\')
            continue;
        const parsed = parseWikiRefInner(inner);
        if (!hasSupportedRefExt(parsed.filePart))
            continue;
        out.push({ full, start, end, ...parsed });
    }
    return out;
}
function normalizeHeading(s) {
    return String(s || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}
function findTagEnd(text, start) {
    let quote = '';
    for (let i = start + 1; i < text.length; i++) {
        const ch = text[i];
        if (quote) {
            if (ch === quote)
                quote = '';
        }
        else if (ch === '"' || ch === "'") {
            quote = ch;
        }
        else if (ch === '>') {
            return i;
        }
    }
    return -1;
}
function parseXmlTagToken(token) {
    if (!token.startsWith('<') || token.startsWith('<!--') || token.startsWith('<![CDATA[') || token.startsWith('<?') || token.startsWith('<!')) {
        return null;
    }
    const closing = /^<\s*\//.test(token);
    const match = token.match(/^<\s*\/?\s*([A-Za-z_][A-Za-z0-9_.:-]*)/);
    if (!match)
        return null;
    return {
        name: match[1],
        closing,
        selfClosing: !closing && /\/\s*>$/.test(token),
    };
}
function extractXmlTagNames(text) {
    const names = new Set();
    const s = String(text || '');
    for (let i = 0; i < s.length; i++) {
        if (s[i] !== '<')
            continue;
        const end = findTagEnd(s, i);
        if (end < 0)
            break;
        const token = parseXmlTagToken(s.slice(i, end + 1));
        if (token && !token.closing)
            names.add(token.name);
        i = end;
    }
    return Array.from(names);
}
function readXmlTagContent(text, tagName) {
    const s = String(text || '');
    const target = String(tagName || '').trim();
    if (!target)
        return null;
    for (let i = 0; i < s.length; i++) {
        if (s[i] !== '<')
            continue;
        const startEnd = findTagEnd(s, i);
        if (startEnd < 0)
            break;
        const opening = parseXmlTagToken(s.slice(i, startEnd + 1));
        if (!opening || opening.closing || opening.name !== target) {
            i = startEnd;
            continue;
        }
        if (opening.selfClosing)
            return s.slice(i, startEnd + 1);
        let depth = 1;
        for (let j = startEnd + 1; j < s.length; j++) {
            if (s[j] !== '<')
                continue;
            const end = findTagEnd(s, j);
            if (end < 0)
                break;
            const token = parseXmlTagToken(s.slice(j, end + 1));
            if (token && token.name === target) {
                if (token.closing) {
                    depth--;
                    if (depth === 0)
                        return s.slice(i, end + 1);
                }
                else if (!token.selfClosing) {
                    depth++;
                }
            }
            j = end;
        }
        return null;
    }
    return null;
}
function buildLineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10 /* \n */)
            starts.push(i + 1);
    }
    return starts;
}
async function getFileData(app, file, memo) {
    const key = String((file === null || file === void 0 ? void 0 : file.path) || (file === null || file === void 0 ? void 0 : file.name) || '');
    if (!key)
        throw new Error('invalid file');
    const existing = memo.get(key);
    if (existing)
        return existing;
    const p = (async () => {
        const text = await app.vault.cachedRead(file);
        const lines = String(text).split(/\r?\n/);
        const cache = app.metadataCache.getFileCache(file);
        const lineStarts = buildLineStarts(String(text));
        return { text: String(text), lines, cache, lineStarts };
    })();
    memo.set(key, p);
    return p;
}
function getActiveSourcePath(app) {
    var _a, _b, _c, _d, _e, _f;
    try {
        const f = (_b = (_a = app === null || app === void 0 ? void 0 : app.workspace) === null || _a === void 0 ? void 0 : _a.getActiveFile) === null || _b === void 0 ? void 0 : _b.call(_a);
        if (f && f.path)
            return String(f.path);
        // Fallback: use the first open markdown leaf if no file is "active" (e.g. focused on a plugin view)
        const leaves = ((_d = (_c = app === null || app === void 0 ? void 0 : app.workspace) === null || _c === void 0 ? void 0 : _c.getLeavesOfType) === null || _d === void 0 ? void 0 : _d.call(_c, 'markdown')) || [];
        const leafFile = (_f = (_e = leaves[0]) === null || _e === void 0 ? void 0 : _e.view) === null || _f === void 0 ? void 0 : _f.file;
        return leafFile && leafFile.path ? String(leafFile.path) : '';
    }
    catch (e) {
        return '';
    }
}
function resolveFile(app, filePart, sourcePath) {
    var _a, _b, _c, _d, _e, _f;
    const fp = String(filePart || '').trim();
    if (!fp) {
        try {
            return ((_b = (_a = app === null || app === void 0 ? void 0 : app.workspace) === null || _a === void 0 ? void 0 : _a.getActiveFile) === null || _b === void 0 ? void 0 : _b.call(_a)) || null;
        }
        catch (e) {
            return null;
        }
    }
    const sp = sourcePath || getActiveSourcePath(app);
    // 1. Standard Obsidian link resolution
    try {
        const f = (_d = (_c = app === null || app === void 0 ? void 0 : app.metadataCache) === null || _c === void 0 ? void 0 : _c.getFirstLinkpathDest) === null || _d === void 0 ? void 0 : _d.call(_c, fp, sp);
        if (f)
            return f;
    }
    catch (e) { }
    // 2. Direct path lookup
    try {
        const v = app === null || app === void 0 ? void 0 : app.vault;
        if (v && typeof v.getAbstractFileByPath === 'function') {
            const lower = fp.toLowerCase();
            const candidates = lower.endsWith('.md') || lower.endsWith('.txt') ? [fp] : [fp + '.md', fp + '.txt'];
            for (const p of candidates) {
                const f = v.getAbstractFileByPath(p);
                if (f)
                    return f;
            }
        }
    }
    catch (e) { }
    // 3. Basename match against all markdown files
    try {
        const files = ((_f = (_e = app === null || app === void 0 ? void 0 : app.vault) === null || _e === void 0 ? void 0 : _e.getMarkdownFiles) === null || _f === void 0 ? void 0 : _f.call(_e)) || [];
        const normFp = fp.toLowerCase().replace(/\.md$/, '');
        // Exact path match (ignoring extension)
        const exactPath = files.find(f => {
            const p = String(f.path || '').toLowerCase().replace(/\.md$/, '');
            return p === normFp;
        });
        if (exactPath)
            return exactPath;
        // Basename match
        const baseMatch = files.find(f => {
            const name = String(f.name || f.path || '').split(/[\\\/]/).pop() || '';
            return name.toLowerCase().replace(/\.md$/, '') === normFp;
        });
        if (baseMatch)
            return baseMatch;
    }
    catch (e) { }
    return null;
}
async function readWikiRefContent(app, inner, sourcePath, memo, opts = {}) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    const includeHeadingLine = (_a = opts.includeHeadingLine) !== null && _a !== void 0 ? _a : false;
    const stripBlockId = (_b = opts.stripBlockId) !== null && _b !== void 0 ? _b : true;
    const parsed = parseWikiRefInner(inner);
    const file = resolveFile(app, parsed.filePart, sourcePath);
    if (!file)
        return null;
    const cacheMemo = memo || new Map();
    const data = await getFileData(app, file, cacheMemo);
    // whole file
    if (!parsed.heading && !parsed.blockId && !parsed.xmlTag)
        return data.text;
    // XML element, preserving its original attributes and boundary tags.
    if (parsed.xmlTag)
        return readXmlTagContent(data.text, parsed.xmlTag);
    // block reference
    if (parsed.blockId) {
        // We ignore data.cache.blocks because we want to enforce our "paragraph-based" rule:
        // a block is defined by surrounding empty lines.
        const reLine = new RegExp(`\\^${parsed.blockId}\\s*$`);
        let anchorLine = -1;
        for (let i = 0; i < data.lines.length; i++) {
            if (reLine.test(String(data.lines[i] || ''))) {
                anchorLine = i;
                break;
            }
        }
        if (anchorLine < 0)
            return null;
        // Expand upwards and downwards until blank lines
        let startLine = anchorLine;
        while (startLine > 0 && String(data.lines[startLine - 1] || '').trim() !== '') {
            startLine--;
        }
        let endLine = anchorLine;
        while (endLine + 1 < data.lines.length && String(data.lines[endLine + 1] || '').trim() !== '') {
            endLine++;
        }
        const slice = data.lines.slice(startLine, endLine + 1).join('\n');
        if (!stripBlockId)
            return slice;
        const re = new RegExp(`\\s*\\^${parsed.blockId}\\s*$`, 'm');
        return slice.replace(re, '');
    }
    // heading section
    const headings = Array.isArray((_c = data.cache) === null || _c === void 0 ? void 0 : _c.headings) ? data.cache.headings : [];
    const target = normalizeHeading(parsed.heading || '');
    const sorted = headings.slice().sort((a, b) => { var _a, _b, _c, _d; return (((_b = (_a = a === null || a === void 0 ? void 0 : a.position) === null || _a === void 0 ? void 0 : _a.start) === null || _b === void 0 ? void 0 : _b.line) || 0) - (((_d = (_c = b === null || b === void 0 ? void 0 : b.position) === null || _c === void 0 ? void 0 : _c.start) === null || _d === void 0 ? void 0 : _d.line) || 0); });
    const idx = sorted.findIndex((h) => normalizeHeading((h === null || h === void 0 ? void 0 : h.heading) || '') === target);
    if (idx < 0)
        return null;
    const cur = sorted[idx];
    const curLine = (_f = (_e = (_d = cur === null || cur === void 0 ? void 0 : cur.position) === null || _d === void 0 ? void 0 : _d.start) === null || _e === void 0 ? void 0 : _e.line) !== null && _f !== void 0 ? _f : 0;
    const startLine = includeHeadingLine ? curLine : curLine + 1;
    let endLine = data.lines.length - 1;
    for (let i = idx + 1; i < sorted.length; i++) {
        const h = sorted[i];
        if (((_g = h === null || h === void 0 ? void 0 : h.level) !== null && _g !== void 0 ? _g : 0) <= ((_h = cur === null || cur === void 0 ? void 0 : cur.level) !== null && _h !== void 0 ? _h : 0)) {
            endLine = ((_l = (_k = (_j = h === null || h === void 0 ? void 0 : h.position) === null || _j === void 0 ? void 0 : _j.start) === null || _k === void 0 ? void 0 : _k.line) !== null && _l !== void 0 ? _l : endLine) - 1;
            break;
        }
    }
    return data.lines.slice(Math.max(0, startLine), Math.min(data.lines.length, endLine + 1)).join('\n');
}

function norm(s) {
    return String(s || '').toLowerCase();
}
const blockCandidatesCache = new Map();
const blockCandidatesInflight = new Map();
const xmlTagCandidatesCache = new Map();
const xmlTagCandidatesInflight = new Map();
function withSupportedExt(path) {
    const p = String(path || '');
    const lower = p.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.txt'))
        return p;
    if (/\.[a-z0-9]+$/i.test(p))
        return p;
    return p + '.md';
}
function buildCandidatesFromText(text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = [];
    const isBlank = (s) => String(s || '').trim() === '';
    const blockIdRe = /\^([A-Za-z0-9-]+)\s*$/;
    let i = 0;
    while (i < lines.length) {
        if (isBlank(lines[i])) {
            i++;
            continue;
        }
        // A block starts at the first non-blank line and ends at the next blank line
        const start = i;
        while (i < lines.length && !isBlank(lines[i])) {
            i++;
        }
        const end = i - 1;
        // Search for a block ID within the entire block (not just the last line)
        // although Obsidian usually puts it at the end of a block.
        let id = null;
        let anchor = end;
        for (let j = end; j >= start; j--) {
            const m = blockIdRe.exec(lines[j]);
            if (m) {
                id = m[1];
                anchor = j;
                break;
            }
        }
        const preview = lines.slice(start, end + 1).join('\n').trim();
        out.push({
            startLine: start,
            endLine: end,
            anchorLine: anchor,
            id,
            preview,
        });
    }
    return out;
}
function warmBlockCandidates(app, file, inputEl) {
    const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
    if (!path)
        return;
    if (blockCandidatesCache.has(path) || blockCandidatesInflight.has(path))
        return;
    const p = (async () => {
        var _a, _b;
        try {
            const text = await ((_b = (_a = app === null || app === void 0 ? void 0 : app.vault) === null || _a === void 0 ? void 0 : _a.cachedRead) === null || _b === void 0 ? void 0 : _b.call(_a, file));
            blockCandidatesCache.set(path, buildCandidatesFromText(text));
            // Trigger refresh; AbstractInputSuggest listens to input events.
            try {
                inputEl.dispatchEvent(new Event('input'));
            }
            catch (e) { }
        }
        catch (e) {
            blockCandidatesCache.set(path, []);
        }
        finally {
            blockCandidatesInflight.delete(path);
        }
    })();
    blockCandidatesInflight.set(path, p);
}
function warmXmlTagCandidates(app, file, inputEl) {
    const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
    if (!path)
        return;
    if (xmlTagCandidatesCache.has(path) || xmlTagCandidatesInflight.has(path))
        return;
    const p = (async () => {
        var _a, _b;
        try {
            const text = await ((_b = (_a = app === null || app === void 0 ? void 0 : app.vault) === null || _a === void 0 ? void 0 : _a.cachedRead) === null || _b === void 0 ? void 0 : _b.call(_a, file));
            xmlTagCandidatesCache.set(path, extractXmlTagNames(text));
            try {
                inputEl.dispatchEvent(new Event('input'));
            }
            catch (e) { }
        }
        catch (e) {
            xmlTagCandidatesCache.set(path, []);
        }
        finally {
            xmlTagCandidatesInflight.delete(path);
        }
    })();
    xmlTagCandidatesInflight.set(path, p);
}
function makeId(existing) {
    for (let tries = 0; tries < 20; tries++) {
        const id = Math.random().toString(36).slice(2, 8);
        if (!existing.has(id))
            return id;
    }
    return Date.now().toString(36);
}
async function ensureBlockId(app, file, cand) {
    var _a, _b, _c, _d;
    const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
    if (!path)
        return null;
    const blockIdRe = /\^([A-Za-z0-9-]+)\s*$/;
    const apply = (text) => {
        const lines = String(text || '').split(/\r?\n/);
        const anchorLine = Math.max(0, Math.min(cand.anchorLine, lines.length - 1));
        const line = String(lines[anchorLine] || '');
        const m = blockIdRe.exec(line);
        if (m && m[1])
            return { next: text, id: String(m[1]) };
        const existing = new Set();
        for (const ln of lines) {
            const mm = blockIdRe.exec(String(ln || ''));
            if (mm && mm[1])
                existing.add(String(mm[1]));
        }
        const id = makeId(existing);
        lines[anchorLine] = line.replace(/\s*$/, '') + ' ^' + id;
        return { next: lines.join('\n'), id };
    };
    const v = app === null || app === void 0 ? void 0 : app.vault;
    if (v && typeof v.process === 'function') {
        let outId = null;
        await v.process(file, (data) => {
            const r = apply(data);
            outId = r.id;
            return r.next;
        });
        return outId;
    }
    const cur = await ((_b = (_a = app === null || app === void 0 ? void 0 : app.vault) === null || _a === void 0 ? void 0 : _a.cachedRead) === null || _b === void 0 ? void 0 : _b.call(_a, file));
    const r = apply(cur);
    if (r.next !== cur)
        await ((_d = (_c = app === null || app === void 0 ? void 0 : app.vault) === null || _c === void 0 ? void 0 : _c.modify) === null || _d === void 0 ? void 0 : _d.call(_c, file, r.next));
    return r.id;
}
function getLinkCtx(el) {
    const v = String(el.value || '');
    const cursor = typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
    const open = v.lastIndexOf('[[', cursor);
    if (open < 0)
        return null;
    // 检查是否已经有闭合的 ]]
    const close = v.indexOf(']]', open + 2);
    // 核心逻辑修改：
    // 1. 如果没有闭合的 ]]，光标必须在最后（即 ctx.inner 后面没有非空内容）
    // 2. 如果有闭合的 ]]，光标必须紧贴在 ]] 之前
    if (close >= 0) {
        if (cursor !== close)
            return null;
    }
    else {
        // 没有闭合符号时，光标必须在 [[ 之后的末尾（且中间不能有换行）
        // 这里我们检查从光标到行尾或者到下一个内容之间是否还有东西
        const remaining = v.slice(cursor);
        // 如果光标后面还有非空内容（且不是新的一行），则不触发
        if (remaining.length > 0 && !remaining.startsWith('\n') && !remaining.startsWith('\r')) {
            // 允许光标后只有空格或闭合括号的情况，否则认为不在末尾
            if (!/^\s*$/.test(remaining))
                return null;
        }
    }
    const inner = v.slice(open + 2, cursor);
    if (inner.includes('\n'))
        return null;
    if (inner.includes('|'))
        return null;
    return { open, close: close >= 0 ? close : null, cursor, inner };
}
function applyInsert(el, insert, shouldClose = false) {
    const ctx = getLinkCtx(el);
    if (!ctx)
        return;
    const v = String(el.value || '');
    const closePos = ctx.close != null ? ctx.close : ctx.cursor;
    const before = v.slice(0, ctx.open + 2);
    const after = ctx.close != null ? v.slice(closePos) : ']]' + v.slice(ctx.cursor);
    const next = before + insert + after;
    const caret = (ctx.open + 2) + insert.length;
    el.value = next;
    try {
        el.setSelectionRange(caret, caret);
    }
    catch (e) { }
    // 如果不需要立即显示后续建议，就不触发 input 事件
    // 或者通过某种方式通知 Suggest 停止
    if (!shouldClose) {
        el.dispatchEvent(new Event('input'));
    }
    el.focus();
}
function bestMatches(items, q, limit = 50) {
    const query = norm(q).trim();
    if (!query)
        return items.slice(0, limit);
    const scored = items
        .map((it) => {
        var _a;
        const d = norm(((_a = it.search) !== null && _a !== void 0 ? _a : it.display));
        const idx = d.indexOf(query);
        const score = idx === 0 ? 0 : idx > 0 ? 1 : 2;
        return { it, score, idx };
    })
        .filter((x) => x.idx >= 0)
        .sort((a, b) => a.score - b.score || a.idx - b.idx);
    return scored.slice(0, limit).map((x) => x.it);
}
class WikiLinkTextareaSuggest extends obsidian.AbstractInputSuggest {
    constructor(app, inputEl) {
        super(app, inputEl);
        this.app = app;
        this.inputEl = inputEl;
        // AbstractInputSuggest 默认只监听 input 事件。
        // 我们保留基本的 blur 关闭逻辑。
        this.inputEl.addEventListener('blur', () => {
            // 这里的延时是为了防止点击建议列表项时先触发了 blur 导致列表消失
            setTimeout(() => {
                if (!getLinkCtx(this.inputEl)) {
                    this.close();
                }
            }, 200);
        });
        // 监听点击和按键，如果光标移动到了非正确位置，则关闭悬浮窗
        const closeIfInvalid = () => {
            setTimeout(() => {
                if (!getLinkCtx(this.inputEl)) {
                    this.close();
                }
            }, 0);
        };
        this.inputEl.addEventListener('click', closeIfInvalid);
        this.inputEl.addEventListener('keyup', (e) => {
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                closeIfInvalid();
            }
        });
    }
    getSuggestions(_inputStr) {
        var _a, _b, _c, _d, _e, _f;
        const ctx = getLinkCtx(this.inputEl);
        if (!ctx)
            return [];
        const inner = ctx.inner;
        const hash = inner.indexOf('#');
        // [[file...]]
        if (hash < 0) {
            // Support block refs without '#': [[file^blockId]] / [[^blockId]] (current file)
            const caret = inner.indexOf('^');
            if (caret >= 0) {
                // ... (保持块引用逻辑不变)
                const filePart = inner.slice(0, caret).trim();
                const q = inner.slice(caret + 1);
                const file = resolveFile(this.app, filePart, '');
                if (!file)
                    return [];
                const fileLink = withSupportedExt(String(file.path || file.name || filePart || ''));
                const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
                const cached = path ? blockCandidatesCache.get(path) : undefined;
                if (!cached)
                    warmBlockCandidates(this.app, file, this.inputEl);
                if (!cached && path && blockCandidatesInflight.has(path)) {
                    return [{ display: '(Loading blocks...)' }];
                }
                const cands = cached || [];
                const items = cands.map((c) => ({
                    kind: 'block',
                    file,
                    fileLink,
                    filePart,
                    insertPrefix: filePart ? `${fileLink}^` : '^',
                    display: c.preview || '^block',
                    search: (c.preview || '') + (c.id ? ` ^${c.id}` : ''),
                    candidate: c,
                }));
                return bestMatches(items, q);
            }
            // 文件搜索阶段：如果内容为空，不显示建议
            const q = inner.trim();
            if (!q)
                return [];
            const files = ((_c = (_b = (_a = this.app) === null || _a === void 0 ? void 0 : _a.vault) === null || _b === void 0 ? void 0 : _b.getMarkdownFiles) === null || _c === void 0 ? void 0 : _c.call(_b)) || [];
            const items = files.map((f) => ({
                display: String(f.path || f.name || ''),
                insert: withSupportedExt(String(f.path || f.name || '')),
            }));
            return bestMatches(items, q);
        }
        const filePart = inner.slice(0, hash).trim(); // may be '' for current file
        const sub = inner.slice(hash + 1);
        const caret = sub.indexOf('^');
        const file = resolveFile(this.app, filePart, '');
        if (!file)
            return [];
        const fileLink = withSupportedExt(String(file.path || file.name || filePart || ''));
        const cache = (_f = (_e = (_d = this.app) === null || _d === void 0 ? void 0 : _d.metadataCache) === null || _e === void 0 ? void 0 : _e.getFileCache) === null || _f === void 0 ? void 0 : _f.call(_e, file);
        // [[file#xml:tag]]
        if (sub.toLowerCase().startsWith('xml:')) {
            const q = sub.slice(4);
            const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
            const cached = path ? xmlTagCandidatesCache.get(path) : undefined;
            if (!cached)
                warmXmlTagCandidates(this.app, file, this.inputEl);
            if (!cached && path && xmlTagCandidatesInflight.has(path)) {
                return [{ display: '(Loading XML tags...)' }];
            }
            const items = (cached || []).map((tag) => ({
                display: tag,
                insert: `${fileLink}#xml:${tag}`,
            }));
            return bestMatches(items, q);
        }
        // [[file#^block]]
        if (sub.startsWith('^') || caret === 0) {
            const q = sub.slice(1);
            const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
            const cached = path ? blockCandidatesCache.get(path) : undefined;
            if (!cached)
                warmBlockCandidates(this.app, file, this.inputEl);
            if (!cached && path && blockCandidatesInflight.has(path)) {
                return [{ display: '(Loading blocks...)' }];
            }
            const cands = cached || [];
            const items = cands.map((c) => ({
                kind: 'block',
                file,
                fileLink,
                filePart,
                insertPrefix: `${fileLink}#^`,
                display: c.preview || '^block',
                search: (c.preview || '') + (c.id ? ` ^${c.id}` : ''),
                candidate: c,
            }));
            return bestMatches(items, q);
        }
        // [[file#heading...]] (and optionally heading^block)
        if (caret < 0) {
            const q = sub;
            const headings = Array.isArray(cache === null || cache === void 0 ? void 0 : cache.headings) ? cache.headings : [];
            const items = headings.map((h) => ({
                display: String(h.heading || ''),
                insert: `${fileLink}#${String(h.heading || '')}`,
            }));
            return bestMatches(items, q);
        }
        // [[file#heading^block]]
        const headingPart = sub.slice(0, caret);
        const q = sub.slice(caret + 1);
        const path = String((file === null || file === void 0 ? void 0 : file.path) || '');
        const cached = path ? blockCandidatesCache.get(path) : undefined;
        if (!cached)
            warmBlockCandidates(this.app, file, this.inputEl);
        if (!cached && path && blockCandidatesInflight.has(path)) {
            return [{ display: '(Loading blocks...)' }];
        }
        const cands = cached || [];
        const items = cands.map((c) => ({
            kind: 'block',
            file,
            fileLink,
            filePart,
            insertPrefix: `${fileLink}#${headingPart}^`,
            display: c.preview || '^block',
            search: (c.preview || '') + (c.id ? ` ^${c.id}` : ''),
            candidate: c,
        }));
        return bestMatches(items, q);
    }
    renderSuggestion(item, el) {
        el.addClass('vcp-wiki-suggest-item');
        if (item.kind === 'block') {
            const content = el.createDiv({ cls: 'vcp-wiki-suggest-content' });
            content.setText(item.display);
            if (item.fileLink) {
                el.createDiv({ cls: 'vcp-wiki-suggest-meta', text: item.fileLink });
            }
        }
        else {
            el.textContent = item.display;
        }
    }
    selectSuggestion(item) {
        if (item && item.kind === 'block' && item.file && item.candidate && item.insertPrefix) {
            void (async () => {
                let id = item.candidate.id;
                if (!id) {
                    try {
                        id = await ensureBlockId(this.app, item.file, item.candidate);
                    }
                    catch (e) {
                        id = null;
                    }
                }
                if (!id)
                    return;
                // 块引用选择后关闭
                applyInsert(this.inputEl, item.insertPrefix + id, true);
                this.close();
            })();
            return;
        }
        // 文件/标题选择后也关闭
        if (item && item.insert) {
            applyInsert(this.inputEl, item.insert, true);
            this.close();
        }
    }
}

// src/views/PresetPanelView.ts
class NewPresetModal extends obsidian.Modal {
    constructor(app, onSubmit) {
        super(app);
        this.inputEl = null;
        this.onSubmit = onSubmit;
    }
    onOpen() {
        const contentEl = this.contentEl;
        contentEl.empty();
        contentEl.createEl("h3", { text: "新建预设" });
        const row = contentEl.createDiv({ cls: "form-row" });
        row.createEl("label", { text: "名称" });
        this.inputEl = row.createEl("input");
        this.inputEl.type = "text";
        this.inputEl.style.width = "100%";
        const buttons = contentEl.createDiv({ cls: "modal-buttons" });
        const okBtn = buttons.createEl("button", { text: "确定" });
        const cancelBtn = buttons.createEl("button", { text: "取消" });
        okBtn.addEventListener("click", () => {
            const name = this.inputEl
                ? String(this.inputEl.value || "").trim()
                : null;
            this.onSubmit(name || null);
            this.close();
        });
        cancelBtn.addEventListener("click", () => {
            this.onSubmit(null);
            this.close();
        });
        this.inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                okBtn.click();
            }
        });
        setTimeout(() => {
            if (this.inputEl)
                this.inputEl.focus();
        }, 20);
    }
    onClose() {
        this.contentEl.empty();
    }
}
class PresetPanelView extends obsidian.ItemView {
    constructor(app, leaf, plugin) {
        super(leaf);
        this.presetSelect = null;
        this.loading = false;
        this.currentPreset = null;
        this.lastSavedPreset = null;
        this.saving = false;
        this.editMode = "source";
        // 追踪正在编辑的元素
        this.editingElements = new Set();
        // 防抖超时句柄
        this._blurSaveTimeout = null;
        this._lastExpandFailures = [];
        this._resizeObservers = [];
        this.app = app;
        this.plugin = plugin;
    }
    getViewType() {
        return "vcptavern-preset-view";
    }
    getDisplayText() {
        return "VCPTavern 预设";
    }
    async onOpen() {
        const container = this.containerEl;
        container.empty();
        const root = container.createDiv({ cls: "vcptavern-root" });
        // layout: vertical column so top controls are above the editor and editor fills width
        // Removed inline style, relying on styles.css: .vcptavern-root { flex-direction: column; gap: 4px; }
        try {
            root.removeAttribute("style");
        }
        catch (e) { }
        // top bar: controls and preset select in a single row
        const topBar = root.createDiv({ cls: "vcptavern-top" });
        // Removed inline style, relying on styles.css: .vcptavern-top { display: flex; gap: 4px; }
        try {
            topBar.removeAttribute("style");
        }
        catch (e) { }
        // order: 同步, 预设下拉, 新建, 删除, 保存, 自动保存
        this.refreshBtn = topBar.createEl("button", { text: "同步" });
        this.presetSelect = topBar.createEl("select");
        this.presetSelect.classList.add("preset-select");
        try {
            this.presetSelect.style.flex = "0 0 16ch";
        }
        catch (e) { }
        this.newBtn = topBar.createEl("button", { text: "新建" });
        this.deleteBtn = topBar.createEl("button", { text: "删除" });
        this.saveBtn = topBar.createEl("button", { text: "保存" });
        const autosaveWrap = topBar.createDiv({ cls: "autosave" });
        autosaveWrap.createSpan({ text: "自动保存:" });
        const autosaveToggle = autosaveWrap.createEl("input");
        autosaveToggle.type = "checkbox";
        autosaveToggle.checked = !!this.plugin.settings.autosaveOnChange;
        autosaveToggle.addEventListener("change", async () => {
            this.plugin.settings.autosaveOnChange = autosaveToggle.checked;
            await this.plugin.saveSettings();
        });
        const right = root.createDiv({ cls: "vcptavern-right" });
        this.rightContainer = right;
        // make the right (main) container take full width and grow to fill available space
        // Removed inline style, relying on styles.css: .vcptavern-right { flex: 1; display: flex; flex-direction: column; gap: 4px; }
        try {
            right.removeAttribute("style");
        }
        catch (e) { }
        // content container (now only holds the editor)
        const content = right.createDiv({ cls: "content-container" });
        // ensure content area expands to fill the main container
        // Removed inline style, relying on styles.css: .content-container { flex: 1; display: flex; flex-direction: column; }
        try {
            content.removeAttribute("style");
        }
        catch (e) { }
        this.editorEl = content.createDiv({
            cls: "editor",
            attr: { style: "flex:1;overflow:auto;" },
        }); // 移除 display:none
        // name & description (合并到一行，移除标签，使用 placeholder)
        const nameDescRow = this.editorEl.createDiv({
            cls: "form-row name-desc-row",
        });
        this.nameInput = nameDescRow.createEl("input");
        this.nameInput.type = "text";
        this.nameInput.placeholder = "名称";
        this.nameInput.classList.add("preset-name-input");
        this.nameInput.style.flex = "0 0 12ch";
        this.nameInput.readOnly = true; // 预设名称在服务器端与文件名绑定，不可更改
        this.nameInput.classList.add("readonly-input"); // 可选：用于 CSS 样式控制
        this.descInput = nameDescRow.createEl("input");
        this.descInput.type = "text";
        this.descInput.placeholder = "描述";
        this.descInput.classList.add("preset-description-input");
        this.descInput.style.flex = "1";
        const placeholderAllowlistRow = this.editorEl.createDiv({
            cls: "form-row placeholder-allowlist-row",
        });
        this.placeholderAllowlistInput = placeholderAllowlistRow.createEl("textarea");
        this.placeholderAllowlistInput.rows = 1;
        this.placeholderAllowlistInput.placeholder = "占位符白名单（逗号/换行分隔）";
        this.placeholderAllowlistInput.classList.add("preset-placeholder-allowlist-input");
        this.placeholderAllowlistInput.title =
            "允许在预设伪系统消息中展开的占位符名称，多个值用逗号或换行分隔";
        this.addRuleBtn = nameDescRow.createEl("button", {
            cls: "add-rule-btn",
            text: "添加规则",
        });
        this.statusEl = autosaveWrap.createDiv({ cls: "status" });
        try {
            this.statusEl.style.display = "none";
        }
        catch (e) { }
        this.rulesContainer = this.editorEl.createDiv({ cls: "rules-container" });
        this.refreshBtn.addEventListener("click", () => this.syncPresets(true));
        this.newBtn.addEventListener("click", async () => {
            const modal = new NewPresetModal(this.app, async (name) => {
                if (!name)
                    return;
                if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
                    this.setStatus("名称不合法", "error", 3000);
                    return;
                }
                try {
                    const auth = this.plugin._buildAuth();
                    await savePreset(this.plugin.settings.baseUrl, name, { name, description: "", placeholderAllowlist: [], rules: [] }, auth);
                    this.setStatus(`预设 ${name} 已创建`, "success", 3000);
                    await this.syncPresets();
                }
                catch (e) {
                    console.error(e);
                    this.setStatus("创建预设失败，请查看控制台", "error", 5000);
                }
            });
            modal.open();
        });
        // register change handler for preset select (only once)
        if (this.presetSelect) {
            this.presetSelect.addEventListener("change", async () => {
                const name = String(this.presetSelect.value || "").trim();
                if (!name)
                    return;
                const noLocalChanges = this.currentPreset == null ||
                    (this.lastSavedPreset != null &&
                        JSON.stringify(this._normalizePresetForCompare(this.currentPreset)) ===
                            JSON.stringify(this._normalizePresetForCompare(this.lastSavedPreset)));
                if (!noLocalChanges) {
                    const diffs = this._diffPresetContents(this.currentPreset, this.lastSavedPreset);
                    const ruleIds = diffs
                        .map((d) => {
                        const match = d.match(/:([^:]+)$/);
                        return match ? match[1] : null;
                    })
                        .filter((id) => id !== null);
                    const uniqueRuleIds = Array.from(new Set(ruleIds));
                    const ruleMsg = uniqueRuleIds.length > 0
                        ? `规则未保存: ${uniqueRuleIds.join(", ")}`
                        : "存在未保存的本地更改";
                    this.setStatus(`${ruleMsg}，已取消切换`, "warning");
                    if (this.currentPreset && this.currentPreset.name) {
                        this.presetSelect.value = this.currentPreset.name;
                    }
                    else {
                        this.presetSelect.value = "";
                    }
                    return;
                }
                try {
                    const auth = this.plugin._buildAuth();
                    const localPreset = typeof this.plugin.getPresetData === "function"
                        ? this.plugin.getPresetData(name)
                        : null;
                    const preset = await this._loadPresetWithLocalPriority(name, auth, localPreset);
                    await this.loadIntoEditor(preset);
                }
                catch (err) {
                    this.setStatus("加载预设失败: " +
                        (err && err.message
                            ? err.message
                            : String(err)), "error", 5000);
                }
            });
        }
        this.deleteBtn.addEventListener("click", async () => {
            const name = this.presetSelect
                ? String(this.presetSelect.value || "")
                : "";
            if (!name) {
                this.setStatus("未选择任何预设", "warning", 3000);
                return;
            }
            if (!window.confirm(`确定删除预设 "${name}" 吗？此操作不可撤销。`))
                return;
            try {
                const auth = this.plugin._buildAuth();
                await deletePreset(this.plugin.settings.baseUrl, name, auth);
                if (typeof this.plugin.deletePresetSource === "function") {
                    this.plugin.deletePresetSource(name);
                }
                // Also remove from local presetData cache.
                try {
                    if (typeof this.plugin.deletePresetData === "function") {
                        this.plugin.deletePresetData(name);
                    }
                }
                catch (e) { }
                this.setStatus(`预设 ${name} 已删除`, "success", 3000);
                this.currentPreset = null;
                this.lastSavedPreset = null;
                if (this.rulesContainer)
                    this.rulesContainer.innerHTML = "";
                if (this.nameInput)
                    this.nameInput.value = "";
                if (this.descInput)
                    this.descInput.value = "";
                if (this.placeholderAllowlistInput)
                    this.placeholderAllowlistInput.value = "";
                await this.syncPresets();
                if (this.presetSelect) {
                    this.presetSelect.value = "";
                }
            }
            catch (e) {
                console.error(e);
                this.setStatus("删除预设失败，请查看控制台", "error", 5000);
            }
        });
        this.saveBtn.addEventListener("click", async () => {
            await this.saveCurrentPreset(true);
        });
        this.addRuleBtn.addEventListener("click", () => {
            if (!this.currentPreset) {
                this.setStatus("请先选择或加载一个预设", "warning", 3000);
                return;
            }
            // 展开新规则，收起其他所有规则
            if (this.currentPreset.rules) {
                this.currentPreset.rules.forEach((r) => (r.collapsed = true));
            }
            const tmpId = `rule-${Date.now()}`;
            const newRule = {
                id: tmpId,
                name: "新规则",
                enabled: true,
                type: "relative",
                position: "before",
                target: "system",
                content: { role: "system", content: "" },
                topText: "",
                bottomText: "",
                collapsed: false, // 新规则默认展开
            };
            this.currentPreset.rules = this.currentPreset.rules || [];
            this.currentPreset.rules.push(newRule);
            this.renderRules(newRule.id);
            // 创建临时规则后不要立即自动保存，等待用户填写内容再由自动保存或手动保存触发
        });
        // this.nameInput.addEventListener('input', () => {
        //   if (!this.currentPreset) return;
        //   this.currentPreset.name = String(this.nameInput.value || '').trim();
        //   this.maybeAutoSave();
        // });
        this.nameInput.addEventListener("focus", () => {
            this.editingElements.add(this.nameInput);
        });
        this.nameInput.addEventListener("blur", () => {
            this.editingElements.delete(this.nameInput);
        });
        this.descInput.addEventListener("input", () => {
            if (!this.currentPreset)
                return;
            this.currentPreset.description = String(this.descInput.value || "");
            // Removed maybeAutoSave() to prevent frequent triggers during typing
        });
        this.descInput.addEventListener("focus", () => {
            this.editingElements.add(this.descInput);
        });
        this.descInput.addEventListener("blur", () => {
            this.editingElements.delete(this.descInput);
        });
        this.placeholderAllowlistInput.addEventListener("input", () => {
            if (!this.currentPreset)
                return;
            this.currentPreset.placeholderAllowlist = this._parsePlaceholderAllowlist(this.placeholderAllowlistInput.value);
        });
        this.placeholderAllowlistInput.addEventListener("focus", () => {
            this.editingElements.add(this.placeholderAllowlistInput);
        });
        this.placeholderAllowlistInput.addEventListener("blur", () => {
            this.editingElements.delete(this.placeholderAllowlistInput);
        });
        // 添加 focusout 监听器，在输入控件失焦时触发防抖的自动保存
        this.rightContainer.addEventListener("focusout", (event) => {
            // 检查失焦的元素是否是输入控件
            const target = event.target;
            if (target &&
                (target.matches("input,textarea,select") ||
                    target.closest("input,textarea,select"))) {
                // 清除之前的超时
                if (this._blurSaveTimeout !== null) {
                    clearTimeout(this._blurSaveTimeout);
                }
                // 设置新的防抖超时
                this._blurSaveTimeout = window.setTimeout(() => {
                    this._blurSaveTimeout = null;
                    this.maybeAutoSave();
                }, 200);
            }
        });
        await this.syncPresets();
    } // end onOpen
    onClose() {
        try {
            if (this._blurSaveTimeout !== null) {
                clearTimeout(this._blurSaveTimeout);
                this._blurSaveTimeout = null;
            }
        }
        catch (e) { }
        try {
            if (this._resizeObservers.length > 0) {
                this._resizeObservers.forEach((ro) => {
                    try {
                        ro.disconnect();
                    }
                    catch (e) { }
                });
                this._resizeObservers = [];
            }
        }
        catch (e) { }
    }
    async syncPresets(forceLoadCurrent) {
        const baseUrl = this.plugin.settings.baseUrl || "";
        if (!baseUrl) {
            this.setStatus("请在设置页配置 baseUrl", "error", 5000);
            return;
        }
        if (forceLoadCurrent) {
            try {
                this.syncEditorValues();
            }
            catch (e) { }
            if (this._hasUnsavedLocalChanges()) {
                this.setStatus("存在未保存的本地修改，请先保存后再同步", "warning", 5000);
                return;
            }
        }
        this.setLoading(true);
        const prefix = String(baseUrl || "") + "::";
        let names = [];
        let serverAvailable = false;
        let auth = null;
        // Step 1: Try to get preset list from server; fall back to local cache
        try {
            auth = this.plugin._buildAuth();
            names = await listPresets(baseUrl, auth);
            serverAvailable = true;
        }
        catch (err) {
            console.warn("[VCP] Server unavailable, falling back to local cache", err);
            const cachedKeys = typeof this.plugin.getAllPresetDataKeys === "function"
                ? this.plugin.getAllPresetDataKeys()
                : [];
            names = cachedKeys
                .filter((k) => typeof k === "string" && k.startsWith(prefix))
                .map((k) => k.slice(prefix.length));
            if (names.length === 0) {
                this.setStatus("服务器不可用且本地无缓存数据", "error", 5000);
                this.setLoading(false);
                return;
            }
            this.setStatus("服务器不可用，已加载本地缓存", "info", 4000);
        }
        try {
            // --- Filter out excluded presets from settings ---
            const excludedRaw = this.plugin.settings.excludedPresets || "";
            const excludedSet = new Set(excludedRaw
                .split(/[\n,]+/)
                .map((s) => s.trim())
                .filter((s) => s.length > 0));
            if (excludedSet.size > 0 && Array.isArray(names)) {
                names = names.filter((name) => !excludedSet.has(name));
            }
            // Compute cached preset names early, so missingLocal can skip presets that exist in presetStore.
            const cachedKeys = typeof this.plugin.getAllPresetDataKeys === "function"
                ? this.plugin.getAllPresetDataKeys()
                : [];
            const cachedNames = cachedKeys
                .filter((k) => typeof k === "string" && k.startsWith(prefix))
                .map((k) => k.slice(prefix.length));
            const localKeys = typeof this.plugin.getPresetSourceKeys === "function"
                ? this.plugin.getPresetSourceKeys()
                : [];
            const localNames = localKeys
                .filter((k) => typeof k === "string" && k.startsWith(prefix))
                .map((k) => k.slice(prefix.length));
            const allNames = Array.from(new Set([...names, ...localNames]));
            const serverSet = new Set(names || []);
            // Skip missingLocal for presets that also exist in presetStore (let missingCached handle them with full data).
            const missingLocal = localNames.filter((n) => n && !serverSet.has(n) && !cachedNames.includes(n));
            if (serverAvailable && missingLocal.length > 0) {
                for (const missingName of missingLocal) {
                    if (excludedSet.has(missingName))
                        continue;
                    try {
                        if (typeof this.plugin.getPresetSourceMap !== "function")
                            continue;
                        const localMap = this.plugin.getPresetSourceMap(missingName) || {};
                        const localValues = Object.values(localMap || {}).map((v) => String(v !== null && v !== void 0 ? v : ""));
                        const hasRefs = localValues.some((v) => extractWikiRefs(v).length > 0);
                        if (!hasRefs) {
                            if (typeof this.plugin.deletePresetSource === "function") {
                                this.plugin.deletePresetSource(missingName);
                            }
                            continue;
                        }
                        const ok = window.confirm(`服务器缺失预设 "${missingName}"，本地包含引用内容，是否创建新预设并同步本地源码？`);
                        if (!ok)
                            continue;
                        const rules = Object.keys(localMap || {}).map((rid) => {
                            var _a;
                            return ({
                                id: String(rid),
                                name: String(rid),
                                enabled: true,
                                type: "relative",
                                position: "before",
                                target: "system",
                                content: { role: "system", content: "" },
                                contentRaw: String((_a = localMap[rid]) !== null && _a !== void 0 ? _a : ""),
                                collapsed: true,
                            });
                        });
                        const draftPreset = {
                            name: missingName,
                            description: "",
                            placeholderAllowlist: [],
                            rules,
                        };
                        const presetToSave = await this._buildPresetForSave(draftPreset);
                        await savePreset(baseUrl, missingName, presetToSave, auth);
                        // Cache the newly created preset locally as well.
                        try {
                            if (typeof this.plugin.setPresetData === "function") {
                                this.plugin.setPresetData(missingName, presetToSave);
                            }
                        }
                        catch (e) { }
                        if (!serverSet.has(missingName)) {
                            names.push(missingName);
                            serverSet.add(missingName);
                        }
                        this.setStatus(`已创建预设 ${missingName}`, "success", 3000);
                    }
                    catch (e) {
                        const msg = e && e.message ? e.message : String(e);
                        this.setStatus(`创建预设 ${missingName} 失败: ${msg}`, "error", 5000);
                    }
                }
            }
            // --- Restore missing presets from the full local cache (presetStore) ---
            // (cachedKeys/cachedNames computed earlier above missingLocal)
            const missingCached = cachedNames.filter((n) => n &&
                !serverSet.has(n) &&
                !excludedSet.has(n) &&
                !missingLocal.includes(n));
            if (serverAvailable && missingCached.length > 0) {
                for (const missingName of missingCached) {
                    const ok = window.confirm(`本地缓存包含预设 "${missingName}" 的完整数据，但服务器上不存在。是否恢复到服务器？`);
                    if (!ok)
                        continue;
                    try {
                        const cachedData = typeof this.plugin.getPresetData === "function"
                            ? this.plugin.getPresetData(missingName)
                            : null;
                        if (!cachedData)
                            continue;
                        await savePreset(baseUrl, missingName, cachedData, auth);
                        if (!serverSet.has(missingName)) {
                            names.push(missingName);
                            serverSet.add(missingName);
                        }
                        this.setStatus(`已从本地缓存恢复预设 ${missingName}`, "success", 3000);
                    }
                    catch (e) {
                        const msg = e && e.message ? e.message : String(e);
                        this.setStatus(`恢复预设 ${missingName} 失败: ${msg}`, "error", 5000);
                    }
                }
            }
            if (!this.presetSelect)
                return;
            this.presetSelect.innerHTML = "";
            if (!names || names.length === 0) {
                const opt = new Option("(无预设)", "");
                opt.disabled = true;
                this.presetSelect.add(opt);
                this.presetSelect.value = "";
                return;
            }
            // add placeholder prompt (do not auto-load)
            const placeholder = new Option("(请选择预设)", "");
            placeholder.disabled = true;
            this.presetSelect.add(placeholder);
            names.forEach((name) => {
                this.presetSelect.add(new Option(name, name));
            });
            // keep selection if possible
            if (this.currentPreset && this.currentPreset.name) {
                try {
                    this.presetSelect.value = this.currentPreset.name;
                }
                catch (e) { }
            }
            else {
                this.presetSelect.value = "";
            }
            // If this sync was triggered by user (forceLoadCurrent=true) and there's a selected value,
            // attempt to load it into the editor only when it's safe (no local unsaved changes).
            const force = !!forceLoadCurrent;
            if (force) {
                const selectedName = String((this.presetSelect && this.presetSelect.value) || "").trim();
                if (selectedName) {
                    try {
                        const noLocalChanges = !this._hasUnsavedLocalChanges();
                        if (!noLocalChanges) {
                            this.setStatus("存在未保存的本地修改，请先保存后再同步", "warning", 5000);
                            return;
                        }
                        const localPreset = this.currentPreset &&
                            String(this.currentPreset.name || "") === selectedName
                            ? this.currentPreset
                            : typeof this.plugin.getPresetData === "function"
                                ? this.plugin.getPresetData(selectedName)
                                : null;
                        const preset = await this._loadPresetWithLocalPriority(selectedName, auth, localPreset);
                        await this.loadIntoEditor(preset);
                    }
                    catch (err) {
                        console.error(err);
                        this.setStatus("加载预设失败: " +
                            (err && err.message
                                ? err.message
                                : String(err)), "error", 5000);
                    }
                }
            }
        }
        catch (err) {
            console.error("sync presets error", err);
            this.setStatus("同步预设失败: " +
                (err && err.message ? err.message : String(err)), "error", 5000);
        }
        finally {
            this.setLoading(false);
        }
    }
    setLoading(flag) {
        this.loading = flag;
        if (this.refreshBtn) {
            this.refreshBtn.textContent = flag ? "同步中…" : "同步";
            if (flag)
                this.refreshBtn.setAttribute("disabled", "true");
            else
                this.refreshBtn.removeAttribute("disabled");
        }
    }
    // helper: validate preset
    validatePreset(preset) {
        if (!preset)
            return { ok: false, message: "预设为空" };
        const name = String(preset.name || "").trim();
        if (!name)
            return { ok: false, message: "预设名称不能为空" };
        if (!/^[a-zA-Z0-9_-]+$/.test(name))
            return {
                ok: false,
                message: "预设名称只能包含英文字母、数字、下划线和连字符",
            };
        if (preset.placeholderAllowlist !== undefined &&
            !Array.isArray(preset.placeholderAllowlist)) {
            return { ok: false, message: "placeholderAllowlist 必须是数组" };
        }
        if (!Array.isArray(preset.rules))
            return { ok: true };
        for (let i = 0; i < preset.rules.length; i++) {
            const r = preset.rules[i];
            if (!r.id)
                return { ok: false, message: `规则 ${i + 1} 缺少 id` };
            if (!r.name || String(r.name).trim() === "")
                return { ok: false, message: `规则 ${i + 1} 的 name 不能为空` };
            if (r.type === "relative" || r.type === "embed") {
                if (!["before", "after"].includes(r.position))
                    return { ok: false, message: `规则 ${i + 1} 的 position 非法` };
                if (!r.target)
                    return { ok: false, message: `规则 ${i + 1} 的 target 不能为空` };
            }
            else if (r.type === "depth") {
                if (!r.depth || Number(r.depth) < 1)
                    return { ok: false, message: `规则 ${i + 1} 的 depth 必须 >= 1` };
            }
            const segments = this._getRuleSegments(r);
            const enabledText = this._applyRuleTextInsertions(r, this._enabledSegmentsText(segments));
            if (enabledText.trim() === "")
                return { ok: false, message: `规则 ${i + 1} 的 content 不能为空` };
            if (enabledText.length > 5000)
                return {
                    ok: false,
                    message: `规则 ${i + 1} 的 content 超过 5000 字符`,
                };
        }
        return { ok: true };
    }
    // deep clone
    deepClone(v) {
        if (v === undefined || v === null)
            return v;
        return JSON.parse(JSON.stringify(v));
    }
    _isBlankPresetField(value) {
        if (value === null || value === undefined)
            return true;
        if (typeof value === "string")
            return value.trim() === "";
        if (Array.isArray(value))
            return value.length === 0;
        if (typeof value === "object")
            return Object.keys(value).length === 0;
        return false;
    }
    /**
     * Merge server data into the local preset without overwriting local values.
     * Empty local fields are completed from the server; local arrays remain the
     * source of truth, except that matching rules are merged field by field.
     */
    _mergeServerIntoLocal(local, server, fieldName) {
        if (this._isBlankPresetField(local))
            return this.deepClone(server);
        if (server === null || server === undefined)
            return this.deepClone(local);
        if (Array.isArray(local)) {
            if (!Array.isArray(server))
                return this.deepClone(local);
            if (local.length === 0)
                return this.deepClone(server);
            if (fieldName !== "rules")
                return this.deepClone(local);
            const serverById = new Map();
            server.forEach((rule) => {
                const id = String(rule && rule.id ? rule.id : "");
                if (id)
                    serverById.set(id, rule);
            });
            return local.map((rule) => {
                const id = String(rule && rule.id ? rule.id : "");
                const serverRule = id ? serverById.get(id) : null;
                return serverRule
                    ? this._mergeServerIntoLocal(rule, serverRule, "rule")
                    : this.deepClone(rule);
            });
        }
        if (typeof local === "object" &&
            typeof server === "object" &&
            !Array.isArray(server)) {
            const merged = this.deepClone(local);
            Object.keys(server).forEach((key) => {
                const localValue = local[key];
                const serverValue = server[key];
                if (!Object.prototype.hasOwnProperty.call(local, key) ||
                    this._isBlankPresetField(localValue)) {
                    merged[key] = this.deepClone(serverValue);
                }
                else if (localValue &&
                    serverValue &&
                    typeof localValue === "object" &&
                    typeof serverValue === "object") {
                    merged[key] = this._mergeServerIntoLocal(localValue, serverValue, key);
                }
            });
            return merged;
        }
        return this.deepClone(local);
    }
    async _loadPresetWithLocalPriority(name, auth, localPreset) {
        let serverPreset;
        try {
            serverPreset = await getPreset(this.plugin.settings.baseUrl, name, auth || undefined);
        }
        catch (err) {
            if (localPreset)
                return this.deepClone(localPreset);
            throw err;
        }
        if (!localPreset)
            return serverPreset;
        return this._mergeServerIntoLocal(localPreset, serverPreset, "preset");
    }
    async saveCurrentPreset(manual) {
        if (this.saving)
            return false;
        if (!this.currentPreset) {
            if (manual)
                this.setStatus("没有加载的预设可保存", "warning", 3000);
            return false;
        }
        // sync values from DOM to currentPreset before validation
        try {
            this.syncEditorValues();
        }
        catch (e) { }
        if (typeof this.plugin.setPresetSourceMap === "function" &&
            this.currentPreset &&
            this.currentPreset.name) {
            const m = {};
            const segMap = {};
            const ruleTextMap = {};
            const rs = Array.isArray(this.currentPreset.rules)
                ? this.currentPreset.rules
                : [];
            rs.forEach((r) => {
                var _a, _b, _c, _d;
                const id = String((r && r.id) || "");
                if (!id)
                    return;
                m[id] = String((_b = (_a = this._segmentsToRaw(r.contentSegments)) !== null && _a !== void 0 ? _a : r.contentRaw) !== null && _b !== void 0 ? _b : "");
                segMap[id] = r.contentSegments || [{ enabled: true, text: "" }];
                ruleTextMap[id] = {
                    top: String((_c = r.topText) !== null && _c !== void 0 ? _c : ""),
                    bottom: String((_d = r.bottomText) !== null && _d !== void 0 ? _d : ""),
                };
            });
            this.plugin.setPresetSourceMap(this.currentPreset.name, m);
            if (typeof this.plugin.setPresetSegmentsMap === "function") {
                this.plugin.setPresetSegmentsMap(this.currentPreset.name, segMap);
            }
            if (typeof this.plugin.setPresetRuleTextMap === "function") {
                this.plugin.setPresetRuleTextMap(this.currentPreset.name, ruleTextMap);
            }
        }
        const presetToSave = await this._buildPresetForSave(this.currentPreset);
        try {
            this._applyViewFromPreset(presetToSave);
        }
        catch (e) { }
        // Cache the save payload locally immediately, so presetStore always has the latest data.
        // This ensures that even if the re-fetch after save fails, the local cache is up-to-date.
        try {
            if (typeof this.plugin.setPresetData === "function" &&
                this.currentPreset &&
                this.currentPreset.name) {
                this.plugin.setPresetData(this.currentPreset.name, presetToSave);
            }
        }
        catch (e) { }
        const expandFailures = this._lastExpandFailures || [];
        if (expandFailures.length > 0) {
            const msg = "引用展开失败（保留原文保存）: " +
                expandFailures.slice(0, 3).join(", ");
            this.setStatus(msg, "warning", 5000);
        }
        const v = this.validatePreset(this.currentPreset);
        if (!v.ok) {
            const msg = "验证失败: " + (v.message || "请检查字段");
            this.setStatus(msg, "error", 5000);
            return false;
        }
        this.saving = true;
        this.setStatus("保存中...", "loading");
        const inputs = this.rightContainer.querySelectorAll("input,select,textarea,button");
        inputs.forEach((el) => (el.disabled = true));
        try {
            const auth = this.plugin._buildAuth();
            const resp = await savePreset(this.plugin.settings.baseUrl, this.currentPreset.name, presetToSave, auth);
            const newName = (resp && resp.name) || this.currentPreset.name;
            const fresh = await getPreset(this.plugin.settings.baseUrl, newName, auth);
            const diffs = this._diffPresetContents(presetToSave, fresh);
            if (diffs.length > 0) {
                const msg = "服务器保存结果与本地展开内容不一致: " + diffs.slice(0, 3).join(", ");
                this.setStatus(msg, "warning", 5000);
            }
            // 保存当前规则的折叠状态，保存后恢复以保持 UI 一致
            const collapsedState = new Map();
            if (this.currentPreset && Array.isArray(this.currentPreset.rules)) {
                for (const r of this.currentPreset.rules) {
                    if (r.id != null) {
                        collapsedState.set(String(r.id), !!r.collapsed);
                    }
                }
            }
            await this.loadIntoEditor(fresh);
            // 恢复折叠状态
            if (collapsedState.size > 0 &&
                this.currentPreset &&
                Array.isArray(this.currentPreset.rules)) {
                let changed = false;
                for (const r of this.currentPreset.rules) {
                    if (r.id && collapsedState.has(String(r.id))) {
                        const prev = collapsedState.get(String(r.id));
                        if (r.collapsed !== prev) {
                            r.collapsed = prev;
                            changed = true;
                        }
                    }
                }
                if (changed) {
                    this.renderRules();
                }
            }
            await this.syncPresets();
            if (this.presetSelect) {
                try {
                    this.presetSelect.value = newName;
                }
                catch (e) { }
            }
            this.setStatus("保存成功", "success", 3000);
            return true;
        }
        catch (err) {
            console.error("save error", err);
            const msg = err && err.message ? err.message : String(err);
            if (msg.indexOf("401") !== -1 || msg.indexOf("403") !== -1) {
                this.setStatus("认证失败，请检查设置", "error", 5000);
            }
            else {
                this.setStatus("保存失败: " + msg, "error", 5000);
            }
            return false;
        }
        finally {
            this.saving = false;
            inputs.forEach((el) => (el.disabled = false));
        }
    }
    maybeAutoSave() {
        if (!this.plugin.settings.autosaveOnChange)
            return;
        if (this.saving)
            return;
        if (!this.currentPreset)
            return;
        // 暂停自动保存以避免输入时频繁触发
        if (this.editingElements.size > 0) {
            this.setStatus("编辑中，自动保存已暂停", "info");
            return;
        }
        // sync DOM back to model before auto-save checks
        try {
            this.syncEditorValues();
        }
        catch (e) { }
        // 如果存在未完成的临时规则（id 以 rule- 开头且 content 为空），暂停自动保存
        const rules = this.currentPreset.rules || [];
        const hasIncompleteTmp = rules.some((r) => {
            if (!r || !r.id || !String(r.id).startsWith("rule-"))
                return false;
            const segments = this._getRuleSegments(r);
            const hasText = this._applyRuleTextInsertions(r, this._enabledSegmentsText(segments)).trim();
            return hasText === "";
        });
        if (hasIncompleteTmp) {
            this.setStatus("存在未完成的临时规则，自动保存已暂停", "warning");
            return;
        }
        // 先做一次快速验证，若不通过则中止自动保存并在状态栏提示
        const v = this.validatePreset(this.currentPreset);
        if (!v.ok) {
            this.setStatus("自动保存中止: " + (v.message || "验证失败"), "warning");
            return;
        }
        this.saveCurrentPreset(false).catch((e) => {
            console.error("autosave error", e);
            this.setStatus("自动保存失败", "error");
        });
    }
    hasReferencedFilePath(path) {
        const p = String(path || "");
        if (!p)
            return false;
        const refs = this.getReferencedFilePaths();
        return refs.includes(p);
    }
    getReferencedFilePaths() {
        const preset = this.currentPreset;
        if (!preset || !Array.isArray(preset.rules))
            return [];
        const sourcePath = (() => {
            var _a, _b, _c;
            try {
                const f = (_c = (_b = (_a = this.app) === null || _a === void 0 ? void 0 : _a.workspace) === null || _b === void 0 ? void 0 : _b.getActiveFile) === null || _c === void 0 ? void 0 : _c.call(_b);
                return f && f.path ? String(f.path) : "";
            }
            catch (e) {
                return "";
            }
        })();
        const out = [];
        const seen = new Set();
        for (const r of preset.rules) {
            const segments = this._getRuleSegments(r);
            const raw = this._applyRuleTextInsertions(r, this._segmentsToRaw(segments));
            if (raw.indexOf("[[") < 0)
                continue;
            const refs = extractWikiRefs(raw);
            if (refs.length === 0)
                continue;
            for (const ref of refs) {
                const f = resolveFile(this.app, ref.filePart, sourcePath);
                const p = f && f.path ? String(f.path) : "";
                if (!p)
                    continue;
                if (seen.has(p))
                    continue;
                seen.add(p);
                out.push(p);
            }
        }
        return out;
    }
    async autoSaveOnReferencedChange() {
        if (!this.plugin.settings.autosaveOnChange)
            return false;
        if (this.saving)
            return false;
        if (!this.currentPreset)
            return false;
        if (this.editingElements.size > 0) {
            this.setStatus("编辑中，自动保存已暂停", "info");
            return false;
        }
        try {
            this.syncEditorValues();
        }
        catch (e) { }
        const rules = this.currentPreset.rules || [];
        const hasIncompleteTmp = rules.some((r) => {
            if (!r || !r.id || !String(r.id).startsWith("rule-"))
                return false;
            const segments = this._getRuleSegments(r);
            const hasText = this._applyRuleTextInsertions(r, this._enabledSegmentsText(segments)).trim();
            return hasText === "";
        });
        if (hasIncompleteTmp) {
            this.setStatus("存在未完成的临时规则，自动保存已暂停", "warning");
            return false;
        }
        const v = this.validatePreset(this.currentPreset);
        if (!v.ok) {
            this.setStatus("自动保存中止: " + (v.message || "验证失败"), "warning");
            return false;
        }
        try {
            return await this.saveCurrentPreset(false);
        }
        catch (e) {
            console.error("autosave error", e);
            this.setStatus("自动保存失败", "error");
            return false;
        }
    }
    renderRules(scrollToId) {
        if (!this.rulesContainer)
            return;
        if (this._resizeObservers.length > 0) {
            this._resizeObservers.forEach((ro) => {
                try {
                    ro.disconnect();
                }
                catch (e) { }
            });
            this._resizeObservers = [];
        }
        this.editingElements.clear();
        this.rulesContainer.innerHTML = "";
        if (!this.currentPreset || !Array.isArray(this.currentPreset.rules))
            return;
        let draggedRule = null;
        let draggedRuleCard = null;
        const clearRuleDropFeedback = () => {
            this.rulesContainer
                .querySelectorAll(".rule-card-drag-over, .rule-card-drop-before, .rule-card-drop-after")
                .forEach((element) => {
                element.classList.remove("rule-card-drag-over", "rule-card-drop-before", "rule-card-drop-after");
            });
        };
        const clearRuleDragFeedback = () => {
            clearRuleDropFeedback();
            this.rulesContainer
                .querySelectorAll(".rule-card-dragging")
                .forEach((element) => {
                element.classList.remove("rule-card-dragging");
            });
        };
        this.currentPreset.rules.forEach((rule, idx) => {
            var _a, _b, _c;
            // 确保规则有 collapsed 状态
            if (rule.collapsed === undefined) {
                rule.collapsed = true;
            }
            const card = this.rulesContainer.createDiv({ cls: "rule-card" });
            card.dataset.ruleId = rule.id || "";
            if (rule.collapsed) {
                card.classList.add("collapsed");
            }
            if (!rule.enabled) {
                card.classList.add("rule-disabled");
            }
            if (scrollToId === rule.id) {
                requestAnimationFrame(() => {
                    card.scrollIntoView({ behavior: "smooth", block: "start" });
                });
            }
            const header = card.createDiv({ cls: "rule-card-header" });
            const dragHandle = header.createEl("span", {
                cls: "rule-drag-handle",
                text: "⠿",
            });
            dragHandle.title = "拖拽调整规则顺序";
            dragHandle.setAttribute("aria-label", "拖拽调整规则顺序");
            dragHandle.draggable = true;
            dragHandle.addEventListener("dragstart", (event) => {
                draggedRule = rule;
                draggedRuleCard = card;
                card.classList.add("rule-card-dragging");
                if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = "move";
                    try {
                        event.dataTransfer.setData("text/plain", String(rule.id || ""));
                    }
                    catch (e) { }
                }
            });
            dragHandle.addEventListener("dragend", () => {
                clearRuleDragFeedback();
                draggedRule = null;
                draggedRuleCard = null;
            });
            card.addEventListener("dragover", (event) => {
                if (!draggedRule || !draggedRuleCard || draggedRuleCard === card)
                    return;
                event.preventDefault();
                if (event.dataTransfer)
                    event.dataTransfer.dropEffect = "move";
                const bounds = card.getBoundingClientRect();
                const dropBefore = event.clientY < bounds.top + bounds.height / 2;
                clearRuleDropFeedback();
                card.classList.add("rule-card-drag-over");
                card.classList.toggle("rule-card-drop-before", dropBefore);
                card.classList.toggle("rule-card-drop-after", !dropBefore);
            });
            card.addEventListener("dragleave", (event) => {
                const relatedTarget = event.relatedTarget;
                if (relatedTarget instanceof Node && card.contains(relatedTarget))
                    return;
                card.classList.remove("rule-card-drag-over", "rule-card-drop-before", "rule-card-drop-after");
            });
            card.addEventListener("drop", (event) => {
                event.preventDefault();
                if (!draggedRule || !draggedRuleCard || draggedRuleCard === card) {
                    clearRuleDragFeedback();
                    return;
                }
                if (!this.currentPreset || !Array.isArray(this.currentPreset.rules)) {
                    clearRuleDragFeedback();
                    return;
                }
                const rules = this.currentPreset.rules;
                const sourceIndex = rules.indexOf(draggedRule);
                const targetIndex = rules.indexOf(rule);
                const bounds = card.getBoundingClientRect();
                const dropBefore = event.clientY < bounds.top + bounds.height / 2;
                const insertionIndex = targetIndex + (dropBefore ? 0 : 1);
                const adjustedIndex = insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;
                clearRuleDragFeedback();
                draggedRule = null;
                draggedRuleCard = null;
                if (sourceIndex < 0 ||
                    targetIndex < 0 ||
                    sourceIndex === adjustedIndex) {
                    return;
                }
                const [movedRule] = rules.splice(sourceIndex, 1);
                rules.splice(adjustedIndex, 0, movedRule);
                this.renderRules(movedRule.id);
                this.maybeAutoSave();
            });
            const enabledCheckbox = header.createEl("input");
            enabledCheckbox.type = "checkbox";
            enabledCheckbox.classList.add("rule-enabled-checkbox");
            enabledCheckbox.title = rule.enabled ? "规则已启用" : "规则已禁用";
            enabledCheckbox.checked = !!rule.enabled;
            enabledCheckbox.addEventListener("change", () => {
                rule.enabled = enabledCheckbox.checked;
                this.maybeAutoSave();
            });
            enabledCheckbox.addEventListener("focus", () => {
                this.editingElements.add(enabledCheckbox);
            });
            enabledCheckbox.addEventListener("blur", () => {
                this.editingElements.delete(enabledCheckbox);
            });
            // 新增：收起/展开按钮
            const collapseBtn = header.createEl("button", {
                cls: "collapse-btn",
            });
            collapseBtn.textContent = rule.collapsed ? "▶" : "▼";
            collapseBtn.title = rule.collapsed ? "展开规则" : "收起规则";
            collapseBtn.setAttribute("aria-label", rule.collapsed ? "展开规则" : "收起规则");
            collapseBtn.addEventListener("click", () => {
                const targetCollapsed = !rule.collapsed;
                if (!targetCollapsed) {
                    // 如果要展开当前规则，先收起其他所有规则
                    if (this.currentPreset && Array.isArray(this.currentPreset.rules)) {
                        this.currentPreset.rules.forEach((r) => (r.collapsed = true));
                    }
                }
                rule.collapsed = targetCollapsed;
                this.renderRules(targetCollapsed ? undefined : rule.id);
            });
            const titleInput = header.createEl("input");
            titleInput.type = "text";
            titleInput.classList.add("rule-title-input");
            titleInput.value = rule.name || "";
            titleInput.style.flex = "1";
            titleInput.addEventListener("input", () => {
                rule.name = String(titleInput.value || "").trim();
                // Removed maybeAutoSave() to prevent frequent triggers during typing
            });
            titleInput.addEventListener("focus", () => {
                this.editingElements.add(titleInput);
            });
            titleInput.addEventListener("blur", () => {
                this.editingElements.delete(titleInput);
            });
            const boundaryInline = header.createDiv({
                cls: "rule-boundary-inline",
            });
            const topTextInput = boundaryInline.createEl("input");
            topTextInput.type = "text";
            topTextInput.classList.add("rule-top-text-input");
            topTextInput.placeholder = "顶部内容";
            topTextInput.title = "规则顶部内容";
            topTextInput.value = String((_a = rule.topText) !== null && _a !== void 0 ? _a : "");
            topTextInput.addEventListener("input", () => {
                var _a;
                rule.topText = String((_a = topTextInput.value) !== null && _a !== void 0 ? _a : "");
            });
            topTextInput.addEventListener("focus", () => {
                this.editingElements.add(topTextInput);
            });
            topTextInput.addEventListener("blur", () => {
                this.editingElements.delete(topTextInput);
            });
            const bottomTextInput = boundaryInline.createEl("input");
            bottomTextInput.type = "text";
            bottomTextInput.classList.add("rule-bottom-text-input");
            bottomTextInput.placeholder = "底部内容";
            bottomTextInput.title = "规则底部内容";
            bottomTextInput.value = String((_b = rule.bottomText) !== null && _b !== void 0 ? _b : "");
            bottomTextInput.addEventListener("input", () => {
                var _a;
                rule.bottomText = String((_a = bottomTextInput.value) !== null && _a !== void 0 ? _a : "");
            });
            bottomTextInput.addEventListener("focus", () => {
                this.editingElements.add(bottomTextInput);
            });
            bottomTextInput.addEventListener("blur", () => {
                this.editingElements.delete(bottomTextInput);
            });
            // 1. 类型 (Type) - 移动到 Header
            const typeSelect = header.createEl("select");
            typeSelect.classList.add("rule-type-select");
            const typePlaceholder = new Option("类型", "");
            typePlaceholder.disabled = true;
            typeSelect.add(typePlaceholder);
            typeSelect.add(new Option("相对注入", "relative"));
            typeSelect.add(new Option("深度注入", "depth"));
            typeSelect.add(new Option("嵌入", "embed"));
            typeSelect.value = rule.type || "relative";
            typeSelect.addEventListener("change", () => {
                rule.type = typeSelect.value;
                this.renderRules(rule.id); // 重新渲染以切换相对/深度字段
                this.maybeAutoSave();
            });
            typeSelect.addEventListener("focus", () => {
                this.editingElements.add(typeSelect);
            });
            typeSelect.addEventListener("blur", () => {
                this.editingElements.delete(typeSelect);
            });
            const deleteBtn = header.createEl("button", {
                cls: "delete-btn",
                text: "×",
            });
            deleteBtn.title = "删除规则";
            deleteBtn.setAttribute("aria-label", "删除规则");
            deleteBtn.addEventListener("click", () => {
                if (!this.currentPreset)
                    return;
                if (!window.confirm(`确定删除规则 "${rule.name || rule.id}" 吗？`))
                    return;
                try {
                    const presetName = String(this.currentPreset && this.currentPreset.name
                        ? this.currentPreset.name
                        : "");
                    const rid = String(rule && rule.id ? rule.id : "");
                    if (presetName &&
                        rid &&
                        typeof this.plugin.getPresetSourceMap === "function" &&
                        typeof this.plugin.setPresetSourceMap === "function") {
                        const m = Object.assign({}, this.plugin.getPresetSourceMap(presetName) || {});
                        if (Object.prototype.hasOwnProperty.call(m, rid)) {
                            delete m[rid];
                            this.plugin.setPresetSourceMap(presetName, m);
                        }
                    }
                    // Also clean up presetSegmentsStore and presetRuleTextStore
                    if (presetName &&
                        rid &&
                        typeof this.plugin.getPresetSegmentsMap === "function" &&
                        typeof this.plugin.setPresetSegmentsMap === "function") {
                        const segMap = Object.assign({}, this.plugin.getPresetSegmentsMap(presetName) || {});
                        if (Object.prototype.hasOwnProperty.call(segMap, rid)) {
                            delete segMap[rid];
                            this.plugin.setPresetSegmentsMap(presetName, segMap);
                        }
                    }
                    if (presetName &&
                        rid &&
                        typeof this.plugin.getPresetRuleTextMap === "function" &&
                        typeof this.plugin.setPresetRuleTextMap === "function") {
                        const ruleTextMap = Object.assign({}, this.plugin.getPresetRuleTextMap(presetName) || {});
                        if (Object.prototype.hasOwnProperty.call(ruleTextMap, rid)) {
                            delete ruleTextMap[rid];
                            this.plugin.setPresetRuleTextMap(presetName, ruleTextMap);
                        }
                    }
                }
                catch (e) { }
                this.currentPreset.rules = this.currentPreset.rules.filter((r) => r.id !== rule.id);
                this.renderRules();
                this.maybeAutoSave();
            });
            const body = card.createDiv({ cls: "rule-card-body" });
            // --- 顶部控制行 (角色, [位置/目标] 或 [深度]) ---
            const settingsSection = body.createDiv({
                cls: "rule-section rule-settings-section",
            });
            const controlRow = settingsSection.createDiv({
                cls: "rule-fields-grid",
            });
            // 2. 角色 (Role) - 仅在非 embed 类型时显示
            if (typeSelect.value !== "embed") {
                const roleSelect = controlRow.createEl("select");
                roleSelect.classList.add("rule-role-select");
                const rolePlaceholder = new Option("角色", "");
                rolePlaceholder.disabled = true;
                roleSelect.add(rolePlaceholder);
                roleSelect.add(new Option("system", "system"));
                roleSelect.add(new Option("user", "user"));
                roleSelect.add(new Option("assistant", "assistant"));
                roleSelect.value = (rule.content && rule.content.role) || "system";
                roleSelect.addEventListener("change", () => {
                    rule.content = rule.content || {};
                    rule.content.role = roleSelect.value;
                    this.maybeAutoSave();
                });
                roleSelect.addEventListener("focus", () => {
                    this.editingElements.add(roleSelect);
                });
                roleSelect.addEventListener("blur", () => {
                    this.editingElements.delete(roleSelect);
                });
            }
            if (typeSelect.value === "relative" || typeSelect.value === "embed") {
                // 3. 目标 (Target)
                const targetSelect = controlRow.createEl("select");
                targetSelect.classList.add("rule-target-select");
                const targetPlaceholder = new Option("目标", "");
                targetPlaceholder.disabled = true;
                targetSelect.add(targetPlaceholder);
                targetSelect.add(new Option("系统提示", "system"));
                targetSelect.add(new Option("第一个用户消息", "first_user"));
                targetSelect.add(new Option("最后的用户消息", "last_user"));
                targetSelect.value = rule.target || "system";
                targetSelect.addEventListener("change", () => {
                    rule.target = targetSelect.value;
                    this.maybeAutoSave();
                });
                targetSelect.addEventListener("focus", () => {
                    this.editingElements.add(targetSelect);
                });
                targetSelect.addEventListener("blur", () => {
                    this.editingElements.delete(targetSelect);
                });
                // 4. 位置 (Position)
                const posSelect = controlRow.createEl("select");
                posSelect.classList.add("rule-position-select");
                const posPlaceholder = new Option("位置", "");
                posPlaceholder.disabled = true;
                posSelect.add(posPlaceholder);
                posSelect.add(new Option("之前", "before"));
                posSelect.add(new Option("之后", "after"));
                posSelect.value = rule.position || "before";
                posSelect.addEventListener("change", () => {
                    rule.position = posSelect.value;
                    this.maybeAutoSave();
                });
                posSelect.addEventListener("focus", () => {
                    this.editingElements.add(posSelect);
                });
                posSelect.addEventListener("blur", () => {
                    this.editingElements.delete(posSelect);
                });
            }
            else if (typeSelect.value === "depth") {
                // 3. 深度 (Depth)
                const depthInput = controlRow.createEl("input");
                depthInput.classList.add("rule-depth-input");
                depthInput.type = "number";
                depthInput.min = "1";
                depthInput.placeholder = "深度";
                depthInput.value = String(rule.depth || 1);
                depthInput.addEventListener("input", () => {
                    rule.depth = Math.max(1, parseInt(depthInput.value || "1", 10));
                    // Removed maybeAutoSave() to prevent frequent triggers during typing
                });
                depthInput.addEventListener("focus", () => {
                    this.editingElements.add(depthInput);
                });
                depthInput.addEventListener("blur", () => {
                    this.editingElements.delete(depthInput);
                });
            }
            const modeBtn = controlRow.createEl("button", {
                cls: "mode-toggle-btn rule-mode-toggle",
                text: this.editMode === "source" ? "阅览" : "源码",
            });
            modeBtn.title =
                this.editMode === "source" ? "切换到阅览模式" : "切换到源码模式";
            modeBtn.setAttribute("aria-label", this.editMode === "source" ? "切换到阅览模式" : "切换到源码模式");
            modeBtn.addEventListener("click", () => {
                this.editMode = this.editMode === "source" ? "preview" : "source";
                this.renderRules(rule.id);
            });
            // --- 内容段标签页（源码/阅览模式）---
            const contentSection = body.createDiv({
                cls: "rule-section rule-content-section",
            });
            const segTabContainer = contentSection.createDiv({
                cls: "segments-tab-container",
            });
            if (this.editMode !== "source" && this.editMode !== "preview") {
                segTabContainer.style.display = "none";
            }
            // 确保 rule.contentSegments 存在
            const segList = this._getRuleSegments(rule);
            // 确保有选中索引
            if (rule._activeSegIdx == null || rule._activeSegIdx >= segList.length) {
                rule._activeSegIdx = 0;
            }
            // 标签栏
            const tabBar = segTabContainer.createDiv({
                cls: "segments-tab-bar",
            });
            let draggedSegment = null;
            let draggedTab = null;
            const clearSegmentDropFeedback = () => {
                tabBar
                    .querySelectorAll(".segment-tab-drag-over, .segment-tab-drop-before, .segment-tab-drop-after")
                    .forEach((element) => {
                    element.classList.remove("segment-tab-drag-over", "segment-tab-drop-before", "segment-tab-drop-after");
                });
            };
            const clearSegmentDragFeedback = () => {
                clearSegmentDropFeedback();
                tabBar
                    .querySelectorAll(".segment-tab-dragging")
                    .forEach((element) => {
                    element.classList.remove("segment-tab-dragging");
                });
            };
            const isSegmentTabInteractiveTarget = (target) => target instanceof Element && !!target.closest("input, button");
            // 每个段的标签
            segList.forEach((seg, segIdx) => {
                const isActive = segIdx === rule._activeSegIdx;
                const tab = tabBar.createDiv({
                    cls: `segment-tab${isActive ? " active" : ""}`,
                });
                if (!seg.enabled) {
                    tab.classList.add("segment-disabled");
                }
                tab.dataset.segmentIndex = String(segIdx);
                tab.draggable = true;
                tab.addEventListener("dragstart", (event) => {
                    if (isSegmentTabInteractiveTarget(event.target)) {
                        event.preventDefault();
                        return;
                    }
                    draggedSegment = seg;
                    draggedTab = tab;
                    tab.classList.add("segment-tab-dragging");
                    if (event.dataTransfer) {
                        event.dataTransfer.effectAllowed = "move";
                        try {
                            // Firefox requires a data payload before it starts a native drag.
                            event.dataTransfer.setData("text/plain", String(segIdx));
                        }
                        catch (e) { }
                    }
                });
                tab.addEventListener("dragover", (event) => {
                    if (!draggedSegment || !draggedTab || draggedTab === tab)
                        return;
                    event.preventDefault();
                    if (event.dataTransfer)
                        event.dataTransfer.dropEffect = "move";
                    const bounds = tab.getBoundingClientRect();
                    const dropBefore = event.clientY < bounds.top + bounds.height / 2;
                    clearSegmentDropFeedback();
                    tab.classList.add("segment-tab-drag-over");
                    tab.classList.toggle("segment-tab-drop-before", dropBefore);
                    tab.classList.toggle("segment-tab-drop-after", !dropBefore);
                });
                tab.addEventListener("dragleave", (event) => {
                    const relatedTarget = event.relatedTarget;
                    if (relatedTarget instanceof Node && tab.contains(relatedTarget))
                        return;
                    tab.classList.remove("segment-tab-drag-over", "segment-tab-drop-before", "segment-tab-drop-after");
                });
                tab.addEventListener("drop", (event) => {
                    event.preventDefault();
                    if (!draggedSegment || !draggedTab || draggedTab === tab) {
                        clearSegmentDragFeedback();
                        return;
                    }
                    const sourceIndex = rule.contentSegments.indexOf(draggedSegment);
                    const targetIndex = rule.contentSegments.indexOf(seg);
                    const bounds = tab.getBoundingClientRect();
                    const dropBefore = event.clientY < bounds.top + bounds.height / 2;
                    const insertionIndex = targetIndex + (dropBefore ? 0 : 1);
                    const adjustedIndex = insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;
                    clearSegmentDragFeedback();
                    draggedSegment = null;
                    draggedTab = null;
                    if (sourceIndex < 0 ||
                        targetIndex < 0 ||
                        sourceIndex === adjustedIndex) {
                        return;
                    }
                    const activeSegBefore = rule.contentSegments[rule._activeSegIdx];
                    const [movedSegment] = rule.contentSegments.splice(sourceIndex, 1);
                    rule.contentSegments.splice(adjustedIndex, 0, movedSegment);
                    rule._activeSegIdx = rule.contentSegments.indexOf(activeSegBefore);
                    this.renderRules(rule.id);
                    this.maybeAutoSave();
                });
                tab.addEventListener("dragend", () => {
                    clearSegmentDragFeedback();
                    draggedSegment = null;
                    draggedTab = null;
                });
                // 标签名（显示自定义名称，双击编辑）
                const tabLabel = tab.createEl("span", {
                    cls: "segment-tab-label",
                    text: seg.name ? seg.name : `内容段${segIdx + 1}`,
                });
                tabLabel.title = "双击编辑标签名称";
                // 区分单击（切换标签）和双击（编辑名称）
                let clickTimer = null;
                tabLabel.addEventListener("click", () => {
                    if (clickTimer !== null) {
                        clearTimeout(clickTimer);
                        clickTimer = null;
                    }
                    clickTimer = window.setTimeout(() => {
                        clickTimer = null;
                        rule._activeSegIdx = segIdx;
                        this.renderRules(rule.id);
                    }, 200);
                });
                tabLabel.addEventListener("dblclick", (e) => {
                    e.stopPropagation();
                    if (clickTimer !== null) {
                        clearTimeout(clickTimer);
                        clickTimer = null;
                    }
                    // Replace span with input for editing
                    const input = document.createElement("input");
                    input.type = "text";
                    input.draggable = false;
                    input.className = "segment-tab-label-editor";
                    input.value = seg.name || "";
                    input.placeholder = `内容段${segIdx + 1}`;
                    input.style.width =
                        Math.max(60, (seg.name || `内容段${segIdx + 1}`).length * 8 + 16) +
                            "px";
                    const finishEdit = () => {
                        const val = input.value.trim();
                        seg.name = val;
                        rule._activeSegIdx = segIdx;
                        this.renderRules(rule.id);
                    };
                    const cancelEdit = () => {
                        rule._activeSegIdx = segIdx;
                        this.renderRules(rule.id);
                    };
                    input.addEventListener("blur", finishEdit);
                    input.addEventListener("keydown", (ke) => {
                        ke.stopPropagation();
                        if (ke.key === "Enter") {
                            ke.preventDefault();
                            finishEdit();
                        }
                        else if (ke.key === "Escape") {
                            ke.preventDefault();
                            cancelEdit();
                        }
                    });
                    tabLabel.replaceWith(input);
                    input.focus();
                    input.select();
                });
                // 启用/禁用勾选框
                const tabChk = tab.createEl("input");
                tabChk.type = "checkbox";
                tabChk.checked = !!seg.enabled;
                tabChk.classList.add("segment-tab-checkbox");
                tabChk.title = seg.enabled ? "已启用" : "已禁用";
                tabChk.addEventListener("change", (e) => {
                    e.stopPropagation();
                    seg.enabled = tabChk.checked;
                    // 更新阅览区
                    const viewArea = card.querySelector("textarea.rule-content-view");
                    if (viewArea) {
                        const allSegs = this._getRuleSegments(rule);
                        viewArea.value = this._enabledSegmentsText(allSegs);
                    }
                    this.maybeAutoSave();
                });
                // 删除按钮
                const tabDel = tab.createEl("button", {
                    cls: "segment-tab-delete",
                    text: "×",
                });
                tabDel.title = "删除此内容段";
                tabDel.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (window.confirm(`确定删除内容段 ${segIdx + 1} 吗？`)) {
                        if (Array.isArray(rule.contentSegments)) {
                            rule.contentSegments.splice(segIdx, 1);
                            if (rule.contentSegments.length === 0) {
                                rule.contentSegments.push({
                                    enabled: true,
                                    name: "",
                                    text: "",
                                });
                            }
                            if (rule._activeSegIdx >= rule.contentSegments.length) {
                                rule._activeSegIdx = rule.contentSegments.length - 1;
                            }
                            this.renderRules(rule.id);
                            this.maybeAutoSave();
                        }
                    }
                });
            });
            // [+] 添加段按钮（放在所有标签后面）
            const addSegBtn = tabBar.createEl("button", {
                cls: "add-segment-tab-btn",
                text: "+",
            });
            addSegBtn.title = "添加内容段";
            addSegBtn.addEventListener("click", () => {
                if (!Array.isArray(rule.contentSegments)) {
                    rule.contentSegments = this._getRuleSegments(rule);
                }
                rule.contentSegments.push({ enabled: true, name: "", text: "" });
                rule._activeSegIdx = rule.contentSegments.length - 1;
                this.renderRules(rule.id);
            });
            // 当前选中段的内容编辑区
            const activeSeg = segList[rule._activeSegIdx] || segList[0];
            const activeIdx = rule._activeSegIdx;
            const editorArea = segTabContainer.createDiv({
                cls: "segment-editor-area",
            });
            if (this.editMode !== "source")
                editorArea.style.display = "none";
            const segTextarea = editorArea.createEl("textarea");
            segTextarea.classList.add("segment-textarea");
            segTextarea.value = String(activeSeg ? (_c = activeSeg.text) !== null && _c !== void 0 ? _c : "" : "");
            segTextarea.placeholder = activeSeg ? `内容段 ${activeIdx + 1}` : "";
            segTextarea.style.height = rule.height || "180px";
            segTextarea.addEventListener("input", () => {
                if (Array.isArray(rule.contentSegments) &&
                    rule.contentSegments[activeIdx]) {
                    rule.contentSegments[activeIdx].text = segTextarea.value;
                }
                // 更新阅览区
                const viewArea = card.querySelector("textarea.rule-content-view");
                if (viewArea) {
                    const allSegs = this._getRuleSegments(rule);
                    viewArea.value = this._enabledSegmentsText(allSegs);
                }
                // Removed maybeAutoSave()
            });
            segTextarea.addEventListener("focus", () => {
                this.editingElements.add(segTextarea);
            });
            segTextarea.addEventListener("blur", () => {
                this.editingElements.delete(segTextarea);
            });
            try {
                new WikiLinkTextareaSuggest(this.app, segTextarea);
            }
            catch (e) { }
            // --- 阅览模式（展开 Wiki 引用显示实际内容）---
            const viewRow = this.editMode === "preview"
                ? segTabContainer.createDiv({ cls: "form-row" })
                : body.createDiv({ cls: "form-row" });
            if (this.editMode !== "preview")
                viewRow.style.display = "none";
            const viewArea = viewRow.createEl("textarea");
            viewArea.classList.add("rule-content-view");
            const allSegs = this._getRuleSegments(rule);
            const rawPreviewText = this._applyRuleTextInsertions(rule, this._enabledSegmentsText(allSegs));
            viewArea.value = rawPreviewText;
            viewArea.placeholder = "阅览（服务器，仅启用段）";
            viewArea.style.width = "100%";
            viewArea.style.height = rule.height || "180px";
            viewArea.readOnly = true;
            // 在阅读模式下异步展开 Wiki 引用
            if (this.editMode === "preview" && rawPreviewText.indexOf("[[") >= 0) {
                const sourcePath = (() => {
                    var _a, _b, _c;
                    try {
                        const f = (_c = (_b = (_a = this.app) === null || _a === void 0 ? void 0 : _a.workspace) === null || _b === void 0 ? void 0 : _b.getActiveFile) === null || _c === void 0 ? void 0 : _c.call(_b);
                        return f && f.path ? String(f.path) : "";
                    }
                    catch (e) {
                        return "";
                    }
                })();
                const memo = new Map();
                this._expandRawContent(rawPreviewText, memo, sourcePath)
                    .then((expanded) => {
                    // 只在仍然处于阅读模式时才更新
                    if (this.editMode === "preview") {
                        viewArea.value = expanded;
                    }
                })
                    .catch(() => {
                    // 展开失败则保留原始引用文本
                });
            }
        });
    }
    // synchronize DOM inputs back to this.currentPreset before validation/saving
    syncEditorValues() {
        var _a, _b;
        if (!this.currentPreset)
            return;
        // try {
        //   this.currentPreset.name = String(this.nameInput?.value || '').trim();
        // } catch (e) {}
        try {
            this.currentPreset.description = String(((_a = this.descInput) === null || _a === void 0 ? void 0 : _a.value) || "");
        }
        catch (e) { }
        try {
            this.currentPreset.placeholderAllowlist = this._parsePlaceholderAllowlist(((_b = this.placeholderAllowlistInput) === null || _b === void 0 ? void 0 : _b.value) || "");
        }
        catch (e) { }
        this.currentPreset.rules = this.currentPreset.rules || [];
        if (!this.rulesContainer)
            return;
        const cards = Array.from(this.rulesContainer.querySelectorAll(".rule-card"));
        cards.forEach((card) => {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const ruleId = (card.dataset && card.dataset.ruleId) || "";
            if (!ruleId)
                return;
            const rule = (this.currentPreset.rules || []).find((r) => r && r.id === ruleId);
            if (!rule)
                return;
            const header = card.querySelector(".rule-card-header");
            if (!header)
                return;
            const chk = header.querySelector("input[type=checkbox]");
            if (chk)
                rule.enabled = !!chk.checked;
            const title = header.querySelector("input[type=text]");
            if (title)
                rule.name = String(title.value || "").trim();
            const body = card.querySelector(".rule-card-body");
            if (!body)
                return;
            // Get type from header
            const typeSelect = header.querySelector("select.rule-type-select");
            if (typeSelect) {
                const typeVal = typeSelect.value;
                if (typeVal)
                    rule.type = typeVal;
            }
            if (rule.type === "relative") {
                rule.content = rule.content || {};
                rule.content.role =
                    ((_a = body.querySelector("select.rule-role-select")) === null || _a === void 0 ? void 0 : _a.value) ||
                        (rule.content && rule.content.role) ||
                        "system";
                rule.target =
                    ((_b = body.querySelector("select.rule-target-select")) === null || _b === void 0 ? void 0 : _b.value) ||
                        rule.target ||
                        "system";
                rule.position =
                    ((_c = body.querySelector("select.rule-position-select")) === null || _c === void 0 ? void 0 : _c.value) ||
                        rule.position ||
                        "before";
            }
            else if (rule.type === "embed") {
                rule.target =
                    ((_d = body.querySelector("select.rule-target-select")) === null || _d === void 0 ? void 0 : _d.value) ||
                        rule.target ||
                        "system";
                rule.position =
                    ((_e = body.querySelector("select.rule-position-select")) === null || _e === void 0 ? void 0 : _e.value) ||
                        rule.position ||
                        "before";
                // embed 类型保留原有 role 值
                rule.content = rule.content || {};
                if (!rule.content.role) {
                    rule.content.role = "system";
                }
            }
            else if (rule.type === "depth") {
                const depthInput = body.querySelector("input.rule-depth-input");
                if (depthInput) {
                    const d = parseInt(depthInput.value || "1", 10);
                    rule.depth = isNaN(d) ? rule.depth || 1 : Math.max(1, d);
                }
                rule.content = rule.content || {};
                rule.content.role =
                    ((_f = body.querySelector("select.rule-role-select")) === null || _f === void 0 ? void 0 : _f.value) ||
                        (rule.content && rule.content.role) ||
                        "system";
            }
            const topTextInput = card.querySelector("input.rule-top-text-input");
            if (topTextInput)
                rule.topText = String((_g = topTextInput.value) !== null && _g !== void 0 ? _g : "");
            const bottomTextInput = card.querySelector("input.rule-bottom-text-input");
            if (bottomTextInput) {
                rule.bottomText = String((_h = bottomTextInput.value) !== null && _h !== void 0 ? _h : "");
            }
            // 从内容段标签页同步到 contentSegments 和 contentRaw
            const activeTextarea = body.querySelector("textarea.segment-textarea");
            const tabCheckboxes = body.querySelectorAll("input.segment-tab-checkbox");
            if (tabCheckboxes.length > 0) {
                if (!Array.isArray(rule.contentSegments)) {
                    rule.contentSegments = this._getRuleSegments(rule);
                }
                // 同步选中段的内容
                if (activeTextarea &&
                    rule._activeSegIdx != null &&
                    rule.contentSegments[rule._activeSegIdx]) {
                    rule.contentSegments[rule._activeSegIdx].text = activeTextarea.value;
                }
                // 同步所有段的启用状态
                rule.contentSegments.forEach((seg, i) => {
                    if (tabCheckboxes[i]) {
                        seg.enabled = tabCheckboxes[i].checked;
                    }
                });
                // 更新 contentRaw（所有段的拼接）
                rule.contentRaw = this._segmentsToRaw(rule.contentSegments);
            }
        });
    }
    setStatus(s, cls, timeout = 0) {
        if (!this.statusEl)
            return;
        this.statusEl.textContent = s;
        if (s) {
            try {
                this.statusEl.style.display = "block";
            }
            catch (e) { }
            this.statusEl.className = cls ? `status ${cls}` : "status";
            if (timeout > 0) {
                setTimeout(() => {
                    if (this.statusEl.textContent === s) {
                        this.setStatus("", "");
                    }
                }, timeout);
            }
        }
        else {
            try {
                this.statusEl.style.display = "none";
            }
            catch (e) { }
            this.statusEl.className = "status";
        }
    }
    async _expandRawContent(raw, memo, sourcePath) {
        const txt = String(raw !== null && raw !== void 0 ? raw : "");
        if (txt.indexOf("[[") < 0)
            return txt;
        const refs = extractWikiRefs(txt);
        if (refs.length === 0)
            return txt;
        let out = "";
        let last = 0;
        for (const ref of refs) {
            out += String(txt || "").slice(last, ref.start);
            let replacement = null;
            try {
                replacement = await readWikiRefContent(this.app, ref.inner, sourcePath, memo, { includeHeadingLine: true });
            }
            catch (e) {
                replacement = null;
            }
            if (replacement == null)
                out += ref.full;
            else
                out += replacement;
            last = ref.end;
        }
        out += String(txt || "").slice(last);
        return out;
    }
    _getLegacyRuleNameInsertions(rule) {
        var _a;
        const name = String((_a = rule === null || rule === void 0 ? void 0 : rule.name) !== null && _a !== void 0 ? _a : "");
        const match = name.match(/"([^"]*)"/);
        if (!match)
            return null;
        const quotedText = match[1].trim();
        const separatorIndex = quotedText.indexOf("|");
        const top = (separatorIndex >= 0
            ? quotedText.slice(0, separatorIndex)
            : quotedText).trim();
        const bottom = (separatorIndex >= 0 ? quotedText.slice(separatorIndex + 1) : "").trim();
        return top || bottom ? { top, bottom } : null;
    }
    _removeLegacyRuleTextFromName(name) {
        const originalName = String(name !== null && name !== void 0 ? name : "").trim();
        const cleanedName = originalName
            .replace(/"[^"]*"/, "")
            .replace(/\s{2,}/g, " ")
            .trim();
        return cleanedName || originalName;
    }
    _stripRuleTextInsertions(rule, content) {
        const { top, bottom } = this._getRuleTextInsertions(rule);
        let source = String(content !== null && content !== void 0 ? content : "");
        if (top && source.startsWith(top)) {
            source = source.slice(top.length);
            if (source.startsWith("\n"))
                source = source.slice(1);
        }
        if (bottom && source.endsWith(bottom)) {
            source = source.slice(0, -bottom.length);
            if (source.endsWith("\n"))
                source = source.slice(0, -1);
        }
        return source;
    }
    _getRuleTextInsertions(rule) {
        var _a, _b;
        return {
            top: String((_a = rule === null || rule === void 0 ? void 0 : rule.topText) !== null && _a !== void 0 ? _a : "").trim(),
            bottom: String((_b = rule === null || rule === void 0 ? void 0 : rule.bottomText) !== null && _b !== void 0 ? _b : "").trim(),
        };
    }
    _applyRuleTextInsertions(rule, content) {
        const { top, bottom } = this._getRuleTextInsertions(rule);
        return [top, String(content !== null && content !== void 0 ? content : ""), bottom]
            .filter((line) => line !== "")
            .join("\n");
    }
    _segmentsToRaw(segments) {
        return (segments || [])
            .map((s) => { var _a; return String((_a = s.text) !== null && _a !== void 0 ? _a : ""); })
            .filter((t) => t !== "")
            .join("\n\n");
    }
    _enabledSegmentsText(segments) {
        return (segments || [])
            .filter((s) => s.enabled)
            .map((s) => { var _a; return String((_a = s.text) !== null && _a !== void 0 ? _a : ""); })
            .filter((t) => t !== "")
            .join("\n\n");
    }
    _getRuleSegments(rule) {
        var _a, _b;
        if (Array.isArray(rule.contentSegments) &&
            rule.contentSegments.length > 0) {
            // Backward compatibility: ensure every segment has a `name` field
            rule.contentSegments.forEach((seg, i) => {
                if (seg.name === undefined)
                    seg.name = "";
            });
            return rule.contentSegments;
        }
        // Legacy: create from contentRaw
        return [
            {
                enabled: true,
                name: "",
                text: String((_b = (_a = rule.contentRaw) !== null && _a !== void 0 ? _a : (rule.content && rule.content.content)) !== null && _b !== void 0 ? _b : ""),
            },
        ];
    }
    async loadIntoEditor(preset) {
        var _a, _b, _c, _d, _e;
        this.currentPreset = this.deepClone(preset);
        const localSource = (() => {
            try {
                if (!this.currentPreset || !this.currentPreset.name)
                    return {};
                if (typeof this.plugin.getPresetSourceMap !== "function")
                    return {};
                return (this.plugin.getPresetSourceMap(this.currentPreset.name) || {});
            }
            catch (e) {
                return {};
            }
        })();
        const localSegments = (() => {
            try {
                if (!this.currentPreset || !this.currentPreset.name)
                    return {};
                if (typeof this.plugin.getPresetSegmentsMap !== "function")
                    return {};
                return (this.plugin.getPresetSegmentsMap(this.currentPreset.name) ||
                    {});
            }
            catch (e) {
                return {};
            }
        })();
        const localRuleTexts = (() => {
            try {
                if (!this.currentPreset || !this.currentPreset.name)
                    return {};
                if (typeof this.plugin.getPresetRuleTextMap !== "function") {
                    return {};
                }
                return (this.plugin.getPresetRuleTextMap(this.currentPreset.name) ||
                    {});
            }
            catch (e) {
                return {};
            }
        })();
        const rules = this.currentPreset && Array.isArray(this.currentPreset.rules)
            ? this.currentPreset.rules
            : [];
        const serverIds = new Set(rules.map((r) => String((r && r.id) || "")));
        const nextSource = Object.assign({}, localSource || {});
        const conflictRuleIds = [];
        const sourcePath = (() => {
            var _a, _b, _c;
            try {
                const f = (_c = (_b = (_a = this.app) === null || _a === void 0 ? void 0 : _a.workspace) === null || _b === void 0 ? void 0 : _b.getActiveFile) === null || _c === void 0 ? void 0 : _c.call(_b);
                return f && f.path ? String(f.path) : "";
            }
            catch (e) {
                return "";
            }
        })();
        const memo = new Map();
        for (const r of rules) {
            if (!r)
                continue;
            if (!r.content || typeof r.content !== "object")
                r.content = { role: "system", content: "" };
            const rid = String(r.id || "");
            const localRaw = rid && Object.prototype.hasOwnProperty.call(localSource, rid)
                ? String((_a = localSource[rid]) !== null && _a !== void 0 ? _a : "")
                : "";
            const localHasRefs = localRaw !== "" && extractWikiRefs(localRaw).length > 0;
            const serverContent = String((_b = (r.content && r.content.content)) !== null && _b !== void 0 ? _b : "");
            const storedRuleText = rid ? localRuleTexts[rid] : null;
            if (storedRuleText && typeof storedRuleText === "object") {
                r.topText = String((_c = storedRuleText.top) !== null && _c !== void 0 ? _c : "");
                r.bottomText = String((_d = storedRuleText.bottom) !== null && _d !== void 0 ? _d : "");
            }
            else {
                const legacyText = this._getLegacyRuleNameInsertions(r);
                if (legacyText) {
                    r.topText = legacyText.top;
                    r.bottomText = legacyText.bottom;
                    r.name = this._removeLegacyRuleTextFromName(r.name);
                }
            }
            // 对比时只使用启用段的文本（与 _buildPresetForSave 发给服务器的内容一致），
            // 避免禁用段的内容导致误报冲突
            let compareRaw = localRaw;
            if (rid) {
                const storedSegs = localSegments[rid];
                if (Array.isArray(storedSegs) && storedSegs.length > 0) {
                    const enabledText = this._enabledSegmentsText(storedSegs);
                    if (enabledText) {
                        compareRaw = enabledText;
                    }
                }
            }
            const compareContent = this._applyRuleTextInsertions(r, compareRaw);
            const compareHasRefs = compareContent !== "" && extractWikiRefs(compareContent).length > 0;
            if (compareHasRefs) {
                const expandedLocal = await this._expandRawContent(compareContent, memo, sourcePath);
                if (expandedLocal !== serverContent)
                    conflictRuleIds.push(rid);
            }
            // 始终存储完整原文（含禁用段）到本地缓存
            if (localHasRefs) {
                nextSource[rid] = localRaw;
            }
            else {
                nextSource[rid] = this._stripRuleTextInsertions(r, serverContent);
            }
            r.contentRaw = String((_e = nextSource[rid]) !== null && _e !== void 0 ? _e : serverContent);
            delete r.content.raw;
            // 迁移到 contentSegments 模型（优先从本地存储恢复）
            if (!Array.isArray(r.contentSegments) || r.contentSegments.length === 0) {
                const stored = rid ? localSegments[rid] : null;
                if (Array.isArray(stored) && stored.length > 0) {
                    r.contentSegments = stored;
                }
                else {
                    r.contentSegments = [{ enabled: true, text: r.contentRaw || "" }];
                }
            }
        }
        const missingIds = Object.keys(localSource || {}).filter((rid) => rid && !serverIds.has(String(rid)));
        const missingWithRefs = [];
        const missingNoRefs = [];
        missingIds.forEach((rid) => {
            var _a;
            const raw = String((_a = localSource[rid]) !== null && _a !== void 0 ? _a : "");
            if (raw !== "" && extractWikiRefs(raw).length > 0)
                missingWithRefs.push(rid);
            else
                missingNoRefs.push(rid);
        });
        missingNoRefs.forEach((rid) => {
            delete nextSource[rid];
        });
        if (missingWithRefs.length > 0) {
            const ok = window.confirm(`检测到本地源码包含服务器缺失的规则 ${missingWithRefs.length} 条，是否添加到当前预设（待保存）？`);
            if (ok) {
                missingWithRefs.forEach((rid) => {
                    var _a;
                    const src = String((_a = localSource[rid]) !== null && _a !== void 0 ? _a : "");
                    const newRule = {
                        id: String(rid),
                        name: String(rid),
                        enabled: true,
                        type: "relative",
                        position: "before",
                        target: "system",
                        content: { role: "system", content: "" },
                        contentRaw: src,
                        contentSegments: [{ enabled: true, name: "", text: src }],
                        collapsed: true,
                    };
                    rules.push(newRule);
                });
                const localOrder = Object.keys(localSource || {});
                if (localOrder.length > 0) {
                    const byId = {};
                    rules.forEach((r) => {
                        const id = String((r && r.id) || "");
                        if (!id)
                            return;
                        byId[id] = r;
                    });
                    const merged = [];
                    const used = new Set();
                    localOrder.forEach((rid) => {
                        const r = byId[String(rid)];
                        if (!r)
                            return;
                        merged.push(r);
                        used.add(String(rid));
                    });
                    rules.forEach((r) => {
                        const id = String((r && r.id) || "");
                        if (!id || used.has(id))
                            return;
                        merged.push(r);
                    });
                    rules.length = 0;
                    rules.push(...merged);
                }
            }
        }
        if (typeof this.plugin.setPresetSourceMap === "function" &&
            this.currentPreset &&
            this.currentPreset.name) {
            this.plugin.setPresetSourceMap(this.currentPreset.name, nextSource);
        }
        if (conflictRuleIds.length > 0) {
            const msg = `检测到本地引用与服务器内容冲突: ${conflictRuleIds
                .slice(0, 5)
                .join(", ")}，已保留本地源码，请在源码框中处理后保存`;
            this.setStatus(msg, "warning", 8000);
        }
        this.lastSavedPreset = this.deepClone(this.currentPreset);
        // Persist the full server preset data to local cache for offline management.
        try {
            if (typeof this.plugin.setPresetData === "function" &&
                preset &&
                preset.name) {
                this.plugin.setPresetData(preset.name, preset);
            }
        }
        catch (e) { }
        if (this.nameInput)
            this.nameInput.value = this.currentPreset.name || "";
        if (this.descInput)
            this.descInput.value = this.currentPreset.description || "";
        if (this.placeholderAllowlistInput) {
            this.placeholderAllowlistInput.value = this._formatPlaceholderAllowlist(this.currentPreset.placeholderAllowlist);
        }
        this.renderRules();
        try {
            if (typeof this.plugin.resetReferencedChangeState === "function") {
                this.plugin.resetReferencedChangeState();
            }
        }
        catch (e) { }
    }
    _applyViewFromPreset(preset) {
        var _a;
        try {
            if (!this.currentPreset || !this.rulesContainer)
                return;
            if (!preset || !Array.isArray(preset.rules))
                return;
            const byId = {};
            for (const r of preset.rules) {
                const rid = String((r && r.id) || "");
                if (!rid)
                    continue;
                const txt = String((_a = (r && r.content && r.content.content)) !== null && _a !== void 0 ? _a : "");
                byId[rid] = txt;
            }
            for (const r of this.currentPreset.rules || []) {
                const rid = String((r && r.id) || "");
                if (!rid)
                    continue;
                if (!r.content || typeof r.content !== "object")
                    r.content = { role: "system", content: "" };
                if (Object.prototype.hasOwnProperty.call(byId, rid)) {
                    r.content.content = byId[rid];
                }
            }
            const cards = Array.from(this.rulesContainer.querySelectorAll(".rule-card"));
            cards.forEach((card) => {
                const rid = String((card && card.dataset && card.dataset.ruleId) || "");
                if (!rid)
                    return;
                const view = card.querySelector("textarea.rule-content-view");
                if (!view)
                    return;
                if (Object.prototype.hasOwnProperty.call(byId, rid)) {
                    view.value = byId[rid];
                }
            });
        }
        catch (e) { }
    }
    _diffPresetContents(a, b) {
        var _a, _b;
        try {
            const diffs = [];
            const ar = Array.isArray(a && a.rules) ? a.rules : [];
            const br = Array.isArray(b && b.rules) ? b.rules : [];
            const amap = {};
            const bmap = {};
            ar.forEach((r) => {
                var _a;
                const id = String((r && r.id) || "");
                if (!id)
                    return;
                amap[id] = String((_a = (r && r.content && r.content.content)) !== null && _a !== void 0 ? _a : "");
            });
            br.forEach((r) => {
                var _a;
                const id = String((r && r.id) || "");
                if (!id)
                    return;
                bmap[id] = String((_a = (r && r.content && r.content.content)) !== null && _a !== void 0 ? _a : "");
            });
            const ids = new Set([...Object.keys(amap), ...Object.keys(bmap)]);
            for (const id of ids) {
                if (!Object.prototype.hasOwnProperty.call(amap, id)) {
                    diffs.push(`缺少规则:${id}`);
                    continue;
                }
                if (!Object.prototype.hasOwnProperty.call(bmap, id)) {
                    diffs.push(`新增规则:${id}`);
                    continue;
                }
                if (amap[id] !== bmap[id]) {
                    diffs.push(`内容不同:${id}`);
                }
            }
            if (String((_a = (a && a.description)) !== null && _a !== void 0 ? _a : "") !==
                String((_b = (b && b.description)) !== null && _b !== void 0 ? _b : ""))
                diffs.push("描述不同");
            if (JSON.stringify(this._normalizePlaceholderAllowlist(a === null || a === void 0 ? void 0 : a.placeholderAllowlist)) !==
                JSON.stringify(this._normalizePlaceholderAllowlist(b === null || b === void 0 ? void 0 : b.placeholderAllowlist))) {
                diffs.push("占位符白名单不同");
            }
            return diffs;
        }
        catch (e) {
            return [];
        }
    }
    _normalizePresetForCompare(preset) {
        try {
            const cloned = this.deepClone(preset);
            if (!cloned || !Array.isArray(cloned.rules))
                return cloned;
            for (const r of cloned.rules) {
                if (!r)
                    continue;
                delete r.collapsed;
                delete r.height;
                delete r.contentSegments;
                delete r._activeSegIdx;
                delete r.name;
                if (r.content && typeof r.content === "object") {
                    delete r.content.raw;
                }
            }
            return cloned;
        }
        catch (e) {
            return preset;
        }
    }
    _hasUnsavedLocalChanges() {
        if (!this.currentPreset || !this.lastSavedPreset)
            return false;
        try {
            return (JSON.stringify(this._normalizePresetForCompare(this.currentPreset)) !==
                JSON.stringify(this._normalizePresetForCompare(this.lastSavedPreset)));
        }
        catch (e) {
            return false;
        }
    }
    async _buildPresetForSave(preset) {
        var _a, _b;
        const cloned = this.deepClone(preset);
        if (!cloned)
            return cloned;
        cloned.placeholderAllowlist = this._normalizePlaceholderAllowlist(cloned.placeholderAllowlist);
        if (!Array.isArray(cloned.rules))
            return cloned;
        const sourcePath = (() => {
            var _a, _b, _c;
            try {
                const f = (_c = (_b = (_a = this.app) === null || _a === void 0 ? void 0 : _a.workspace) === null || _b === void 0 ? void 0 : _b.getActiveFile) === null || _c === void 0 ? void 0 : _c.call(_b);
                return f && f.path ? String(f.path) : "";
            }
            catch (e) {
                return "";
            }
        })();
        const memo = new Map();
        const failed = [];
        for (const r of cloned.rules) {
            if (!r)
                continue;
            delete r.collapsed;
            delete r.height;
            delete r._activeSegIdx;
            if (!r.content || typeof r.content !== "object") {
                delete r.contentSegments;
                continue;
            }
            // 使用启用段的文本（过滤掉禁用的段），并附加规则顶部与底部内容
            const sourceRaw = this._enabledSegmentsText(r.contentSegments) ||
                String((_b = (_a = r.contentRaw) !== null && _a !== void 0 ? _a : r.content.content) !== null && _b !== void 0 ? _b : "");
            const raw = this._applyRuleTextInsertions(r, sourceRaw);
            delete r.topText;
            delete r.bottomText;
            delete r.contentSegments;
            r.contentRaw = raw;
            delete r.content.raw;
            if (raw.indexOf("[[") < 0) {
                r.content.content = raw;
                // Do not send local-only raw to server.
                delete r.contentRaw;
                continue;
            }
            const refs = extractWikiRefs(raw);
            if (refs.length === 0) {
                r.content.content = raw;
                delete r.contentRaw;
                continue;
            }
            let out = "";
            let last = 0;
            for (const ref of refs) {
                out += String(raw || "").slice(last, ref.start);
                let replacement = null;
                try {
                    replacement = await readWikiRefContent(this.app, ref.inner, sourcePath, memo, { includeHeadingLine: true });
                }
                catch (e) {
                    replacement = null;
                }
                if (replacement == null) {
                    failed.push(ref.full);
                    out += ref.full;
                }
                else {
                    out += replacement;
                }
                last = ref.end;
            }
            out += String(raw || "").slice(last);
            r.content.content = out;
            // Do not send local-only raw to server.
            delete r.contentRaw;
        }
        this._lastExpandFailures = failed;
        return cloned;
    }
    _parsePlaceholderAllowlist(value) {
        return Array.from(new Set(String(value !== null && value !== void 0 ? value : "")
            .split(/[\n,，]+/)
            .map((item) => item.trim())
            .filter(Boolean)));
    }
    _normalizePlaceholderAllowlist(value) {
        if (!Array.isArray(value))
            return [];
        return Array.from(new Set(value
            .map((item) => String(item !== null && item !== void 0 ? item : "").trim())
            .filter(Boolean)));
    }
    _formatPlaceholderAllowlist(value) {
        return this._normalizePlaceholderAllowlist(value).join(", ");
    }
}

const VIEW_TYPE = "vcptavern-preset-view";
class VCPTavernEditorPlugin extends obsidian.Plugin {
    constructor() {
        super(...arguments);
        this._data = null;
        this._saveDataTimeout = null;
        this._refChangedPaths = new Set();
        this._refChangeTimer = null;
        this._lastActiveMarkdownPath = null;
    }
    async onload() {
        await this.loadSettings();
        this.addSettingTab(new VCPTavernSettingTab(this.app, this));
        this.registerView(VIEW_TYPE, (leaf) => new PresetPanelView(this.app, leaf, this));
        this.addCommand({
            id: "vcptavern:open-editor",
            name: "打开 VCPTavern 编辑器",
            callback: async () => {
                await this.openView();
            },
        });
        const registerEvent = this.registerEvent
            ? this.registerEvent.bind(this)
            : null;
        const vaultRef = this.app.vault.on("modify", (file) => {
            try {
                const p = String(file && file.path ? file.path : "");
                if (!p)
                    return;
                const view = this._getCurrentView();
                if (!view || typeof view.hasReferencedFilePath !== "function")
                    return;
                if (!view.hasReferencedFilePath(p))
                    return;
                this._refChangedPaths.add(p);
                this._scheduleRefChangeSave();
            }
            catch (e) { }
        });
        if (registerEvent)
            registerEvent(vaultRef);
        const leafRef = this.app.workspace.on("active-leaf-change", (leaf) => {
            let nextPath = null;
            try {
                const f = leaf && leaf.view && leaf.view.file ? leaf.view.file : null;
                if (f && f.path)
                    nextPath = String(f.path);
            }
            catch (e) { }
            const prev = this._lastActiveMarkdownPath;
            this._lastActiveMarkdownPath = nextPath;
            if (!prev)
                return;
            if (prev === nextPath)
                return;
            if (!this._refChangedPaths.has(prev))
                return;
            const view = this._getCurrentView();
            if (!view || typeof view.hasReferencedFilePath !== "function")
                return;
            if (!view.hasReferencedFilePath(prev)) {
                this._refChangedPaths.delete(prev);
                return;
            }
            this._triggerRefChangeSave();
        });
        if (registerEvent)
            registerEvent(leafRef);
    }
    onunload() {
        this.app.workspace.detachLeavesOfType(VIEW_TYPE);
    }
    async loadSettings() {
        var _a, _b, _c, _d;
        const raw = (await this.loadData()) || {};
        const settingsFromDisk = raw.settings || raw || {};
        const migratedSettings = Object.assign({}, DEFAULT_SETTINGS, settingsFromDisk);
        delete migratedSettings.authMode;
        delete migratedSettings.bearerToken;
        const migratedPresetStore = {};
        try {
            const fromPreset = raw.presetRawStore || {};
            for (const k of Object.keys(fromPreset || {})) {
                const v = fromPreset[k];
                if (!v || typeof v !== "object")
                    continue;
                if (Array.isArray(v.rules)) {
                    const m = {};
                    for (const r of v.rules) {
                        const id = String(r && r.id ? r.id : "");
                        if (!id)
                            continue;
                        const txt = String((_c = (_b = (_a = r.contentRaw) !== null && _a !== void 0 ? _a : (r.content && r.content.raw)) !== null && _b !== void 0 ? _b : (r.content && r.content.content)) !== null && _c !== void 0 ? _c : "");
                        m[id] = txt;
                    }
                    migratedPresetStore[k] = m;
                    continue;
                }
                const keys = Object.keys(v);
                const looksLikeMap = keys.every((kk) => typeof v[kk] === "string");
                if (looksLikeMap) {
                    migratedPresetStore[k] = Object.assign({}, v);
                }
            }
        }
        catch (e) { }
        try {
            const fromRule = raw.ruleRawStore || {};
            for (const k of Object.keys(fromRule || {})) {
                const v = fromRule[k];
                if (!v || typeof v !== "object")
                    continue;
                if (!migratedPresetStore[k])
                    migratedPresetStore[k] = {};
                for (const rid of Object.keys(v)) {
                    migratedPresetStore[k][String(rid)] = String((_d = v[rid]) !== null && _d !== void 0 ? _d : "");
                }
            }
        }
        catch (e) { }
        this._data = {
            settings: migratedSettings,
            presetRawStore: migratedPresetStore,
            presetSegmentsStore: raw.presetSegmentsStore || {},
            presetRuleTextStore: raw.presetRuleTextStore || {},
            presetStore: raw.presetStore || {},
        };
        this.settings = this._data.settings;
    }
    getPresetSourceKeys() {
        var _a;
        return Object.keys(((_a = this._data) === null || _a === void 0 ? void 0 : _a.presetRawStore) || {});
    }
    /**
     * Get locally cached full preset data by name.
     */
    getPresetData(presetName) {
        var _a;
        try {
            if (!this._data || !this._data.presetStore)
                return null;
            const key = this._presetKey(presetName);
            return (_a = this._data.presetStore[key]) !== null && _a !== void 0 ? _a : null;
        }
        catch (e) {
            return null;
        }
    }
    /**
     * Save full preset data to local cache.
     */
    setPresetData(presetName, data) {
        try {
            if (!this._data)
                this._data = {
                    settings: this.settings,
                    presetRawStore: {},
                    presetSegmentsStore: {},
                    presetRuleTextStore: {},
                    presetStore: {},
                };
            if (!this._data.presetStore)
                this._data.presetStore = {};
            const key = this._presetKey(presetName);
            this._data.presetStore[key] = data;
            this._schedulePersist();
        }
        catch (e) { }
    }
    /**
     * Remove locally cached preset data by name.
     */
    deletePresetData(presetName) {
        try {
            if (!this._data || !this._data.presetStore)
                return;
            const key = this._presetKey(presetName);
            if (Object.prototype.hasOwnProperty.call(this._data.presetStore, key)) {
                delete this._data.presetStore[key];
                this._schedulePersist();
            }
        }
        catch (e) { }
    }
    /**
     * Get all keys in the presetStore (for listing locally cached presets).
     */
    getAllPresetDataKeys() {
        var _a;
        try {
            return Object.keys(((_a = this._data) === null || _a === void 0 ? void 0 : _a.presetStore) || {});
        }
        catch (e) {
            return [];
        }
    }
    async saveSettings() {
        if (!this._data)
            this._data = {
                settings: this.settings,
                presetRawStore: {},
                presetSegmentsStore: {},
                presetRuleTextStore: {},
                presetStore: {},
            };
        this._data.settings = this.settings;
        await this.saveData(this._data);
    }
    _schedulePersist() {
        try {
            if (this._saveDataTimeout !== null)
                clearTimeout(this._saveDataTimeout);
            this._saveDataTimeout = window.setTimeout(() => {
                this._saveDataTimeout = null;
                if (!this._data)
                    return;
                this.saveData(this._data).catch((e) => console.error("persist data error", e));
            }, 600);
        }
        catch (e) { }
    }
    _presetKey(presetName) {
        const baseUrl = String((this.settings && this.settings.baseUrl) || "");
        return baseUrl + "::" + String(presetName || "");
    }
    getPresetSourceMap(presetName) {
        try {
            if (!this._data || !this._data.presetRawStore)
                return {};
            const key = this._presetKey(presetName);
            const v = this._data.presetRawStore[key];
            if (!v || typeof v !== "object")
                return {};
            return v;
        }
        catch (e) {
            return {};
        }
    }
    setPresetSourceMap(presetName, sourceByRuleId) {
        try {
            if (!this._data)
                this._data = {
                    settings: this.settings,
                    presetRawStore: {},
                    presetSegmentsStore: {},
                    presetRuleTextStore: {},
                };
            if (!this._data.presetRawStore)
                this._data.presetRawStore = {};
            const key = this._presetKey(presetName);
            this._data.presetRawStore[key] = Object.assign({}, sourceByRuleId || {});
            this._schedulePersist();
        }
        catch (e) { }
    }
    getPresetSegmentsMap(presetName) {
        try {
            if (!this._data || !this._data.presetSegmentsStore)
                return {};
            const key = this._presetKey(presetName);
            const v = this._data.presetSegmentsStore[key];
            if (!v || typeof v !== "object")
                return {};
            return v;
        }
        catch (e) {
            return {};
        }
    }
    setPresetSegmentsMap(presetName, segmentsByRuleId) {
        try {
            if (!this._data)
                this._data = {
                    settings: this.settings,
                    presetRawStore: {},
                    presetSegmentsStore: {},
                    presetRuleTextStore: {},
                };
            if (!this._data.presetSegmentsStore)
                this._data.presetSegmentsStore = {};
            const key = this._presetKey(presetName);
            this._data.presetSegmentsStore[key] = Object.assign({}, segmentsByRuleId || {});
            this._schedulePersist();
        }
        catch (e) { }
    }
    getPresetRuleTextMap(presetName) {
        try {
            if (!this._data || !this._data.presetRuleTextStore)
                return {};
            const key = this._presetKey(presetName);
            const value = this._data.presetRuleTextStore[key];
            if (!value || typeof value !== "object")
                return {};
            return value;
        }
        catch (e) {
            return {};
        }
    }
    setPresetRuleTextMap(presetName, ruleTextByRuleId) {
        try {
            if (!this._data)
                this._data = {
                    settings: this.settings,
                    presetRawStore: {},
                    presetSegmentsStore: {},
                    presetRuleTextStore: {},
                    presetStore: {},
                };
            if (!this._data.presetRuleTextStore)
                this._data.presetRuleTextStore = {};
            const key = this._presetKey(presetName);
            this._data.presetRuleTextStore[key] = Object.assign({}, ruleTextByRuleId || {});
            this._schedulePersist();
        }
        catch (e) { }
    }
    deletePresetSource(presetName) {
        try {
            if (!this._data)
                return;
            const key = this._presetKey(presetName);
            if (this._data.presetRawStore && this._data.presetRawStore[key]) {
                delete this._data.presetRawStore[key];
                this._schedulePersist();
            }
            if (this._data.presetSegmentsStore &&
                this._data.presetSegmentsStore[key]) {
                delete this._data.presetSegmentsStore[key];
                this._schedulePersist();
            }
            if (this._data.presetRuleTextStore &&
                this._data.presetRuleTextStore[key]) {
                delete this._data.presetRuleTextStore[key];
                this._schedulePersist();
            }
            if (this._data.presetStore &&
                Object.prototype.hasOwnProperty.call(this._data.presetStore, key)) {
                delete this._data.presetStore[key];
                this._schedulePersist();
            }
        }
        catch (e) { }
    }
    async openView() {
        await this.app.workspace
            .getRightLeaf(false)
            .setViewState({ type: VIEW_TYPE, active: true });
        const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
        if (leaves.length > 0) {
            this.app.workspace.revealLeaf(leaves[0]);
        }
    }
    _buildAuth() {
        return {
            type: "basic",
            username: this.settings.basicUsername || "",
            password: this.settings.basicPassword || "",
        };
    }
    resetReferencedChangeState() {
        try {
            this._refChangedPaths.clear();
            if (this._refChangeTimer !== null) {
                clearTimeout(this._refChangeTimer);
                this._refChangeTimer = null;
            }
        }
        catch (e) { }
    }
    _getCurrentView() {
        try {
            const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
            if (!leaves || leaves.length === 0)
                return null;
            const view = leaves[0].view;
            return view || null;
        }
        catch (e) {
            return null;
        }
    }
    _scheduleRefChangeSave() {
        var _a;
        try {
            if (this._refChangeTimer !== null) {
                clearTimeout(this._refChangeTimer);
                this._refChangeTimer = null;
            }
            const delayS = Number((_a = this.settings.refChangeAutosaveIntervalS) !== null && _a !== void 0 ? _a : 0);
            if (!Number.isFinite(delayS) || delayS <= 0)
                return;
            this._refChangeTimer = window.setTimeout(() => {
                this._refChangeTimer = null;
                this._triggerRefChangeSave();
            }, Math.max(0, Math.floor(delayS * 1000)));
        }
        catch (e) { }
    }
    async _triggerRefChangeSave() {
        if (!this.settings.autosaveOnChange)
            return;
        if (this._refChangedPaths.size === 0)
            return;
        const view = this._getCurrentView();
        if (!view || typeof view.autoSaveOnReferencedChange !== "function")
            return;
        try {
            const ok = await view.autoSaveOnReferencedChange();
            if (ok) {
                this._refChangedPaths.clear();
            }
        }
        catch (e) { }
    }
}

module.exports = VCPTavernEditorPlugin;
//# sourceMappingURL=main.js.map
