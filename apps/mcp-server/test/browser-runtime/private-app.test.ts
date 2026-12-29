import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { browserMajorVersion } from "../../src/browser-runtime/browser-user-agent.ts";
import { personBrowserOpen, preparePrivateBrowser, privateBrowserExecutable } from "../../src/browser-runtime/private-app.ts";

/** An app whose program notes that it ran, and draws the page it is given or does not. */
function application(root: string, version: string, draws = true): string {
  const bundle = path.join(root, "Applications", "Google Chrome.app"), program = path.join(bundle, "Contents", "MacOS", "Google Chrome");
  fs.rmSync(bundle, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.writeFileSync(program, `#!/bin/sh\necho ${version} >> "${root}/ran"\n${draws ? "echo '<p>drawn</p>'" : ""}\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bundle, "Contents", "Info.plist"), `<dict><key>CFBundleShortVersionString</key>\n\t<string>${version}</string></dict>`);
  return program;
}
async function until(done: () => boolean): Promise<void> {
  for (const end = Date.now() + 20_000; !done();) { assert.ok(Date.now() < end, "it took too long"); await new Promise(resolve => setTimeout(resolve, 25)); }
}

// While a hidden Chrome ran from /Applications, a click on the person's own Chrome opened nothing.
test("hidden browsers on a Mac leave the installed app to the person: they run from a copy, made once a version", { skip: process.platform !== "darwin" }, async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "newton-private-app-"))), config = path.join(root, "config");
  try {
    const installed = application(root, "150.0.1.1"), found = { family: "chrome", path: installed, source: "system" } as const;
    const use = () => privateBrowserExecutable(found, config), prepare = () => preparePrivateBrowser(found, config);
    prepare(); prepare();
    assert.equal(use(), installed, "nobody waits for the copy");
    await until(() => use() !== installed);
    const copy = use(), copies = path.join(config, "browser-app");
    assert.match(copy, /\/config\/browser-app\/chrome-[a-f0-9]{12}\/Google Chrome\.app\/Contents\/MacOS\/Google Chrome$/u);
    assert.equal(fs.readFileSync(copy, "utf8"), fs.readFileSync(installed, "utf8"));
    assert.equal(fs.readFileSync(path.join(root, "ran"), "utf8"), "150.0.1.1\n", "it drew a page once, before anyone uses it");
    assert.equal(browserMajorVersion(copy, "darwin", () => { throw new Error("started to ask"); }), 150);

    application(root, "151.0.1.1", false); prepare();
    await until(() => fs.readFileSync(path.join(root, "ran"), "utf8").includes("151"));
    await until(() => fs.readdirSync(copies).some(name => name.startsWith(".") && !fs.readdirSync(path.join(copies, name)).length));
    assert.equal(use(), copy, "a copy that draws nothing is not used");

    application(root, "152.0.1.1"); prepare();
    assert.equal(use(), copy, "the version before serves until the new one is there");
    await until(() => use() !== copy);
    prepare();
    assert.equal(fs.existsSync(copy), false, "and goes once nothing runs from it");

    assert.equal(privateBrowserExecutable({ ...found, source: "explicit" }, config), installed, "a browser the caller chose is used as it is");
    assert.equal(privateBrowserExecutable(found, config, "linux"), installed);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a hidden browser is not taken for the person's own", () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  assert.equal(personBrowserOpen("darwin", [chrome]), true);
  assert.equal(personBrowserOpen("darwin", [`${chrome} --restart`]), true);
  assert.equal(personBrowserOpen("darwin", [`${chrome} --headless=new --user-data-dir=/tmp/x`, "/x/browser-app/chrome-0123456789ab/Google Chrome.app/Contents/MacOS/Google Chrome"]), false);
  assert.equal(personBrowserOpen("linux", [chrome]), undefined);
});
