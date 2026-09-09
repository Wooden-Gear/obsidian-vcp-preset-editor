import { App, AbstractInputSuggest } from 'obsidian';
import { resolveFile, extractWikiRefs, extractXmlTagNames } from '../core/wikiRef';

type BlockCandidate = {
  startLine: number;
  endLine: number;
  anchorLine: number; // where ^id exists / should be appended
  id: string | null;
  preview: string;
};

type SuggestItem = {
  display: string;
  // legacy fast-path for file/heading suggestions
  insert?: string;
  // used for filtering; defaults to display
  search?: string;

  // block suggestion (may require creating a ^id in the file)
  kind?: 'block';
  file?: any;
  fileLink?: string;
  filePart?: string;
  insertPrefix?: string;
  candidate?: BlockCandidate;
};

function norm(s: string) {
  return String(s || '').toLowerCase();
}

const blockCandidatesCache: Map<string, BlockCandidate[]> = new Map();
const blockCandidatesInflight: Map<string, Promise<void>> = new Map();
const xmlTagCandidatesCache: Map<string, string[]> = new Map();
const xmlTagCandidatesInflight: Map<string, Promise<void>> = new Map();

function withSupportedExt(path: string) {
  const p = String(path || '');
  const lower = p.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return p;
  if (/\.[a-z0-9]+$/i.test(p)) return p;
  return p + '.md';
}

