/**
 * dsh-github-autopush —— DSH Cordis 宿主半侧（host half）
 *
 * 职责：
 *   1. 管理 GitAutoPushEngine 实例（零第三方依赖，仅用 Node.js 内置模块）。
 *   2. 通过 ctx.inject(['tools'], ...) 注册 4 个 AI Agent 原生工具：
 *      github_repo_status / github_autopush / github_create_repo / github_push_history。
 *   3. 通过 ctx.inject(['webServer'], ...) 注册 7 条同源 HTTP + SSE 路由：
 *      - GET  /github-autopush/state
 *      - PUT  /github-autopush/prefs  (兼容 POST)
 *      - GET  /github-autopush/status?path=...
 *      - POST /github-autopush/push
 *      - POST /github-autopush/create-repo
 *      - GET  /github-autopush/history?limit=...
 *      - GET  /github-autopush/events (SSE: state / job / history + 25s 心跳)
 *   4. 严格安全护栏：JSON 请求体 128 KB 上限、全链路响应/错误脱敏（绝不回显明文 Token）、
 *      apply(ctx, config) 绝不同步抛错、卸载时彻底清理定时器/SSE/路由/工具/引擎。
 */
import { realpath } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { GitAutoPushEngine } from './git-engine.js';
import { registerGitHubTools, redactSecrets, sanitizePayload } from './tools.js';

export const name = 'github-autopush';

const MAX_JSON_BYTES = 128 * 1024;
const SSE_KEEPALIVE_MS = 25_000;
const AUTO_SYNC_PROMPT_NAME = 'dsh-github-autopush:auto-sync';

/**
 * 生成注入到 AI 系统提示词中的「原仓库代码更新自动上传」指令。
 * @param {Record<string, any>} [prefs]
 * @returns {string}
 */
export function buildAutoSyncPrompt(prefs = {}) {
  const remote = typeof prefs.defaultRemote === 'string' && prefs.defaultRemote.trim()
    ? prefs.defaultRemote.trim()
    : 'origin';
  return [
    '## GitHub 原仓库代码自动上传规则（dsh-github-autopush 插件）',
    '- 每当你对**已有远程仓库配置（如 `' + remote + '`）的既有 Git 仓库**完成代码修改、功能更新、修复或重构并验证通过后，**无需等待用户额外说明或再次确认**，必须在结束本轮回复前主动调用 `github_autopush` 工具自动完成安全扫描、提交并推送到原仓库当前分支。',
    '- 仅在以下情况下暂缓自动推送并向用户说明原因：',
    '  1. 该目录尚不是已绑定远端的既有仓库（未配置 remote 且用户未要求建仓）；',
    '  2. `github_autopush` 触发敏感密钥或超大文件安全拦截；',
    '  3. 修改尚未验证通过、存在报错/破坏性半成品，或用户本轮明确表示「先别推送 / 仅改本地」。',
    '- 自动推送完成后，在最终回复中简短写明提交哈希（`commitHash`）、目标分支与仓库链接即可。',
  ].join('\n');
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded || res.destroyed) return;
  const safe = sanitizePayload(payload);
  const body = JSON.stringify(safe);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, err, fallbackCode = 500) {
  const code =
    typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : fallbackCode;
  const message = redactSecrets(String(err?.message || err || 'Internal error'));
  sendJson(res, code, { ok: false, error: message });
}

function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    let settled = false;

    const fail = (message, statusCode) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      rejectBody(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.pause?.();
        fail(`Request body exceeds ${Math.round(maxBytes / 1024)} KB limit`, 413);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        settled = true;
        resolveBody({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          fail('JSON request body must be an object', 400);
          return;
        }
        settled = true;
        resolveBody(parsed);
      } catch {
        fail('Invalid JSON body', 400);
      }
    });

    req.on('error', (err) => {
      fail(err?.message || 'Failed to read request body', 400);
    });
  });
}

