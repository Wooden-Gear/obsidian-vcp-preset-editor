# VCPTavern 预设编辑器（最小骨架）

简介

这是为 VCPToolBox 实现的 Obsidian 原生插件最小可运行骨架，功能范围仅包含：设置页、网络 helper、基础命令与侧边面板展示预设列表与 JSON。编辑器交互逻辑未实现。

已创建的文件

- [`ObsidianPlugins/vcptavern-editor/manifest.json`](ObsidianPlugins/vcptavern-editor/manifest.json:1)
- [`ObsidianPlugins/vcptavern-editor/package.json`](ObsidianPlugins/vcptavern-editor/package.json:1)
- [`ObsidianPlugins/vcptavern-editor/tsconfig.json`](ObsidianPlugins/vcptavern-editor/tsconfig.json:1)
- [`ObsidianPlugins/vcptavern-editor/rollup.config.js`](ObsidianPlugins/vcptavern-editor/rollup.config.js:1)
- [`ObsidianPlugins/vcptavern-editor/styles.css`](ObsidianPlugins/vcptavern-editor/styles.css:1)
- [`ObsidianPlugins/vcptavern-editor/main.js`](ObsidianPlugins/vcptavern-editor/main.js:1)
- [`ObsidianPlugins/vcptavern-editor/src/main.ts`](ObsidianPlugins/vcptavern-editor/src/main.ts:1)
- [`ObsidianPlugins/vcptavern-editor/src/settings.ts`](ObsidianPlugins/vcptavern-editor/src/settings.ts:1)
- [`ObsidianPlugins/vcptavern-editor/src/api/vcptavern.ts`](ObsidianPlugins/vcptavern-editor/src/api/vcptavern.ts:1)
- [`ObsidianPlugins/vcptavern-editor/src/views/PresetPanelView.ts`](ObsidianPlugins/vcptavern-editor/src/views/PresetPanelView.ts:1)
- [`ObsidianPlugins/vcptavern-editor/README.md`](ObsidianPlugins/vcptavern-editor/README.md:1)

快速构建

1. 安装依赖：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:25) npm install

2. 构建（将输出打包为插件运行时文件 `main.js` 在插件根目录）：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:29) npm run build

本地安装与调试（Obsidian Vault）

1. 将本目录复制或软连接到你的 Obsidian Vault 的插件目录：

- 复制（将整个文件夹复制到 Vault/.obsidian/plugins/ 下）：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:37) cp -r ObsidianPlugins/vcptavern-editor /path/to/YourVault/.obsidian/plugins/

- 或创建软连接（便于开发）：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:41) ln -s /full/path/to/ObsidianPlugins/vcptavern-editor /path/to/YourVault/.obsidian/plugins/vcptavern-editor

2. 在 Obsidian 中：Settings -> Community plugins -> 关闭 Safe mode（允许第三方插件）-> 点击 "Reload plugins" -> 找到 "VCPTavern 预设编辑器" 并启用。

3. 使用命令面板（Ctrl/Cmd+P）运行命令：
- vcptavern:open-editor — 打开侧边面板
- vcptavern:refresh-presets — 刷新预设列表
- vcptavern:new-preset — 创建空预设（仅占位）

验证与测试（后端需运行）

假设后端运行在 http://localhost:6005 并且 Admin 面板使用 Basic auth（用户名 admin，密码 secret），下面是示例 curl：

列表预设：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:57) curl -u admin:secret http://localhost:6005/admin_api/vcptavern/presets

获取单个预设：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:61) curl -u admin:secret http://localhost:6005/admin_api/vcptavern/presets/example

保存/更新预设（POST）：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:65) curl -u admin:secret -X POST http://localhost:6005/admin_api/vcptavern/presets/testpreset -H "Content-Type: application/json" -d '{"name":"testpreset","description":"来自 curl 的测试","rules":[]}'

删除预设（DELETE）：
[`bash.declaration()`](ObsidianPlugins/vcptavern-editor/README.md:69) curl -u admin:secret -X DELETE http://localhost:6005/admin_api/vcptavern/presets/testpreset

Obsidian 中的验证步骤（建议）

1. 在插件设置页（Settings -> Community plugins -> VCPTavern 预设编辑器 -> Options）中设置 Base URL（例如 http://localhost:6005）以及认证信息（Basic 或 Bearer）。
2. 使用命令面板执行 "vcptavern:refresh-presets"，侧边面板左侧应显示服务端返回的预设名称列表；点击某项应在右侧显示 JSON 文本。
3. 新建预设或通过 curl 创建后，再次刷新应能看到新条目；选择条目可加载其 JSON。

已知限制与注意事项

- 本插件只实现了最小骨架：设置、网络 helper、侧边面板与基础命令，不包含完整的规则编辑器交互（留作后续任务）。
- 如果后端使用 CORS/认证策略，确保服务器允许来自 Obsidian (file://) 或 本插件 URL 的请求，或在服务端允许跨域（见 `server.js` 中的 adminAuth / CORS 配置）。
- Typescript 源码位于 `src/` 目录，运行时使用 `main.js`。若开发时遇到 TS 编译错误，可先在本目录运行 `npm i` 安装 dev 依赖。

下一步建议（优先级）

1. 实现完整的 Preset 编辑器 UI（规则卡片、拖拽排序、字段验证）。
2. 为保存操作增加返回错误/成功提示与字段校验。
3. 实现导入/导出（JSON 文件）与离线缓存/冲突处理。
4. 增加自动化测试与 CI 构建流程。

如果需要，我可以继续在 code 模式下实现上述下一步中的任一项。