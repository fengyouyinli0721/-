/**
 * dsh-github-autopush —— DSH AI Agent 原生工具注册与输出渲染
 *
 * 注册 4 个 AI Agent 工具：
 *   1. github_repo_status  : 检查本地目录的 Git 状态、分支、远程、改动文件与认证就绪度
 *   2. github_autopush     : 自动化安全扫描、智能 Commit 生成、自动初始化/建仓/提交并推送
 *   3. github_create_repo  : 调用 GitHub REST API 新建仓库并可选绑定本地 origin
 *   4. github_push_history : 查询近期上传记录与当前插件配置/认证状态（绝不泄露明文 Token）
 */
import { resolve } from 'node:path';

/** 绝不允许在工具输出或 HTTP/SSE 响应中以明文出现的字段名。 */
const RAW_SECRET_KEY_RE = /^(token|pat|githubToken|accessToken|authToken|apiKey|secret|password|authorization|extraHeader)$/i;

/** 常见凭据/Token 兜底脱敏规则（纵深防御，确保任何错误文本都不外泄凭据）。 */
const SECRET_PATTERNS = [
  /\b(github_pat_[A-Za-z0-9_]{10,})\b/g,
  /\b(gh[pousr]_[A-Za-z0-9]{10,})\b/g,
  /\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g,
  /\b(AKIA[0-9A-Z]{16})\b/g,
  /(Authorization\s*:\s*(?:Basic|Bearer|token)\s+)([^\s'"`]+)/gi,
  /(https?:\/\/[^/\s:@]+:)([^/\s@]+)(@)/gi,
];

/**
 * 对任意文本中的潜在 Token / 密钥 / URL 凭据进行脱敏。
 * @param {string} text
 * @returns {string}
 */
export function redactSecrets(text) {
  if (typeof text !== 'string' || text === '') return '';
  let out = text;
  out = out.replace(SECRET_PATTERNS[0], (m) => `${m.slice(0, 14)}***${m.slice(-4)}`);
  out = out.replace(SECRET_PATTERNS[1], (m) => `${m.slice(0, 7)}***${m.slice(-4)}`);
  out = out.replace(SECRET_PATTERNS[2], (m) => `${m.slice(0, 6)}***${m.slice(-4)}`);
  out = out.replace(SECRET_PATTERNS[3], (m) => `${m.slice(0, 8)}***${m.slice(-4)}`);
  out = out.replace(SECRET_PATTERNS[4], '$1[REDACTED]');
  out = out.replace(SECRET_PATTERNS[5], '$1[REDACTED]$3');
  return out;
}

/**
 * 递归清洗返回给 AI 或 Web 前端的对象，确保绝不回显原始 Token 或明文凭据。
 * @param {any} value
 * @param {WeakSet<object>} [seen]
 * @returns {any}
 */
export function sanitizePayload(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSecrets(value);
  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizePayload(item, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (RAW_SECRET_KEY_RE.test(key) && typeof val === 'string' && val.trim() !== '') {
      out[key] = '[REDACTED]';
      continue;
    }
    out[key] = sanitizePayload(val, seen);
  }
  return out;
}

function resolveTargetPath(rawPath, exec) {
  const base =
    typeof exec?.cwd === 'string' && exec.cwd.trim() !== ''
      ? exec.cwd.trim()
      : process.cwd();
  if (typeof rawPath === 'string' && rawPath.trim() !== '') {
    return resolve(base, rawPath.trim());
  }
  return resolve(base);
}

function formatErr(err) {
  if (!err) return 'Unknown error';
  const msg = typeof err === 'string' ? err : err?.message || String(err);
  return redactSecrets(msg);
}

function listPreview(items, max = 12) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const shown = items.slice(0, max).map((it) => {
    if (typeof it === 'string') return it;
    if (it && typeof it === 'object') return it.path || it.file || JSON.stringify(it);
    return String(it);
  });
  const suffix = items.length > max ? ` (+${items.length - max} more)` : '';
  return `${shown.join(', ')}${suffix}`;
}

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRepoStatus(val) {
  if (!val || typeof val !== 'object') return String(val ?? '');
  const lines = [];
  const header = val.ok === false
    ? `### Git Repository Status (Error)`
    : val.isRepo
      ? `### Git Repository Status`
      : `### Directory Status (Not Yet a Git Repo)`;
  lines.push(header);

  if (val.path) lines.push(`- **Path**: \`${val.path}\``);
  if (typeof val.exists === 'boolean') lines.push(`- **Exists**: ${val.exists ? 'yes' : 'no'}`);
  if (typeof val.gitAvailable === 'boolean') {
    lines.push(`- **Git CLI**: ${val.gitAvailable ? (val.gitVersion ? `available (${val.gitVersion})` : 'available') : 'NOT available'}`);
  }
  if (val.isRepo) {
    lines.push(`- **Branch**: \`${val.branch || '(detached/unborn)'}\``);
    if (typeof val.ahead === 'number' || typeof val.behind === 'number') {
      lines.push(`- **Sync**: ahead ${val.ahead ?? 0}, behind ${val.behind ?? 0}`);
    }
    const remotes = Array.isArray(val.remotes)
      ? val.remotes
      : val.remotes && typeof val.remotes === 'object'
        ? Object.entries(val.remotes).map(([name, url]) => ({ name, url }))
        : [];
    if (remotes.length > 0) {
      const formattedRemotes = remotes
        .map((r) => `${r.name || 'origin'} -> ${r.webUrl || r.pushUrl || r.fetchUrl || r.url || ''}`)
        .join('; ');
      lines.push(`- **Remotes**: ${formattedRemotes}`);
    } else {
      lines.push(`- **Remotes**: (none configured)`);
    }

    const staged = Array.isArray(val.staged) ? val.staged : (Array.isArray(val.changes?.staged) ? val.changes.staged : []);
    const unstaged = Array.isArray(val.unstaged) ? val.unstaged : (Array.isArray(val.changes?.unstaged) ? val.changes.unstaged : []);
    const untracked = Array.isArray(val.untracked) ? val.untracked : (Array.isArray(val.changes?.untracked) ? val.changes.untracked : []);
    const totalChanges = staged.length + unstaged.length + untracked.length;
    lines.push(
      `- **Working Tree**: ${totalChanges === 0 ? 'clean' : `${totalChanges} changed file(s) (staged: ${staged.length}, unstaged: ${unstaged.length}, untracked: ${untracked.length})`}`
    );
    if (staged.length > 0) lines.push(`  - Staged: ${listPreview(staged)}`);
    if (unstaged.length > 0) lines.push(`  - Unstaged: ${listPreview(unstaged)}`);
    if (untracked.length > 0) lines.push(`  - Untracked: ${listPreview(untracked)}`);
  }

  const userName = val.user?.name ?? val.gitUser?.name ?? val.userName;
  const userEmail = val.user?.email ?? val.gitUser?.email ?? val.userEmail;
  if (userName || userEmail) {
    lines.push(`- **Git User**: ${userName || '(unset)'} <${userEmail || 'unset'}>`);
  }

  const hasToken = val.hasToken ?? val.auth?.hasToken;
  const tokenSource = val.tokenSource ?? val.auth?.tokenSource;
  if (typeof hasToken === 'boolean') {
    lines.push(`- **GitHub Token**: ${hasToken ? `configured (${tokenSource || 'available'})` : 'not configured (HTTPS/SSH system credentials may still work)'}`);
  }

  if (val.error) {
    lines.push(`- **Error**: ${val.error}`);
  }
  if (Array.isArray(val.warnings) && val.warnings.length > 0) {
    lines.push(`- **Warnings**: ${val.warnings.join('; ')}`);
  }

  lines.push('', '```json', JSON.stringify(val, null, 2), '```');
  return lines.join('\n');
}

function formatAutoPush(val) {
  if (!val || typeof val !== 'object') return String(val ?? '');
  const lines = [];
  let title = '### GitHub AutoPush Result';
  if (val.dryRun && val.ok) title = '### GitHub AutoPush Dry-Run Preview';
  else if (val.alreadyUpToDate && val.ok) title = '### GitHub AutoPush: Already Up To Date';
  else if (val.ok) title = '### GitHub AutoPush Succeeded';
  else if (val.blockedBy) title = `### GitHub AutoPush Blocked (${val.blockedBy})`;
  else title = '### GitHub AutoPush Failed';
  lines.push(title);

  if (val.path) lines.push(`- **Path**: \`${val.path}\``);
  if (val.branch) lines.push(`- **Branch**: \`${val.branch}\``);
  if (val.remote || val.remoteUrl || val.webUrl) {
    const target = val.webUrl || val.remoteUrl || val.remote;
    lines.push(`- **Remote**: ${val.remote ? `\`${val.remote}\` -> ` : ''}${target}`);
  }
  if (val.commitHash) lines.push(`- **Commit**: \`${val.commitHash}\``);
  if (val.commitMessage) lines.push(`- **Message**: ${val.commitMessage}`);
  if (typeof val.filesCount === 'number') lines.push(`- **Files**: ${val.filesCount}`);
  if (val.createdRepo?.htmlUrl || val.createdRepo?.fullName) {
    lines.push(`- **Created Repo**: ${val.createdRepo.fullName || ''} ${val.createdRepo.htmlUrl || ''}`.trim());
  }
  if (val.gitignore?.created || val.gitignore?.updated) {
    lines.push(`- **.gitignore**: ${val.gitignore.created ? 'created' : 'updated'}`);
  }

  if (Array.isArray(val.findings) && val.findings.length > 0) {
    lines.push(`- **Secret Scan Findings (${val.findings.length})**:`);
    for (const f of val.findings.slice(0, 10)) {
      const loc = f.line ? `${f.file}:${f.line}` : (f.file || 'unknown');
      const rule = f.rule || f.type || f.kind || 'secret';
      const preview = f.preview || f.masked || '[REDACTED]';
      lines.push(`  - \`${loc}\` — ${rule} (${preview})`);
    }
    if (val.findings.length > 10) lines.push(`  - ...and ${val.findings.length - 10} more finding(s)`);
  }

  if (Array.isArray(val.largeFiles) && val.largeFiles.length > 0) {
    lines.push(`- **Large Files (${val.largeFiles.length})**:`);
    for (const lf of val.largeFiles.slice(0, 10)) {
      lines.push(`  - \`${lf.file || lf.path}\` (${formatBytes(lf.bytes)})`);
    }
  }

  if (Array.isArray(val.steps) && val.steps.length > 0) {
    lines.push(`- **Steps**:`);
    for (const s of val.steps) {
      if (typeof s === 'string') {
        lines.push(`  - ${s}`);
      } else if (s && typeof s === 'object') {
        const st = s.status || (s.ok === false ? 'error' : 'ok');
        const label = s.step || s.name || s.id || 'step';
        const detail = s.detail || s.message || '';
        lines.push(`  - [${st}] ${label}${detail ? `: ${detail}` : ''}`);
      }
    }
  }

  if (val.error) lines.push(`- **Error**: ${val.error}`);
  if (val.hint) lines.push(`- **Hint**: ${val.hint}`);

  lines.push('', '```json', JSON.stringify(val, null, 2), '```');
  return lines.join('\n');
}

function formatCreateRepo(val) {
  if (!val || typeof val !== 'object') return String(val ?? '');
  const lines = [];
  lines.push(val.ok ? '### GitHub Repository Created' : '### GitHub Repository Creation Failed');
  const repo = val.repo && typeof val.repo === 'object' ? val.repo : val;
  if (repo.fullName || repo.full_name || repo.name) {
    lines.push(`- **Repository**: \`${repo.fullName || repo.full_name || repo.name}\``);
  }
  if (typeof repo.private === 'boolean') {
    lines.push(`- **Visibility**: ${repo.private ? 'private' : 'public'}`);
  }
  if (repo.htmlUrl || repo.html_url || val.webUrl) {
    lines.push(`- **URL**: ${repo.htmlUrl || repo.html_url || val.webUrl}`);
  }
  if (repo.cloneUrl || repo.clone_url || val.remoteUrl) {
    lines.push(`- **Clone (HTTPS)**: \`${repo.cloneUrl || repo.clone_url || val.remoteUrl}\``);
  }
  if (repo.sshUrl || repo.ssh_url) {
    lines.push(`- **Clone (SSH)**: \`${repo.sshUrl || repo.ssh_url}\``);
  }
  if (val.boundRemote || val.remoteBound || val.repoPath) {
    lines.push(`- **Local Remote Bound**: ${val.boundRemote || val.remoteBound ? 'yes' : 'no'}${val.repoPath ? ` (\`${val.repoPath}\`)` : ''}`);
  }
  if (val.error) lines.push(`- **Error**: ${val.error}`);

  lines.push('', '```json', JSON.stringify(val, null, 2), '```');
  return lines.join('\n');
}

function formatPushHistory(val) {
  if (!val || typeof val !== 'object') return String(val ?? '');
  const lines = ['### GitHub AutoPush History & Settings'];
  const hasToken = val.hasToken ?? val.auth?.hasToken;
  const tokenSource = val.tokenSource ?? val.auth?.tokenSource;
  if (typeof hasToken === 'boolean') {
    lines.push(`- **GitHub Token**: ${hasToken ? `configured (${tokenSource || 'available'})` : 'not configured'}`);
  }
  if (val.prefs && typeof val.prefs === 'object') {
    const p = val.prefs;
    lines.push(
      `- **Prefs**: defaultBranch=\`${p.defaultBranch ?? 'main'}\`, visibility=\`${p.defaultVisibility ?? 'private'}\`, secretScan=${Boolean(p.secretScan)}, blockOnSecret=${Boolean(p.blockOnSecret)}, autoInit=${Boolean(p.autoInit)}`
    );
  }
  const items = Array.isArray(val.items) ? val.items : [];
  lines.push(`- **Recent Runs (${items.length})**:`);
  if (items.length === 0) {
    lines.push(`  - (no push history yet)`);
  } else {
    for (const item of items.slice(0, 20)) {
      const ts = item.timestamp || item.finishedAt || item.startedAt || '';
      const status = item.ok ? (item.dryRun ? 'dry-run' : item.alreadyUpToDate ? 'up-to-date' : 'ok') : (item.blockedBy ? `blocked:${item.blockedBy}` : 'failed');
      const src = item.source ? `[${item.source}]` : '';
      const br = item.branch ? `(${item.branch})` : '';
      const hash = item.commitHash ? ` \`${String(item.commitHash).slice(0, 8)}\`` : '';
      const msg = item.commitMessage || item.error || '';
      lines.push(`  - ${ts} ${src} **${status}** \`${item.path || ''}\` ${br}${hash} ${msg}`.trim());
    }
  }

  lines.push('', '```json', JSON.stringify(val, null, 2), '```');
  return lines.join('\n');
}

/**
 * 构建 4 个 AI Agent 工具定义。
 * @param {import('./git-engine.js').GitAutoPushEngine} engine
 */
export function buildGitHubToolDefinitions(engine) {
  return [
    {
      name: 'github_repo_status',
      description:
        'Inspect a local project directory for Git repository status: whether Git is initialized, current branch, configured remotes, staged/unstaged/untracked changes, ahead/behind counts, Git user identity, and GitHub token readiness (never exposes raw tokens).',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description:
              'Absolute or workspace-relative path to the local repository or project directory. Defaults to the current working directory.',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: formatRepoStatus(value) }];
        },
      },
      timeoutMs: 60_000,
      async execute(args, exec) {
        const targetPath = resolveTargetPath(args?.path, exec);
        try {
          const result = await engine.inspectRepo(targetPath);
          return sanitizePayload(result);
        } catch (err) {
          return {
            ok: false,
            path: targetPath,
            error: formatErr(err),
          };
        }
      },
    },
    {
      name: 'github_autopush',
      description:
        'Automate uploading a local project to GitHub: optional git init and .gitignore creation, secret & large-file safety checks, automatic Conventional Commit message generation (or custom message), git add, git commit, optional git pull --rebase, optional GitHub repository creation, and git push. When autoPushOnUpdate is enabled (default), proactively call this after modifying and verifying code in an existing Git repository that already has a configured remote, without waiting for the user to ask. Use dryRun: true first only when previewing an unfamiliar or newly created repo.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description:
              'Absolute or workspace-relative path to the local project directory. Defaults to the current working directory.',
          },
          message: {
            type: 'string',
            description:
              'Custom Git commit message. If omitted, a Conventional Commit message is automatically generated from the changed files.',
          },
          branch: {
            type: 'string',
            description: 'Target Git branch name (e.g. "main"). Defaults to the current branch or plugin defaultBranch.',
          },
          remote: {
            type: 'string',
            description: 'Git remote name (defaults to "origin" or plugin defaultRemote).',
          },
          remoteUrl: {
            type: 'string',
            description:
              'Remote repository URL (HTTPS or SSH) to configure as the remote before pushing (e.g. "https://github.com/user/repo.git").',
          },
          files: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Optional list of specific relative file paths to stage and commit. If omitted, stages all changes respecting .gitignore.',
          },
          dryRun: {
            type: 'boolean',
            description:
              'Preview mode: runs status inspection, safety scans, and commit-message generation without initializing .git or pushing.',
          },
          autoInit: {
            type: 'boolean',
            description:
              'Automatically run git init (and generate .gitignore if enabled) when the target directory is not yet a Git repository.',
          },
          createRepo: {
            description:
              'Automatically create a new GitHub repository via API if no remote is configured. Pass true to use defaults, or an object specifying name/description/private.',
            oneOf: [
              { type: 'boolean' },
              {
                type: 'object',
                properties: {
                  enabled: {
                    type: 'boolean',
                    description: 'Whether to enable automatic repository creation.',
                  },
                  name: {
                    type: 'string',
                    description: 'Repository name to create on GitHub.',
                  },
                  description: {
                    type: 'string',
                    description: 'Repository description.',
                  },
                  private: {
                    type: 'boolean',
                    description: 'Whether the new repository should be private (defaults to true).',
                  },
                  owner: {
                    type: 'string',
                    description: 'Optional GitHub organization name; defaults to the authenticated user.',
                  },
                },
                additionalProperties: false,
              },
            ],
          },
          pullBeforePush: {
            type: 'boolean',
            description: 'Run git pull --rebase before pushing to integrate upstream commits.',
          },
          allowSecrets: {
            type: 'boolean',
            description:
              'Override secret-scan blocking only after explicitly confirming all findings are false positives. Defaults to false.',
          },
          allowLargeFiles: {
            type: 'boolean',
            description:
              'Override large-file threshold blocking if intentionally committing files larger than maxFileBytes. Defaults to false.',
          },
          force: {
            type: 'boolean',
            description:
              'Use --force-with-lease when pushing instead of a standard fast-forward push. Defaults to false.',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: formatAutoPush(value) }];
        },
      },
      timeoutMs: 180_000,
      async execute(args, exec) {
        const targetPath = resolveTargetPath(args?.path, exec);
        try {
          const params = {
            ...(args && typeof args === 'object' ? args : {}),
            path: targetPath,
            source: 'agent',
          };
          const result = await engine.autoPush(params);
          return sanitizePayload(result);
        } catch (err) {
          return {
            ok: false,
            path: targetPath,
            error: formatErr(err),
          };
        }
      },
    },
    {
      name: 'github_create_repo',
      description:
        'Create a new GitHub repository via the GitHub REST API (requires GITHUB_TOKEN env var or saved PAT in plugin settings) and optionally bind it as remote origin of a local project.',
      parameters: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Name of the new GitHub repository (required).',
          },
          description: {
            type: 'string',
            description: 'Optional short description for the GitHub repository.',
          },
          private: {
            type: 'boolean',
            description: 'Create as a private repository (defaults to true).',
          },
          owner: {
            type: 'string',
            description: 'Optional GitHub organization login. If omitted, creates under the authenticated user.',
          },
          autoInit: {
            type: 'boolean',
            description: 'Let GitHub initialize the remote repository with a default README (defaults to false).',
          },
          repoPath: {
            type: 'string',
            description: 'Optional local project directory path to bind the newly created repository as remote origin.',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: formatCreateRepo(value) }];
        },
      },
      timeoutMs: 60_000,
      async execute(args, exec) {
        const repoName = typeof args?.name === 'string' ? args.name.trim() : '';
        if (!repoName) {
          return { ok: false, error: 'Repository name is required.' };
        }
        const repoPath =
          typeof args?.repoPath === 'string' && args.repoPath.trim() !== ''
            ? resolveTargetPath(args.repoPath, exec)
            : undefined;
        try {
          const result = await engine.createGitHubRepo({
            name: repoName,
            description: typeof args?.description === 'string' ? args.description : undefined,
            private: typeof args?.private === 'boolean' ? args.private : true,
            owner: typeof args?.owner === 'string' && args.owner.trim() !== '' ? args.owner.trim() : undefined,
            autoInit: typeof args?.autoInit === 'boolean' ? args.autoInit : undefined,
            repoPath,
          });
          return sanitizePayload(result);
        } catch (err) {
          return {
            ok: false,
            name: repoName,
            error: formatErr(err),
          };
        }
      },
    },
    {
      name: 'github_push_history',
      description:
        'Retrieve recent automated Git/GitHub push history entries together with current plugin preferences and GitHub authentication readiness (never reveals raw tokens).',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            description: 'Maximum number of recent push history items to return (default 20).',
          },
        },
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: formatPushHistory(value) }];
        },
      },
      timeoutMs: 30_000,
      async execute(args) {
        try {
          const rawLimit = Number(args?.limit);
          const limit =
            Number.isFinite(rawLimit) && rawLimit > 0
              ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
              : 20;
          const items = engine.getHistory(limit);
          const state = engine.getState();
          return sanitizePayload({
            ok: true,
            count: Array.isArray(items) ? items.length : 0,
            items: Array.isArray(items) ? items : [],
            hasToken: Boolean(state?.hasToken ?? state?.auth?.hasToken),
            tokenSource: state?.tokenSource ?? state?.auth?.tokenSource ?? 'none',
            prefs: state?.prefs ?? {},
            activeJob: state?.activeJob ?? null,
          });
        } catch (err) {
          return {
            ok: false,
            error: formatErr(err),
          };
        }
      },
    },
  ];
}