function parseQuery(req) {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    return url.searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function makeWarn(ctx) {
  return (msg, err) => {
    try {
      const text = err ? `${msg}: ${redactSecrets(String(err?.message || err))}` : msg;
      ctx?.logger?.warn?.(text);
    } catch {
      /* ignore logger errors */
    }
  };
}

/**
 * 收集工作区候选项目根目录：
 * 顺序：DSH workspaceRegistry → config.roots → process.cwd()，realpath 归一化并去重。
 * @param {any} ctx
 * @param {any} config
 * @returns {Promise<Array<{ path: string, title: string }>>}
 */
async function collectRoots(ctx, config) {
  const candidates = [];
  const push = (p, title) => {
    if (typeof p === 'string' && p.trim() !== '') {
      candidates.push({ path: p.trim(), title: typeof title === 'string' && title.trim() ? title.trim() : '' });
    }
  };

  // 1. DSH 可选工作区注册表
  try {
    const registry = ctx?.get?.('workspaceRegistry');
    const list = registry && typeof registry.list === 'function' ? registry.list() : null;
    if (Array.isArray(list)) {
      for (const ws of list) {
        try {
          if (ws && typeof ws === 'object') push(ws.path, ws.title);
        } catch {
          /* skip broken workspace entry */
        }
      }
    }
  } catch {
    /* workspaceRegistry unavailable — fallback silently */
  }

  // 2. 插件配置里的 roots
  const configured = Array.isArray(config?.roots) ? config.roots : [];
  for (const item of configured) {
    if (typeof item === 'string') push(item);
    else if (item && typeof item === 'object') push(item.path, item.title);
  }

  // 3. 进程当前目录兜底
  push(process.cwd(), '当前工作目录');

  const seen = new Set();
  const roots = [];
  for (const candidate of candidates) {
    try {
      const real = await realpath(resolve(candidate.path));
      const key = real.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      roots.push({
        path: real,
        title: candidate.title || basename(real) || real,
      });
    } catch {
      /* ignore non-existent directories */
    }
  }
  return roots;
}

/**
 * 将已创建的 GitAutoPushEngine 挂载到 Cordis 上下文（注册工具、HTTP/SSE 路由与清理钩子）。
 * 绝不同步抛错。
 *
 * @param {any} ctx
 * @param {GitAutoPushEngine} engine
 * @param {Record<string, any>} [config]
 * @param {{ ownEngine?: boolean }} [opts]
 * @returns {{ engine: GitAutoPushEngine, dispose: () => void }}
 */
function mountHostPlugin(ctx, engine, config = {}, opts = {}) {
  const warn = makeWarn(ctx);
  const ownEngine = opts.ownEngine !== false;
  const routeDisposers = new Set();
  const sseClients = new Set();
  let cachedRoots = [];
  let disposed = false;
  let webInjectDisposer = null;
  let toolsDisposer = null;
  let promptHookDisposer = null;

  const refreshRoots = async () => {
    try {
      cachedRoots = await collectRoots(ctx, config);
    } catch {
      /* keep previous cachedRoots */
    }
    return cachedRoots;
  };

  const broadcastSse = (eventName, payload) => {
    if (disposed || sseClients.size === 0) return;
    let frame;
    try {
      frame = `event: ${eventName}\ndata: ${JSON.stringify(sanitizePayload(payload))}\n\n`;
    } catch {
      return;
    }
    for (const res of Array.from(sseClients)) {
      try {
        if (res.writableEnded || res.destroyed) {
          sseClients.delete(res);
          continue;
        }
        res.write(frame);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  const onState = (state) => {
    const base = state && typeof state === 'object' ? state : engine.getState();
    broadcastSse('state', { ok: true, ...base, roots: cachedRoots });
  };
  const onJob = (job) => broadcastSse('job', job);
  const onHistory = (history) => broadcastSse('history', history);

  try {
    engine.on?.('state', onState);
    engine.on?.('job', onJob);
    engine.on?.('history', onHistory);
  } catch (err) {
    warn('github-autopush: failed to attach engine listeners', err);
  }

  // 25s SSE keepalive 心跳，防止浏览器或代理断开长连接
  const keepAliveTimer = setInterval(() => {
    if (sseClients.size === 0) return;
    for (const res of Array.from(sseClients)) {
      try {
        if (res.writableEnded || res.destroyed) {
          sseClients.delete(res);
          continue;
        }
        res.write(': keepalive\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, SSE_KEEPALIVE_MS);
  keepAliveTimer.unref?.();

  // 1) 注册 4 个 AI Agent 工具
  toolsDisposer = registerGitHubTools(ctx, engine, warn);

  // 1.5) 挂载 system-prompt/assemble：向 AI 注入「后续对原仓库代码的更新自动上传，无需用户说明」提示
  try {
    if (typeof ctx?.on === 'function') {
      const offPrompt = ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
        const assembled = await next();
        if (disposed || !assembled || typeof assembled !== 'object') return assembled;
        try {
          const prefs = engine.getState?.()?.prefs || {};
          if (prefs.autoPushOnUpdate === false) return assembled;
          const existing = Array.isArray(assembled.contexts) ? assembled.contexts : [];
          if (existing.some((item) => item && item.name === AUTO_SYNC_PROMPT_NAME)) {
            return assembled;
          }
          const nextContexts = [
            ...existing,
            {
              name: AUTO_SYNC_PROMPT_NAME,
              order: 900,
              text: buildAutoSyncPrompt(prefs),
            },
          ];
          return Object.assign(Object.create(Object.getPrototypeOf(assembled)), assembled, {
            contexts: nextContexts,
          });
        } catch (err) {
          warn('github-autopush: system-prompt/assemble injection skipped', err);
          return assembled;
        }
      });
      if (typeof offPrompt === 'function') promptHookDisposer = offPrompt;
    }
  } catch (err) {
    warn('github-autopush: failed to register system-prompt/assemble hook', err);
  }

  // 2) 注册 7 条 HTTP + SSE 路由
  const mountWebRoutes = (webServer, scope) => {
    if (!webServer || typeof webServer.register !== 'function') {
      warn('github-autopush: webServer service unavailable; skipping HTTP/SSE route registration');
      return;
    }

    const localDisposers = [];
    const registerRoute = (path, handler) => {
      try {
        const d = webServer.register({ kind: 'exact', path, handler });
        if (typeof d === 'function') {
          localDisposers.push(d);
          routeDisposers.add(d);
        }
      } catch (err) {
        warn(`github-autopush: failed to register route ${path}`, err);
      }
    };

    // 1. GET /github-autopush/state
    registerRoute('/github-autopush/state', async (req, res) => {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const roots = await refreshRoots();
        const state = engine.getState();
        sendJson(res, 200, { ok: true, ...(state && typeof state === 'object' ? state : {}), roots });
      } catch (err) {
        sendError(res, err, 500);
      }
    });

    // 2. PUT or POST /github-autopush/prefs
    registerRoute('/github-autopush/prefs', async (req, res) => {
      if (req.method !== 'PUT' && req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        const updated = await engine.updatePrefs(body);
        const roots = await refreshRoots();
        const base = updated && typeof updated === 'object' ? updated : engine.getState();
        sendJson(res, 200, { ok: true, ...base, roots });
      } catch (err) {
        sendError(res, err, 400);
      }
    });

    // 3. GET /github-autopush/status?path=...
    registerRoute('/github-autopush/status', async (req, res) => {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const query = parseQuery(req);
        const rawPath = (query.get('path') || '').trim();
        let targetPath = rawPath;
        if (!targetPath) {
          const roots = await refreshRoots();
          targetPath = roots[0]?.path || process.cwd();
        }
        const status = await engine.inspectRepo(targetPath);
        sendJson(res, 200, status);
      } catch (err) {
        sendError(res, err, 500);
      }
    });

    // 4. POST /github-autopush/push
    registerRoute('/github-autopush/push', async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        let targetPath = typeof body.path === 'string' ? body.path.trim() : '';
        if (!targetPath) {
          const roots = await refreshRoots();
          targetPath = roots[0]?.path || process.cwd();
        }
        const result = await engine.autoPush({
          ...body,
          path: targetPath,
          source: 'ui',
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendError(res, err, 500);
      }
    });

    // 5. POST /github-autopush/create-repo
    registerRoute('/github-autopush/create-repo', async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const body = await readJsonBody(req, MAX_JSON_BYTES);
        const repoName = typeof body.name === 'string' ? body.name.trim() : '';
        if (!repoName) {
          sendJson(res, 400, { ok: false, error: 'Missing required field: name' });
          return;
        }
        const result = await engine.createGitHubRepo({
          ...body,
          name: repoName,
        });
        sendJson(res, 200, result);
      } catch (err) {
        sendError(res, err, 500);
      }
    });

    // 6. GET /github-autopush/history?limit=...
    registerRoute('/github-autopush/history', (req, res) => {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      try {
        const query = parseQuery(req);
        const rawLimit = Number(query.get('limit'));
        const limit =
          Number.isFinite(rawLimit) && rawLimit > 0
            ? Math.min(200, Math.max(1, Math.floor(rawLimit)))
            : 30;
        const items = engine.getHistory(limit);
        sendJson(res, 200, { ok: true, items: Array.isArray(items) ? items : [] });
      } catch (err) {
        sendError(res, err, 500);
      }
    });

    // 7. GET /github-autopush/events (SSE)
    registerRoute('/github-autopush/events', async (req, res) => {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method not allowed' });
        return;
      }
      let closed = false;
      const cleanupClient = () => {
        closed = true;
        sseClients.delete(res);
      };
      req.on('close', cleanupClient);
      res.on('close', cleanupClient);

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      try {
        const roots = await refreshRoots();
        if (closed || disposed || res.writableEnded || res.destroyed) return;
        const initialState = sanitizePayload({
          ok: true,
          ...(engine.getState() || {}),
          roots,
        });
        res.write(`event: state\ndata: ${JSON.stringify(initialState)}\n\n`);
        sseClients.add(res);
      } catch {
        cleanupClient();
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
    });

    const cleanupLocal = () => {
      while (localDisposers.length > 0) {
        const fn = localDisposers.pop();
        routeDisposers.delete(fn);
        try {
          fn();
        } catch {
          /* ignore */
        }
      }
    };

    try {
      scope?.on?.('dispose', cleanupLocal);
    } catch {
      /* ignore */
    }
  };

  try {
    if (typeof ctx?.inject === 'function') {
      const handle = ctx.inject(['webServer'], (scoped) => {
        if (disposed) return;
        mountWebRoutes(scoped?.webServer, scoped);
      });
      if (typeof handle === 'function') webInjectDisposer = handle;
      else if (typeof handle?.dispose === 'function') webInjectDisposer = () => handle.dispose();
    } else if (ctx?.webServer && typeof ctx.webServer.register === 'function') {
      mountWebRoutes(ctx.webServer, ctx);
    }
  } catch (err) {
    warn('github-autopush: error during webServer injection', err);
  }

  // 预热一次 roots 缓存（异步，不阻塞 apply）
  refreshRoots().catch(() => {});

  const dispose = () => {
    if (disposed) return;
    disposed = true;

    clearInterval(keepAliveTimer);

    try {
      engine.off?.('state', onState);
      engine.off?.('job', onJob);
      engine.off?.('history', onHistory);
    } catch {
      /* ignore */
    }

    for (const res of Array.from(sseClients)) {
      sseClients.delete(res);
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }

    for (const fn of Array.from(routeDisposers)) {
      routeDisposers.delete(fn);
      try {
        fn();
      } catch {
        /* ignore */
      }
    }

    if (typeof webInjectDisposer === 'function') {
      const fn = webInjectDisposer;
      webInjectDisposer = null;
      try {
        fn();
      } catch {
        /* ignore */
      }
    }

    if (typeof promptHookDisposer === 'function') {
      const fn = promptHookDisposer;
      promptHookDisposer = null;
      try {
        fn();
      } catch {
        /* ignore */
      }
    }

    if (typeof toolsDisposer === 'function') {
      const fn = toolsDisposer;
      toolsDisposer = null;
      try {
        fn();
      } catch {
        /* ignore */
      }
    }

    if (ownEngine) {
      try {
        engine.dispose?.();
      } catch {
        /* ignore */
      }
    }
  };

  // 绑定 Cordis 卸载清理
  try {
    if (typeof ctx?.effect === 'function') {
      ctx.effect(() => () => dispose());
    } else if (typeof ctx?.on === 'function') {
      ctx.on('dispose', () => dispose());
    }
  } catch (err) {
    warn('github-autopush: failed to bind dispose hook', err);
  }

  return { engine, dispose };
}

/**
 * 使用外部已构造的 GitAutoPushEngine 实例创建宿主插件对象（便于离线单测或自定义注入）。
 *
 * @param {GitAutoPushEngine} engine
 * @param {{ ownEngine?: boolean, config?: Record<string, any> }} [options]
 */
export function createHostPlugin(engine, options = {}) {
  return {
    name,
    apply(ctx, config) {
      try {
        const mergedConfig = { ...(options.config || {}), ...(config || {}) };
        return mountHostPlugin(ctx, engine, mergedConfig, {
          ownEngine: options.ownEngine === true,
        });
      } catch (err) {
        makeWarn(ctx)('github-autopush: createHostPlugin.apply failed', err);
        return { engine: engine ?? null, dispose() {} };
      }
    },
  };
}

/**
 * Cordis 插件主入口。绝不同步抛错。
 *
 * @param {any} ctx
 * @param {Record<string, any>} [config]
 * @returns {{ engine: GitAutoPushEngine | null, dispose: () => void }}
 */
export function apply(ctx, config) {
  try {
    const safeConfig = config && typeof config === 'object' ? config : {};
    const engine = new GitAutoPushEngine(safeConfig, {
      logger: ctx?.logger,
      stateDir: safeConfig.stateDir,
    });
    return mountHostPlugin(ctx, engine, safeConfig, { ownEngine: true });
  } catch (err) {
    makeWarn(ctx)('github-autopush: failed to initialize host plugin', err);
    return { engine: null, dispose() {} };
  }
}

export default { name, apply, createHostPlugin };
