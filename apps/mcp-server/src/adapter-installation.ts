import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { adapterManifestFits, replaceFile } from "./adapter-directory.ts";
import type { AdapterInstallation } from "./adapter-update.ts";

export type AdapterControl = Pick<AdapterInstallation, "quiesce" | "reload" | "waitBootstrap" | "smoke">;
export async function readAdapterBuilds(directory:string,staged:string):Promise<{root:string;oldCode:Buffer;newCode:Buffer;widen:boolean}>{
  const root = await checkedDirectory(directory), stage = await checkedDirectory(staged);
  const currentManifest = await checkedFile(path.join(root, "manifest.json"), 16 * 1024);
  const stagedManifest = await checkedFile(path.join(stage, "manifest.json"), 16 * 1024);
  const current=JSON.parse(currentManifest.toString()),candidate=JSON.parse(stagedManifest.toString());
  // Packaged worker artifacts have no installation-specific key; an explicitly different one does not fit.
  const fits = candidate && typeof candidate === "object" && !Array.isArray(candidate) ? adapterManifestFits(current, candidate) : undefined;
  if (!fits) throw new Error("adapter_manifest_changed");
  const oldCode = await checkedFile(path.join(root, "worker.js"), 1024 * 1024);
  const newCode = await checkedFile(path.join(stage, "worker.js"), 1024 * 1024);
  return {root,oldCode,newCode,...fits};
}
export function adapterCodeInstallation(root:string,oldCode:Buffer,newCode:Buffer,control:AdapterControl):AdapterInstallation{
  const previous = hash(oldCode), next = hash(newCode);
  const versions = new Map([[previous, oldCode], [next, newCode]]);
  return {
    ...control,
    async validateBuild(digest) { if (digest !== next || !versions.has(digest)) throw new Error("adapter_build_changed"); },
    async currentDigest() { return hash(await checkedFile(path.join(root, "worker.js"), 1024 * 1024)); },
    async publish(digest) {
      if (await checkedDirectory(root) !== root) throw new Error("adapter_path_changed");
      const code = versions.get(digest); if (!code || hash(code) !== digest) throw new Error("adapter_build_unknown");
      await replaceFile(root, "worker.js", code);
    },
  };
}
async function checkedDirectory(directory: string): Promise<string> {
  const resolved = path.resolve(directory), canonical = await fs.realpath(resolved);
  if (canonical !== resolved || (await fs.lstat(resolved)).isSymbolicLink()) throw new Error("adapter_path_invalid");
  return canonical;
}
async function checkedFile(filename: string, cap: number): Promise<Buffer> {
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > cap) throw new Error("adapter_file_invalid");
  return fs.readFile(filename);
}
function hash(buffer: Buffer): string { return createHash("sha256").update(buffer).digest("hex"); }