function buildCandidatesFromText(text: string): BlockCandidate[] {
  const lines = String(text || '').split(/\r?\n/);
  const out: BlockCandidate[] = [];
  const isBlank = (s: string) => String(s || '').trim() === '';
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
    let id: string | null = null;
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

function warmBlockCandidates(app: App, file: any, inputEl: HTMLTextAreaElement) {
  const path = String(file?.path || '');
  if (!path) return;
  if (blockCandidatesCache.has(path) || blockCandidatesInflight.has(path)) return;

  const p = (async () => {
    try {
      const text = await (app as any)?.vault?.cachedRead?.(file);
      blockCandidatesCache.set(path, buildCandidatesFromText(text));
      // Trigger refresh; AbstractInputSuggest listens to input events.
      try {
        inputEl.dispatchEvent(new Event('input'));
      } catch (e) {}
    } catch (e) {
      blockCandidatesCache.set(path, []);
    } finally {
      blockCandidatesInflight.delete(path);
    }
  })();
  blockCandidatesInflight.set(path, p);
}

function warmXmlTagCandidates(app: App, file: any, inputEl: HTMLTextAreaElement) {
  const path = String(file?.path || '');
  if (!path) return;
  if (xmlTagCandidatesCache.has(path) || xmlTagCandidatesInflight.has(path)) return;

  const p = (async () => {
    try {
      const text = await (app as any)?.vault?.cachedRead?.(file);
      xmlTagCandidatesCache.set(path, extractXmlTagNames(text));
      try {
        inputEl.dispatchEvent(new Event('input'));
      } catch (e) {}
    } catch (e) {
      xmlTagCandidatesCache.set(path, []);
    } finally {
      xmlTagCandidatesInflight.delete(path);
    }
  })();
  xmlTagCandidatesInflight.set(path, p);
}

function makeId(existing: Set<string>): string {
  for (let tries = 0; tries < 20; tries++) {
    const id = Math.random().toString(36).slice(2, 8);
    if (!existing.has(id)) return id;
  }
  return Date.now().toString(36);
}

async function ensureBlockId(app: App, file: any, cand: BlockCandidate): Promise<string | null> {
  const path = String(file?.path || '');
  if (!path) return null;

  const blockIdRe = /\^([A-Za-z0-9-]+)\s*$/;

  const apply = (text: string): { next: string; id: string | null } => {
    const lines = String(text || '').split(/\r?\n/);
    const anchorLine = Math.max(0, Math.min(cand.anchorLine, lines.length - 1));
    const line = String(lines[anchorLine] || '');
    const m = blockIdRe.exec(line);
    if (m && m[1]) return { next: text, id: String(m[1]) };

    const existing = new Set<string>();
    for (const ln of lines) {
      const mm = blockIdRe.exec(String(ln || ''));
      if (mm && mm[1]) existing.add(String(mm[1]));
    }
    const id = makeId(existing);
    lines[anchorLine] = line.replace(/\s*$/, '') + ' ^' + id;
    return { next: lines.join('\n'), id };
  };

  const v: any = (app as any)?.vault;
  if (v && typeof v.process === 'function') {
    let outId: string | null = null;
    await v.process(file, (data: string) => {
      const r = apply(data);
      outId = r.id;
      return r.next;
    });
    return outId;
  }

  const cur = await (app as any)?.vault?.cachedRead?.(file);
  const r = apply(cur);
  if (r.next !== cur) await (app as any)?.vault?.modify?.(file, r.next);
  return r.id;
}

type LinkCtx =
  | {
      open: number;
      close: number | null;
      cursor: number;
      inner: string; // current raw inner (from [[ to cursor, not including [[)
    }
  | null;

function getLinkCtx(el: HTMLTextAreaElement): LinkCtx {
  const v = String(el.value || '');
  const cursor = typeof el.selectionStart === 'number' ? el.selectionStart : v.length;
  const open = v.lastIndexOf('[[', cursor);
  if (open < 0) return null;

  // 检查是否已经有闭合的 ]]
  const close = v.indexOf(']]', open + 2);
  
  // 核心逻辑修改：
  // 1. 如果没有闭合的 ]]，光标必须在最后（即 ctx.inner 后面没有非空内容）
  // 2. 如果有闭合的 ]]，光标必须紧贴在 ]] 之前
  if (close >= 0) {
    if (cursor !== close) return null;
  } else {
    // 没有闭合符号时，光标必须在 [[ 之后的末尾（且中间不能有换行）
    // 这里我们检查从光标到行尾或者到下一个内容之间是否还有东西
    const remaining = v.slice(cursor);
    // 如果光标后面还有非空内容（且不是新的一行），则不触发
    if (remaining.length > 0 && !remaining.startsWith('\n') && !remaining.startsWith('\r')) {
      // 允许光标后只有空格或闭合括号的情况，否则认为不在末尾
      if (!/^\s*$/.test(remaining)) return null;
    }
  }

  const inner = v.slice(open + 2, cursor);
  if (inner.includes('\n')) return null;
  if (inner.includes('|')) return null;

  return { open, close: close >= 0 ? close : null, cursor, inner };
}

function applyInsert(el: HTMLTextAreaElement, insert: string, shouldClose = false) {
  const ctx = getLinkCtx(el);
  if (!ctx) return;

  const v = String(el.value || '');
  const closePos = ctx.close != null ? ctx.close : ctx.cursor;
  const before = v.slice(0, ctx.open + 2);
  const after = ctx.close != null ? v.slice(closePos) : ']]' + v.slice(ctx.cursor);

  const next = before + insert + after;
  const caret = (ctx.open + 2) + insert.length;
  el.value = next;
  try {
    el.setSelectionRange(caret, caret);
  } catch (e) {}
  
  // 如果不需要立即显示后续建议，就不触发 input 事件
  // 或者通过某种方式通知 Suggest 停止
  if (!shouldClose) {
    el.dispatchEvent(new Event('input'));
  }
  el.focus();
}

function bestMatches<T extends { display: string }>(items: T[], q: string, limit = 50): T[] {
  const query = norm(q).trim();
  if (!query) return items.slice(0, limit);
  const scored = items
    .map((it) => {
      const d = norm(((it as any).search ?? it.display) as any);
      const idx = d.indexOf(query);
      const score = idx === 0 ? 0 : idx > 0 ? 1 : 2;
      return { it, score, idx };
    })
    .filter((x) => x.idx >= 0)
    .sort((a, b) => a.score - b.score || a.idx - b.idx);
  return scored.slice(0, limit).map((x) => x.it);
}

export default class WikiLinkTextareaSuggest extends AbstractInputSuggest<SuggestItem> {
  private app: App;
  private inputEl: HTMLTextAreaElement;

  constructor(app: App, inputEl: HTMLTextAreaElement) {
    super(app as any, inputEl as any);
    this.app = app;
    this.inputEl = inputEl;

    // AbstractInputSuggest 默认只监听 input 事件。
    // 我们保留基本的 blur 关闭逻辑。
    this.inputEl.addEventListener('blur', () => {
      // 这里的延时是为了防止点击建议列表项时先触发了 blur 导致列表消失
      setTimeout(() => {
        if (!getLinkCtx(this.inputEl)) {
          (this as any).close();
        }
      }, 200);
    });

    // 监听点击和按键，如果光标移动到了非正确位置，则关闭悬浮窗
    const closeIfInvalid = () => {
      setTimeout(() => {
        if (!getLinkCtx(this.inputEl)) {
          (this as any).close();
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

  getSuggestions(_inputStr: string): SuggestItem[] {
    const ctx = getLinkCtx(this.inputEl);
    if (!ctx) return [];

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
        if (!file) return [];
        const fileLink = withSupportedExt(String(file.path || file.name || filePart || ''));
        const path = String(file?.path || '');
        const cached = path ? blockCandidatesCache.get(path) : undefined;
        if (!cached) warmBlockCandidates(this.app, file, this.inputEl);
        if (!cached && path && blockCandidatesInflight.has(path)) {
          return [{ display: '(Loading blocks...)' }];
        }
        const cands = cached || [];
        const items: SuggestItem[] = cands.map((c) => ({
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
      if (!q) return [];

      const files: any[] = (this.app as any)?.vault?.getMarkdownFiles?.() || [];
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
    if (!file) return [];
    const fileLink = withSupportedExt(String(file.path || file.name || filePart || ''));
    const cache = (this.app as any)?.metadataCache?.getFileCache?.(file);

    // [[file#xml:tag]]
    if (sub.toLowerCase().startsWith('xml:')) {
      const q = sub.slice(4);
      const path = String(file?.path || '');
      const cached = path ? xmlTagCandidatesCache.get(path) : undefined;
      if (!cached) warmXmlTagCandidates(this.app, file, this.inputEl);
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
      const path = String(file?.path || '');
      const cached = path ? blockCandidatesCache.get(path) : undefined;
      if (!cached) warmBlockCandidates(this.app, file, this.inputEl);
      if (!cached && path && blockCandidatesInflight.has(path)) {
        return [{ display: '(Loading blocks...)' }];
      }
      const cands = cached || [];
      const items: SuggestItem[] = cands.map((c) => ({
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
      const headings: any[] = Array.isArray(cache?.headings) ? cache.headings : [];
      const items = headings.map((h) => ({
        display: String(h.heading || ''),
        insert: `${fileLink}#${String(h.heading || '')}`,
      }));
      return bestMatches(items, q);
    }

    // [[file#heading^block]]
    const headingPart = sub.slice(0, caret);
    const q = sub.slice(caret + 1);
    const path = String(file?.path || '');
    const cached = path ? blockCandidatesCache.get(path) : undefined;
    if (!cached) warmBlockCandidates(this.app, file, this.inputEl);
    if (!cached && path && blockCandidatesInflight.has(path)) {
      return [{ display: '(Loading blocks...)' }];
    }
    const cands = cached || [];
    const items: SuggestItem[] = cands.map((c) => ({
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

  renderSuggestion(item: SuggestItem, el: HTMLElement) {
    el.addClass('vcp-wiki-suggest-item');
    if (item.kind === 'block') {
      const content = el.createDiv({ cls: 'vcp-wiki-suggest-content' });
      content.setText(item.display);
      if (item.fileLink) {
        el.createDiv({ cls: 'vcp-wiki-suggest-meta', text: item.fileLink });
      }
    } else {
      el.textContent = item.display;
    }
  }

  selectSuggestion(item: SuggestItem) {
    if (item && item.kind === 'block' && item.file && item.candidate && item.insertPrefix) {
      void (async () => {
        let id = item.candidate!.id;
        if (!id) {
          try {
            id = await ensureBlockId(this.app, item.file, item.candidate!);
          } catch (e) {
            id = null;
          }
        }
        if (!id) return;
        // 块引用选择后关闭
        applyInsert(this.inputEl, item.insertPrefix! + id, true);
        (this as any).close();
      })();
      return;
    }
    // 文件/标题选择后也关闭
    if (item && item.insert) {
      applyInsert(this.inputEl, item.insert, true);
      (this as any).close();
    }
  }
}
