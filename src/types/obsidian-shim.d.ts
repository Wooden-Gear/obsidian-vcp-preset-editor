/**
 * Minimal TypeScript shims for Obsidian API.
 * This file provides global extensions for HTMLElement and defines the 'obsidian' module.
 */

declare module 'obsidian' {
  export class App {
    workspace: any;
    vault: any;
    metadataCache: any;
  }

  export class Plugin {
    app: App;
    constructor();
    loadData(): Promise<any>;
    saveData(data: any): Promise<void>;
    addSettingTab(tab: any): void;
    registerView(type: string, factory: (leaf: any) => any): void;
    registerEvent(eventRef: any): void;
    addCommand(cmd: any): void;
    onunload?(): void;
  }

  export class WorkspaceLeaf {
    view: any;
  }

  export class Modal {
    app: App;
    contentEl: any;
    constructor(app: App);
    open(): void;
    close(): void;
  }

  export class Notice {
    constructor(text: string);
  }

  export class ItemView {
    containerEl: any;
    constructor(leaf: WorkspaceLeaf);
    getViewType(): string;
    getDisplayText(): string;
    onOpen(): void;
    onClose(): void;
  }

  export class PluginSettingTab {
    containerEl: any;
    constructor(app: App, plugin: Plugin);
    display(): void;
  }

  export class Setting {
    constructor(containerEl: any);
    setName(name: string): this;
    setDesc(desc: string): this;
    addText(cb: (input: any) => void): this;
    addToggle(cb: (toggle: any) => void): this;
    addDropdown(cb: (dropdown: any) => void): this;
    addButton?(cb: (btn: any) => void): this;
  }

  export type Component = any;

  export class AbstractInputSuggest<T> {
    constructor(app: App, inputEl: HTMLInputElement | HTMLTextAreaElement);
    getSuggestions(inputStr: string): T[];
    renderSuggestion(value: T, el: HTMLElement): void;
    selectSuggestion(value: T): void;
  }
}

// Global DOM extensions used by Obsidian
interface HTMLElement {
  addClass(className: string): void;
  removeClass(className: string): void;
  toggleClass(className: string, value: boolean): void;
  empty(): void;
  createDiv(options?: { cls?: string; text?: string } | string): HTMLElement;
  createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    options?: { cls?: string; text?: string } | string
  ): HTMLElementTagNameMap[K];
  createSpan(options?: { cls?: string; text?: string } | string): HTMLElement;
  setText(text: string): void;
}
