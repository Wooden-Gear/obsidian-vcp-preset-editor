// src/views/PresetPanelView.ts
import { ItemView, WorkspaceLeaf, App, Modal } from "obsidian";
import {
  listPresets,
  getPreset,
  savePreset,
  deletePreset,
  Auth,
} from "../api/vcptavern";
import WikiLinkTextareaSuggest from "./WikiLinkTextareaSuggest";
import {
  extractWikiRefs,
  readWikiRefContent,
  resolveFile,
} from "../core/wikiRef";

class NewPresetModal extends Modal {
  onSubmit: (name: string | null) => void;
  inputEl: HTMLInputElement | null = null;

  constructor(app: App, onSubmit: (name: string | null) => void) {
    super(app);
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const contentEl = this.contentEl;
    contentEl.empty();

    contentEl.createEl("h3", { text: "新建预设" });
    const row = contentEl.createDiv({ cls: "form-row" });
    row.createEl("label", { text: "名称" });
    this.inputEl = row.createEl("input") as HTMLInputElement;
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

    this.inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        okBtn.click();
      }
    });

    setTimeout(() => {
      if (this.inputEl) this.inputEl.focus();
    }, 20);
  }

  onClose() {
    this.contentEl.empty();
  }
}

export default class PresetPanelView extends ItemView {
  app: App;
  plugin: any;
  presetSelect: any = null;
  rightContainer: any;
  refreshBtn: any;
  newBtn: any;
  deleteBtn: any;
  saveBtn: any;
  addRuleBtn: any;
  statusEl: any;

  loading: boolean = false;

  currentPreset: any = null;
  lastSavedPreset: any = null;
  saving: boolean = false;
  editMode: "source" | "preview" = "source";
  nameInput: any;
  descInput: any;
  placeholderAllowlistInput: any;
  editorEl: any;
  rulesContainer: any;

  // 追踪正在编辑的元素
  editingElements: Set<HTMLElement> = new Set();
  // 防抖超时句柄
  private _blurSaveTimeout: number | null = null;

  private _lastExpandFailures: string[] = [];
  private _resizeObservers: ResizeObserver[] = [];

  constructor(app: App, leaf: WorkspaceLeaf, plugin: any) {
    super(leaf);
    this.app = app;
    this.plugin = plugin;
  }

  getViewType(): string {
    return "vcptavern-preset-view";
  }

  getDisplayText(): string {
    return "VCPTavern 预设";
  }

