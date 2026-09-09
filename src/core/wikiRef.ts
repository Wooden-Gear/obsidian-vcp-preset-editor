// Helpers for expanding Obsidian-style wiki refs ([[file]], [[file#heading]], [[file#^blockId]], [[file#xml:tag]])
// into plain text. This is used by the vcptavern preset editor to keep server-side
// presets in sync with vault content, while keeping a human-friendly raw form.

export type ParsedWikiRef = {
  full: string;
  inner: string;
  start: number;
  end: number;
  filePart: string; // may be '' meaning "current file"
  heading: string | null;
  blockId: string | null; // block id without '^'
  xmlTag: string | null;
  alias: string | null;
};

export function parseWikiRefInner(inner: string): Omit<ParsedWikiRef, 'full' | 'start' | 'end'> {
  const raw = String(inner || '').trim();
  const bar = raw.indexOf('|');
  const target = (bar >= 0 ? raw.slice(0, bar) : raw).trim();
  const alias = bar >= 0 ? raw.slice(bar + 1).trim() : null;

  let filePart = target;
  let heading: string | null = null;
  let blockId: string | null = null;
  let xmlTag: string | null = null;

  const hash = target.indexOf('#');
  if (hash >= 0) {
    filePart = target.slice(0, hash);
    const sub = target.slice(hash + 1); // heading, ^block, or heading^block
    if (sub.toLowerCase().startsWith('xml:')) {
      xmlTag = sub.slice(4).trim() || null;
    } else {
      const caret = sub.indexOf('^');
      if (caret >= 0) {
        heading = sub.slice(0, caret) || null;
        blockId = sub.slice(caret + 1) || null;
      } else {
        heading = sub || null;
      }
    }
  } else {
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

function hasSupportedRefExt(filePart: string): boolean {
  const fp = String(filePart || '').trim().toLowerCase();
  if (!fp) return false;
  return fp.endsWith('.md') || fp.endsWith('.txt');
}

export function extractWikiRefs(text: string): ParsedWikiRef[] {
  const s = String(text || '');
  const out: ParsedWikiRef[] = [];
  const re = /!?\[\[([^\]]+?)\]\]/g; // keep simple; Obsidian also doesn't allow ']]' inside
  for (;;) {
    const m = re.exec(s);
    if (!m) break;
    const full = m[0];
    const inner = m[1] ?? '';
    const start = m.index;
    const end = start + full.length;
    // allow escaping: \[[...]] => treat as literal
    if (start > 0 && s[start - 1] === '\\') continue;
    const parsed = parseWikiRefInner(inner);
    if (!hasSupportedRefExt(parsed.filePart)) continue;
    out.push({ full, start, end, ...parsed });
  }
  return out;
}

function normalizeHeading(s: string) {
  return String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function findTagEnd(text: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

type XmlTagToken = {
  name: string;
  closing: boolean;
  selfClosing: boolean;
};

function parseXmlTagToken(token: string): XmlTagToken | null {
  if (!token.startsWith('<') || token.startsWith('<!--') || token.startsWith('<![CDATA[') || token.startsWith('<?') || token.startsWith('<!')) {
    return null;
  }
  const closing = /^<\s*\//.test(token);
  const match = token.match(/^<\s*\/?\s*([A-Za-z_][A-Za-z0-9_.:-]*)/);
  if (!match) return null;
  return {
    name: match[1],
    closing,
    selfClosing: !closing && /\/\s*>$/.test(token),
  };
}

export function extractXmlTagNames(text: string): string[] {
  const names = new Set<string>();
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '<') continue;
    const end = findTagEnd(s, i);
    if (end < 0) break;
    const token = parseXmlTagToken(s.slice(i, end + 1));
    if (token && !token.closing) names.add(token.name);
    i = end;
  }
  return Array.from(names);
}

function readXmlTagContent(text: string, tagName: string): string | null {
  const s = String(text || '');
  const target = String(tagName || '').trim();
  if (!target) return null;

  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '<') continue;
    const startEnd = findTagEnd(s, i);
    if (startEnd < 0) break;
    const opening = parseXmlTagToken(s.slice(i, startEnd + 1));
    if (!opening || opening.closing || opening.name !== target) {
      i = startEnd;
      continue;
    }
    if (opening.selfClosing) return s.slice(i, startEnd + 1);

    let depth = 1;
    for (let j = startEnd + 1; j < s.length; j++) {
      if (s[j] !== '<') continue;
      const end = findTagEnd(s, j);
      if (end < 0) break;
      const token = parseXmlTagToken(s.slice(j, end + 1));
      if (token && token.name === target) {
        if (token.closing) {
          depth--;
          if (depth === 0) return s.slice(i, end + 1);
        } else if (!token.selfClosing) {
          depth++;
        }
      }
      j = end;
    }
    return null;
  }
  return null;
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10 /* \n */) starts.push(i + 1);
  }
  return starts;
}

function lcToOffset(lineStarts: number[], text: string, line: number, col: number): number {
  const ln = Math.max(0, Math.min(line, lineStarts.length - 1));
  return Math.max(0, Math.min((lineStarts[ln] || 0) + Math.max(col || 0, 0), text.length));
}

type FileData = { text: string; lines: string[]; cache: any; lineStarts: number[] };

