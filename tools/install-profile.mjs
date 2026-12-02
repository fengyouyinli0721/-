#!/usr/bin/env node
/**
 * dsh-github-autopush profile 安装 / 卸载脚本
 *
 * 用法：
 *   node tools/install-profile.mjs                   # 安装到当前 $DSH_PROFILE（默认 desktop）
 *   node tools/install-profile.mjs --profile web     # 安装到指定 profile
 *   node tools/install-profile.mjs --uninstall       # 从 profile 卸载（保留插件源码）
 *   node tools/install-profile.mjs --dry-run         # 仅预览将执行的变更
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'dsh-github-autopush';
const PACKAGE_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function parseArgs(argv) {
  const opts = {
    profile: process.env.DSH_PROFILE || 'desktop',
    uninstall: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--uninstall' || arg === '-u') opts.uninstall = true;
    else if (arg === '--dry-run' || arg === '-n') opts.dryRun = true;
    else if (arg === '--profile' || arg === '-p') {
      opts.profile = argv[i + 1] || opts.profile;
      i += 1;
    } else if (arg.startsWith('--profile=')) {
      opts.profile = arg.slice('--profile='.length) || opts.profile;
    }
  }
  return opts;
}

function resolveProfileDir(profileName) {
  if (process.env.DSH_PROFILE_DIR && profileName === (process.env.DSH_PROFILE || 'desktop')) {
    return resolve(process.env.DSH_PROFILE_DIR);
  }
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(dshHome, 'profiles', profileName);
}

function toPosixLink(absPath) {
  return 'link:' + absPath.replace(/\\/g, '/');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const profileDir = resolveProfileDir(opts.profile);
  const pkgPath = join(profileDir, 'package.json');
  const nodeModulesDir = join(profileDir, 'node_modules');
  const linkPath = join(nodeModulesDir, PACKAGE_NAME);

  console.log(`[${PACKAGE_NAME}] profile: ${opts.profile}`);
  console.log(`[${PACKAGE_NAME}] profileDir: ${profileDir}`);
  console.log(`[${PACKAGE_NAME}] packageRoot: ${PACKAGE_ROOT}`);

  if (!existsSync(pkgPath)) {
    console.error(`错误：找不到 profile 的 package.json：${pkgPath}`);
    process.exit(1);
  }

  const rawPkg = readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(rawPkg);
  pkg.dependencies = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {};
  pkg.dsh = pkg.dsh && typeof pkg.dsh === 'object' ? pkg.dsh : {};
  pkg.dsh.profile = pkg.dsh.profile && typeof pkg.dsh.profile === 'object' ? pkg.dsh.profile : {};
  const bundles = Array.isArray(pkg.dsh.profile.bundles) ? [...pkg.dsh.profile.bundles] : [];

  if (opts.uninstall) {
    const hadDep = PACKAGE_NAME in pkg.dependencies;
    delete pkg.dependencies[PACKAGE_NAME];
    const nextBundles = bundles.filter((item) => item !== PACKAGE_NAME);
    pkg.dsh.profile.bundles = nextBundles;

    if (opts.dryRun) {
      console.log('[dry-run] 将卸载：', { hadDep, removedFromBundles: nextBundles.length !== bundles.length, linkPath });
      return;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    copyFileSync(pkgPath, `${pkgPath}.bak-github-autopush-${stamp}`);
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

    if (existsSync(linkPath)) {
      rmSync(linkPath, { recursive: true, force: true });
      console.log(`[${PACKAGE_NAME}] 已移除链接：${linkPath}`);
    }
    console.log(`[${PACKAGE_NAME}] 卸载完成，重启 DSH GUI 后生效。`);
    return;
  }

  const linkSpec = toPosixLink(PACKAGE_ROOT);
  pkg.dependencies[PACKAGE_NAME] = linkSpec;
  if (!bundles.includes(PACKAGE_NAME)) {
    bundles.push(PACKAGE_NAME);
  }
  pkg.dsh.profile.bundles = bundles;

  if (opts.dryRun) {
    console.log('[dry-run] 将写入 dependencies:', { [PACKAGE_NAME]: linkSpec });
    console.log('[dry-run] 将确保 bundles 包含:', PACKAGE_NAME);
    console.log('[dry-run] 将创建目录链接:', `${linkPath} -> ${PACKAGE_ROOT}`);
    return;
  }

  mkdirSync(nodeModulesDir, { recursive: true });
  try {
    const stat = lstatSync(linkPath);
    if (stat) {
      rmSync(linkPath, { recursive: true, force: true });
    }
  } catch {
    // 链接尚不存在，直接创建
  }
  symlinkSync(PACKAGE_ROOT, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${pkgPath}.bak-github-autopush-${stamp}`;
  copyFileSync(pkgPath, backupPath);
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  console.log(`[${PACKAGE_NAME}] 已备份 package.json -> ${backupPath}`);
  console.log(`[${PACKAGE_NAME}] 已创建链接 -> ${linkPath}`);
  console.log(`[${PACKAGE_NAME}] 安装完成！重启 DSH GUI 后生效（快捷键 Alt+G 打开面板，或直接让 AI 调用 github_autopush 工具）。`);
}

main();
