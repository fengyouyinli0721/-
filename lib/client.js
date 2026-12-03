window.__ModuleLoader__.load({
  id: 'dsh-github-autopush',
  factory: (require) => {
    const React = require('react');
    const { useCallback, useEffect, useRef, useState, useSyncExternalStore } = React;
    const e = React.createElement;

    const API = '/github-autopush';
    const STYLE_ID = 'dsh-github-autopush-css';

    const CSS = `
.gap-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:transparent;color:var(--dsw-alias-label-primary,inherit);font-size:12px;font-weight:500;cursor:pointer;transition:background .15s,border-color .15s;white-space:nowrap}
.gap-btn:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.gap-btn.active{border-color:#2563eb;color:#2563eb;background:rgba(37,99,235,.08)}
.gap-sidebar-btn{width:100%;justify-content:space-between;height:34px;padding:0 10px;border:none;border-radius:8px}
.gap-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;flex-shrink:0}
.gap-dot.busy{background:#f59e0b;animation:gap-pulse 1.1s infinite}
@keyframes gap-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(.8)}}
.gap-panel{position:fixed;top:52px;right:16px;width:420px;max-width:calc(100vw - 24px);max-height:calc(100vh - 68px);display:flex;flex-direction:column;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.24));background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1,#1b1d21));color:var(--dsw-alias-label-primary,#e5e7eb);box-shadow:0 14px 40px rgba(0,0,0,.32);z-index:1200;overflow:hidden;font-family:inherit;font-size:12.5px;line-height:1.45}
.gap-hdr{display:flex;align-items:center;justify-content:space-between;padding:11px 14px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06))}
.gap-title{display:flex;align-items:center;gap:7px;font-weight:600;font-size:13.5px}
.gap-kbd{font-size:10px;padding:1px 5px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));opacity:.65}
.gap-x{width:26px;height:26px;border-radius:6px;border:none;background:transparent;color:inherit;cursor:pointer;font-size:16px;line-height:1;opacity:.72}
.gap-x:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));opacity:1}
.gap-tabs{display:flex;gap:4px;padding:7px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,transparent)}
.gap-tab{flex:1;padding:6px 8px;border-radius:7px;border:none;background:transparent;color:inherit;opacity:.72;font-size:12px;font-weight:500;cursor:pointer;transition:all .15s}
.gap-tab:hover{opacity:1;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1))}
.gap-tab.on{opacity:1;background:var(--dsw-alias-bg-layer-2,rgba(37,99,235,.14));color:#3b82f6;font-weight:600}
.gap-body{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.gap-card{padding:10px 11px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06));display:flex;flex-direction:column;gap:7px}
.gap-card-title{font-weight:600;font-size:12px;display:flex;align-items:center;justify-content:space-between}
.gap-row{display:flex;align-items:center;gap:6px}
.gap-col{display:flex;flex-direction:column;gap:4px}
.gap-lbl{font-size:11.5px;opacity:.76}
.gap-in,.gap-sel{width:100%;box-sizing:border-box;height:31px;padding:0 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.26));background:var(--dsw-alias-bg-layer-1,rgba(0,0,0,.15));color:var(--dsw-alias-label-primary,inherit);font-size:12px;outline:none}
.gap-in:focus,.gap-sel:focus{border-color:#3b82f6}
.gap-chk{display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;user-select:none}
.gap-chk input{margin:0;accent-color:#3b82f6}
.gap-act{flex:1;height:33px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.26));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12));color:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:opacity .15s,background .15s}
.gap-act:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.22))}
.gap-act.pri{border-color:#2563eb;background:#2563eb;color:#fff}
.gap-act.pri:hover:not(:disabled){background:#1d4ed8}
.gap-act.warn{border-color:#d97706;background:#d97706;color:#fff}
.gap-act.danger{border-color:#dc2626;color:#ef4444;background:transparent}
.gap-act:disabled{opacity:.5;cursor:not-allowed}
.gap-sm-btn{height:28px;padding:0 9px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.26));background:transparent;color:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}
.gap-sm-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14))}
.gap-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border-radius:999px;font-size:10.5px;font-weight:600;background:rgba(128,128,128,.16)}
.gap-badge.ok{background:rgba(34,197,94,.16);color:#22c55e}
.gap-badge.warn{background:rgba(245,158,11,.18);color:#f59e0b}
.gap-badge.err{background:rgba(239,68,68,.18);color:#ef4444}
.gap-badge.info{background:rgba(59,130,246,.16);color:#3b82f6}
.gap-banner{padding:9px 10px;border-radius:8px;font-size:12px;display:flex;flex-direction:column;gap:5px;border:1px solid transparent}
.gap-banner.ok{background:rgba(34,197,94,.1);border-color:rgba(34,197,94,.32)}
.gap-banner.warn{background:rgba(245,158,11,.12);border-color:rgba(245,158,11,.36)}
.gap-banner.err{background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.34)}
.gap-steps{display:flex;flex-direction:column;gap:4px;font-size:11.5px}
.gap-step{display:flex;align-items:flex-start;gap:6px;padding:2px 0}
.gap-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;word-break:break-all}
.gap-link{color:#3b82f6;text-decoration:none;word-break:break-all}
.gap-link:hover{text-decoration:underline}
.gap-muted{opacity:.66;font-size:11.5px}
.gap-hist-item{padding:9px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.05));display:flex;flex-direction:column;gap:4px}
.gap-grid2{display:grid;grid-template-columns:1fr 1fr;gap:6px}
`;

    function installCss() {
      let el = document.getElementById(STYLE_ID);
      if (!el) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        el.textContent = CSS;
        document.head.appendChild(el);
      }
      return () => { const cur = document.getElementById(STYLE_ID); if (cur) cur.remove(); };
    }

    const store = {
      open: false,
      tab: 'push',
      loaded: false,
      prefs: {
        defaultBranch: 'main',
        defaultRemote: 'origin',
        defaultVisibility: 'private',
        autoInit: true,
        autoGitignore: true,
        secretScan: true,
        blockOnSecret: true,
        autoPullRebase: false,
        commitPrefix: '',
      },
      hasToken: false,
      tokenSource: null,
      activeJob: null,
      stats: null,
      historyCount: 0,
      roots: [],
      history: [],
      sseConnected: false,
      selectedPath: '',
      overrideRemote: '',
    };

    let snapshot = { ...store };
    const listeners = new Set();

    function emit() {
      snapshot = { ...store };
      listeners.forEach((fn) => { try { fn(); } catch (_) {} });
    }

    function patchStore(partial) {
      Object.assign(store, partial);
      emit();
    }

    function setOpen(next) {
      const val = Boolean(next);
      if (store.open === val) return;
      store.open = val;
      emit();
      if (val) { refreshState(); refreshHistory(); }
    }

    function useStore() {
      return useSyncExternalStore(
        (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
        () => snapshot,
        () => snapshot
      );
    }

    async function apiJson(path, opts) {
      const res = await fetch(API + path, { headers: { 'Content-Type': 'application/json' }, ...opts });
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch (_) { data = { ok: false, error: text || res.statusText }; }
      if (!res.ok && data.ok === undefined) data.ok = false;
      if (!res.ok && !data.error) data.error = `HTTP ${res.status}`;
      return data;
    }

    function applyStatePayload(data) {
      if (!data || typeof data !== 'object') return;
      const src = data.state && typeof data.state === 'object' ? data.state : data;
      const next = { loaded: true };
      if (src.prefs) next.prefs = { ...store.prefs, ...src.prefs };
      if (typeof src.hasToken === 'boolean') next.hasToken = src.hasToken;
      if ('tokenSource' in src) next.tokenSource = src.tokenSource;
      if ('activeJob' in src) next.activeJob = src.activeJob;
      if ('stats' in src) next.stats = src.stats;
      if (typeof src.historyCount === 'number') next.historyCount = src.historyCount;
      if (Array.isArray(src.roots)) {
        next.roots = src.roots;
        if (!store.selectedPath && src.roots.length > 0) next.selectedPath = src.roots[0].path || '';
      }
      patchStore(next);
    }

    async function refreshState() {
      try {
        const data = await apiJson('/state');
        if (data && data.ok !== false) applyStatePayload(data);
      } catch (_) {}
    }

    async function refreshHistory() {
      try {
        const data = await apiJson('/history?limit=30');
        if (data && Array.isArray(data.items)) patchStore({ history: data.items, historyCount: data.items.length });
      } catch (_) {}
    }

    function startSse() {
      refreshState();
      refreshHistory();
      let es = null;
      let closed = false;
      let retryTimer = null;

      const connect = () => {
        if (closed) return;
        try { es = new EventSource(API + '/events'); } catch (_) { return; }
        es.onopen = () => patchStore({ sseConnected: true });
        es.addEventListener('state', (ev) => {
          try { applyStatePayload(JSON.parse(ev.data)); } catch (_) {}
        });
        es.addEventListener('job', (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            const job = payload && 'activeJob' in payload ? payload.activeJob : payload;
            patchStore({ activeJob: job && job.status === 'done' && !job.running ? null : job });
          } catch (_) {}
        });
        es.addEventListener('history', (ev) => {
          try {
            const payload = JSON.parse(ev.data);
            if (Array.isArray(payload)) {
              patchStore({ history: payload, historyCount: payload.length });
            } else if (payload && Array.isArray(payload.items)) {
              patchStore({ history: payload.items, historyCount: payload.items.length });
            } else if (payload && typeof payload === 'object') {
              const id = payload.id || `${payload.ts || Date.now()}-${payload.commitHash || ''}`;
              const next = [payload, ...store.history.filter((x) => (x.id || '') !== id)].slice(0, 30);
              patchStore({ history: next, historyCount: Math.max(store.historyCount + 1, next.length) });
            }
          } catch (_) {}
        });
        es.onerror = () => {
          patchStore({ sseConnected: false });
          if (es) { es.close(); es = null; }
          if (!closed && !retryTimer) retryTimer = setTimeout(() => { retryTimer = null; connect(); }, 3500);
        };
      };

      connect();
      return () => { closed = true; if (retryTimer) clearTimeout(retryTimer); if (es) es.close(); };
    }

    function toWebUrl(url) {
      if (!url || typeof url !== 'string') return '';
      const s = url.trim();
      if (/^https?:\/\//i.test(s)) return s.replace(/\.git$/i, '');
      const ssh = s.match(/^git@([^:]+):(.+?)(?:\.git)?$/i);
      return ssh ? `https://${ssh[1]}/${ssh[2]}` : '';
    }

    function extractRemoteUrl(remotes, preferred) {
      if (!remotes) return '';
      if (Array.isArray(remotes)) {
        const item = remotes.find((r) => r && r.name === (preferred || 'origin')) || remotes[0];
        return typeof item === 'string' ? item : (item && (item.url || item.pushUrl || item.fetchUrl)) || '';
      }
      if (typeof remotes === 'object') {
        const k = preferred && remotes[preferred] ? preferred : Object.keys(remotes)[0];
        const v = k ? remotes[k] : '';
        return typeof v === 'string' ? v : (v && v.url) || '';
      }
      return '';
    }

    function fmtTime(val) {
      if (!val) return '';
      const d = new Date(val);
      if (Number.isNaN(d.getTime())) return String(val);
      const pad = (n) => String(n).padStart(2, '0');
      return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    const isJobBusy = (job) => Boolean(job && job.running !== false && job.status !== 'done');

    function GitHubIcon({ size = 15 }) {
      return e(
        'svg',
        { width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor', style: { flexShrink: 0 } },
        e('path', { d: 'M12 .5a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.02c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49 1 .11-.78.42-1.3.76-1.6-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.82.58A12 12 0 0 0 12 .5Z' })
      );
    }

    function HeaderButton() {
      const s = useStore();
      const busy = isJobBusy(s.activeJob);
      return e(
        'button',
        { type: 'button', className: `gap-btn${s.open ? ' active' : ''}`, title: 'GitHub 一键上传 (Alt+G)', onClick: () => setOpen(!s.open) },
        e(GitHubIcon, { size: 14 }),
        e('span', null, 'GitHub'),
        busy ? e('span', { className: 'gap-dot busy' }) : s.hasToken ? e('span', { className: 'gap-dot' }) : null
      );
    }

    function SidebarButton() {
      const s = useStore();
      const busy = isJobBusy(s.activeJob);
      return e(
        'button',
        { type: 'button', className: `gap-btn gap-sidebar-btn${s.open ? ' active' : ''}`, title: '打开 GitHub 一键上传面板 (Alt+G)', onClick: () => setOpen(!s.open) },
        e('span', { className: 'gap-row' }, e(GitHubIcon, { size: 15 }), e('span', null, 'GitHub 上传')),
        busy ? e('span', { className: 'gap-badge warn' }, '推送中') : s.historyCount > 0 ? e('span', { className: 'gap-badge' }, s.historyCount) : null
      );
    }

    function StepList({ steps }) {
      if (!Array.isArray(steps) || steps.length === 0) return null;
      const meta = (st) => {
        if (st === 'ok' || st === 'done' || st === 'success') return ['✓', '#22c55e'];
        if (st === 'error' || st === 'failed' || st === 'blocked') return ['✕', '#ef4444'];
        if (st === 'skip' || st === 'skipped') return ['–', 'inherit'];
        return ['…', '#f59e0b'];
      };
      return e(
        'div',
        { className: 'gap-card' },
        e('div', { className: 'gap-card-title' }, '执行步骤'),
        e(
          'div',
          { className: 'gap-steps' },
          steps.map((item, idx) => {
            const obj = typeof item === 'string' ? { label: item, status: 'ok' } : item || {};
            const [icon, color] = meta(obj.status || 'ok');
            const detail = obj.detail || obj.message || '';
            return e(
              'div',
              { key: idx, className: 'gap-step' },
              e('span', { style: { color, fontWeight: 700, width: 14, flexShrink: 0 } }, icon),
              e(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                e('div', null, obj.label || obj.name || obj.step || `步骤 ${idx + 1}`),
                detail ? e('div', { className: 'gap-muted gap-mono' }, detail) : null
              )
            );
          })
        )
      );
    }

    function PushTab({ s }) {
      const [repoPath, setRepoPath] = useState(s.selectedPath || (s.roots[0] && s.roots[0].path) || '');
      const [remoteUrl, setRemoteUrl] = useState('');
      const [branch, setBranch] = useState(s.prefs.defaultBranch || 'main');
      const [message, setMessage] = useState('');
      const [autoInit, setAutoInit] = useState(s.prefs.autoInit !== false);
      const [secretScan, setSecretScan] = useState(s.prefs.secretScan !== false);
      const [pullBeforePush, setPullBeforePush] = useState(Boolean(s.prefs.autoPullRebase));
      const [status, setStatus] = useState(null);
      const [statusLoading, setStatusLoading] = useState(false);
      const [pushing, setPushing] = useState(false);
      const [result, setResult] = useState(null);
      const lastLoadedPath = useRef('');

      useEffect(() => {
        if (!repoPath && s.roots.length > 0) {
          const p = s.roots[0].path || '';
          setRepoPath(p);
          patchStore({ selectedPath: p });
        }
      }, [s.roots, repoPath]);

      useEffect(() => {
        if (s.overrideRemote) {
          setRemoteUrl(s.overrideRemote);
          patchStore({ overrideRemote: '' });
        }
      }, [s.overrideRemote]);

      const loadStatus = useCallback(async (targetPath, syncFields) => {
        const p = (targetPath || '').trim();
        if (!p) return;
        setStatusLoading(true);
        try {
          const data = await apiJson(`/status?path=${encodeURIComponent(p)}`);
          setStatus(data);
          lastLoadedPath.current = p;
          if (data && data.ok !== false && syncFields) {
            const det = extractRemoteUrl(data.remotes, s.prefs.defaultRemote);
            if (det) setRemoteUrl(det);
            setBranch(data.branch || s.prefs.defaultBranch || 'main');
          }
        } catch (err) {
          setStatus({ ok: false, error: String(err && err.message ? err.message : err) });
        } finally {
          setStatusLoading(false);
        }
      }, [s.prefs.defaultBranch, s.prefs.defaultRemote]);

      useEffect(() => {
        if (repoPath && repoPath !== lastLoadedPath.current) loadStatus(repoPath, true);
      }, [repoPath, loadStatus]);

      const runPush = async ({ dryRun, allowSecrets }) => {
        if (!repoPath.trim()) { setResult({ ok: false, error: '请先选择或填写本地项目路径' }); return; }
        setPushing(true);
        setResult(null);
        try {
          const data = await apiJson('/push', {
            method: 'POST',
            body: JSON.stringify({
              path: repoPath.trim(),
              remoteUrl: remoteUrl.trim() || undefined,
              branch: branch.trim() || s.prefs.defaultBranch || 'main',
              message: message.trim() || undefined,
              autoInit,
              autoGitignore: autoInit,
              secretScan,
              pullBeforePush,
              dryRun: Boolean(dryRun),
              allowSecrets: Boolean(allowSecrets),
            }),
          });
          setResult(data);
          loadStatus(repoPath, false);
          refreshHistory();
          refreshState();
        } catch (err) {
          setResult({ ok: false, error: String(err && err.message ? err.message : err) });
        } finally {
          setPushing(false);
        }
      };

      const detectedRemote = status ? extractRemoteUrl(status.remotes, s.prefs.defaultRemote) : '';
      const remoteWeb = toWebUrl(remoteUrl || detectedRemote);
      const busy = pushing || isJobBusy(s.activeJob);
      const liveSteps = (s.activeJob && Array.isArray(s.activeJob.steps) && s.activeJob.steps.length > 0)
        ? s.activeJob.steps
        : (result && Array.isArray(result.steps) ? result.steps : []);

      const statusBadge = !status ? null
        : status.exists === false ? e('span', { className: 'gap-badge err' }, '路径不存在')
        : status.gitAvailable === false ? e('span', { className: 'gap-badge err' }, '未检测到 Git')
        : status.isRepo === false ? e('span', { className: 'gap-badge warn' }, '未初始化 Git')
        : status.clean ? e('span', { className: 'gap-badge ok' }, '工作区干净')
        : e('span', { className: 'gap-badge info' }, `${status.totalChanges || 0} 处变更`);

      return e(
        React.Fragment,
        null,
        e(
          'div',
          { className: 'gap-col' },
          s.roots.length > 0
            ? e(
                'select',
                {
                  className: 'gap-sel',
                  value: s.roots.some((r) => r.path === repoPath) ? repoPath : '',
                  onChange: (ev) => {
                    const p = ev.target.value;
                    if (p) { setRepoPath(p); patchStore({ selectedPath: p }); loadStatus(p, true); }
                  },
                },
                e('option', { value: '' }, '选择工作区目录...'),
                s.roots.map((r, i) => e('option', { key: r.path || i, value: r.path }, `${r.title || r.path} (${r.path})`))
              )
            : null,
          e(
            'div',
            { className: 'gap-row' },
            e('input', {
              className: 'gap-in',
              placeholder: '输入本地目录绝对路径...',
              value: repoPath,
              onChange: (ev) => { setRepoPath(ev.target.value); patchStore({ selectedPath: ev.target.value }); },
              onBlur: () => loadStatus(repoPath, false),
            }),
            e('button', { type: 'button', className: 'gap-sm-btn', disabled: statusLoading || !repoPath.trim(), onClick: () => loadStatus(repoPath, true) }, statusLoading ? '检查中' : '刷新')
          )
        ),

        status
          ? e(
              'div',
              { className: 'gap-card' },
              e('div', { className: 'gap-card-title' }, e('span', null, '仓库状态'), statusBadge),
              status.ok === false && status.error
                ? e('div', { className: 'gap-muted', style: { color: '#ef4444' } }, status.error)
                : e(
                    React.Fragment,
                    null,
                    e(
                      'div',
                      { className: 'gap-row', style: { flexWrap: 'wrap', gap: '8px' } },
                      e('span', { className: 'gap-muted' }, `分支: ${status.branch || '(无)'}`),
                      (status.ahead || status.behind) ? e('span', { className: 'gap-muted' }, `↑${status.ahead || 0} ↓${status.behind || 0}`) : null,
                      status.isRepo && !status.clean ? e('span', { className: 'gap-muted' }, `暂存 ${status.staged || 0} · 修改 ${status.unstaged || 0} · 新增 ${status.untracked || 0}`) : null
                    ),
                    remoteWeb
                      ? e('a', { className: 'gap-link gap-mono', href: remoteWeb, target: '_blank', rel: 'noopener noreferrer' }, remoteWeb)
                      : e('div', { className: 'gap-muted' }, '未绑定远程仓库（可在下方填写或到「设置与建仓」新建）'),
                    status.lastCommit
                      ? e('div', { className: 'gap-muted gap-mono' }, typeof status.lastCommit === 'string'
                          ? `最近提交: ${status.lastCommit}`
                          : `最近提交: ${(status.lastCommit.shortHash || status.lastCommit.hash || '').slice(0, 7)} ${status.lastCommit.message || ''}`)
                      : null
                  )
            )
          : null,

        e('div', { className: 'gap-col' },
          e('label', { className: 'gap-lbl' }, '远程仓库地址 (remoteUrl)'),
          e('input', { className: 'gap-in gap-mono', placeholder: 'https://github.com/username/repo.git', value: remoteUrl, onChange: (ev) => setRemoteUrl(ev.target.value) })
        ),

        e('div', { className: 'gap-grid2' },
          e('div', { className: 'gap-col' },
            e('label', { className: 'gap-lbl' }, '目标分支'),
            e('input', { className: 'gap-in', placeholder: 'main', value: branch, onChange: (ev) => setBranch(ev.target.value) })
          ),
          e('div', { className: 'gap-col' },
            e('label', { className: 'gap-lbl' }, '提交说明'),
            e('input', { className: 'gap-in', placeholder: '留空自动生成', value: message, onChange: (ev) => setMessage(ev.target.value) })
          )
        ),

        e('div', { className: 'gap-card', style: { gap: '5px' } },
          e('label', { className: 'gap-chk' }, e('input', { type: 'checkbox', checked: autoInit, onChange: (ev) => setAutoInit(ev.target.checked) }), '自动 git init 并生成 .gitignore'),
          e('label', { className: 'gap-chk' }, e('input', { type: 'checkbox', checked: secretScan, onChange: (ev) => setSecretScan(ev.target.checked) }), '推送前扫描密钥/敏感信息'),
          e('label', { className: 'gap-chk' }, e('input', { type: 'checkbox', checked: pullBeforePush, onChange: (ev) => setPullBeforePush(ev.target.checked) }), '推送前自动 pull --rebase')
        ),

        e('div', { className: 'gap-row' },
          e('button', { type: 'button', className: 'gap-act', disabled: busy, onClick: () => runPush({ dryRun: true, allowSecrets: false }) }, busy ? '执行中...' : '预演检查'),
          e('button', { type: 'button', className: 'gap-act pri', disabled: busy, onClick: () => runPush({ dryRun: false, allowSecrets: false }) }, busy ? '推送中...' : '自动提交并推送')
        ),

        e(StepList, { steps: liveSteps }),

        result
          ? e(
              'div',
              { className: `gap-banner ${result.ok ? 'ok' : result.blockedBy === 'secrets' ? 'warn' : 'err'}` },
              e('div', { style: { fontWeight: 600 } },
                result.ok
                  ? result.dryRun ? '✓ 预演检查通过（未实际推送）' : result.alreadyUpToDate ? '✓ 远程仓库已是最新' : '✓ 自动提交并推送成功'
                  : result.blockedBy === 'secrets' ? '⚠ 检测到疑似敏感信息，已拦截推送' : `✕ 推送失败: ${result.error || '未知错误'}`
              ),
              result.commitHash ? e('div', { className: 'gap-mono' }, `Commit: ${String(result.commitHash).slice(0, 8)} · 分支: ${result.branch || branch}${typeof result.pushedFilesCount === 'number' ? ` · ${result.pushedFilesCount} 文件` : ''}`) : null,
              result.commitMessage ? e('div', { className: 'gap-muted' }, `说明: ${result.commitMessage}`) : null,
              result.repoWebUrl ? e('a', { className: 'gap-link gap-mono', href: result.repoWebUrl, target: '_blank', rel: 'noopener noreferrer' }, result.repoWebUrl) : null,
              result.hint ? e('div', { className: 'gap-muted' }, `提示: ${result.hint}`) : null,
              Array.isArray(result.largeFiles) && result.largeFiles.length > 0
                ? e('div', { className: 'gap-muted' }, `大文件提醒: ${result.largeFiles.map((f) => (typeof f === 'string' ? f : `${f.path || f.file} (${f.sizeMB || f.size || ''})`)).join(', ')}`)
                : null,
              Array.isArray(result.findings) && result.findings.length > 0
                ? e(
                    'div',
                    { className: 'gap-col', style: { marginTop: 4 } },
                    result.findings.slice(0, 8).map((f, i) =>
                      e('div', { key: i, className: 'gap-mono', style: { fontSize: '11px' } }, `• ${f.file || f.path || 'unknown'}${f.line ? `:${f.line}` : ''} [${f.rule || f.type || f.kind || 'secret'}]${f.match || f.preview ? ` ${f.match || f.preview}` : ''}`)
                    ),
                    result.findings.length > 8 ? e('div', { className: 'gap-muted' }, `... 还有 ${result.findings.length - 8} 条`) : null
                  )
                : null,
              result.blockedBy === 'secrets'
                ? e('button', { type: 'button', className: 'gap-act warn', style: { marginTop: 4, flex: 'none' }, disabled: busy, onClick: () => runPush({ dryRun: false, allowSecrets: true }) }, '忽略告警强制推送')
                : null
            )
          : null
      );
    }

    function HistoryTab({ s }) {
      const [loading, setLoading] = useState(false);
      const reload = async () => { setLoading(true); await refreshHistory(); setLoading(false); };

      return e(
        React.Fragment,
        null,
        e('div', { className: 'gap-row', style: { justifyContent: 'space-between' } },
          e('span', { className: 'gap-muted' }, `最近 ${s.history.length} 条记录`),
          e('button', { type: 'button', className: 'gap-sm-btn', disabled: loading, onClick: reload }, loading ? '刷新中' : '刷新记录')
        ),
        s.history.length === 0
          ? e('div', { className: 'gap-card gap-muted', style: { textAlign: 'center', padding: '20px 10px' } }, '暂无上传记录')
          : s.history.map((item, idx) => {
              const src = String(item.source || item.origin || '').toLowerCase();
              const isAi = src.includes('ai') || src.includes('tool') || src.includes('agent');
              const webUrl = item.repoWebUrl || toWebUrl(item.remoteUrl);
              const failed = item.ok === false || item.status === 'failed' || item.status === 'error';
              const badgeCls = item.blockedBy ? 'warn' : failed ? 'err' : item.dryRun ? 'info' : 'ok';
              const badgeTxt = item.blockedBy ? '已拦截' : failed ? '失败' : item.dryRun ? '预演' : item.alreadyUpToDate ? '已最新' : '成功';
              return e(
                'div',
                { key: item.id || idx, className: 'gap-hist-item' },
                e('div', { className: 'gap-row', style: { justifyContent: 'space-between' } },
                  e('div', { className: 'gap-row' },
                    e('span', { className: `gap-badge ${isAi ? 'info' : ''}` }, isAi ? 'AI' : '面板'),
                    e('span', { className: `gap-badge ${badgeCls}` }, badgeTxt),
                    item.branch ? e('span', { className: 'gap-mono gap-muted' }, item.branch) : null,
                    item.commitHash ? e('span', { className: 'gap-mono gap-muted' }, String(item.commitHash).slice(0, 7)) : null
                  ),
                  e('span', { className: 'gap-muted' }, fmtTime(item.ts || item.timestamp || item.createdAt))
                ),
                e('div', { className: 'gap-mono', style: { fontWeight: 500 } }, item.repoName || item.path || item.repoPath || '(未命名仓库)'),
                item.commitMessage ? e('div', { className: 'gap-muted' }, item.commitMessage) : null,
                item.error ? e('div', { style: { color: '#ef4444', fontSize: '11.5px' } }, item.error) : null,
                webUrl ? e('a', { className: 'gap-link gap-mono', href: webUrl, target: '_blank', rel: 'noopener noreferrer' }, webUrl) : null
              );
            })
      );
    }

    function SettingsTab({ s }) {
      const [tokenInput, setTokenInput] = useState('');
      const [tokenMsg, setTokenMsg] = useState(null);
      const [savingToken, setSavingToken] = useState(false);

      const [repoName, setRepoName] = useState('');
      const [repoDesc, setRepoDesc] = useState('');
      const [repoPrivate, setRepoPrivate] = useState((s.prefs.defaultVisibility || 'private') !== 'public');
      const [autoBind, setAutoBind] = useState(true);
      const [creating, setCreating] = useState(false);
      const [createRes, setCreateRes] = useState(null);

      const [prefsForm, setPrefsForm] = useState({ ...s.prefs });
      const [savingPrefs, setSavingPrefs] = useState(false);
      const [prefsMsg, setPrefsMsg] = useState(null);

      useEffect(() => { setPrefsForm((prev) => ({ ...prev, ...s.prefs })); }, [s.prefs]);

      const saveToken = async (clear) => {
        if (!clear && !tokenInput.trim()) { setTokenMsg({ ok: false, text: '请输入 GitHub Personal Access Token' }); return; }
        setSavingToken(true);
        setTokenMsg(null);
        try {
          const res = await apiJson('/prefs', { method: 'PUT', body: JSON.stringify(clear ? { clearToken: true } : { token: tokenInput.trim() }) });
          if (res.ok === false) setTokenMsg({ ok: false, text: res.error || '操作失败' });
          else { setTokenInput(''); setTokenMsg({ ok: true, text: clear ? '已清除本地保存的 Token' : 'Token 已安全保存' }); refreshState(); }
        } catch (err) {
          setTokenMsg({ ok: false, text: String(err && err.message ? err.message : err) });
        } finally {
          setSavingToken(false);
        }
      };

      const createRepo = async () => {
        if (!repoName.trim()) { setCreateRes({ ok: false, error: '请输入新仓库名称' }); return; }
        setCreating(true);
        setCreateRes(null);
        try {
          const res = await apiJson('/create-repo', {
            method: 'POST',
            body: JSON.stringify({
              name: repoName.trim(),
              description: repoDesc.trim() || undefined,
              private: repoPrivate,
              repoPath: autoBind && s.selectedPath ? s.selectedPath : undefined,
            }),
          });
          setCreateRes(res);
          if (res.ok !== false && (res.cloneUrl || res.htmlUrl)) {
            patchStore({ overrideRemote: res.cloneUrl || res.htmlUrl });
            setRepoName('');
            setRepoDesc('');
          }
        } catch (err) {
          setCreateRes({ ok: false, error: String(err && err.message ? err.message : err) });
        } finally {
          setCreating(false);
        }
      };

      const savePrefs = async () => {
        setSavingPrefs(true);
        setPrefsMsg(null);
        try {
          const res = await apiJson('/prefs', {
            method: 'PUT',
            body: JSON.stringify({
              defaultBranch: prefsForm.defaultBranch || 'main',
              defaultRemote: prefsForm.defaultRemote || 'origin',
              defaultVisibility: prefsForm.defaultVisibility || 'private',
              autoInit: Boolean(prefsForm.autoInit),
              autoGitignore: Boolean(prefsForm.autoGitignore),
              secretScan: Boolean(prefsForm.secretScan),
              blockOnSecret: Boolean(prefsForm.blockOnSecret),
              autoPullRebase: Boolean(prefsForm.autoPullRebase),
              autoPushOnUpdate: prefsForm.autoPushOnUpdate !== false,
              commitPrefix: prefsForm.commitPrefix || '',
            }),
          });
          if (res.ok === false) setPrefsMsg({ ok: false, text: res.error || '保存失败' });
          else { setPrefsMsg({ ok: true, text: '默认偏好已保存' }); refreshState(); }
        } catch (err) {
          setPrefsMsg({ ok: false, text: String(err && err.message ? err.message : err) });
        } finally {
          setSavingPrefs(false);
        }
      };

      const togglePref = (key, label) => e(
        'label',
        { key, className: 'gap-chk' },
        e('input', { type: 'checkbox', checked: Boolean(prefsForm[key]), onChange: (ev) => setPrefsForm({ ...prefsForm, [key]: ev.target.checked }) }),
        label
      );

      return e(
        React.Fragment,
        null,
        e('div', { className: 'gap-card' },
          e('div', { className: 'gap-card-title' },
            e('span', null, 'GitHub Token (PAT)'),
            e('span', { className: `gap-badge ${s.hasToken ? 'ok' : 'warn'}` }, s.hasToken ? `已配置 (${s.tokenSource || 'stored'})` : '未配置')
          ),
          e('input', { type: 'password', className: 'gap-in gap-mono', placeholder: '粘贴 ghp_... 或 github_pat_... (需 repo 权限)', value: tokenInput, onChange: (ev) => setTokenInput(ev.target.value) }),
          e('div', { className: 'gap-row' },
            e('button', { type: 'button', className: 'gap-act pri', disabled: savingToken, onClick: () => saveToken(false) }, '保存 Token'),
            e('button', { type: 'button', className: 'gap-act danger', disabled: savingToken || !s.hasToken, onClick: () => saveToken(true) }, '清除 Token')
          ),
          tokenMsg ? e('div', { className: `gap-banner ${tokenMsg.ok ? 'ok' : 'err'}` }, tokenMsg.text) : null
        ),

        e('div', { className: 'gap-card' },
          e('div', { className: 'gap-card-title' }, '快速新建 GitHub 仓库'),
          e('input', { className: 'gap-in', placeholder: '仓库名称 (例如 my-awesome-app)', value: repoName, onChange: (ev) => setRepoName(ev.target.value) }),
          e('input', { className: 'gap-in', placeholder: '仓库简介 (可选)', value: repoDesc, onChange: (ev) => setRepoDesc(ev.target.value) }),
          e('div', { className: 'gap-row', style: { justifyContent: 'space-between' } },
            e('label', { className: 'gap-chk' }, e('input', { type: 'checkbox', checked: repoPrivate, onChange: (ev) => setRepoPrivate(ev.target.checked) }), '设为私有仓库'),
            e('label', { className: 'gap-chk' }, e('input', { type: 'checkbox', checked: autoBind, onChange: (ev) => setAutoBind(ev.target.checked) }), '自动绑定当前目录')
          ),
          e('button', { type: 'button', className: 'gap-act pri', style: { flex: 'none' }, disabled: creating, onClick: createRepo }, creating ? '创建中...' : '创建仓库并填入远程地址'),
          createRes
            ? e(
                'div',
                { className: `gap-banner ${createRes.ok !== false ? 'ok' : 'err'}` },
                createRes.ok !== false
                  ? e(React.Fragment, null,
                      e('div', { style: { fontWeight: 600 } }, `✓ 已创建 ${createRes.fullName || ''}`),
                      createRes.htmlUrl ? e('a', { className: 'gap-link gap-mono', href: createRes.htmlUrl, target: '_blank', rel: 'noopener noreferrer' }, createRes.htmlUrl) : null
                    )
                  : e(React.Fragment, null,
                      e('div', null, `✕ ${createRes.error || '创建失败'}`),
                      createRes.hint ? e('div', { className: 'gap-muted' }, createRes.hint) : null
                    )
              )
            : null
        ),

        e('div', { className: 'gap-card' },
          e('div', { className: 'gap-card-title' }, '默认上传偏好'),
          e('div', { className: 'gap-grid2' },
            e('div', { className: 'gap-col' }, e('label', { className: 'gap-lbl' }, '默认分支'), e('input', { className: 'gap-in', value: prefsForm.defaultBranch || '', onChange: (ev) => setPrefsForm({ ...prefsForm, defaultBranch: ev.target.value }) })),
            e('div', { className: 'gap-col' }, e('label', { className: 'gap-lbl' }, '默认 Remote'), e('input', { className: 'gap-in', value: prefsForm.defaultRemote || '', onChange: (ev) => setPrefsForm({ ...prefsForm, defaultRemote: ev.target.value }) })),
            e('div', { className: 'gap-col' }, e('label', { className: 'gap-lbl' }, '提交前缀'), e('input', { className: 'gap-in', placeholder: '如 chore:', value: prefsForm.commitPrefix || '', onChange: (ev) => setPrefsForm({ ...prefsForm, commitPrefix: ev.target.value }) })),
            e('div', { className: 'gap-col' },
              e('label', { className: 'gap-lbl' }, '建仓默认可见性'),
              e('select', { className: 'gap-sel', value: prefsForm.defaultVisibility || 'private', onChange: (ev) => setPrefsForm({ ...prefsForm, defaultVisibility: ev.target.value }) },
                e('option', { value: 'private' }, '私有 (private)'),
                e('option', { value: 'public' }, '公开 (public)')
              )
            )
          ),
          togglePref('autoInit', '自动 git init'),
          togglePref('autoGitignore', '自动生成 .gitignore'),
          togglePref('secretScan', '默认启用敏感信息扫描'),
          togglePref('blockOnSecret', '命中敏感信息时阻断推送'),
          togglePref('autoPullRebase', '推送前默认 pull --rebase'),
          togglePref('autoPushOnUpdate', '修改原仓库代码后自动提示 AI 上传（无需用户说明）'),
          e('button', { type: 'button', className: 'gap-act', style: { flex: 'none' }, disabled: savingPrefs, onClick: savePrefs }, savingPrefs ? '保存中...' : '保存默认设置'),
          prefsMsg ? e('div', { className: `gap-banner ${prefsMsg.ok ? 'ok' : 'err'}` }, prefsMsg.text) : null
        )
      );
    }

    function MainPanel() {
      const s = useStore();
      if (!s.open) return null;

      return e(
        'div',
        { className: 'gap-panel', role: 'dialog', 'aria-label': 'GitHub 自动上传面板' },
        e('div', { className: 'gap-hdr' },
          e('div', { className: 'gap-title' }, e(GitHubIcon, { size: 16 }), e('span', null, 'GitHub 自动上传'), e('span', { className: 'gap-kbd' }, 'Alt+G')),
          e('div', { className: 'gap-row' },
            s.prefs && s.prefs.autoPushOnUpdate !== false
              ? e('span', { className: 'gap-badge ok', title: '已向 AI 注入提示：原仓库代码更新后自动上传' }, '自动同步开')
              : null,
            e('span', { className: `gap-badge ${s.hasToken ? 'ok' : 'warn'}` }, s.hasToken ? 'PAT 就绪' : '无 PAT'),
            e('button', { type: 'button', className: 'gap-x', title: '关闭 (Esc)', onClick: () => setOpen(false) }, '×')
          )
        ),
        e('div', { className: 'gap-tabs' },
          [['push', '一键上传'], ['history', `上传记录${s.historyCount ? ` (${s.historyCount})` : ''}`], ['settings', '设置与建仓']].map(([id, label]) =>
            e('button', { key: id, type: 'button', className: `gap-tab${s.tab === id ? ' on' : ''}`, onClick: () => patchStore({ tab: id }) }, label)
          )
        ),
        e('div', { className: 'gap-body' },
          s.tab === 'push' ? e(PushTab, { s }) : s.tab === 'history' ? e(HistoryTab, { s }) : e(SettingsTab, { s })
        )
      );
    }

    const name = 'github-autopush';
    const inject = ['slots'];
    function apply(ctx) {
      ctx.effect(() => installCss());
      ctx.effect(() => startSse());
      ctx.slots.inject('conversation.session.header.actions', () =>
        ctx.slots.register({ name: 'conversation.session.header.actions', id: 'github-autopush-header', order: 42 }, HeaderButton)
      );
      ctx.slots.inject('sidebar.footer.action', () =>
        ctx.slots.register({ name: 'sidebar.footer.action', id: 'github-autopush-sidebar', order: 42 }, SidebarButton)
      );
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'github-autopush-panel', order: 94 }, MainPanel)
      );
      ctx.effect(() => {
        const onKey = (ev) => {
          if (ev.key === 'Escape' && store.open) setOpen(false);
          else if (ev.altKey && (ev.key === 'g' || ev.key === 'G')) { ev.preventDefault(); setOpen(!store.open); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      });
    }
    return { name, inject, apply };
  },
});
