import { App, Plugin, WorkspaceLeaf } from "obsidian";
import {
  DEFAULT_SETTINGS,
  VCPTavernSettingTab,
  VCPTavernSettings,
} from "./settings";
import { Auth } from "./api/vcptavern";
import PresetPanelView from "./views/PresetPanelView";

const VIEW_TYPE = "vcptavern-preset-view";

export default class VCPTavernEditorPlugin extends Plugin {
  settings: VCPTavernSettings;
  private _data: any = null;
  private _saveDataTimeout: number | null = null;
  private _refChangedPaths: Set<string> = new Set();
  private _refChangeTimer: number | null = null;
  private _lastActiveMarkdownPath: string | null = null;

  async onload() {
    await this.loadSettings();

    this.addSettingTab(new VCPTavernSettingTab(this.app, this));

    this.registerView(
      VIEW_TYPE,
      (leaf: WorkspaceLeaf) => new PresetPanelView(this.app, leaf, this)
    );

    this.addCommand({
      id: "vcptavern:open-editor",
      name: "打开 VCPTavern 编辑器",
      callback: async () => {
        await this.openView();
      },
    });

    const registerEvent = (this as any).registerEvent
      ? (this as any).registerEvent.bind(this)
      : null;
    const vaultRef = this.app.vault.on("modify", (file: any) => {
      try {
        const p = String(file && file.path ? file.path : "");
        if (!p) return;
        const view = this._getCurrentView();
        if (!view || typeof (view as any).hasReferencedFilePath !== "function")
          return;
        if (!(view as any).hasReferencedFilePath(p)) return;
        this._refChangedPaths.add(p);
        this._scheduleRefChangeSave();
      } catch (e) {}
    });
    if (registerEvent) registerEvent(vaultRef);

    const leafRef = this.app.workspace.on("active-leaf-change", (leaf: any) => {
      let nextPath: string | null = null;
      try {
        const f = leaf && leaf.view && leaf.view.file ? leaf.view.file : null;
        if (f && f.path) nextPath = String(f.path);
      } catch (e) {}
      const prev = this._lastActiveMarkdownPath;
      this._lastActiveMarkdownPath = nextPath;
      if (!prev) return;
      if (prev === nextPath) return;
      if (!this._refChangedPaths.has(prev)) return;
      const view = this._getCurrentView();
      if (!view || typeof (view as any).hasReferencedFilePath !== "function")
        return;
      if (!(view as any).hasReferencedFilePath(prev)) {
        this._refChangedPaths.delete(prev);
        return;
      }
      this._triggerRefChangeSave();
    });
    if (registerEvent) registerEvent(leafRef);
  }