/**
 * 在 DSH Cordis 上下文中注册 4 个 GitHub AutoPush AI Agent 工具。
 * 绝不同步抛错；返回幂等清理函数。
 *
 * @param {any} ctx
 * @param {import('./git-engine.js').GitAutoPushEngine} engine
 * @param {(msg: string, err?: unknown) => void} [warn]
 * @returns {() => void}
 */
export function registerGitHubTools(ctx, engine, warn = () => {}) {
  const registeredDisposers = new Set();
  let disposed = false;

  const mountOn = (toolsService, scope) => {
    if (!toolsService || typeof toolsService.register !== 'function') {
      warn('github-autopush: tools service unavailable; skipping agent tool registration');
      return;
    }
    const defs = buildGitHubToolDefinitions(engine);
    const localDisposers = [];

    for (const def of defs) {
      try {
        const d = toolsService.register(def);
        if (typeof d === 'function') {
          localDisposers.push(d);
          registeredDisposers.add(d);
        }
      } catch (err) {
        warn(`github-autopush: failed to register tool "${def.name}"`, err);
      }
    }

    const cleanupLocal = () => {
      while (localDisposers.length > 0) {
        const fn = localDisposers.pop();
        registeredDisposers.delete(fn);
        try {
          fn();
        } catch {
          /* ignore dispose error */
        }
      }
    };

    try {
      scope?.on?.('dispose', cleanupLocal);
    } catch {
      /* ignore */
    }
  };

  let injectDisposer = null;
  try {
    if (typeof ctx?.inject === 'function') {
      const handle = ctx.inject(['tools'], (scoped) => {
        if (disposed) return;
        mountOn(scoped?.tools, scoped);
      });
      if (typeof handle === 'function') injectDisposer = handle;
      else if (typeof handle?.dispose === 'function') injectDisposer = () => handle.dispose();
    } else if (ctx?.tools && typeof ctx.tools.register === 'function') {
      mountOn(ctx.tools, ctx);
    } else {
      warn('github-autopush: ctx.inject and ctx.tools are both unavailable');
    }
  } catch (err) {
    warn('github-autopush: error during tools injection', err);
  }

  return function disposeTools() {
    if (disposed) return;
    disposed = true;
    for (const fn of Array.from(registeredDisposers)) {
      registeredDisposers.delete(fn);
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    if (typeof injectDisposer === 'function') {
      const fn = injectDisposer;
      injectDisposer = null;
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
  };
}
