# dsh-github-autopush

为 **DeepSeek Harness (DSH)** 打造的 **自动 Git / GitHub 代码上传插件**。  
纯零第三方依赖（Node.js 内置模块 + 零构建浏览器端 React 模块），支持 **AI Agent 自动调用工具** 与 **Web GUI 可视化面板** 双通道协同工作。

---

## 核心特性

1. **AI Agent 原生工具（4 个）** — 对话中直接让 AI 帮你检查、建仓、提交并推送到 GitHub：
   - `github_repo_status`：查看仓库 Git 状态、当前分支、远程仓库、暂存/未暂存/未跟踪文件列表、领先/落后提交数、认证就绪度。
   - `github_autopush`：一站式自动化上传流水线（自动 `git init` → 补充 `.gitignore` → 敏感信息与大文件扫描 → 智能生成 Conventional Commit → `git add` → `git commit` → 可选 `git pull --rebase` → `git push -u`），支持 `dryRun: true` 先预演再推送。
   - `github_create_repo`：调用 GitHub REST API 自动新建公有/私有仓库，并可自动绑定为本地项目的 `origin`。
   - `github_push_history`：查询最近由 AI 或界面触发的推送记录与当前插件配置状态。
2. **Web GUI 可视化控制面板（快捷键 `Alt+G`）**：
   - 挂载在会话头部操作栏、侧栏底部按钮与 `shell.overlay` 浮层，深浅主题自动适配。
   - 实时查看工作区项目 Git 状态、点击「预演检查」或「自动提交并推送」、通过 SSE 实时跟踪每一步进度、查看历史记录、管理本地 GitHub PAT 与一键建仓。
3. **原仓库更新自动上传提示注入（`autoPushOnUpdate`，默认开启）**：
   - 宿主通过 DSH 官方 `system-prompt/assemble` 钩子向 AI 注入规则提示：只要对已有远程关联的 Git 仓库完成代码修改并验证通过，AI 会主动调用 `github_autopush` 自动安全扫描、提交并推送到原仓库，**无需用户每次额外说明**（可在面板「设置与建仓」随时一键开关）。
4. **安全防误传护栏**：
   - **敏感信息扫描**：自动识别 GitHub PAT（`ghp_` / `github_pat_`）、API Key（`sk-`）、AWS Key（`AKIA`）、私钥块（`BEGIN PRIVATE KEY`）、`.env` / `*.pem` / `*.key` 等敏感文件，命中默认拦截且日志/UI 全程脱敏。
   - **大文件拦截**：默认拦截超过 50 MB 的文件（标注 GitHub 100 MB 硬上限），避免推送失败或仓库膨胀。
   - **零命令注入 & Token 零落盘到 `.git/config`**：所有 Git 调用均通过 `execFile('git', args)` 参数数组执行（原生兼容 Windows 空格与中文路径）；GitHub Token 仅在单次 `push/pull` 时通过临时 `http.extraheader` 注入内存，绝不写入 `.git/config`、日志或推送历史。
   - **无强制覆盖**：默认绝不使用 `--force`，仅显式指定时使用更安全的 `--force-with-lease`。

---

## 目录结构（多子智能体分工架构）

```text
dsh-github-autopush/
├─ package.json              # DSH 插件清单（宿主入口 + cordis patch + dsh.client 声明）
├─ cordis.patch.yml          # Cordis 配置树补丁与默认参数
├─ lib/
│  ├─ safety.js              # [子智能体 1] 敏感信息扫描、大文件检查、.gitignore、智能 Commit 生成
│  ├─ git-engine.js          # [子智能体 2] Git CLI 执行器、GitHub API 建仓、自动推送流水线与持久化
│  ├─ tools.js               # [子智能体 3] 4 个 DSH AI Agent 工具注册与结果渲染
│  ├─ index.js               # [子智能体 3] Cordis 宿主半侧（工具注册 + 同源 HTTP/SSE 路由）
│  └─ client.js              # [子智能体 4] 零构建浏览器半侧（Header/Sidebar 按钮 + 浮层控制面板）
├─ tools/
│  ├─ smoke-test.mjs         # 端到端冒烟测试（真实本地裸仓库 push + 安全拦截 + HTTP/工具断言）
│  └─ install-profile.mjs    # 一键安装 / 卸载到指定 DSH profile（带 package.json 自动备份）
└─ README.md
```

---

## 认证方式（任选其一）

1. **系统已有的 Git Credential Manager / SSH（零配置推荐）**  
   如果本机平时可以直接 `git push` 到 GitHub（例如 Windows Git Credential Manager 或 `~/.ssh` 密钥），直接传入仓库远程地址即可自动推送，无需额外配置 Token。
2. **环境变量 `GITHUB_TOKEN`**  
   设置系统环境变量 `GITHUB_TOKEN=ghp_...`（或 `GH_TOKEN`），同时解锁 **自动创建 GitHub 仓库** 与 **HTTPS 自动认证推送**。
3. **面板内保存 Personal Access Token (PAT)**  
   打开面板（`Alt+G`）→「设置与建仓」填入 GitHub PAT（需 `repo` 权限），仅保存在本机 `$DSH_HOME/github-autopush/prefs.json`，界面与接口永不回显明文。

---

## 安装与卸载

### 1. 运行端到端自检（不依赖启动 DSH）

```powershell
node dsh-github-autopush\tools\smoke-test.mjs
```

### 2. 安装到当前 DSH Desktop Profile

```powershell
# 先预览变更
node dsh-github-autopush\tools\install-profile.mjs --profile desktop --dry-run

# 正式安装（自动备份 package.json、创建 junction 链接并登记 bundle）
node dsh-github-autopush\tools\install-profile.mjs --profile desktop
```

安装完成后 **重启 DSH GUI** 即可生效：
- 对话中可直接对 AI 说：「把 `my-project` 自动检查并推送到 `https://github.com/你的用户名/my-project.git`」或「先帮我 dryRun 预演一下当前目录能不能安全上传到 GitHub」。
- 在 DSH 界面点击顶栏「GitHub」按钮或按 `Alt+G` 打开可视化面板。

### 3. 卸载

```powershell
node dsh-github-autopush\tools\install-profile.mjs --profile desktop --uninstall
```

重启 DSH GUI 即可完全移除。
