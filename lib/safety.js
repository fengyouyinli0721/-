/**
 * @fileoverview Safety checks, secret scanning, .gitignore management, and
 * Conventional Commit message generation for dsh-github-autopush.
 *
 * Pure ESM, Node.js >= 20, zero external dependencies.
 */

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * GitHub hard per-file size limit (100 MiB).
 */
const GITHUB_HARD_LIMIT_BYTES = 100 * 1024 * 1024;

/**
 * Maximum number of secret findings returned by {@link scanFilesForSecrets}.
 */
const MAX_FINDINGS = 50;

/**
 * Number of leading bytes checked for NUL (0x00) to detect binary files.
 */
const BINARY_SNIFF_BYTES = 8192;

/**
 * Marker comment inserted above rules added by {@link ensureGitignore}.
 */
const GITIGNORE_MARKER = '# Added by dsh-github-autopush';

/**
 * Known binary file extensions skipped during text content scanning.
 */
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tif', '.tiff', '.psd',
  '.pdf', '.zip', '.gz', '.tgz', '.tar', '.bz2', '.xz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.wasm', '.node',
  '.mp3', '.mp4', '.m4a', '.mov', '.avi', '.mkv', '.wav', '.flac', '.ogg', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.sqlite', '.sqlite3', '.db',
  '.pyc', '.pyo', '.class', '.jar', '.war', '.o', '.obj', '.a', '.lib', '.pdb',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
]);

/**
 * Explicit non-sensitive `.env.*` template filenames exempt from `sensitive_file`.
 */
const ENV_TEMPLATE_NAMES = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
]);

/**
 * @typedef {object} SecretPattern
 * @property {string} id - Stable rule identifier.
 * @property {string} label - Human-readable description of the secret type.
 * @property {RegExp} regex - Regular expression used to match secrets in text lines.
 */

/**
 * Built-in secret detection patterns for text content scanning.
 *
 * Note: Sensitive filename checks (`.env`, `id_rsa`, `*.pem`, etc.) are also
 * enforced by {@link scanFilesForSecrets} under the `sensitive_file` rule.
 *
 * @type {ReadonlyArray<SecretPattern>}
 */
