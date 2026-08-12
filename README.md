# VCPTavern 预设编辑器

为 VCPToolBox 的 VCPTavern 后端开发的 Obsidian 插件，提供完整的预设管理界面。

## 功能特性

- **预设管理**：浏览、加载、创建、编辑、保存、删除预设
- **规则编辑器**：带勾选框启用/禁用、标题编辑、类型切换（相对注入/深度注入/嵌入）
- **规则顶部/底部内容**：可为每条规则设置独立的顶部与底部附加文本
- **规则排序**：拖拽规则卡片标题栏中的 ⠿ 图标调整顺序，点击规则标题可收起/展开
- **源码/预览双模式**：源码模式编辑原始内容（支持 Wiki 引用语法），预览模式查看服务器端展开结果
- **Obsidian Wiki 引用**：支持 `[[file]]`、`[[file#heading]]`、`[[file#^blockId]]` 语法，自动展开为文件内容
- **自动保存**：编辑时自动保存，引用文件变更时自动保存
- **本地源码缓存**：Wiki 引用内容保留在本地，重启后仍然可用

## 安装

### 前置条件

- Node.js 和 npm
- Obsidian 桌面版
- 可访问的 VCPToolBox / VCPTavern 后端

### 构建

```bash
npm install
npm run build
```

### 安装到 Obsidian

将插件文件夹复制或软连接到你的 Obsidian 库的插件目录：

```bash
# 复制
cp -r /path/to/vcp-preset-editor /path/to/YourVault/.obsidian/plugins/

# 或软连接（方便开发）
ln -s /full/path/to/vcp-preset-editor /path/to/YourVault/.obsidian/plugins/vcp-preset-editor
```

然后在 Obsidian 中：
1. 设置 → 社区插件 → 关闭安全模式
2. 点击「重新加载插件」
3. 找到「VCPTavern 预设编辑器」并启用

## 使用

### 命令面板

| 命令 | 说明 |
|------|------|
| `vcptavern:open-editor` | 打开右侧编辑器面板 |
| `vcptavern:refresh-presets` | 刷新预设列表 |
| `vcptavern:new-preset` | 创建新预设 |
| `vcptavern:save-current-preset` | 保存当前预设 |
| `vcptavern:toggle-autosave` | 切换自动保存 |

### 基本操作

1. 在插件设置页配置后端 Base URL 和认证信息（Basic 或 Bearer）
2. 打开编辑器面板，点击「刷新」加载预设列表
3. 从下拉列表选择预设加载到编辑器
4. 编辑规则：
   - **规则级别**：勾选框启用/禁用整条规则，拖拽标题栏左侧的 ⠿ 图标调整顺序，删除按钮移除规则
   - **内容段级别**（每条规则内）：展开规则后，在源码模式下可以看到内容段列表，每段有独立的勾选框，可单独启用/禁用
   - **规则顶部/底部内容**：展开规则后，可分别填写规则内容首行与末行的附加文本。
5. 点击「保存」或开启自动保存

### 内容段说明

在规则的**源码模式**下，内容被拆分为多个可独立控制的内容段：

```
[☑] ┌──────────────────────────┐ [×]
     │ 第一段注入内容...         │
     └──────────────────────────┘
[☐] ┌──────────────────────────┐ [×]
     │ 第二段内容（已禁用）...    │
     └──────────────────────────┘
     [+ 添加内容段]
```

- 取消勾选某段后保存，该段内容**不会发送到服务器**
- 所有段（含禁用）的原文都保存在本地，重新加载后仍可看到
- 段之间自动插入空行分隔

## 设置

| 设置项 | 说明 |
|--------|------|
| 后端 Base URL | VCPTavern 后端地址，如 `http://localhost:6005` |
| 认证模式 | Basic 或 Bearer |
| Basic 用户名 / 密码 | Basic 认证凭据 |
| Bearer Token | Bearer 认证凭据 |
| 排除预设 | 每行一个预设名，匹配到的预设不会从服务器获取 |
| 编辑时自动保存 | 修改后自动保存到后端 |
| 引用变更自动保存间隔 | 引用文件内容变更后触发保存的延迟秒数 |

## 开发

```bash
npm run dev    # 监听模式开发
npm run build  # 构建生产版本
```

## 技术栈

- 语言：TypeScript (ES2019)
- 框架：Obsidian Plugin API
- 构建：Rollup 3 + TypeScript 4.9
