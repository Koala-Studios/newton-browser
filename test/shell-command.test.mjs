import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shellCommand } from '../apps/mcp-server/src/package-metadata.ts';

// The instructions named a `newton-browser` command. An installed client starts the package's file and no shell knows that name.
test('the command workers are told to run in a shell runs there', { skip: process.platform === 'win32' && 'POSIX shell' }, t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shell command-'))); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(path.dirname(fileURLToPath(import.meta.url)), '../apps/mcp-server'), installed = path.join(root, 'package 1');
  fs.mkdirSync(installed); fs.cpSync(path.join(app, 'dist'), path.join(installed, 'dist'), { recursive: true }); fs.copyFileSync(path.join(app, 'package.json'), path.join(installed, 'package.json'));
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, NEWTON_BROWSER_CONFIG_DIR: root };
  const reply = spawnSync(process.execPath, [path.join(installed, 'dist/index.js')], { env, encoding: 'utf8', timeout: 20_000,
    input: `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })}\n` });
  const { instructions } = JSON.parse(reply.stdout.split('\n')[0]).result, command = /run in a shell: (.*)$/u.exec(instructions)?.[1];
  assert.ok(command, instructions);
  assert.match(execFileSync('/bin/sh', ['-c', `${command} --help`], { env, encoding: 'utf8' }), /--full-page/u);

  const bin = path.join(root, 'bin'); fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'newton-browser'), '');
  assert.equal(shellCommand(path.join(installed, 'dist/index.js'), { PATH: bin }), 'newton-browser');
  assert.equal(shellCommand(path.join(root, 'server.js'), { PATH: root }), undefined, 'a host that embeds the engine has no such command');
});