export const SECRET_PATTERNS = Object.freeze([
  {
    id: 'github_pat',
    label: 'GitHub Personal Access Token',
    regex: /\b(?:gh[pous]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  },
  {
    id: 'openai_api_key',
    label: 'OpenAI / API Secret Key',
    regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: 'aws_access_key',
    label: 'AWS Access Key ID',
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    id: 'private_key_block',
    label: 'Private Key Block',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    id: 'slack_token',
    label: 'Slack Token',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    id: 'google_api_key',
    label: 'Google API Key',
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: 'discord_token',
    label: 'Discord Bot Token',
    regex: /\b[MN][A-Za-z\d]{23,25}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,38}\b/g,
  },
  {
    id: 'generic_secret_assignment',
    label: 'Hardcoded Secret Assignment',
    regex: /\b(?:api_key|apikey|secret_key|access_token|github_token|password)\s*[:=]\s*["'][A-Za-z0-9_\-./+=]{12,}["']/gi,
  },
]);

/**
 * Sensible default `.gitignore` rules appended by {@link ensureGitignore}.
 *
 * @type {ReadonlyArray<string>}
 */
export const DEFAULT_GITIGNORE_RULES = Object.freeze([
  '.env',
  '.env.*',
  '!.env.example',
  'node_modules/',
  '__pycache__/',
  '.venv/',
  'venv/',
  'dist/',
  'build/',
  '.DS_Store',
  'Thumbs.db',
  '*.pem',
  '*.key',
  '*.p12',
  '.credentials.yaml',
  '*.log',
  '.tmp/',
]);

/**
 * Mask the middle characters of a raw secret so the full value is never exposed.
 *
 * @param {string} raw - Raw matched secret string.
 * @returns {string} Masked preview string (e.g. `ghp_abcd...wxyz` or `***`).
 */
export function maskSecret(raw) {
  if (typeof raw !== 'string') {
    return '***';
  }
  const clean = raw.replace(/[\r\n\t]+/g, ' ').trim();
  if (clean.length <= 10) {
    return '***';
  }
  if (clean.length < 16) {
    return `${clean.slice(0, 2)}...${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 8)}...${clean.slice(-4)}`;
}

/**
 * Normalize a relative repository path to forward slashes without leading `./`.
 *
 * @param {string} relPath
 * @returns {string}
 */
function normalizeRelPath(relPath) {
  if (typeof relPath !== 'string') {
    return '';
  }
  return relPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/\/+/g, '/');
}

/**
 * Deduplicate and normalize an array of relative file paths.
 *
 * @param {unknown} relPaths
 * @returns {string[]}
 */
function dedupeRelPaths(relPaths) {
  if (!Array.isArray(relPaths)) {
    return [];
  }
  const seen = new Set();
  const result = [];
  for (const raw of relPaths) {
    const norm = normalizeRelPath(raw);
    if (!norm || seen.has(norm)) {
      continue;
    }
    seen.add(norm);
    result.push(norm);
  }
  return result;
}

/**
 * Check whether a normalized path should be ignored according to `ignorePaths`.
 *
 * @param {string} normPath
 * @param {Array<string | RegExp>} ignorePaths
 * @returns {boolean}
 */
function isIgnoredPath(normPath, ignorePaths) {
  if (!Array.isArray(ignorePaths) || ignorePaths.length === 0) {
    return false;
  }
  for (const entry of ignorePaths) {
    if (entry instanceof RegExp) {
      entry.lastIndex = 0;
      if (entry.test(normPath)) {
        return true;
      }
      continue;
    }
    if (typeof entry !== 'string') {
      continue;
    }
    const normEntry = normalizeRelPath(entry);
    if (!normEntry) {
      continue;
    }
    const trimmedDir = normEntry.endsWith('/') ? normEntry.slice(0, -1) : normEntry;
    if (normPath === trimmedDir || normPath.startsWith(`${trimmedDir}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Determine whether a repository-relative path represents a sensitive filename.
 *
 * Covers `.env`, `.env.local`, `.env.production` (and other `.env.*` except
 * explicit examples/templates), `id_rsa`, `id_ed25519`, `*.pem`, `*.p12`,
 * `*.pfx`, `.credentials.yaml`, and `*.key`.
 *
 * @param {string} normPath - Forward-slash normalized relative path.
 * @returns {{ sensitive: boolean, label: string }}
 */
function checkSensitiveFilename(normPath) {
  const base = path.posix.basename(normPath);
  const lower = base.toLowerCase();

  if (lower === '.env') {
    return { sensitive: true, label: 'Sensitive environment file (.env)' };
  }
  if (lower.startsWith('.env.') && !ENV_TEMPLATE_NAMES.has(lower)) {
    return { sensitive: true, label: `Sensitive environment file (${base})` };
  }
  if (lower === 'id_rsa' || lower === 'id_ed25519') {
    return { sensitive: true, label: `Sensitive SSH private key (${base})` };
  }
  if (lower === '.credentials.yaml') {
    return { sensitive: true, label: 'Sensitive credentials file (.credentials.yaml)' };
  }
  if (
    lower.endsWith('.pem') ||
    lower.endsWith('.p12') ||
    lower.endsWith('.pfx') ||
    lower.endsWith('.key')
  ) {
    return { sensitive: true, label: `Sensitive key/certificate file (${base})` };
  }

  return { sensitive: false, label: '' };
}

/**
 * Build a safe masked preview string for a regex match.
 *
 * @param {string} ruleId
 * @param {string} matchedText
 * @returns {string}
 */
function buildMatchPreview(ruleId, matchedText) {
  if (ruleId === 'private_key_block') {
    return matchedText;
  }
  if (ruleId === 'generic_secret_assignment') {
    return matchedText.replace(
      /(["'])([A-Za-z0-9_\-./+=]{12,})(["'])/,
      (_full, openQuote, secretVal, closeQuote) => `${openQuote}${maskSecret(secretVal)}${closeQuote}`,
    );
  }
  return maskSecret(matchedText);
}

/**
 * Check whether a buffer appears to contain binary data (NUL byte in prefix).
 *
 * @param {Buffer} buf
 * @returns {boolean}
 */
function isBinaryBuffer(buf) {
  const limit = Math.min(buf.length, BINARY_SNIFF_BYTES);
  for (let i = 0; i < limit; i += 1) {
    if (buf[i] === 0) {
      return true;
    }
  }
  return false;
}

/**
 * Scan repository files for sensitive filenames and hardcoded secrets.
 *
 * @param {string} repoDir - Absolute or relative path to the repository root.
 * @param {string[]} relPaths - Repository-relative file paths to scan.
 * @param {object} [options]
 * @param {number} [options.maxFileBytes=52428800] - Size threshold above which files are recorded in `skippedLarge` (default 50 MiB).
 * @param {number} [options.scanBytes=262144] - Maximum file size in bytes eligible for text content scanning (default 256 KiB).
 * @param {Array<string | RegExp>} [options.ignorePaths=[]] - Paths or regexes to exclude from scanning.
 * @returns {Promise<{
 *   ok: boolean,
 *   scannedCount: number,
 *   findings: Array<{ file: string, line: number, rule: string, label: string, preview: string }>,
 *   skippedLarge: Array<{ file: string, bytes: number }>
 * }>}
 */
export async function scanFilesForSecrets(repoDir, relPaths, options = {}) {
  const {
    maxFileBytes = 52428800,
    scanBytes = 262144,
    ignorePaths = [],
  } = options ?? {};

  const findings = [];
  const skippedLarge = [];
  let scannedCount = 0;

  if (typeof repoDir !== 'string' || !repoDir.trim()) {
    return { ok: true, scannedCount: 0, findings, skippedLarge };
  }

  const rootDir = path.resolve(repoDir);
  const uniquePaths = dedupeRelPaths(relPaths);

  for (const normRel of uniquePaths) {
    if (isIgnoredPath(normRel, ignorePaths)) {
      continue;
    }

    const fullPath = path.resolve(rootDir, normRel);
    let fileStat;
    try {
      fileStat = await stat(fullPath);
    } catch {
      // Unreadable, deleted, or broken symlink — skip defensively.
      continue;
    }

    if (!fileStat.isFile()) {
      continue;
    }

    if (fileStat.size > maxFileBytes) {
      skippedLarge.push({ file: normRel, bytes: fileStat.size });
    }

    let counted = false;
    const sensitiveCheck = checkSensitiveFilename(normRel);
    if (sensitiveCheck.sensitive && findings.length < MAX_FINDINGS) {
      findings.push({
        file: normRel,
        line: 0,
        rule: 'sensitive_file',
        label: sensitiveCheck.label,
        preview: path.posix.basename(normRel),
      });
      scannedCount += 1;
      counted = true;
    }

    if (findings.length >= MAX_FINDINGS) {
      continue;
    }

    if (fileStat.size > scanBytes) {
      continue;
    }

    const ext = path.posix.extname(normRel).toLowerCase();
    if (ext && BINARY_EXTENSIONS.has(ext)) {
      continue;
    }

    if (fileStat.size === 0) {
      if (!counted) {
        scannedCount += 1;
      }
      continue;
    }

    let buf;
    try {
      buf = await readFile(fullPath);
    } catch {
      continue;
    }

    if (isBinaryBuffer(buf)) {
      continue;
    }

    if (!counted) {
      scannedCount += 1;
    }

    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);

    for (let lineIdx = 0; lineIdx < lines.length && findings.length < MAX_FINDINGS; lineIdx += 1) {
      const lineText = lines[lineIdx];
      if (!lineText) {
        continue;
      }

      for (const pattern of SECRET_PATTERNS) {
        if (findings.length >= MAX_FINDINGS) {
          break;
        }
        const flags = pattern.regex.flags.includes('g')
          ? pattern.regex.flags
          : `${pattern.regex.flags}g`;
        const matcher = new RegExp(pattern.regex.source, flags);

        let match;
        while ((match = matcher.exec(lineText)) !== null) {
          findings.push({
            file: normRel,
            line: lineIdx + 1,
            rule: pattern.id,
            label: pattern.label,
            preview: buildMatchPreview(pattern.id, match[0]),
          });
          if (findings.length >= MAX_FINDINGS) {
            break;
          }
          if (match[0].length === 0) {
            matcher.lastIndex += 1;
          }
        }
      }
    }
  }

  return {
    ok: findings.length === 0,
    scannedCount,
    findings,
    skippedLarge,
  };
}

/**
 * Check repository files against a maximum size threshold and GitHub's 100 MiB hard limit.
 *
 * @param {string} repoDir - Repository root directory.
 * @param {string[]} relPaths - Repository-relative file paths to inspect.
 * @param {number} [maxFileBytes=52428800] - Soft size limit in bytes (default 50 MiB).
 * @returns {Promise<Array<{ file: string, bytes: number, limitBytes: number, exceedsGitHubHardLimit: boolean }>>}
 */
export async function checkLargeFiles(repoDir, relPaths, maxFileBytes = 52428800) {
  if (typeof repoDir !== 'string' || !repoDir.trim()) {
    return [];
  }

  const limitBytes = typeof maxFileBytes === 'number' && Number.isFinite(maxFileBytes) && maxFileBytes >= 0
    ? maxFileBytes
    : 52428800;

  const rootDir = path.resolve(repoDir);
  const uniquePaths = dedupeRelPaths(relPaths);
  const largeFiles = [];

  for (const normRel of uniquePaths) {
    const fullPath = path.resolve(rootDir, normRel);
    let fileStat;
    try {
      fileStat = await stat(fullPath);
    } catch {
      continue;
    }

    if (!fileStat.isFile()) {
      continue;
    }

    if (fileStat.size > limitBytes) {
      largeFiles.push({
        file: normRel,
        bytes: fileStat.size,
        limitBytes,
        exceedsGitHubHardLimit: fileStat.size > GITHUB_HARD_LIMIT_BYTES,
      });
    }
  }

  largeFiles.sort((a, b) => b.bytes - a.bytes);
  return largeFiles;
}

/**
 * Ensure `.gitignore` exists and contains all requested rules, appending only
 * missing rules under a `# Added by dsh-github-autopush` marker block.
 *
 * @param {string} repoDir - Repository root directory.
 * @param {object} [options]
 * @param {ReadonlyArray<string>} [options.rules=DEFAULT_GITIGNORE_RULES] - Rules to ensure.
 * @param {boolean} [options.dryRun=false] - When true, compute diff without writing to disk.
 * @returns {Promise<{ created: boolean, updated: boolean, addedRules: string[], path: string }>}
 */
export async function ensureGitignore(repoDir, options = {}) {
  const {
    rules = DEFAULT_GITIGNORE_RULES,
    dryRun = false,
  } = options ?? {};

  const gitignorePath = path.resolve(repoDir || '.', '.gitignore');

  let exists = false;
  let existingContent = '';
  try {
    existingContent = await readFile(gitignorePath, 'utf8');
    exists = true;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code !== 'ENOENT') {
      throw err;
    }
  }

  const existingRuleSet = new Set();
  for (const line of existingContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      existingRuleSet.add(trimmed);
    }
  }

  const addedRules = [];
  const pendingSet = new Set();
  if (Array.isArray(rules)) {
    for (const rawRule of rules) {
      if (typeof rawRule !== 'string') {
        continue;
      }
      const trimmed = rawRule.trim();
      if (!trimmed || existingRuleSet.has(trimmed) || pendingSet.has(trimmed)) {
        continue;
      }
      pendingSet.add(trimmed);
      addedRules.push(trimmed);
    }
  }

  if (addedRules.length === 0) {
    return {
      created: false,
      updated: false,
      addedRules: [],
      path: gitignorePath,
    };
  }

  const eol = existingContent.includes('\r\n') ? '\r\n' : '\n';
  const block = [GITIGNORE_MARKER, ...addedRules].join(eol) + eol;

  let nextContent;
  if (!exists || existingContent.length === 0) {
    nextContent = block;
  } else {
    const separator = existingContent.endsWith(`${eol}${eol}`)
      ? ''
      : existingContent.endsWith(eol)
        ? eol
        : `${eol}${eol}`;
    nextContent = `${existingContent}${separator}${block}`;
  }

  if (!dryRun) {
    await mkdir(path.dirname(gitignorePath), { recursive: true });
    await writeFile(gitignorePath, nextContent, 'utf8');
  }

  return {
    created: !dryRun && !exists,
    updated: !dryRun && exists,
    addedRules,
    path: gitignorePath,
  };
}

/**
 * Valid Conventional Commit types supported by {@link generateCommitMessage}.
 */
const VALID_COMMIT_TYPES = new Set([
  'feat', 'fix', 'docs', 'test', 'chore', 'refactor', 'style', 'ci', 'build',
]);

/**
 * Extract normalized file change entries from a git status summary.
 *
 * @param {object} statusSummary
 * @returns {Array<{ path: string, status: string }>}
 */
function collectStatusEntries(statusSummary) {
  const map = new Map();
  const addEntry = (rawPath, status) => {
    const norm = normalizeRelPath(rawPath);
    if (!norm) {
      return;
    }
    const existing = map.get(norm);
    if (!existing || (existing.status === 'M' && status && status !== 'M')) {
      map.set(norm, { path: norm, status: status || 'M' });
    }
  };

  if (!statusSummary || typeof statusSummary !== 'object') {
    return [];
  }

  const ingestList = (list, defaultStatus) => {
    if (!Array.isArray(list)) {
      return;
    }
    for (const item of list) {
      if (typeof item === 'string') {
        addEntry(item, defaultStatus);
      } else if (item && typeof item === 'object' && typeof item.path === 'string') {
        addEntry(item.path, typeof item.status === 'string' ? item.status : defaultStatus);
      }
    }
  };

  ingestList(statusSummary.staged, 'M');
  ingestList(statusSummary.unstaged, 'M');
  ingestList(statusSummary.untracked, 'A');
  ingestList(statusSummary.files, 'M');

  return Array.from(map.values());
}

/**
 * Classify a single file path into a high-level Conventional Commit category.
 *
 * @param {string} filePath
 * @returns {'docs' | 'test' | 'ci' | 'style' | 'build' | 'chore' | 'code'}
 */
function classifyFileCategory(filePath) {
  const lower = filePath.toLowerCase();
  const base = path.posix.basename(lower);

  if (
    lower.startsWith('.github/workflows/') ||
    lower.startsWith('.circleci/') ||
    base === '.gitlab-ci.yml' ||
    base === 'jenkinsfile'
  ) {
    return 'ci';
  }

  if (
    /(^|\/)(?:__tests__|tests?|specs?)\//.test(lower) ||
    /\.(?:test|spec)\.[a-z0-9]+$/.test(base)
  ) {
    return 'test';
  }

  if (
    lower.startsWith('docs/') ||
    /\.(?:md|mdx|rst|txt)$/.test(base) ||
    base.startsWith('readme') ||
    base.startsWith('changelog') ||
    base.startsWith('license')
  ) {
    return 'docs';
  }

  if (
    /\.(?:css|scss|sass|less|styl)$/.test(base) ||
    base.startsWith('.prettier') ||
    base.startsWith('.eslint') ||
    base.startsWith('eslint.config.')
  ) {
    return 'style';
  }

  if (
    base === 'package.json' ||
    base === 'package-lock.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'yarn.lock' ||
    base === 'makefile' ||
    base === 'pyproject.toml' ||
    base === 'cargo.toml' ||
    base === 'go.mod' ||
    base === 'go.sum' ||
    base.startsWith('dockerfile') ||
    base.startsWith('docker-compose') ||
    base.startsWith('tsconfig') ||
    base.startsWith('vite.config.') ||
    base.startsWith('webpack.config.') ||
    base.startsWith('rollup.config.') ||
    /^requirements.*\.txt$/.test(base)
  ) {
    return 'build';
  }

  if (
    base === '.gitignore' ||
    base === '.gitattributes' ||
    base === '.editorconfig' ||
    base === '.nvmrc' ||
    lower.startsWith('.vscode/')
  ) {
    return 'chore';
  }

  return 'code';
}

/**
 * Parse an optional user hint to extract an explicit Conventional Commit type/scope
 * or keyword-inferred type.
 *
 * @param {string} hint
 * @returns {{ type: string, scope: string, cleanHint: string }}
 */
function parseHint(hint) {
  const trimmed = typeof hint === 'string' ? hint.replace(/\s+/g, ' ').trim() : '';
  if (!trimmed) {
    return { type: '', scope: '', cleanHint: '' };
  }

  const conventionalMatch = trimmed.match(/^([a-z]+)(?:\(([^)]+)\))?:\s*(.+)$/i);
  if (conventionalMatch) {
    const candidateType = conventionalMatch[1].toLowerCase();
    if (VALID_COMMIT_TYPES.has(candidateType)) {
      return {
        type: candidateType,
        scope: sanitizeScope(conventionalMatch[2] || ''),
        cleanHint: conventionalMatch[3].trim(),
      };
    }
  }

  const lower = trimmed.toLowerCase();
  if (/\b(?:fix|bug|bugfix|hotfix|patch|repair|resolve)\b|修复|修补|解决|修正/.test(lower)) {
    return { type: 'fix', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:feat|feature|add|implement|create|init|initial)\b|新增|添加|实现|初始化|功能/.test(lower)) {
    return { type: 'feat', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:docs?|readme|comment)\b|文档|说明|注释/.test(lower)) {
    return { type: 'docs', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:tests?|spec|unit)\b|测试|单测/.test(lower)) {
    return { type: 'test', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:refactor|cleanup|clean up|restructure|simplify)\b|重构|整理|优化/.test(lower)) {
    return { type: 'refactor', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:style|format|lint|prettier)\b|样式|格式/.test(lower)) {
    return { type: 'style', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:ci|workflow|pipeline|github actions?)\b|流水线|工作流/.test(lower)) {
    return { type: 'ci', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:build|deps?|dependencies|bundle|package)\b|构建|打包|依赖/.test(lower)) {
    return { type: 'build', scope: '', cleanHint: trimmed };
  }
  if (/\b(?:chore|misc|maintain|maintenance)\b|杂项|维护|清理/.test(lower)) {
    return { type: 'chore', scope: '', cleanHint: trimmed };
  }

  return { type: '', scope: '', cleanHint: trimmed };
}

/**
 * Sanitize a scope string for Conventional Commits.
 *
 * @param {string} rawScope
 * @returns {string}
 */
function sanitizeScope(rawScope) {
  if (typeof rawScope !== 'string') {
    return '';
  }
  const cleaned = rawScope.trim().replace(/[^a-zA-Z0-9._-]/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }
  return cleaned.slice(0, 24);
}

/**
 * Infer a shared short scope from changed file paths when they belong to a common area.
 *
 * @param {Array<{ path: string, status: string }>} entries
 * @returns {string}
 */
function inferScope(entries) {
  if (entries.length === 0) {
    return '';
  }

  const dirs = entries
    .map((e) => e.path.split('/'))
    .filter((parts) => parts.length > 1);

  if (dirs.length !== entries.length) {
    return '';
  }

  const firstSegments = new Set(dirs.map((parts) => parts[0]));
  if (firstSegments.size !== 1) {
    return '';
  }

  const top = dirs[0][0];
  const genericContainers = new Set(['src', 'lib', 'packages', 'apps', 'plugins', 'modules']);
  if (genericContainers.has(top.toLowerCase())) {
    const secondSegments = new Set(
      dirs.filter((parts) => parts.length > 2).map((parts) => parts[1]),
    );
    if (secondSegments.size === 1 && dirs.every((parts) => parts.length > 2)) {
      return sanitizeScope(dirs[0][1]);
    }
  }

  return sanitizeScope(top);
}

/**
 * Infer Conventional Commit type from file paths and change statuses.
 *
 * @param {Array<{ path: string, status: string }>} entries
 * @returns {string}
 */
function inferTypeFromEntries(entries) {
  if (entries.length === 0) {
    return 'chore';
  }

  const categories = entries.map((e) => classifyFileCategory(e.path));
  const uniqueCategories = new Set(categories);

  if (uniqueCategories.size === 1) {
    const only = categories[0];
    if (only !== 'code') {
      return only;
    }
  }

  // All non-code files across docs/test/ci/style/build/chore
  if (!uniqueCategories.has('code')) {
    if (uniqueCategories.has('ci')) return 'ci';
    if (uniqueCategories.has('build')) return 'build';
    if (uniqueCategories.has('test')) return 'test';
    if (uniqueCategories.has('docs')) return 'docs';
    if (uniqueCategories.has('style')) return 'style';
    return 'chore';
  }

  let addedCode = 0;
  let renamedCount = 0;
  let deletedCount = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const st = (entries[i].status || '').toUpperCase();
    if (st.includes('R')) {
      renamedCount += 1;
    } else if (st.includes('D')) {
      deletedCount += 1;
    } else if ((st.includes('A') || st === '??') && categories[i] === 'code') {
      addedCode += 1;
    }
  }

  if (renamedCount > 0 && renamedCount >= entries.length / 2) {
    return 'refactor';
  }
  if (addedCode > 0) {
    return 'feat';
  }
  if (deletedCount === entries.length) {
    return 'chore';
  }
  return 'chore';
}

/**
 * Safely truncate text to a maximum UTF-16 code unit length without cutting
 * in the middle of a surrogate pair.
 *
 * @param {string} text
 * @param {number} maxLen
 * @returns {string}
 */
function truncateSubject(text, maxLen = 72) {
  if (text.length <= maxLen) {
    return text;
  }
  if (maxLen <= 3) {
    return text.slice(0, maxLen);
  }
  const chars = Array.from(text);
  let out = '';
  for (const ch of chars) {
    if (out.length + ch.length > maxLen - 3) {
      break;
    }
    out += ch;
  }
  return `${out.trimEnd()}...`;
}

/**
 * Generate a Conventional Commit message from git status summary, optional diff
 * stat, and user options.
 *
 * @param {object} statusSummary
 * @param {Array<{ path: string, status: string } | string>} [statusSummary.staged]
 * @param {Array<{ path: string, status: string } | string>} [statusSummary.unstaged]
 * @param {string[]} [statusSummary.untracked]
 * @param {string[]} [statusSummary.files]
 * @param {string} [diffStat=''] - Optional output of `git diff --stat`.
 * @param {object} [options]
 * @param {string} [options.hint=''] - Optional user hint (English or Chinese).
 * @param {string} [options.prefix=''] - Optional subject prefix (e.g. ticket ID).
 * @returns {{ message: string, subject: string, type: string, scope: string, fileCount: number }}
 */
export function generateCommitMessage(statusSummary, diffStat = '', options = {}) {
  const { hint = '', prefix = '' } = options ?? {};

  const entries = collectStatusEntries(statusSummary);
  const fileCount = entries.length;
  const parsedHint = parseHint(hint);

  const type = parsedHint.type || inferTypeFromEntries(entries);
  const scope = parsedHint.scope || inferScope(entries);

  let added = 0;
  let modified = 0;
  let deleted = 0;
  let renamed = 0;
  for (const entry of entries) {
    const st = (entry.status || 'M').toUpperCase();
    if (st.includes('D')) {
      deleted += 1;
    } else if (st.includes('R')) {
      renamed += 1;
    } else if (st.includes('A') || st === '??') {
      added += 1;
    } else {
      modified += 1;
    }
  }

  const cleanPrefix = typeof prefix === 'string' && prefix.trim()
    ? `${prefix.trim()} `
    : '';
  const headerPrefix = `${cleanPrefix}${type}${scope ? `(${scope})` : ''}: `;

  let summaryDesc;
  if (parsedHint.cleanHint) {
    summaryDesc = parsedHint.cleanHint;
  } else if (fileCount === 0) {
    summaryDesc = 'update workspace';
  } else if (fileCount === 1) {
    const base = path.posix.basename(entries[0].path);
    const verb = added === 1 ? 'add' : deleted === 1 ? 'remove' : renamed === 1 ? 'rename' : 'update';
    summaryDesc = `${verb} ${base}`;
  } else if (fileCount <= 3) {
    const names = entries.map((e) => path.posix.basename(e.path)).join(', ');
    const verb = added === fileCount
      ? 'add'
      : deleted === fileCount
        ? 'remove'
        : 'update';
    summaryDesc = `${verb} ${names}`;
  } else {
    const verb = added === fileCount
      ? 'add'
      : deleted === fileCount
        ? 'remove'
        : 'update';
    summaryDesc = `${verb} ${fileCount} files`;
  }

  const subject = truncateSubject(`${headerPrefix}${summaryDesc}`, 72);

  const bodyLines = [];
  if (fileCount > 0) {
    const breakdown = [];
    if (added > 0) breakdown.push(`${added} added`);
    if (modified > 0) breakdown.push(`${modified} modified`);
    if (deleted > 0) breakdown.push(`${deleted} deleted`);
    if (renamed > 0) breakdown.push(`${renamed} renamed`);
    bodyLines.push(`Files changed: ${fileCount} (${breakdown.join(', ')})`);

    const previewFiles = entries.slice(0, 5).map((e) => `- ${e.path}`);
    bodyLines.push(...previewFiles);
    if (fileCount > 5) {
      bodyLines.push(`- ... and ${fileCount - 5} more`);
    }
  }

  if (typeof diffStat === 'string' && diffStat.trim()) {
    const statLines = diffStat
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const summaryLine = statLines.find((l) => /\bfiles?\s+changed\b/i.test(l));
    if (summaryLine) {
      bodyLines.push(summaryLine);
    }
  }

  const message = bodyLines.length > 0 ? `${subject}\n\n${bodyLines.join('\n')}` : subject;

  return {
    message,
    subject,
    type,
    scope,
    fileCount,
  };
}
