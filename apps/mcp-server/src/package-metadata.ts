import fs from "node:fs";
import path from "node:path";

/** The package's own version and Node engine, read once from the package manifest beside the build. */
export const PACKAGE_METADATA = packageMetadata();
export const NEWTON_BROWSER_VERSION = PACKAGE_METADATA.version;

/** How this package's commands are started in a shell of this computer: by name where a shell finds it, else this very file.
 * Undefined when neither runs here, as in a host that embeds the engine. */
export function shellCommand(entry = process.argv[1], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const name = process.platform === "win32" ? "newton-browser.cmd" : "newton-browser";
  if ((env.PATH ?? "").split(path.delimiter).some(folder => path.isAbsolute(folder) && fs.existsSync(path.join(folder, name)))) return "newton-browser";
  try {
    const file = fs.realpathSync(entry ?? "");
    return JSON.parse(fs.readFileSync(path.join(path.dirname(file), "../package.json"), "utf8")).name === "newton-browser" && /^index\.[jt]s$/u.test(path.basename(file)) ? `node ${JSON.stringify(file)}` : undefined;
  } catch { return undefined; }
}
function packageMetadata(): Readonly<{ version: string; nodeRange: string; nodeMajor: number }> {
  const parsed: unknown = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const manifest = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : null;
  const version = manifest?.version;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error("invalid_package_version");
  }
  const engines = manifest?.engines;
  const nodeRange = engines && typeof engines === "object" && !Array.isArray(engines)
    ? (engines as Record<string, unknown>).node
    : undefined;
  const match = typeof nodeRange === "string" ? /^>=(\d+)\.0\.0$/u.exec(nodeRange) : null;
  const nodeMajor = match ? Number(match[1]) : Number.NaN;
  if (typeof nodeRange !== "string" || !match || !Number.isSafeInteger(nodeMajor) || nodeMajor < 1) throw new Error("invalid_package_node_engine");
  return Object.freeze({ version, nodeRange, nodeMajor });
}
