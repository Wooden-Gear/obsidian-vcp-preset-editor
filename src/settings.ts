import { App, PluginSettingTab, Setting } from 'obsidian';

export interface VCPTavernSettings {
  baseUrl: string;
  authMode: 'basic' | 'bearer';
  basicUsername?: string;
  basicPassword?: string;
  bearerToken?: string;
  autosaveOnChange: boolean;
  refChangeAutosaveIntervalS: number;
  excludedPresets?: string;
}

export const DEFAULT_SETTINGS: VCPTavernSettings = {
  baseUrl: 'http://localhost:6005',
  authMode: 'basic',
  basicUsername: '',
  basicPassword: '',
  bearerToken: '',
  autosaveOnChange: true,
  refChangeAutosaveIntervalS: 3,
  excludedPresets: '',
};

export class VCPTavernSettingTab extends PluginSettingTab {
  plugin: any;
  constructor(app: App, plugin: any) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h2', { text: 'VCPTavern 预设编辑器 设置' });

    new Setting(containerEl)
      .setName('后端 Base URL')
      .setDesc('例如: http://localhost:6005')
      .addText((text) =>
        text.setValue(this.plugin.settings.baseUrl || DEFAULT_SETTINGS.baseUrl).onChange(async (value) => {
          this.plugin.settings.baseUrl = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('认证模式')
      .setDesc('选择 Basic 或 Bearer')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('basic', 'Basic')
          .addOption('bearer', 'Bearer')
          .setValue(this.plugin.settings.authMode || DEFAULT_SETTINGS.authMode)
          .onChange(async (val) => {
            this.plugin.settings.authMode = val as any;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Basic 用户名')
      .addText((text) =>
        text.setPlaceholder('用户名').setValue(this.plugin.settings.basicUsername || '').onChange(async (val) => {
          this.plugin.settings.basicUsername = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Basic 密码')
      .addText((text) =>
        text.setPlaceholder('密码').setValue(this.plugin.settings.basicPassword || '').onChange(async (val) => {
          this.plugin.settings.basicPassword = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Bearer Token')
      .addText((text) =>
        text.setPlaceholder('Bearer token').setValue(this.plugin.settings.bearerToken || '').onChange(async (val) => {
          this.plugin.settings.bearerToken = val;
          await this.plugin.saveSettings();
        })
      );

    (new Setting(containerEl) as any)
      .setName('排除预设')
      .setDesc('每行一个预设名。匹配到的预设将不会从服务器获取。')
      .addTextArea((text: any) =>
        text
          .setPlaceholder('预设1\n预设2')
          .setValue(this.plugin.settings.excludedPresets || '')
          .onChange(async (val: string) => {
            this.plugin.settings.excludedPresets = val;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('编辑时自动保存')
      .setDesc('在修改预设（新增/编辑/删除/启用/重排）后自动保存到后端（默认开启）')
      .addToggle((toggle) =>
        toggle.setValue(!!this.plugin.settings.autosaveOnChange).onChange(async (val) => {
          this.plugin.settings.autosaveOnChange = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('引用变更自动保存间隔（秒）')
      .setDesc('引用文件内容变更后，间隔指定秒数触发自动保存；设为 0 表示仅在失去焦点时触发')
      .addText((text) => {
        const current = Number(this.plugin.settings.refChangeAutosaveIntervalS ?? DEFAULT_SETTINGS.refChangeAutosaveIntervalS);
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