  async onOpen() {
    const container: any = this.containerEl;
    container.empty();

    const root: any = container.createDiv({ cls: "vcptavern-root" });
    // layout: vertical column so top controls are above the editor and editor fills width
    // Removed inline style, relying on styles.css: .vcptavern-root { flex-direction: column; gap: 4px; }
    try {
      root.removeAttribute("style");
    } catch (e) {}

    // top bar: controls and preset select in a single row
    const topBar: any = root.createDiv({ cls: "vcptavern-top" });
    // Removed inline style, relying on styles.css: .vcptavern-top { display: flex; gap: 4px; }
    try {
      topBar.removeAttribute("style");
    } catch (e) {}

    // order: 同步, 预设下拉, 新建, 删除, 保存, 自动保存
    this.refreshBtn = topBar.createEl("button", { text: "同步" });
    this.presetSelect = topBar.createEl("select");
    this.presetSelect.classList.add("preset-select");
    try {
      this.presetSelect.style.flex = "0 0 16ch";
    } catch (e) {}
    this.newBtn = topBar.createEl("button", { text: "新建" });
    this.deleteBtn = topBar.createEl("button", { text: "删除" });
    this.saveBtn = topBar.createEl("button", { text: "保存" });

    const autosaveWrap: any = topBar.createDiv({ cls: "autosave" });
    autosaveWrap.createSpan({ text: "自动保存:" });
    const autosaveToggle: any = autosaveWrap.createEl("input");
    autosaveToggle.type = "checkbox";
    autosaveToggle.checked = !!this.plugin.settings.autosaveOnChange;
    autosaveToggle.addEventListener("change", async () => {
      this.plugin.settings.autosaveOnChange = autosaveToggle.checked;
      await this.plugin.saveSettings();
    });

    const right: any = root.createDiv({ cls: "vcptavern-right" });
    this.rightContainer = right;
    // make the right (main) container take full width and grow to fill available space
    // Removed inline style, relying on styles.css: .vcptavern-right { flex: 1; display: flex; flex-direction: column; gap: 4px; }
    try {
      right.removeAttribute("style");
    } catch (e) {}

    // content container (now only holds the editor)
    const content: any = right.createDiv({ cls: "content-container" });
    // ensure content area expands to fill the main container
    // Removed inline style, relying on styles.css: .content-container { flex: 1; display: flex; flex-direction: column; }
    try {
      content.removeAttribute("style");
    } catch (e) {}

    this.editorEl = content.createDiv({
      cls: "editor",
      attr: { style: "flex:1;overflow:auto;" },
    }); // 移除 display:none

    // name & description (合并到一行，移除标签，使用 placeholder)
    const nameDescRow: any = this.editorEl.createDiv({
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

    const placeholderAllowlistRow: any = this.editorEl.createDiv({
      cls: "form-row placeholder-allowlist-row",
    });
    this.placeholderAllowlistInput = placeholderAllowlistRow.createEl(
      "textarea"
    );
    this.placeholderAllowlistInput.rows = 1;
    this.placeholderAllowlistInput.placeholder = "占位符白名单（逗号/换行分隔）";
    this.placeholderAllowlistInput.classList.add(
      "preset-placeholder-allowlist-input"
    );
    this.placeholderAllowlistInput.title =
      "允许在预设伪系统消息中展开的占位符名称，多个值用逗号或换行分隔";

    this.addRuleBtn = nameDescRow.createEl("button", {
      cls: "add-rule-btn",
      text: "添加规则",
    });

    this.statusEl = autosaveWrap.createDiv({ cls: "status" });
    try {
      this.statusEl.style.display = "none";
    } catch (e) {}

    this.rulesContainer = this.editorEl.createDiv({ cls: "rules-container" });

    this.refreshBtn.addEventListener("click", () => this.syncPresets(true));
    this.newBtn.addEventListener("click", async () => {
      const modal = new NewPresetModal(
        this.app,
        async (name: string | null) => {
          if (!name) return;
          if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
            this.setStatus("名称不合法", "error", 3000);
            return;
          }
          try {
            const auth: Auth = (this.plugin as any)._buildAuth();
            await savePreset(
              this.plugin.settings.baseUrl,
              name,
              { name, description: "", placeholderAllowlist: [], rules: [] },
              auth
            );
            this.setStatus(`预设 ${name} 已创建`, "success", 3000);
            await this.syncPresets();
          } catch (e) {
            console.error(e);
            this.setStatus("创建预设失败，请查看控制台", "error", 5000);
          }
        }
      );
      modal.open();
    });
    // register change handler for preset select (only once)
    if (this.presetSelect) {
      this.presetSelect.addEventListener("change", async () => {
        const name = String(this.presetSelect.value || "").trim();
        if (!name) return;
        const noLocalChanges =
          this.currentPreset == null ||
          (this.lastSavedPreset != null &&
            JSON.stringify(
              this._normalizePresetForCompare(this.currentPreset)
            ) ===
              JSON.stringify(
                this._normalizePresetForCompare(this.lastSavedPreset)
              ));
        if (!noLocalChanges) {
          const diffs = this._diffPresetContents(
            this.currentPreset,
            this.lastSavedPreset
          );
          const ruleIds = diffs
            .map((d) => {
              const match = d.match(/:([^:]+)$/);
              return match ? match[1] : null;
            })
            .filter((id) => id !== null);
          const uniqueRuleIds = Array.from(new Set(ruleIds));
          const ruleMsg =
            uniqueRuleIds.length > 0
              ? `规则未保存: ${uniqueRuleIds.join(", ")}`
              : "存在未保存的本地更改";
          this.setStatus(`${ruleMsg}，已取消切换`, "warning");
          if (this.currentPreset && this.currentPreset.name) {
            this.presetSelect.value = this.currentPreset.name;
          } else {
            this.presetSelect.value = "";
          }
          return;
        }
        try {
          const auth: Auth = (this.plugin as any)._buildAuth();
          const localPreset =
            typeof (this.plugin as any).getPresetData === "function"
              ? (this.plugin as any).getPresetData(name)
              : null;
          const preset = await this._loadPresetWithLocalPriority(
            name,
            auth,
            localPreset
          );
          await this.loadIntoEditor(preset);
        } catch (err) {
          this.setStatus(
            "加载预设失败: " +
              (err && (err as any).message
                ? (err as any).message
                : String(err)),
            "error",
            5000
          );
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
      if (
        !(window as any).confirm(`确定删除预设 "${name}" 吗？此操作不可撤销。`)
      )
        return;
      try {
        const auth: Auth = (this.plugin as any)._buildAuth();
        await deletePreset(this.plugin.settings.baseUrl, name, auth);

        if (typeof this.plugin.deletePresetSource === "function") {
          this.plugin.deletePresetSource(name);
        }

        // Also remove from local presetData cache.
        try {
          if (typeof (this.plugin as any).deletePresetData === "function") {
            (this.plugin as any).deletePresetData(name);
          }
        } catch (e) {}

        this.setStatus(`预设 ${name} 已删除`, "success", 3000);
        this.currentPreset = null;
        this.lastSavedPreset = null;
        if (this.rulesContainer) this.rulesContainer.innerHTML = "";
        if (this.nameInput) this.nameInput.value = "";
        if (this.descInput) this.descInput.value = "";
        if (this.placeholderAllowlistInput)
          this.placeholderAllowlistInput.value = "";
        await this.syncPresets();
        if (this.presetSelect) {
          this.presetSelect.value = "";
        }
      } catch (e) {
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
        this.currentPreset.rules.forEach((r: any) => (r.collapsed = true));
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
      if (!this.currentPreset) return;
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
      if (!this.currentPreset) return;
      this.currentPreset.placeholderAllowlist = this._parsePlaceholderAllowlist(
        this.placeholderAllowlistInput.value
      );
    });
    this.placeholderAllowlistInput.addEventListener("focus", () => {
      this.editingElements.add(this.placeholderAllowlistInput);
    });
    this.placeholderAllowlistInput.addEventListener("blur", () => {
      this.editingElements.delete(this.placeholderAllowlistInput);
    });

    // 添加 focusout 监听器，在输入控件失焦时触发防抖的自动保存
    this.rightContainer.addEventListener("focusout", (event: FocusEvent) => {
      // 检查失焦的元素是否是输入控件
      const target = event.target as HTMLElement;
      if (
        target &&
        (target.matches("input,textarea,select") ||
          target.closest("input,textarea,select"))
      ) {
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
    } catch (e) {}
    try {
      if (this._resizeObservers.length > 0) {
        this._resizeObservers.forEach((ro) => {
          try {
            ro.disconnect();
          } catch (e) {}
        });
        this._resizeObservers = [];
      }
    } catch (e) {}
  }

  async syncPresets(forceLoadCurrent?: boolean) {
    const baseUrl = this.plugin.settings.baseUrl || "";
    if (!baseUrl) {
      this.setStatus("请在设置页配置 baseUrl", "error", 5000);
      return;
    }

    if (forceLoadCurrent) {
      try {
        this.syncEditorValues();
      } catch (e) {}
      if (this._hasUnsavedLocalChanges()) {
        this.setStatus(
          "存在未保存的本地修改，请先保存后再同步",
          "warning",
          5000
        );
        return;
      }
    }

    this.setLoading(true);

    const prefix = String(baseUrl || "") + "::";
    let names: string[] = [];
    let serverAvailable = false;
    let auth: Auth | null = null;

    // Step 1: Try to get preset list from server; fall back to local cache
    try {
      auth = (this.plugin as any)._buildAuth();
      names = await listPresets(baseUrl, auth);
      serverAvailable = true;
    } catch (err) {
      console.warn(
        "[VCP] Server unavailable, falling back to local cache",
        err
      );
      const cachedKeys =
        typeof this.plugin.getAllPresetDataKeys === "function"
          ? this.plugin.getAllPresetDataKeys()
          : [];
      names = cachedKeys
        .filter((k: string) => typeof k === "string" && k.startsWith(prefix))
        .map((k: string) => k.slice(prefix.length));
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
      const excludedSet = new Set(
        excludedRaw
          .split(/[\n,]+/)
          .map((s: string) => s.trim())
          .filter((s: string) => s.length > 0)
      );
      if (excludedSet.size > 0 && Array.isArray(names)) {
        names = names.filter((name: string) => !excludedSet.has(name));
      }

      // Compute cached preset names early, so missingLocal can skip presets that exist in presetStore.
      const cachedKeys =
        typeof this.plugin.getAllPresetDataKeys === "function"
          ? this.plugin.getAllPresetDataKeys()
          : [];
      const cachedNames = cachedKeys
        .filter((k: string) => typeof k === "string" && k.startsWith(prefix))
        .map((k: string) => k.slice(prefix.length));

      const localKeys =
        typeof this.plugin.getPresetSourceKeys === "function"
          ? this.plugin.getPresetSourceKeys()
          : [];
      const localNames = localKeys
        .filter((k: string) => typeof k === "string" && k.startsWith(prefix))
        .map((k: string) => k.slice(prefix.length));
      const allNames = Array.from(new Set([...names, ...localNames]));
      const serverSet = new Set(names || []);
      // Skip missingLocal for presets that also exist in presetStore (let missingCached handle them with full data).
      const missingLocal = localNames.filter(
        (n: string) => n && !serverSet.has(n) && !cachedNames.includes(n)
      );

      if (serverAvailable && missingLocal.length > 0) {
        for (const missingName of missingLocal) {
          if (excludedSet.has(missingName)) continue;
          try {
            if (typeof this.plugin.getPresetSourceMap !== "function") continue;
            const localMap = this.plugin.getPresetSourceMap(missingName) || {};
            const localValues = Object.values(localMap || {}).map((v) =>
              String(v ?? "")
            );
            const hasRefs = localValues.some(
              (v) => extractWikiRefs(v).length > 0
            );
            if (!hasRefs) {
              if (typeof this.plugin.deletePresetSource === "function") {
                this.plugin.deletePresetSource(missingName);
              }
              continue;
            }

            const ok = (window as any).confirm(
              `服务器缺失预设 "${missingName}"，本地包含引用内容，是否创建新预设并同步本地源码？`
            );
            if (!ok) continue;

            const rules = Object.keys(localMap || {}).map((rid) => ({
              id: String(rid),
              name: String(rid),
              enabled: true,
              type: "relative",
              position: "before",
              target: "system",
              content: { role: "system", content: "" },
              contentRaw: String((localMap as any)[rid] ?? ""),
              collapsed: true,
            }));
            const draftPreset: any = {
              name: missingName,
              description: "",
              placeholderAllowlist: [],
              rules,
            };
            const presetToSave = await this._buildPresetForSave(draftPreset);
            await savePreset(baseUrl, missingName, presetToSave, auth);
            // Cache the newly created preset locally as well.
            try {
              if (typeof (this.plugin as any).setPresetData === "function") {
                (this.plugin as any).setPresetData(missingName, presetToSave);
              }
            } catch (e) {}
            if (!serverSet.has(missingName)) {
              names.push(missingName);
              serverSet.add(missingName);
            }
            this.setStatus(`已创建预设 ${missingName}`, "success", 3000);
          } catch (e: any) {
            const msg = e && e.message ? e.message : String(e);
            this.setStatus(
              `创建预设 ${missingName} 失败: ${msg}`,
              "error",
              5000
            );
          }
        }
      }

      // --- Restore missing presets from the full local cache (presetStore) ---
      // (cachedKeys/cachedNames computed earlier above missingLocal)
      const missingCached = cachedNames.filter(
        (n: string) =>
          n &&
          !serverSet.has(n) &&
          !excludedSet.has(n) &&
          !missingLocal.includes(n)
      );
      if (serverAvailable && missingCached.length > 0) {
        for (const missingName of missingCached) {
          const ok = (window as any).confirm(
            `本地缓存包含预设 "${missingName}" 的完整数据，但服务器上不存在。是否恢复到服务器？`
          );
          if (!ok) continue;
          try {
            const cachedData =
              typeof this.plugin.getPresetData === "function"
                ? this.plugin.getPresetData(missingName)
                : null;
            if (!cachedData) continue;
            await savePreset(baseUrl, missingName, cachedData, auth);
            if (!serverSet.has(missingName)) {
              names.push(missingName);
              serverSet.add(missingName);
            }
            this.setStatus(
              `已从本地缓存恢复预设 ${missingName}`,
              "success",
              3000
            );
          } catch (e: any) {
            const msg = e && e.message ? e.message : String(e);
            this.setStatus(
              `恢复预设 ${missingName} 失败: ${msg}`,
              "error",
              5000
            );
          }
        }
      }

      if (!this.presetSelect) return;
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
      names.forEach((name: string) => {
        this.presetSelect.add(new Option(name, name));
      });
      // keep selection if possible
      if (this.currentPreset && this.currentPreset.name) {
        try {
          this.presetSelect.value = this.currentPreset.name;
        } catch (e) {}
      } else {
        this.presetSelect.value = "";
      }

      // If this sync was triggered by user (forceLoadCurrent=true) and there's a selected value,
      // attempt to load it into the editor only when it's safe (no local unsaved changes).
      const force = !!forceLoadCurrent;
      if (force) {
        const selectedName = String(
          (this.presetSelect && this.presetSelect.value) || ""
        ).trim();
        if (selectedName) {
          try {
            const noLocalChanges = !this._hasUnsavedLocalChanges();
            if (!noLocalChanges) {
              this.setStatus(
                "存在未保存的本地修改，请先保存后再同步",
                "warning",
                5000
              );
              return;
            }
            const localPreset =
              this.currentPreset &&
              String(this.currentPreset.name || "") === selectedName
                ? this.currentPreset
                : typeof (this.plugin as any).getPresetData === "function"
                ? (this.plugin as any).getPresetData(selectedName)
                : null;
            const preset = await this._loadPresetWithLocalPriority(
              selectedName,
              auth,
              localPreset
            );
            await this.loadIntoEditor(preset);
          } catch (err) {
            console.error(err);
            this.setStatus(
              "加载预设失败: " +
                (err && (err as any).message
                  ? (err as any).message
                  : String(err)),
              "error",
              5000
            );
          }
        }
      }
    } catch (err) {
      console.error("sync presets error", err);
      this.setStatus(
        "同步预设失败: " +
          (err && (err as any).message ? (err as any).message : String(err)),
        "error",
        5000
      );
    } finally {
      this.setLoading(false);
    }
  }

  setLoading(flag: boolean) {
    this.loading = flag;
    if (this.refreshBtn) {
      this.refreshBtn.textContent = flag ? "同步中…" : "同步";
      if (flag) this.refreshBtn.setAttribute("disabled", "true");
      else this.refreshBtn.removeAttribute("disabled");
    }
  }

  // helper: validate preset
  validatePreset(preset: any): { ok: boolean; message?: string } {
    if (!preset) return { ok: false, message: "预设为空" };
    const name = String(preset.name || "").trim();
    if (!name) return { ok: false, message: "预设名称不能为空" };
    if (!/^[a-zA-Z0-9_-]+$/.test(name))
      return {
        ok: false,
        message: "预设名称只能包含英文字母、数字、下划线和连字符",
      };
    if (
      preset.placeholderAllowlist !== undefined &&
      !Array.isArray(preset.placeholderAllowlist)
    ) {
      return { ok: false, message: "placeholderAllowlist 必须是数组" };
    }
    if (!Array.isArray(preset.rules)) return { ok: true };
    for (let i = 0; i < preset.rules.length; i++) {
      const r = preset.rules[i];
      if (!r.id) return { ok: false, message: `规则 ${i + 1} 缺少 id` };
      if (!r.name || String(r.name).trim() === "")
        return { ok: false, message: `规则 ${i + 1} 的 name 不能为空` };
      if (r.type === "relative" || r.type === "embed") {
        if (!["before", "after"].includes(r.position))
          return { ok: false, message: `规则 ${i + 1} 的 position 非法` };
        if (!r.target)
          return { ok: false, message: `规则 ${i + 1} 的 target 不能为空` };
      } else if (r.type === "depth") {
        if (!r.depth || Number(r.depth) < 1)
          return { ok: false, message: `规则 ${i + 1} 的 depth 必须 >= 1` };
      }
      const segments = this._getRuleSegments(r);
      const enabledText = this._applyRuleTextInsertions(
        r,
        this._enabledSegmentsText(segments)
      );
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
  deepClone(v: any) {
    if (v === undefined || v === null) return v;
    return JSON.parse(JSON.stringify(v));
  }

  private _isBlankPresetField(value: any): boolean {
    if (value === null || value === undefined) return true;
    if (typeof value === "string") return value.trim() === "";
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === "object") return Object.keys(value).length === 0;
    return false;
  }

  /**
   * Merge server data into the local preset without overwriting local values.
   * Empty local fields are completed from the server; local arrays remain the
   * source of truth, except that matching rules are merged field by field.
   */
  private _mergeServerIntoLocal(local: any, server: any, fieldName?: string): any {
    if (this._isBlankPresetField(local)) return this.deepClone(server);
    if (server === null || server === undefined) return this.deepClone(local);

    if (Array.isArray(local)) {
      if (!Array.isArray(server)) return this.deepClone(local);
      if (local.length === 0) return this.deepClone(server);
      if (fieldName !== "rules") return this.deepClone(local);

      const serverById = new Map<string, any>();
      server.forEach((rule: any) => {
        const id = String(rule && rule.id ? rule.id : "");
        if (id) serverById.set(id, rule);
      });
      return local.map((rule: any) => {
        const id = String(rule && rule.id ? rule.id : "");
        const serverRule = id ? serverById.get(id) : null;
        return serverRule
          ? this._mergeServerIntoLocal(rule, serverRule, "rule")
          : this.deepClone(rule);
      });
    }

    if (
      typeof local === "object" &&
      typeof server === "object" &&
      !Array.isArray(server)
    ) {
      const merged = this.deepClone(local);
      Object.keys(server).forEach((key) => {
        const localValue = local[key];
        const serverValue = server[key];
        if (
          !Object.prototype.hasOwnProperty.call(local, key) ||
          this._isBlankPresetField(localValue)
        ) {
          merged[key] = this.deepClone(serverValue);
        } else if (
          localValue &&
          serverValue &&
          typeof localValue === "object" &&
          typeof serverValue === "object"
        ) {
          merged[key] = this._mergeServerIntoLocal(
            localValue,
            serverValue,
            key
          );
        }
      });
      return merged;
    }

    return this.deepClone(local);
  }

  private async _loadPresetWithLocalPriority(
    name: string,
    auth: Auth | null,
    localPreset?: any
  ): Promise<any> {
    let serverPreset: any;
    try {
      serverPreset = await getPreset(
        this.plugin.settings.baseUrl,
        name,
        auth || undefined
      );
    } catch (err) {
      if (localPreset) return this.deepClone(localPreset);
      throw err;
    }

    if (!localPreset) return serverPreset;
    return this._mergeServerIntoLocal(localPreset, serverPreset, "preset");
  }

  async saveCurrentPreset(manual?: boolean): Promise<boolean> {
    if (this.saving) return false;
    if (!this.currentPreset) {
      if (manual) this.setStatus("没有加载的预设可保存", "warning", 3000);
      return false;
    }
    // sync values from DOM to currentPreset before validation
    try {
      this.syncEditorValues();
    } catch (e) {}

    if (
      typeof this.plugin.setPresetSourceMap === "function" &&
      this.currentPreset &&
      this.currentPreset.name
    ) {
      const m: Record<string, string> = {};
      const segMap: Record<string, any[]> = {};
      const ruleTextMap: Record<string, { top: string; bottom: string }> = {};
      const rs = Array.isArray(this.currentPreset.rules)
        ? this.currentPreset.rules
        : [];
      rs.forEach((r: any) => {
        const id = String((r && r.id) || "");
        if (!id) return;
        m[id] = String(
          this._segmentsToRaw(r.contentSegments) ?? r.contentRaw ?? ""
        );
        segMap[id] = r.contentSegments || [{ enabled: true, text: "" }];
        ruleTextMap[id] = {
          top: String(r.topText ?? ""),
          bottom: String(r.bottomText ?? ""),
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
    } catch (e) {}

    // Cache the save payload locally immediately, so presetStore always has the latest data.
    // This ensures that even if the re-fetch after save fails, the local cache is up-to-date.
    try {
      if (
        typeof (this.plugin as any).setPresetData === "function" &&
        this.currentPreset &&
        this.currentPreset.name
      ) {
        (this.plugin as any).setPresetData(
          this.currentPreset.name,
          presetToSave
        );
      }
    } catch (e) {}

    const expandFailures = this._lastExpandFailures || [];
    if (expandFailures.length > 0) {
      const msg =
        "引用展开失败（保留原文保存）: " +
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
    const inputs = this.rightContainer.querySelectorAll(
      "input,select,textarea,button"
    );
    inputs.forEach((el: any) => (el.disabled = true));
    try {
      const auth: Auth = (this.plugin as any)._buildAuth();
      const resp = await savePreset(
        this.plugin.settings.baseUrl,
        this.currentPreset.name,
        presetToSave,
        auth
      );
      const newName = (resp && resp.name) || this.currentPreset.name;
      const fresh = await getPreset(
        this.plugin.settings.baseUrl,
        newName,
        auth
      );

      const diffs = this._diffPresetContents(presetToSave, fresh);
      if (diffs.length > 0) {
        const msg =
          "服务器保存结果与本地展开内容不一致: " + diffs.slice(0, 3).join(", ");
        this.setStatus(msg, "warning", 5000);
      }

      // 保存当前规则的折叠状态，保存后恢复以保持 UI 一致
      const collapsedState = new Map<string, boolean>();
      if (this.currentPreset && Array.isArray(this.currentPreset.rules)) {
        for (const r of this.currentPreset.rules) {
          if (r.id != null) {
            collapsedState.set(String(r.id), !!r.collapsed);
          }
        }
      }

      await this.loadIntoEditor(fresh);

      // 恢复折叠状态
      if (
        collapsedState.size > 0 &&
        this.currentPreset &&
        Array.isArray(this.currentPreset.rules)
      ) {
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
        } catch (e) {}
      }
      this.setStatus("保存成功", "success", 3000);
      return true;
    } catch (err: any) {
      console.error("save error", err);
      const msg = err && err.message ? err.message : String(err);
      if (msg.indexOf("401") !== -1 || msg.indexOf("403") !== -1) {
        this.setStatus("认证失败，请检查设置", "error", 5000);
      } else {
        this.setStatus("保存失败: " + msg, "error", 5000);
      }
      return false;
    } finally {
      this.saving = false;
      inputs.forEach((el: any) => (el.disabled = false));
    }
  }

  maybeAutoSave() {
    if (!this.plugin.settings.autosaveOnChange) return;
    if (this.saving) return;
    if (!this.currentPreset) return;

    // 暂停自动保存以避免输入时频繁触发
    if (this.editingElements.size > 0) {
      this.setStatus("编辑中，自动保存已暂停", "info");
      return;
    }

    // sync DOM back to model before auto-save checks
    try {
      this.syncEditorValues();
    } catch (e) {}
    // 如果存在未完成的临时规则（id 以 rule- 开头且 content 为空），暂停自动保存
    const rules = this.currentPreset.rules || [];
    const hasIncompleteTmp = rules.some((r: any) => {
      if (!r || !r.id || !String(r.id).startsWith("rule-")) return false;
      const segments = this._getRuleSegments(r);
      const hasText = this._applyRuleTextInsertions(
        r,
        this._enabledSegmentsText(segments)
      ).trim();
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

  hasReferencedFilePath(path: string): boolean {
    const p = String(path || "");
    if (!p) return false;
    const refs = this.getReferencedFilePaths();
    return refs.includes(p);
  }

  getReferencedFilePaths(): string[] {
    const preset = this.currentPreset;
    if (!preset || !Array.isArray(preset.rules)) return [];
    const sourcePath = (() => {
      try {
        const f = (this.app as any)?.workspace?.getActiveFile?.();
        return f && f.path ? String(f.path) : "";
      } catch (e) {
        return "";
      }
    })();
    const out: string[] = [];
    const seen = new Set<string>();
    for (const r of preset.rules) {
      const segments = this._getRuleSegments(r);
      const raw = this._applyRuleTextInsertions(
        r,
        this._segmentsToRaw(segments)
      );
      if (raw.indexOf("[[") < 0) continue;
      const refs = extractWikiRefs(raw);
      if (refs.length === 0) continue;
      for (const ref of refs) {
        const f = resolveFile(this.app as any, ref.filePart, sourcePath);
        const p = f && f.path ? String(f.path) : "";
        if (!p) continue;
        if (seen.has(p)) continue;
        seen.add(p);
        out.push(p);
      }
    }
    return out;
  }

  async autoSaveOnReferencedChange(): Promise<boolean> {
    if (!this.plugin.settings.autosaveOnChange) return false;
    if (this.saving) return false;
    if (!this.currentPreset) return false;
    if (this.editingElements.size > 0) {
      this.setStatus("编辑中，自动保存已暂停", "info");
      return false;
    }
    try {
      this.syncEditorValues();
    } catch (e) {}
    const rules = this.currentPreset.rules || [];
    const hasIncompleteTmp = rules.some((r: any) => {
      if (!r || !r.id || !String(r.id).startsWith("rule-")) return false;
      const segments = this._getRuleSegments(r);
      const hasText = this._applyRuleTextInsertions(
        r,
        this._enabledSegmentsText(segments)
      ).trim();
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
    } catch (e) {
      console.error("autosave error", e);
      this.setStatus("自动保存失败", "error");
      return false;
    }
  }

  renderRules(scrollToId?: string) {
    if (!this.rulesContainer) return;
    if (this._resizeObservers.length > 0) {
      this._resizeObservers.forEach((ro) => {
        try {
          ro.disconnect();
        } catch (e) {}
      });
      this._resizeObservers = [];
    }
    this.editingElements.clear();
    this.rulesContainer.innerHTML = "";
    if (!this.currentPreset || !Array.isArray(this.currentPreset.rules)) return;

    let draggedRule: any | null = null;
    let draggedRuleCard: HTMLElement | null = null;
    const clearRuleDropFeedback = () => {
      this.rulesContainer
        .querySelectorAll(
          ".rule-card-drag-over, .rule-card-drop-before, .rule-card-drop-after"
        )
        .forEach((element: Element) => {
          element.classList.remove(
            "rule-card-drag-over",
            "rule-card-drop-before",
            "rule-card-drop-after"
          );
        });
    };
    const clearRuleDragFeedback = () => {
      clearRuleDropFeedback();
      this.rulesContainer
        .querySelectorAll(".rule-card-dragging")
        .forEach((element: Element) => {
          element.classList.remove("rule-card-dragging");
        });
    };

    this.currentPreset.rules.forEach((rule: any, idx: number) => {
      // 确保规则有 collapsed 状态
      if (rule.collapsed === undefined) {
        rule.collapsed = true;
      }
      const card: any = this.rulesContainer.createDiv({ cls: "rule-card" });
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

      const header: any = card.createDiv({ cls: "rule-card-header" });
      const dragHandle: any = header.createEl("span", {
        cls: "rule-drag-handle",
        text: "⠿",
      });
      dragHandle.title = "拖拽调整规则顺序";
      dragHandle.setAttribute("aria-label", "拖拽调整规则顺序");
      dragHandle.draggable = true;
      dragHandle.addEventListener("dragstart", (event: DragEvent) => {
        draggedRule = rule;
        draggedRuleCard = card;
        card.classList.add("rule-card-dragging");
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = "move";
          try {
            event.dataTransfer.setData("text/plain", String(rule.id || ""));
          } catch (e) {}
        }
      });
      dragHandle.addEventListener("dragend", () => {
        clearRuleDragFeedback();
        draggedRule = null;
        draggedRuleCard = null;
      });
      card.addEventListener("dragover", (event: DragEvent) => {
        if (!draggedRule || !draggedRuleCard || draggedRuleCard === card) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const bounds = card.getBoundingClientRect();
        const dropBefore = event.clientY < bounds.top + bounds.height / 2;
        clearRuleDropFeedback();
        card.classList.add("rule-card-drag-over");
        card.classList.toggle("rule-card-drop-before", dropBefore);
        card.classList.toggle("rule-card-drop-after", !dropBefore);
      });
      card.addEventListener("dragleave", (event: DragEvent) => {
        const relatedTarget = event.relatedTarget;
        if (relatedTarget instanceof Node && card.contains(relatedTarget)) return;
        card.classList.remove(
          "rule-card-drag-over",
          "rule-card-drop-before",
          "rule-card-drop-after"
        );
      });
      card.addEventListener("drop", (event: DragEvent) => {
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
        const adjustedIndex =
          insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;

        clearRuleDragFeedback();
        draggedRule = null;
        draggedRuleCard = null;
        if (
          sourceIndex < 0 ||
          targetIndex < 0 ||
          sourceIndex === adjustedIndex
        ) {
          return;
        }

        const [movedRule] = rules.splice(sourceIndex, 1);
        rules.splice(adjustedIndex, 0, movedRule);
        this.renderRules(movedRule.id);
        this.maybeAutoSave();
      });

      const enabledCheckbox: any = header.createEl("input");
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
      const collapseBtn: any = header.createEl("button", {
        cls: "collapse-btn",
      });
      collapseBtn.textContent = rule.collapsed ? "▶" : "▼";
      collapseBtn.title = rule.collapsed ? "展开规则" : "收起规则";
      collapseBtn.setAttribute(
        "aria-label",
        rule.collapsed ? "展开规则" : "收起规则"
      );
      collapseBtn.addEventListener("click", () => {
        const targetCollapsed = !rule.collapsed;
        if (!targetCollapsed) {
          // 如果要展开当前规则，先收起其他所有规则
          if (this.currentPreset && Array.isArray(this.currentPreset.rules)) {
            this.currentPreset.rules.forEach((r: any) => (r.collapsed = true));
          }
        }
        rule.collapsed = targetCollapsed;
        this.renderRules(targetCollapsed ? undefined : rule.id);
      });

      const titleInput: any = header.createEl("input");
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

      const boundaryInline: any = header.createDiv({
        cls: "rule-boundary-inline",
      });
      const topTextInput: any = boundaryInline.createEl("input");
      topTextInput.type = "text";
      topTextInput.classList.add("rule-top-text-input");
      topTextInput.placeholder = "顶部内容";
      topTextInput.title = "规则顶部内容";
      topTextInput.value = String(rule.topText ?? "");
      topTextInput.addEventListener("input", () => {
        rule.topText = String(topTextInput.value ?? "");
      });
      topTextInput.addEventListener("focus", () => {
        this.editingElements.add(topTextInput);
      });
      topTextInput.addEventListener("blur", () => {
        this.editingElements.delete(topTextInput);
      });

      const bottomTextInput: any = boundaryInline.createEl("input");
      bottomTextInput.type = "text";
      bottomTextInput.classList.add("rule-bottom-text-input");
      bottomTextInput.placeholder = "底部内容";
      bottomTextInput.title = "规则底部内容";
      bottomTextInput.value = String(rule.bottomText ?? "");
      bottomTextInput.addEventListener("input", () => {
        rule.bottomText = String(bottomTextInput.value ?? "");
      });
      bottomTextInput.addEventListener("focus", () => {
        this.editingElements.add(bottomTextInput);
      });
      bottomTextInput.addEventListener("blur", () => {
        this.editingElements.delete(bottomTextInput);
      });

      // 1. 类型 (Type) - 移动到 Header
      const typeSelect: any = header.createEl("select");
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

      const deleteBtn: any = header.createEl("button", {
        cls: "delete-btn",
        text: "×",
      });
      deleteBtn.title = "删除规则";
      deleteBtn.setAttribute("aria-label", "删除规则");

      deleteBtn.addEventListener("click", () => {
        if (!this.currentPreset) return;
        if (
          !(window as any).confirm(
            `确定删除规则 "${rule.name || rule.id}" 吗？`
          )
        )
          return;

        try {
          const presetName = String(
            this.currentPreset && this.currentPreset.name
              ? this.currentPreset.name
              : ""
          );
          const rid = String(rule && rule.id ? rule.id : "");
          if (
            presetName &&
            rid &&
            typeof (this.plugin as any).getPresetSourceMap === "function" &&
            typeof (this.plugin as any).setPresetSourceMap === "function"
          ) {
            const m: Record<string, string> = Object.assign(
              {},
              (this.plugin as any).getPresetSourceMap(presetName) || {}
            );
            if (Object.prototype.hasOwnProperty.call(m, rid)) {
              delete m[rid];
              (this.plugin as any).setPresetSourceMap(presetName, m);
            }
          }
          // Also clean up presetSegmentsStore and presetRuleTextStore
          if (
            presetName &&
            rid &&
            typeof (this.plugin as any).getPresetSegmentsMap === "function" &&
            typeof (this.plugin as any).setPresetSegmentsMap === "function"
          ) {
            const segMap: Record<string, any[]> = Object.assign(
              {},
              (this.plugin as any).getPresetSegmentsMap(presetName) || {}
            );
            if (Object.prototype.hasOwnProperty.call(segMap, rid)) {
              delete segMap[rid];
              (this.plugin as any).setPresetSegmentsMap(presetName, segMap);
            }
          }
          if (
            presetName &&
            rid &&
            typeof (this.plugin as any).getPresetRuleTextMap === "function" &&
            typeof (this.plugin as any).setPresetRuleTextMap === "function"
          ) {
            const ruleTextMap: Record<string, { top: string; bottom: string }> =
              Object.assign(
                {},
                (this.plugin as any).getPresetRuleTextMap(presetName) || {}
              );
            if (Object.prototype.hasOwnProperty.call(ruleTextMap, rid)) {
              delete ruleTextMap[rid];
              (this.plugin as any).setPresetRuleTextMap(presetName, ruleTextMap);
            }
          }
        } catch (e) {}

        this.currentPreset.rules = this.currentPreset.rules.filter(
          (r: any) => r.id !== rule.id
        );
        this.renderRules();
        this.maybeAutoSave();
      });

      const body: any = card.createDiv({ cls: "rule-card-body" });

      // --- 顶部控制行 (角色, [位置/目标] 或 [深度]) ---
      const settingsSection: any = body.createDiv({
        cls: "rule-section rule-settings-section",
      });
      const controlRow: any = settingsSection.createDiv({
        cls: "rule-fields-grid",
      });

      // 2. 角色 (Role) - 仅在非 embed 类型时显示
      if (typeSelect.value !== "embed") {
        const roleSelect: any = controlRow.createEl("select");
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
        const targetSelect: any = controlRow.createEl("select");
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
        const posSelect: any = controlRow.createEl("select");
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
      } else if (typeSelect.value === "depth") {
        // 3. 深度 (Depth)
        const depthInput: any = controlRow.createEl("input");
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

      const modeBtn: any = controlRow.createEl("button", {
        cls: "mode-toggle-btn rule-mode-toggle",
        text: this.editMode === "source" ? "阅览" : "源码",
      });
      modeBtn.title =
        this.editMode === "source" ? "切换到阅览模式" : "切换到源码模式";
      modeBtn.setAttribute(
        "aria-label",
        this.editMode === "source" ? "切换到阅览模式" : "切换到源码模式"
      );
      modeBtn.addEventListener("click", () => {
        this.editMode = this.editMode === "source" ? "preview" : "source";
        this.renderRules(rule.id);
      });

      // --- 内容段标签页（源码/阅览模式）---
      const contentSection: any = body.createDiv({
        cls: "rule-section rule-content-section",
      });
      const segTabContainer: any = contentSection.createDiv({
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
      const tabBar: any = segTabContainer.createDiv({
        cls: "segments-tab-bar",
      });
      let draggedSegment: any | null = null;
      let draggedTab: HTMLElement | null = null;
      const clearSegmentDropFeedback = () => {
        tabBar
          .querySelectorAll(
            ".segment-tab-drag-over, .segment-tab-drop-before, .segment-tab-drop-after"
          )
          .forEach((element: Element) => {
            element.classList.remove(
              "segment-tab-drag-over",
              "segment-tab-drop-before",
              "segment-tab-drop-after"
            );
          });
      };
      const clearSegmentDragFeedback = () => {
        clearSegmentDropFeedback();
        tabBar
          .querySelectorAll(".segment-tab-dragging")
          .forEach((element: Element) => {
            element.classList.remove("segment-tab-dragging");
          });
      };
      const isSegmentTabInteractiveTarget = (target: EventTarget | null) =>
        target instanceof Element && !!target.closest("input, button");

      // 每个段的标签
      segList.forEach((seg: any, segIdx: number) => {
        const isActive = segIdx === rule._activeSegIdx;
        const tab: any = tabBar.createDiv({
          cls: `segment-tab${isActive ? " active" : ""}`,
        });
        if (!seg.enabled) {
          tab.classList.add("segment-disabled");
        }
        tab.dataset.segmentIndex = String(segIdx);
        tab.draggable = true;
        tab.addEventListener("dragstart", (event: DragEvent) => {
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
            } catch (e) {}
          }
        });
        tab.addEventListener("dragover", (event: DragEvent) => {
          if (!draggedSegment || !draggedTab || draggedTab === tab) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          const bounds = tab.getBoundingClientRect();
          const dropBefore = event.clientY < bounds.top + bounds.height / 2;
          clearSegmentDropFeedback();
          tab.classList.add("segment-tab-drag-over");
          tab.classList.toggle("segment-tab-drop-before", dropBefore);
          tab.classList.toggle("segment-tab-drop-after", !dropBefore);
        });
        tab.addEventListener("dragleave", (event: DragEvent) => {
          const relatedTarget = event.relatedTarget;
          if (relatedTarget instanceof Node && tab.contains(relatedTarget)) return;
          tab.classList.remove(
            "segment-tab-drag-over",
            "segment-tab-drop-before",
            "segment-tab-drop-after"
          );
        });
        tab.addEventListener("drop", (event: DragEvent) => {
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
          const adjustedIndex =
            insertionIndex > sourceIndex ? insertionIndex - 1 : insertionIndex;

          clearSegmentDragFeedback();
          draggedSegment = null;
          draggedTab = null;
          if (
            sourceIndex < 0 ||
            targetIndex < 0 ||
            sourceIndex === adjustedIndex
          ) {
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
        const tabLabel: any = tab.createEl("span", {
          cls: "segment-tab-label",
          text: seg.name ? seg.name : `内容段${segIdx + 1}`,
        });
        tabLabel.title = "双击编辑标签名称";
        // 区分单击（切换标签）和双击（编辑名称）
        let clickTimer: number | null = null;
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
        tabLabel.addEventListener("dblclick", (e: Event) => {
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
          input.addEventListener("keydown", (ke: KeyboardEvent) => {
            ke.stopPropagation();
            if (ke.key === "Enter") {
              ke.preventDefault();
              finishEdit();
            } else if (ke.key === "Escape") {
              ke.preventDefault();
              cancelEdit();
            }
          });

          tabLabel.replaceWith(input);
          input.focus();
          input.select();
        });

        // 启用/禁用勾选框
        const tabChk: any = tab.createEl("input");
        tabChk.type = "checkbox";
        tabChk.checked = !!seg.enabled;
        tabChk.classList.add("segment-tab-checkbox");
        tabChk.title = seg.enabled ? "已启用" : "已禁用";
        tabChk.addEventListener("change", (e: Event) => {
          e.stopPropagation();
          seg.enabled = tabChk.checked;
          // 更新阅览区
          const viewArea = card.querySelector(
            "textarea.rule-content-view"
          ) as HTMLTextAreaElement;
          if (viewArea) {
            const allSegs = this._getRuleSegments(rule);
            viewArea.value = this._enabledSegmentsText(allSegs);
          }
          this.maybeAutoSave();
        });

        // 删除按钮
        const tabDel: any = tab.createEl("button", {
          cls: "segment-tab-delete",
          text: "×",
        });
        tabDel.title = "删除此内容段";
        tabDel.addEventListener("click", (e: Event) => {
          e.stopPropagation();
          if ((window as any).confirm(`确定删除内容段 ${segIdx + 1} 吗？`)) {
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
      const addSegBtn: any = tabBar.createEl("button", {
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
      const editorArea: any = segTabContainer.createDiv({
        cls: "segment-editor-area",
      });
      if (this.editMode !== "source") editorArea.style.display = "none";
      const segTextarea: any = editorArea.createEl("textarea");
      segTextarea.classList.add("segment-textarea");
      segTextarea.value = String(activeSeg ? activeSeg.text ?? "" : "");
      segTextarea.placeholder = activeSeg ? `内容段 ${activeIdx + 1}` : "";
      segTextarea.style.height = rule.height || "180px";
      segTextarea.addEventListener("input", () => {
        if (
          Array.isArray(rule.contentSegments) &&
          rule.contentSegments[activeIdx]
        ) {
          rule.contentSegments[activeIdx].text = segTextarea.value;
        }
        // 更新阅览区
        const viewArea = card.querySelector(
          "textarea.rule-content-view"
        ) as HTMLTextAreaElement;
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
        new WikiLinkTextareaSuggest(
          this.app,
          segTextarea as HTMLTextAreaElement
        );
      } catch (e) {}

      // --- 阅览模式（展开 Wiki 引用显示实际内容）---
      const viewRow: any =
        this.editMode === "preview"
          ? segTabContainer.createDiv({ cls: "form-row" })
          : body.createDiv({ cls: "form-row" });
      if (this.editMode !== "preview") viewRow.style.display = "none";
      const viewArea: any = viewRow.createEl("textarea");
      viewArea.classList.add("rule-content-view");
      const allSegs = this._getRuleSegments(rule);
      const rawPreviewText = this._applyRuleTextInsertions(
        rule,
        this._enabledSegmentsText(allSegs)
      );
      viewArea.value = rawPreviewText;
      viewArea.placeholder = "阅览（服务器，仅启用段）";
      viewArea.style.width = "100%";
      viewArea.style.height = rule.height || "180px";
      viewArea.readOnly = true;

      // 在阅读模式下异步展开 Wiki 引用
      if (this.editMode === "preview" && rawPreviewText.indexOf("[[") >= 0) {
        const sourcePath = (() => {
          try {
            const f = (this.app as any)?.workspace?.getActiveFile?.();
            return f && f.path ? String(f.path) : "";
          } catch (e) {
            return "";
          }
        })();
        const memo = new Map<string, Promise<any>>();
        this._expandRawContent(rawPreviewText, memo, sourcePath)
          .then((expanded: string) => {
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
    if (!this.currentPreset) return;
    // try {
    //   this.currentPreset.name = String(this.nameInput?.value || '').trim();
    // } catch (e) {}
    try {
      this.currentPreset.description = String(this.descInput?.value || "");
    } catch (e) {}
    try {
      this.currentPreset.placeholderAllowlist = this._parsePlaceholderAllowlist(
        this.placeholderAllowlistInput?.value || ""
      );
    } catch (e) {}
    this.currentPreset.rules = this.currentPreset.rules || [];
    if (!this.rulesContainer) return;
    const cards = Array.from(
      this.rulesContainer.querySelectorAll(".rule-card")
    );
    cards.forEach((card: any) => {
      const ruleId = (card.dataset && card.dataset.ruleId) || "";
      if (!ruleId) return;
      const rule = (this.currentPreset.rules || []).find(
        (r: any) => r && r.id === ruleId
      );
      if (!rule) return;
      const header = card.querySelector(".rule-card-header");
      if (!header) return;
      const chk = header.querySelector(
        "input[type=checkbox]"
      ) as HTMLInputElement;
      if (chk) rule.enabled = !!chk.checked;
      const title = header.querySelector(
        "input[type=text]"
      ) as HTMLInputElement;
      if (title) rule.name = String(title.value || "").trim();
      const body = card.querySelector(".rule-card-body");
      if (!body) return;
      // Get type from header
      const typeSelect = header.querySelector(
        "select.rule-type-select"
      ) as HTMLSelectElement;
      if (typeSelect) {
        const typeVal = typeSelect.value;
        if (typeVal) rule.type = typeVal;
      }

      if (rule.type === "relative") {
        rule.content = rule.content || {};
        rule.content.role =
          (
            body.querySelector("select.rule-role-select") as HTMLSelectElement
          )?.value ||
          (rule.content && rule.content.role) ||
          "system";
        rule.target =
          (
            body.querySelector("select.rule-target-select") as HTMLSelectElement
          )?.value ||
          rule.target ||
          "system";
        rule.position =
          (
            body.querySelector(
              "select.rule-position-select"
            ) as HTMLSelectElement
          )?.value ||
          rule.position ||
          "before";
      } else if (rule.type === "embed") {
        rule.target =
          (
            body.querySelector("select.rule-target-select") as HTMLSelectElement
          )?.value ||
          rule.target ||
          "system";
        rule.position =
          (
            body.querySelector(
              "select.rule-position-select"
            ) as HTMLSelectElement
          )?.value ||
          rule.position ||
          "before";
        // embed 类型保留原有 role 值
        rule.content = rule.content || {};
        if (!rule.content.role) {
          rule.content.role = "system";
        }
      } else if (rule.type === "depth") {
        const depthInput = body.querySelector(
          "input.rule-depth-input"
        ) as HTMLInputElement;
        if (depthInput) {
          const d = parseInt(depthInput.value || "1", 10);
          rule.depth = isNaN(d) ? rule.depth || 1 : Math.max(1, d);
        }
        rule.content = rule.content || {};
        rule.content.role =
          (
            body.querySelector("select.rule-role-select") as HTMLSelectElement
          )?.value ||
          (rule.content && rule.content.role) ||
          "system";
      }
      const topTextInput = card.querySelector(
        "input.rule-top-text-input"
      ) as HTMLInputElement;
      if (topTextInput) rule.topText = String(topTextInput.value ?? "");
      const bottomTextInput = card.querySelector(
        "input.rule-bottom-text-input"
      ) as HTMLInputElement;
      if (bottomTextInput) {
        rule.bottomText = String(bottomTextInput.value ?? "");
      }
      // 从内容段标签页同步到 contentSegments 和 contentRaw
      const activeTextarea = body.querySelector(
        "textarea.segment-textarea"
      ) as HTMLTextAreaElement;
      const tabCheckboxes = body.querySelectorAll(
        "input.segment-tab-checkbox"
      ) as NodeListOf<HTMLInputElement>;
      if (tabCheckboxes.length > 0) {
        if (!Array.isArray(rule.contentSegments)) {
          rule.contentSegments = this._getRuleSegments(rule);
        }
        // 同步选中段的内容
        if (
          activeTextarea &&
          rule._activeSegIdx != null &&
          rule.contentSegments[rule._activeSegIdx]
        ) {
          rule.contentSegments[rule._activeSegIdx].text = activeTextarea.value;
        }
        // 同步所有段的启用状态
        rule.contentSegments.forEach((seg: any, i: number) => {
          if (tabCheckboxes[i]) {
            seg.enabled = tabCheckboxes[i].checked;
          }
        });
        // 更新 contentRaw（所有段的拼接）
        rule.contentRaw = this._segmentsToRaw(rule.contentSegments);
      }
    });
  }

  setStatus(s: string, cls?: string, timeout: number = 0) {
    if (!this.statusEl) return;
    this.statusEl.textContent = s;
    if (s) {
      try {
        this.statusEl.style.display = "block";
      } catch (e) {}
      this.statusEl.className = cls ? `status ${cls}` : "status";
      if (timeout > 0) {
        setTimeout(() => {
          if (this.statusEl.textContent === s) {
            this.setStatus("", "");
          }
        }, timeout);
      }
    } else {
      try {
        this.statusEl.style.display = "none";
      } catch (e) {}
      this.statusEl.className = "status";
    }
  }

  private async _expandRawContent(
    raw: string,
    memo: Map<string, Promise<any>>,
    sourcePath: string
  ): Promise<string> {
    const txt = String(raw ?? "");
    if (txt.indexOf("[[") < 0) return txt;
    const refs = extractWikiRefs(txt);
    if (refs.length === 0) return txt;
    let out = "";
    let last = 0;
    for (const ref of refs) {
      out += String(txt || "").slice(last, ref.start);
      let replacement: string | null = null;
      try {
        replacement = await readWikiRefContent(
          this.app as any,
          ref.inner,
          sourcePath,
          memo,
          { includeHeadingLine: true }
        );
      } catch (e) {
        replacement = null;
      }
      if (replacement == null) out += ref.full;
      else out += replacement;
      last = ref.end;
    }
    out += String(txt || "").slice(last);
    return out;
  }

  private _getLegacyRuleNameInsertions(
    rule: any
  ): { top: string; bottom: string } | null {
    const name = String(rule?.name ?? "");
    const match = name.match(/"([^"]*)"/);
    if (!match) return null;

    const quotedText = match[1].trim();
    const separatorIndex = quotedText.indexOf("|");
    const top = (
      separatorIndex >= 0
        ? quotedText.slice(0, separatorIndex)
        : quotedText
    ).trim();
    const bottom = (
      separatorIndex >= 0 ? quotedText.slice(separatorIndex + 1) : ""
    ).trim();

    return top || bottom ? { top, bottom } : null;
  }

  private _removeLegacyRuleTextFromName(name: any): string {
    const originalName = String(name ?? "").trim();
    const cleanedName = originalName
      .replace(/"[^"]*"/, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    return cleanedName || originalName;
  }

  private _stripRuleTextInsertions(rule: any, content: string): string {
    const { top, bottom } = this._getRuleTextInsertions(rule);
    let source = String(content ?? "");

    if (top && source.startsWith(top)) {
      source = source.slice(top.length);
      if (source.startsWith("\n")) source = source.slice(1);
    }
    if (bottom && source.endsWith(bottom)) {
      source = source.slice(0, -bottom.length);
      if (source.endsWith("\n")) source = source.slice(0, -1);
    }

    return source;
  }

  private _getRuleTextInsertions(rule: any): {
    top: string;
    bottom: string;
  } {
    return {
      top: String(rule?.topText ?? "").trim(),
      bottom: String(rule?.bottomText ?? "").trim(),
    };
  }

  private _applyRuleTextInsertions(rule: any, content: string): string {
    const { top, bottom } = this._getRuleTextInsertions(rule);
    return [top, String(content ?? ""), bottom]
      .filter((line) => line !== "")
      .join("\n");
  }

  private _segmentsToRaw(segments: any[]): string {
    return (segments || [])
      .map((s: any) => String(s.text ?? ""))
      .filter((t) => t !== "")
      .join("\n\n");
  }

  private _enabledSegmentsText(segments: any[]): string {
    return (segments || [])
      .filter((s: any) => s.enabled)
      .map((s: any) => String(s.text ?? ""))
      .filter((t) => t !== "")
      .join("\n\n");
  }

  private _getRuleSegments(rule: any): any[] {
    if (
      Array.isArray(rule.contentSegments) &&
      rule.contentSegments.length > 0
    ) {
      // Backward compatibility: ensure every segment has a `name` field
      rule.contentSegments.forEach((seg: any, i: number) => {
        if (seg.name === undefined) seg.name = "";
      });
      return rule.contentSegments;
    }
    // Legacy: create from contentRaw
    return [
      {
        enabled: true,
        name: "",
        text: String(
          rule.contentRaw ?? (rule.content && rule.content.content) ?? ""
        ),
      },
    ];
  }

  async loadIntoEditor(preset: any) {
    this.currentPreset = this.deepClone(preset);

    const localSource: Record<string, string> = (() => {
      try {
        if (!this.currentPreset || !this.currentPreset.name) return {};
        if (typeof (this.plugin as any).getPresetSourceMap !== "function")
          return {};
        return (
          (this.plugin as any).getPresetSourceMap(this.currentPreset.name) || {}
        );
      } catch (e) {
        return {};
      }
    })();

    const localSegments: Record<string, any[]> = (() => {
      try {
        if (!this.currentPreset || !this.currentPreset.name) return {};
        if (typeof (this.plugin as any).getPresetSegmentsMap !== "function")
          return {};
        return (
          (this.plugin as any).getPresetSegmentsMap(this.currentPreset.name) ||
          {}
        );
      } catch (e) {
        return {};
      }
    })();

    const localRuleTexts: Record<string, { top: string; bottom: string }> =
      (() => {
        try {
          if (!this.currentPreset || !this.currentPreset.name) return {};
          if (typeof (this.plugin as any).getPresetRuleTextMap !== "function") {
            return {};
          }
          return (
            (this.plugin as any).getPresetRuleTextMap(this.currentPreset.name) ||
            {}
          );
        } catch (e) {
          return {};
        }
      })();

    const rules =
      this.currentPreset && Array.isArray(this.currentPreset.rules)
        ? this.currentPreset.rules
        : [];
    const serverIds = new Set(rules.map((r: any) => String((r && r.id) || "")));
    const nextSource: Record<string, string> = Object.assign(
      {},
      localSource || {}
    );
    const conflictRuleIds: string[] = [];

    const sourcePath = (() => {
      try {
        const f = (this.app as any)?.workspace?.getActiveFile?.();
        return f && f.path ? String(f.path) : "";
      } catch (e) {
        return "";
      }
    })();
    const memo = new Map<string, Promise<any>>();

    for (const r of rules) {
      if (!r) continue;
      if (!r.content || typeof r.content !== "object")
        r.content = { role: "system", content: "" };
      const rid = String(r.id || "");
      const localRaw =
        rid && Object.prototype.hasOwnProperty.call(localSource, rid)
          ? String(localSource[rid] ?? "")
          : "";
      const localHasRefs =
        localRaw !== "" && extractWikiRefs(localRaw).length > 0;
      const serverContent = String((r.content && r.content.content) ?? "");
      const storedRuleText = rid ? localRuleTexts[rid] : null;
      if (storedRuleText && typeof storedRuleText === "object") {
        r.topText = String(storedRuleText.top ?? "");
        r.bottomText = String(storedRuleText.bottom ?? "");
      } else {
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
      const compareHasRefs =
        compareContent !== "" && extractWikiRefs(compareContent).length > 0;

      if (compareHasRefs) {
        const expandedLocal = await this._expandRawContent(
          compareContent,
          memo,
          sourcePath
        );
        if (expandedLocal !== serverContent) conflictRuleIds.push(rid);
      }
      // 始终存储完整原文（含禁用段）到本地缓存
      if (localHasRefs) {
        nextSource[rid] = localRaw;
      } else {
        nextSource[rid] = this._stripRuleTextInsertions(r, serverContent);
      }
      r.contentRaw = String(nextSource[rid] ?? serverContent);
      delete r.content.raw;

      // 迁移到 contentSegments 模型（优先从本地存储恢复）
      if (!Array.isArray(r.contentSegments) || r.contentSegments.length === 0) {
        const stored = rid ? localSegments[rid] : null;
        if (Array.isArray(stored) && stored.length > 0) {
          r.contentSegments = stored;
        } else {
          r.contentSegments = [{ enabled: true, text: r.contentRaw || "" }];
        }
      }
    }

    const missingIds = Object.keys(localSource || {}).filter(
      (rid) => rid && !serverIds.has(String(rid))
    );
    const missingWithRefs: string[] = [];
    const missingNoRefs: string[] = [];
    missingIds.forEach((rid) => {
      const raw = String(localSource[rid] ?? "");
      if (raw !== "" && extractWikiRefs(raw).length > 0)
        missingWithRefs.push(rid);
      else missingNoRefs.push(rid);
    });
    missingNoRefs.forEach((rid) => {
      delete nextSource[rid];
    });

    if (missingWithRefs.length > 0) {
      const ok = (window as any).confirm(
        `检测到本地源码包含服务器缺失的规则 ${missingWithRefs.length} 条，是否添加到当前预设（待保存）？`
      );
      if (ok) {
        missingWithRefs.forEach((rid) => {
          const src = String(localSource[rid] ?? "");
          const newRule: any = {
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
          const byId: Record<string, any> = {};
          rules.forEach((r: any) => {
            const id = String((r && r.id) || "");
            if (!id) return;
            byId[id] = r;
          });
          const merged: any[] = [];
          const used = new Set<string>();
          localOrder.forEach((rid) => {
            const r = byId[String(rid)];
            if (!r) return;
            merged.push(r);
            used.add(String(rid));
          });
          rules.forEach((r: any) => {
            const id = String((r && r.id) || "");
            if (!id || used.has(id)) return;
            merged.push(r);
          });
          rules.length = 0;
          rules.push(...merged);
        }
      }
    }

    if (
      typeof (this.plugin as any).setPresetSourceMap === "function" &&
      this.currentPreset &&
      this.currentPreset.name
    ) {
      (this.plugin as any).setPresetSourceMap(
        this.currentPreset.name,
        nextSource
      );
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
      if (
        typeof (this.plugin as any).setPresetData === "function" &&
        preset &&
        preset.name
      ) {
        (this.plugin as any).setPresetData(preset.name, preset);
      }
    } catch (e) {}

    if (this.nameInput) this.nameInput.value = this.currentPreset.name || "";
    if (this.descInput)
      this.descInput.value = this.currentPreset.description || "";
    if (this.placeholderAllowlistInput) {
      this.placeholderAllowlistInput.value = this._formatPlaceholderAllowlist(
        this.currentPreset.placeholderAllowlist
      );
    }
    this.renderRules();
    try {
      if (
        typeof (this.plugin as any).resetReferencedChangeState === "function"
      ) {
        (this.plugin as any).resetReferencedChangeState();
      }
    } catch (e) {}
  }

  private _applyViewFromPreset(preset: any) {
    try {
      if (!this.currentPreset || !this.rulesContainer) return;
      if (!preset || !Array.isArray(preset.rules)) return;
      const byId: Record<string, string> = {};
      for (const r of preset.rules) {
        const rid = String((r && r.id) || "");
        if (!rid) continue;
        const txt = String((r && r.content && r.content.content) ?? "");
        byId[rid] = txt;
      }
      for (const r of this.currentPreset.rules || []) {
        const rid = String((r && r.id) || "");
        if (!rid) continue;
        if (!r.content || typeof r.content !== "object")
          r.content = { role: "system", content: "" };
        if (Object.prototype.hasOwnProperty.call(byId, rid)) {
          r.content.content = byId[rid];
        }
      }
      const cards = Array.from(
        this.rulesContainer.querySelectorAll(".rule-card")
      );
      cards.forEach((card: any) => {
        const rid = String((card && card.dataset && card.dataset.ruleId) || "");
        if (!rid) return;
        const view = card.querySelector(
          "textarea.rule-content-view"
        ) as HTMLTextAreaElement;
        if (!view) return;
        if (Object.prototype.hasOwnProperty.call(byId, rid)) {
          view.value = byId[rid];
        }
      });
    } catch (e) {}
  }

  private _diffPresetContents(a: any, b: any): string[] {
    try {
      const diffs: string[] = [];
      const ar = Array.isArray(a && a.rules) ? a.rules : [];
      const br = Array.isArray(b && b.rules) ? b.rules : [];
      const amap: Record<string, string> = {};
      const bmap: Record<string, string> = {};
      ar.forEach((r: any) => {
        const id = String((r && r.id) || "");
        if (!id) return;
        amap[id] = String((r && r.content && r.content.content) ?? "");
      });
      br.forEach((r: any) => {
        const id = String((r && r.id) || "");
        if (!id) return;
        bmap[id] = String((r && r.content && r.content.content) ?? "");
      });
      const ids = new Set<string>([...Object.keys(amap), ...Object.keys(bmap)]);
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
      if (
        String((a && a.description) ?? "") !==
        String((b && b.description) ?? "")
      )
        diffs.push("描述不同");
      if (
        JSON.stringify(this._normalizePlaceholderAllowlist(a?.placeholderAllowlist)) !==
        JSON.stringify(this._normalizePlaceholderAllowlist(b?.placeholderAllowlist))
      ) {
        diffs.push("占位符白名单不同");
      }
      return diffs;
    } catch (e) {
      return [];
    }
  }

  private _normalizePresetForCompare(preset: any): any {
    try {
      const cloned = this.deepClone(preset);
      if (!cloned || !Array.isArray(cloned.rules)) return cloned;
      for (const r of cloned.rules) {
        if (!r) continue;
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
    } catch (e) {
      return preset;
    }
  }

  private _hasUnsavedLocalChanges(): boolean {
    if (!this.currentPreset || !this.lastSavedPreset) return false;
    try {
      return (
        JSON.stringify(this._normalizePresetForCompare(this.currentPreset)) !==
        JSON.stringify(this._normalizePresetForCompare(this.lastSavedPreset))
      );
    } catch (e) {
      return false;
    }
  }

  private async _buildPresetForSave(preset: any): Promise<any> {
    const cloned = this.deepClone(preset);
    if (!cloned) return cloned;

    cloned.placeholderAllowlist = this._normalizePlaceholderAllowlist(
      cloned.placeholderAllowlist
    );
    if (!Array.isArray(cloned.rules)) return cloned;

    const sourcePath = (() => {
      try {
        const f = (this.app as any)?.workspace?.getActiveFile?.();
        return f && f.path ? String(f.path) : "";
      } catch (e) {
        return "";
      }
    })();
    const memo = new Map<string, Promise<any>>();
    const failed: string[] = [];

    for (const r of cloned.rules) {
      if (!r) continue;
      delete r.collapsed;
      delete r.height;
      delete r._activeSegIdx;
      if (!r.content || typeof r.content !== "object") {
        delete r.contentSegments;
        continue;
      }
      // 使用启用段的文本（过滤掉禁用的段），并附加规则顶部与底部内容
      const sourceRaw =
        this._enabledSegmentsText(r.contentSegments) ||
        String(r.contentRaw ?? r.content.content ?? "");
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
        let replacement: string | null = null;
        try {
          replacement = await readWikiRefContent(
            this.app as any,
            ref.inner,
            sourcePath,
            memo,
            { includeHeadingLine: true }
          );
        } catch (e) {
          replacement = null;
        }
        if (replacement == null) {
          failed.push(ref.full);
          out += ref.full;
        } else {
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

  private _parsePlaceholderAllowlist(value: any): string[] {
    return Array.from(
      new Set(
        String(value ?? "")
          .split(/[\n,，]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
  }

  private _normalizePlaceholderAllowlist(value: any): string[] {
    if (!Array.isArray(value)) return [];
    return Array.from(
      new Set(
        value
          .map((item) => String(item ?? "").trim())
          .filter(Boolean)
      )
    );
  }

  private _formatPlaceholderAllowlist(value: any): string {
    return this._normalizePlaceholderAllowlist(value).join(", ");
  }
}