async function getFileData(app: any, file: any, memo: Map<string, Promise<FileData>>): Promise<FileData> {
  const key = String(file?.path || file?.name || '');
  if (!key) throw new Error('invalid file');
  const existing = memo.get(key);
  if (existing) return existing;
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

export type ExpandOpts = {
  // For [[file#heading]]: true => include the heading line; false => only the content under it.
  includeHeadingLine?: boolean;
  // For block refs: attempt to remove trailing "^blockId" marker from returned text.
  stripBlockId?: boolean;
};

function getActiveSourcePath(app: any): string {
  try {
    const f = app?.workspace?.getActiveFile?.();
    if (f && f.path) return String(f.path);
    // Fallback: use the first open markdown leaf if no file is "active" (e.g. focused on a plugin view)
    const leaves = app?.workspace?.getLeavesOfType?.('markdown') || [];
    const leafFile = leaves[0]?.view?.file;
    return leafFile && leafFile.path ? String(leafFile.path) : '';
  } catch (e) {
    return '';
  }
}

export function resolveFile(app: any, filePart: string, sourcePath: string): any | null {
  const fp = String(filePart || '').trim();
  if (!fp) {
    try {
      return app?.workspace?.getActiveFile?.() || null;
    } catch (e) {
      return null;
    }
  }

  const sp = sourcePath || getActiveSourcePath(app);

  // 1. Standard Obsidian link resolution
  try {
    const f = app?.metadataCache?.getFirstLinkpathDest?.(fp, sp);
    if (f) return f;
  } catch (e) {}

  // 2. Direct path lookup
  try {
    const v = app?.vault;
    if (v && typeof v.getAbstractFileByPath === 'function') {
      const lower = fp.toLowerCase();
      const candidates = lower.endsWith('.md') || lower.endsWith('.txt') ? [fp] : [fp + '.md', fp + '.txt'];
      for (const p of candidates) {
        const f = v.getAbstractFileByPath(p);
        if (f) return f;
      }
    }
  } catch (e) {}

  // 3. Basename match against all markdown files
  try {
    const files: any[] = app?.vault?.getMarkdownFiles?.() || [];
    const normFp = fp.toLowerCase().replace(/\.md$/, '');
    
    // Exact path match (ignoring extension)
    const exactPath = files.find(f => {
      const p = String(f.path || '').toLowerCase().replace(/\.md$/, '');
      return p === normFp;
    });
    if (exactPath) return exactPath;

    // Basename match
    const baseMatch = files.find(f => {
      const name = String(f.name || f.path || '').split(/[\\\/]/).pop() || '';
      return name.toLowerCase().replace(/\.md$/, '') === normFp;
    });
    if (baseMatch) return baseMatch;
  } catch (e) {}

  return null;
}

export async function readWikiRefContent(
  app: any,
  inner: string,
  sourcePath: string,
  memo?: Map<string, Promise<FileData>>,
  opts: ExpandOpts = {}
): Promise<string | null> {
  const includeHeadingLine = opts.includeHeadingLine ?? false;
  const stripBlockId = opts.stripBlockId ?? true;
  const parsed = parseWikiRefInner(inner);
  const file = resolveFile(app, parsed.filePart, sourcePath);
  if (!file) return null;

  const cacheMemo = memo || new Map<string, Promise<FileData>>();
  const data = await getFileData(app, file, cacheMemo);

  // whole file
  if (!parsed.heading && !parsed.blockId && !parsed.xmlTag) return data.text;

  // XML element, preserving its original attributes and boundary tags.
  if (parsed.xmlTag) return readXmlTagContent(data.text, parsed.xmlTag);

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
    if (anchorLine < 0) return null;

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
    if (!stripBlockId) return slice;
    const re = new RegExp(`\\s*\\^${parsed.blockId}\\s*$`, 'm');
    return slice.replace(re, '');
  }

  // heading section
  const headings: any[] = Array.isArray(data.cache?.headings) ? data.cache.headings : [];
  const target = normalizeHeading(parsed.heading || '');
  const sorted = headings.slice().sort((a, b) => (a?.position?.start?.line || 0) - (b?.position?.start?.line || 0));
  const idx = sorted.findIndex((h) => normalizeHeading(h?.heading || '') === target);
  if (idx < 0) return null;
  const cur = sorted[idx];
  const curLine = cur?.position?.start?.line ?? 0;
  const startLine = includeHeadingLine ? curLine : curLine + 1;

  let endLine = data.lines.length - 1;
  for (let i = idx + 1; i < sorted.length; i++) {
    const h = sorted[i];
    if ((h?.level ?? 0) <= (cur?.level ?? 0)) {
      endLine = (h?.position?.start?.line ?? endLine) - 1;
      break;
    }
  }
  return data.lines.slice(Math.max(0, startLine), Math.min(data.lines.length, endLine + 1)).join('\n');
}

export async function expandWikiRefsInText(app: any, text: string, sourcePath: string, opts: ExpandOpts = {}): Promise<string> {
  const refs = extractWikiRefs(text);
  if (refs.length === 0) return String(text || '');

  const memo = new Map<string, Promise<FileData>>();
  let out = '';
  let last = 0;
  for (const r of refs) {
    out += String(text || '').slice(last, r.start);
    const replacement = await readWikiRefContent(app, r.inner, sourcePath, memo, opts);
    out += replacement != null ? replacement : r.full;
    last = r.end;
  }
  out += String(text || '').slice(last);
  return out;
}