  onunload() {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  async loadSettings() {
    const raw = (await this.loadData()) || {};
    const settingsFromDisk = raw.settings || raw || {};
    const migratedSettings = Object.assign({}, DEFAULT_SETTINGS, settingsFromDisk);
    delete (migratedSettings as any).authMode;
    delete (migratedSettings as any).bearerToken;

    const migratedPresetStore: Record<string, Record<string, string>> = {};

    try {
      const fromPreset: any = raw.presetRawStore || {};
      for (const k of Object.keys(fromPreset || {})) {
        const v = (fromPreset as any)[k];
        if (!v || typeof v !== "object") continue;

        if (Array.isArray((v as any).rules)) {
          const m: Record<string, string> = {};
          for (const r of (v as any).rules) {
            const id = String(r && r.id ? r.id : "");
            if (!id) continue;
            const txt = String(
              r.contentRaw ??
                (r.content && r.content.raw) ??
                (r.content && r.content.content) ??
                ""
            );
            m[id] = txt;
          }
          migratedPresetStore[k] = m;
          continue;
        }

        const keys = Object.keys(v as any);
        const looksLikeMap = keys.every(
          (kk) => typeof (v as any)[kk] === "string"
        );
        if (looksLikeMap) {
          migratedPresetStore[k] = Object.assign({}, v);
        }
      }
    } catch (e) {}

    try {
      const fromRule: any = raw.ruleRawStore || {};
      for (const k of Object.keys(fromRule || {})) {
        const v = (fromRule as any)[k];
        if (!v || typeof v !== "object") continue;
        if (!migratedPresetStore[k]) migratedPresetStore[k] = {};
        for (const rid of Object.keys(v)) {
          migratedPresetStore[k][String(rid)] = String((v as any)[rid] ?? "");
        }
      }
    } catch (e) {}

    this._data = {
      settings: migratedSettings,
      presetRawStore: migratedPresetStore,
      presetSegmentsStore: (raw as any).presetSegmentsStore || {},
      presetRuleTextStore: (raw as any).presetRuleTextStore || {},
      presetStore: (raw as any).presetStore || {},
    };
    this.settings = this._data.settings;
  }

  getPresetSourceKeys(): string[] {
    return Object.keys(this._data?.presetRawStore || {});
  }

  /**
   * Get locally cached full preset data by name.
   */
  getPresetData(presetName: string): any | null {
    try {
      if (!this._data || !this._data.presetStore) return null;
      const key = this._presetKey(presetName);
      return this._data.presetStore[key] ?? null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Save full preset data to local cache.
   */
  setPresetData(presetName: string, data: any) {
    try {
      if (!this._data)
        this._data = {
          settings: this.settings,
          presetRawStore: {},
          presetSegmentsStore: {},
          presetRuleTextStore: {},
          presetStore: {},
        };
      if (!this._data.presetStore) this._data.presetStore = {};
      const key = this._presetKey(presetName);
      this._data.presetStore[key] = data;
      this._schedulePersist();
    } catch (e) {}
  }

  /**
   * Remove locally cached preset data by name.
   */
  deletePresetData(presetName: string) {
    try {
      if (!this._data || !this._data.presetStore) return;
      const key = this._presetKey(presetName);
      if (Object.prototype.hasOwnProperty.call(this._data.presetStore, key)) {
        delete this._data.presetStore[key];
        this._schedulePersist();
      }
    } catch (e) {}
  }

  /**
   * Get all keys in the presetStore (for listing locally cached presets).
   */
  getAllPresetDataKeys(): string[] {
    try {
      return Object.keys(this._data?.presetStore || {});
    } catch (e) {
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

  private _schedulePersist() {
    try {
      if (this._saveDataTimeout !== null) clearTimeout(this._saveDataTimeout);
      this._saveDataTimeout = window.setTimeout(() => {
        this._saveDataTimeout = null;
        if (!this._data) return;
        this.saveData(this._data).catch((e) =>
          console.error("persist data error", e)
        );
      }, 600);
    } catch (e) {}
  }

  private _presetKey(presetName: string): string {
    const baseUrl = String(
      (this.settings && (this.settings as any).baseUrl) || ""
    );
    return baseUrl + "::" + String(presetName || "");
  }

  getPresetSourceMap(presetName: string): Record<string, string> {
    try {
      if (!this._data || !this._data.presetRawStore) return {};
      const key = this._presetKey(presetName);
      const v = this._data.presetRawStore[key];
      if (!v || typeof v !== "object") return {};
      return v as Record<string, string>;
    } catch (e) {
      return {};
    }
  }

  setPresetSourceMap(
    presetName: string,
    sourceByRuleId: Record<string, string>
  ) {
    try {
      if (!this._data)
        this._data = {
          settings: this.settings,
          presetRawStore: {},
          presetSegmentsStore: {},
          presetRuleTextStore: {},
        };
      if (!this._data.presetRawStore) this._data.presetRawStore = {};
      const key = this._presetKey(presetName);
      this._data.presetRawStore[key] = Object.assign({}, sourceByRuleId || {});
      this._schedulePersist();
    } catch (e) {}
  }

  getPresetSegmentsMap(presetName: string): Record<string, any[]> {
    try {
      if (!this._data || !this._data.presetSegmentsStore) return {};
      const key = this._presetKey(presetName);
      const v = this._data.presetSegmentsStore[key];
      if (!v || typeof v !== "object") return {};
      return v as Record<string, any[]>;
    } catch (e) {
      return {};
    }
  }

  setPresetSegmentsMap(
    presetName: string,
    segmentsByRuleId: Record<string, any[]>
  ) {
    try {
      if (!this._data)
        this._data = {
          settings: this.settings,
          presetRawStore: {},
          presetSegmentsStore: {},
          presetRuleTextStore: {},
        };
      if (!this._data.presetSegmentsStore) this._data.presetSegmentsStore = {};
      const key = this._presetKey(presetName);
      this._data.presetSegmentsStore[key] = Object.assign(
        {},
        segmentsByRuleId || {}
      );
      this._schedulePersist();
    } catch (e) {}
  }

  getPresetRuleTextMap(
    presetName: string
  ): Record<string, { top: string; bottom: string }> {
    try {
      if (!this._data || !this._data.presetRuleTextStore) return {};
      const key = this._presetKey(presetName);
      const value = this._data.presetRuleTextStore[key];
      if (!value || typeof value !== "object") return {};
      return value as Record<string, { top: string; bottom: string }>;
    } catch (e) {
      return {};
    }
  }

  setPresetRuleTextMap(
    presetName: string,
    ruleTextByRuleId: Record<string, { top: string; bottom: string }>
  ) {
    try {
      if (!this._data)
        this._data = {
          settings: this.settings,
          presetRawStore: {},
          presetSegmentsStore: {},
          presetRuleTextStore: {},
          presetStore: {},
        };
      if (!this._data.presetRuleTextStore) this._data.presetRuleTextStore = {};
      const key = this._presetKey(presetName);
      this._data.presetRuleTextStore[key] = Object.assign(
        {},
        ruleTextByRuleId || {}
      );
      this._schedulePersist();
    } catch (e) {}
  }

  deletePresetSource(presetName: string) {
    try {
      if (!this._data) return;
      const key = this._presetKey(presetName);
      if (this._data.presetRawStore && this._data.presetRawStore[key]) {
        delete this._data.presetRawStore[key];
        this._schedulePersist();
      }
      if (
        this._data.presetSegmentsStore &&
        this._data.presetSegmentsStore[key]
      ) {
        delete this._data.presetSegmentsStore[key];
        this._schedulePersist();
      }
      if (
        this._data.presetRuleTextStore &&
        this._data.presetRuleTextStore[key]
      ) {
        delete this._data.presetRuleTextStore[key];
        this._schedulePersist();
      }
      if (
        this._data.presetStore &&
        Object.prototype.hasOwnProperty.call(this._data.presetStore, key)
      ) {
        delete this._data.presetStore[key];
        this._schedulePersist();
      }
    } catch (e) {}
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

  _buildAuth(): Auth {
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
    } catch (e) {}
  }

  private _getCurrentView(): PresetPanelView | null {
    try {
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
      if (!leaves || leaves.length === 0) return null;
      const view = (leaves[0] as any).view;
      return view || null;
    } catch (e) {
      return null;
    }
  }

  private _scheduleRefChangeSave() {
    try {
      if (this._refChangeTimer !== null) {
        clearTimeout(this._refChangeTimer);
        this._refChangeTimer = null;
      }
      const delayS = Number(this.settings.refChangeAutosaveIntervalS ?? 0);
      if (!Number.isFinite(delayS) || delayS <= 0) return;
      this._refChangeTimer = window.setTimeout(() => {
        this._refChangeTimer = null;
        this._triggerRefChangeSave();
      }, Math.max(0, Math.floor(delayS * 1000)));
    } catch (e) {}
  }

  private async _triggerRefChangeSave() {
    if (!this.settings.autosaveOnChange) return;
    if (this._refChangedPaths.size === 0) return;
    const view = this._getCurrentView();
    if (!view || typeof (view as any).autoSaveOnReferencedChange !== "function")
      return;
    try {
      const ok = await (view as any).autoSaveOnReferencedChange();
      if (ok) {
        this._refChangedPaths.clear();
      }
    } catch (e) {}
  }
}
