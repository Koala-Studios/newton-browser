import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { buildNativeLauncher, buildNativeRuntime } from './native-artifacts.ts';
import { hashNativeFile } from './native-file.ts';
import { nativePlatformLayout } from './native-platform.ts';
import type { NativeBrowserFamily } from './native-platform.ts';
import { publishNativeRegistrationFile, removeNativeRegistrationFile } from './native-registration-file.ts';
import { plainDirectory, publishDirectory, publishWhole, removeStage } from './whole-file.ts';

const execute = promisify(execFile);
type NativeLocalOptions = { browser?: NativeBrowserFamily };

export async function installNativeLocal(
  root: string,
  extensionId: string,
  options: NativeLocalOptions = {},
) {
  if (!/^[a-p]{32}$/.test(extensionId)) throw new Error('native_install_arguments');
  const browser = options.browser ?? 'chrome';
  const platform = process.platform;
  const homeDirectory = platform === 'linux' || platform === 'darwin' ? os.homedir() : undefined;
  const hostName = `newton.browser.${extensionId}`;
  const layout = nativePlatformLayout({
    platform,
    browser,
    hostName,
    ...(homeDirectory ? {homeDirectory} : {}),
    ...(platform === 'linux' && process.env.XDG_CONFIG_HOME ? {configDirectory: process.env.XDG_CONFIG_HOME} : {}),
  });
  root = path.resolve(root);
  await plainDirectory(path.dirname(root), 'native_directory_invalid');
  await ensureNativeOwner(root, extensionId);
  await plainDirectory(root, "native_directory_invalid", 'private');
  if (platform === 'linux') {
    await ensureLinuxConfigBase(homeDirectory!, layout.registration.kind === 'file' ? layout.registration.path : undefined);
  }
  const connections = path.join(root, 'connections');
  try {
    await fs.mkdir(connections, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  await plainDirectory(connections, 'native_directory_invalid', 'private');
  const artifacts = path.dirname(fileURLToPath(import.meta.url));
  const entry = await fs.readFile(path.join(artifacts, 'native-host.js'));
  const { digest } = await buildNativeRuntime(root, entry, process.execPath, layout.runtimeName);
  const launcher = await buildNativeLauncher(root, await fs.readFile(path.join(artifacts, 'native-launcher.cjs')), layout.launcherName,
    path.join(root, 'builds', digest, layout.runtimeName));
  await publishNativeJson(root, 'launcher.json', { digest });
  const manifest = path.join(root, 'manifest.json');
  await publishNativeJson(root, 'manifest.json', {
    name: hostName,
    description: 'Newton local tab connection',
    path: launcher,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  });
  if (layout.registration.kind === 'registry') {
    await execute('reg.exe', ['add', layout.registration.key, '/ve', '/t', 'REG_SZ', '/d', manifest, '/f'], { windowsHide: true });
    return {
      root,
      digest,
      registry: layout.registration.key,
      registration: layout.registration,
      unregister: () => unregisterNativeLocal(root, extensionId, { browser }),
    };
  }
  await publishNativeRegistrationFile(root, layout.registration.path);
  return {
    root,
    digest,
    registration: layout.registration,
    unregister: () => unregisterNativeLocal(root, extensionId, { browser }),
  };
}

export async function unregisterNativeLocal(root: string, extensionId: string, options: NativeLocalOptions = {}): Promise<void> {
  if (!/^[a-p]{32}$/.test(extensionId)) throw new Error('native_install_arguments');
  const browser = options.browser ?? 'chrome';
  const platform = process.platform;
  const hostName = `newton.browser.${extensionId}`;
  const layout = nativePlatformLayout({
    platform,
    browser,
    hostName,
    ...(platform === 'linux' || platform === 'darwin' ? {homeDirectory: os.homedir()} : {}),
    ...(platform === 'linux' && process.env.XDG_CONFIG_HOME ? {configDirectory: process.env.XDG_CONFIG_HOME} : {}),
  });
  const canonical = await plainDirectory(path.resolve(root), 'native_directory_invalid');
  if (layout.registration.kind === 'registry') {
    const manifest = path.join(canonical, 'manifest.json');
    const { stdout } = await execute('reg.exe', ['query', layout.registration.key, '/ve'], { windowsHide: true });
    if (!nativeRegistrationMatches(stdout, manifest)) throw new Error('native_registration_changed');
    await execute('reg.exe', ['delete', layout.registration.key, '/f'], { windowsHide: true });
    return;
  }
  await removeNativeRegistrationFile(canonical, layout.registration.path);
}

export function nativeRegistrationMatches(stdout: string, manifest: string): boolean {
  const values = stdout.split(/\r?\n/).flatMap(line => {
    const value = /\sREG_SZ\s+(.+)$/u.exec(line)?.[1]?.trim();
    return value === undefined ? [] : [value];
  });
  return values.length === 1 && path.resolve(values[0]!).toLowerCase() === path.resolve(manifest).toLowerCase();
}

async function ensureNativeOwner(root: string, extensionId: string): Promise<void> {
  const windows = process.platform === 'win32', filename = path.join(root, 'installation.json');
  if (!windows && process.platform !== 'linux' && process.platform !== 'darwin') throw new Error('native_install_arguments');
  let exists = true;
  try {
    if (windows) await fs.lstat(root);
    else await plainDirectory(root, 'native_owner_changed', 'private');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') exists = false;
    else throw error;
  }
  if (!exists) {
    const parent = path.dirname(root);
    if (!windows) await plainDirectory(parent, 'native_directory_invalid', 'private');
    const stage = await fs.mkdtemp(path.join(parent, '.newton-native-stage-'));
    const identity = await fs.lstat(stage);
    try {
      if (windows) await allowCurrentUserOnly(stage);
      else await fs.chmod(stage, 0o700);
      await fs.writeFile(path.join(stage, 'installation.json'), JSON.stringify({ version: 1, extensionId }) + '\n', { flag: 'wx', mode: 0o600 });
      await publishDirectory(stage, root);
    } finally {
      await removeStage(stage, identity, ['installation.json']);
    }
  }
  try {
    const stat = await fs.lstat(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('native_owner_changed');
    if (!windows) {
      const owner = await fs.lstat(filename);
      if ((owner.mode & 0o0022) !== 0 || owner.uid !== process.getuid?.()) throw new Error('native_owner_changed');
      await plainDirectory(root, 'native_owner_changed', 'private');
    }
    await hashNativeFile(filename, 4096);
    const owner = JSON.parse(await fs.readFile(filename, 'utf8'));
    if (owner?.version !== 1 || owner.extensionId !== extensionId) throw new Error('native_owner_changed');
  } catch {
    throw new Error('native_owner_changed');
  }
}

async function allowCurrentUserOnly(directory: string): Promise<void> {
  const { stdout } = await execute(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', '[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],
    { windowsHide: true },
  );
  const sid = stdout.trim();
  if (!/^S-1-[0-9-]+$/.test(sid)) throw new Error('native_owner_unknown');
  await execute('icacls.exe', [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'], { windowsHide: true });
}

export async function publishNativeJson(root: string, name: 'launcher.json' | 'manifest.json', value: unknown): Promise<void> {
  const destination = path.join(root, name);
  const text = JSON.stringify(value) + '\n';
  const alreadyPublished = async () => {
    try {
      await hashNativeFile(destination, 16384);
      return (await fs.readFile(destination, 'utf8')) === text;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  };
  if (await alreadyPublished()) return;
  try { await publishWhole(destination, text); }
  catch (error) {
    if (!['EPERM', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '') || !await alreadyPublished()) throw error;
  }
}

async function ensureLinuxConfigBase(homeDirectory: string, registrationPath?: string): Promise<void> {
  if (!registrationPath) return;
  const configDirectory = path.dirname(path.dirname(path.dirname(registrationPath)));
  await plainDirectory(homeDirectory, 'native_install_arguments', 'shared');
  const expected = path.join(homeDirectory, '.config');
  if (path.resolve(configDirectory) === path.resolve(expected)) {
    await fs.mkdir(configDirectory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  }
  await plainDirectory(configDirectory, 'native_install_arguments', 'shared');
}
