// `newton-browser shots`: pictures of several pages at several widths, saved to files. Workers left this tool to write
// that as a Playwright script, dozens of times a day. It needs no session, bridge or setup: one private browser, signed in
// nowhere, opens each page in a context of its own, and is gone with its profile when the command ends. The browser opens
// http and https only; a local file's folder is served on a loopback address while the command runs.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { normalizeEngineUrl } from "@newton-browser/core";
import type { EngineWire } from "@newton-browser/driver/connection";
import { resolveFamily } from "./browser-runtime/default-engine-host.ts";
import { discoverBrowserExecutable } from "./browser-runtime/browser-discovery.ts";
import { privateBrowserExecutable } from "./browser-runtime/private-app.ts";
import { CdpPipeTransport } from "./browser-runtime/cdp-pipe.ts";
import { startEgressProxy } from "./browser-runtime/egress-proxy.ts";
import { ownedEngineConnection } from "./browser-runtime/engine-host.ts";
import { createNewtonIdentity, openProfileStore } from "./browser-runtime/profile-store.ts";
import { configDirectory, loadBrowserPreference } from "./config.ts";
import { fullAddress } from "./guessed-shapes.ts";

type Size = Readonly<{ width: number; height: number; /** As a phone or tablet shows it: touch, its browser's name, the page's own viewport. */ mobile?: boolean }>;
type Page = Readonly<{ name: string } & ({ url: string } | { file: string; suffix: string })>;
export type PicturesPlan = Readonly<{
  pages: readonly Page[]; images: readonly string[]; sizes: readonly Size[]; at: readonly string[];
  full: boolean; tiles: boolean; element?: string; waitMs?: number; waitFor?: string; scale: number; dark: boolean; reduceMotion: boolean;
  jpeg: boolean; quality: number; transparent: boolean; paper?: Paper; media?: string; timeoutMs: number; root?: string; out: string; file?: string; sheet?: string; columns?: number;
}>;
/** A PDF's paper in inches; the page's own @page size goes before it. */
type Paper = Readonly<{ width: number; height: number }>;
type Picture = { file: string; width: number; height: number; pages?: number };
type Shot = { page: Page; size: Size; pictures: Picture[]; problems: string[]; failed: boolean };

const NAMED_SIZES: Readonly<Record<string, Size>> = { phone: { width: 390, height: 844 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1440, height: 900 } };
/** What a picture may be saved as, by its name. */
const SAVED = /\.(?:png|jpe?g|webp|gif|avif|pdf)$/iu;
const IMAGE = /\.(?:png|jpe?g|webp|gif|avif)$/iu;
const PAPERS: Readonly<Record<string, Paper>> = { letter: { width: 8.5, height: 11 }, legal: { width: 8.5, height: 14 }, tabloid: { width: 11, height: 17 }, a3: { width: 11.7, height: 16.54 }, a4: { width: 8.27, height: 11.7 }, a5: { width: 5.83, height: 8.27 } };
const SIDE_BY_SIDE = 4, MAX_SHOTS = 200, MAX_SCREENS = 40;
/** Chromium repeats a picture's top past this many of its own pixels. */
const MAX_SIDE = 16_384;

const refuse = (detail: string): Error & { code: string } => Object.assign(new Error(`shots_invalid_arguments: ${detail}`), { code: "shots_invalid_arguments" });

/** Every spelling of an option that Playwright's command line, Chrome's or workers' own scripts give it. */
const OPTIONS: Readonly<Record<string, string>> = { width: "size", widths: "size", w: "size", size: "size", sizes: "size", viewport: "size", viewports: "size", viewportsize: "size", windowsize: "size", device: "size", devices: "size",
  height: "height", h: "height", fullpage: "full", full: "full", tiles: "tiles", at: "at", scroll: "at", scrollto: "at", selector: "element", element: "element",
  wait: "wait", delay: "wait", waitfortimeout: "wait", waitfor: "waitFor", waitforselector: "waitFor", scale: "scale", dpr: "scale", devicescalefactor: "scale",
  dark: "dark", colorscheme: "scheme", reducedmotion: "motion", reducemotion: "motion", type: "type", format: "type", jpeg: "jpeg", jpg: "jpeg", png: "png", quality: "quality",
  pdf: "pdf", printtopdf: "pdf", paper: "paper", papersize: "paper", landscape: "landscape", media: "media", transparent: "transparent", omitbackground: "transparent", mobile: "mobile", ismobile: "mobile", touch: "mobile", hastouch: "mobile",
  out: "out", output: "out", outdir: "out", outputdir: "out", o: "out", dir: "out", sheet: "sheet", contactsheet: "sheet", columns: "columns", cols: "columns", root: "root", base: "base", baseurl: "base", timeout: "timeout",
  url: "address", file: "address" };
const SWITCHES = new Set(["full", "tiles", "dark", "motion", "jpeg", "png", "pdf", "landscape", "transparent", "mobile"]);

/** The words of the command as a plan; `cwd` is the folder it runs in. */
export function parsePictures(args: readonly string[], cwd = process.cwd()): PicturesPlan {
  const given: string[] = [], at: string[] = [], sizes: Size[] = [], one = new Map<string, string>(), on = new Set<string>();
  let height: number | undefined;
  for (let index = 0; index < args.length; index++) {
    const [, written, inline] = /^--?([a-zA-Z][\w-]*)(?:=([\s\S]*))?$/u.exec(args[index]!) ?? [];
    if (written === undefined) { given.push(args[index]!); continue; }
    const option = OPTIONS[written.replace(/-/gu, "").toLowerCase()];
    if (!option) throw refuse(`no option --${written}.`);
    // Chrome's own `--print-to-pdf=out.pdf`.
    if (option === "pdf" && inline !== undefined && /\.pdf$/iu.test(inline)) { on.add("pdf"); one.set("out", inline); continue; }
    if (SWITCHES.has(option)) {
      const next = inline ?? (/^(?:true|false|reduce|no-preference)$/u.test(args[index + 1] ?? "") ? args[++index] : undefined);
      if (next !== "false" && next !== "no-preference") on.add(option);
      continue;
    }
    // A sheet needs no name of its own; an image that follows it is one, unless it exists and so is one of the pictures.
    const next = args[index + 1];
    const value = inline ?? (option === "sheet" ? next !== undefined && IMAGE.test(next) && !fs.existsSync(path.resolve(cwd, next)) ? args[++index] : "" : args[++index]);
    if (value === undefined) throw refuse(`--${written} needs a value.`);
    if (option === "size") sizes.push(...sizesOf(value, written));
    else if (option === "at") at.push(...(/^[\d,\s]+$/u.test(value) ? value.split(",").map(part => part.trim()).filter(Boolean) : [value]));
    else if (option === "height") height = whole(value, written, 100, 5_000);
    else if (option === "address") given.push(value);
    else if (one.has(option)) throw refuse(`--${written} is given twice.`);
    else one.set(option, value);
  }
  const { pages, images, trailing } = addresses(given, one.get("base"), one.has("sheet"), cwd);
  if (!pages.length && !(images.length && one.has("sheet"))) throw refuse(images.length ? "pictures alone make a sheet: add --sheet." : "give one or more addresses or HTML files.");
  const out = one.get("out"), named = out !== undefined && SAVED.test(out) ? out : trailing;
  if (named !== undefined && out !== undefined && named !== out && trailing !== undefined && SAVED.test(out)) throw refuse("the picture is given two names.");
  const file = named === undefined ? undefined : path.resolve(out !== undefined && out !== named ? path.resolve(cwd, out) : cwd, named);
  // `--format A4` is how a PDF's paper is named elsewhere.
  const kind = one.get("type")?.toLowerCase(), sheetSize = one.get("paper") ?? (kind !== undefined && Object.hasOwn(PAPERS, kind) ? kind : undefined);
  const pdf = on.has("pdf") || kind === "pdf" || sheetSize !== undefined || file !== undefined && /\.pdf$/iu.test(file);
  const type = pdf ? "pdf" : kind ?? (on.has("jpeg") || file && /\.jpe?g$/iu.test(file) ? "jpeg" : "png");
  if (!/^(?:png|jpe?g|pdf)$/u.test(type)) throw refuse("--type is png, jpeg or pdf.");
  if (file && !(pdf ? /\.pdf$/iu : /\.(?:png|jpe?g)$/iu).test(file)) throw refuse(pdf ? "a PDF is saved as .pdf." : "pictures are saved as .png, .jpg or .pdf.");
  if (pdf && (one.has("element") || at.length || on.has("tiles") || one.has("sheet"))) throw refuse("a PDF holds the whole page: no --selector, --at, --tiles or --sheet.");
  if (pdf && sizes.length > 1) throw refuse("a PDF has a paper size, not widths: --paper A4, letter or 1280x720.");
  if (!pdf && on.has("landscape")) throw refuse("--landscape is for a PDF: add --pdf.");
  const media = one.get("media");
  if (media !== undefined && !/^(?:screen|print)$/u.test(media)) throw refuse("--media is screen or print.");
  if (on.has("transparent") && type !== "png") throw refuse("only a .png can be transparent.");
  const element = one.get("element"), full = on.has("full"), tiles = on.has("tiles"), scheme = one.get("scheme");
  if (scheme !== undefined && !/^(?:dark|light|no-preference)$/u.test(scheme)) throw refuse("--color-scheme is dark or light.");
  if ([full || tiles, element !== undefined, at.length > 0].filter(Boolean).length > 1) throw refuse("choose one of --full-page or --tiles, --at and --selector.");
  const root = one.has("root") ? path.resolve(cwd, one.get("root")!) : undefined;
  for (const page of pages) if (root && "file" in page && /^\.\.|^[a-z]:/iu.test(path.relative(root, page.file))) throw refuse(`${page.file} is not in the --root ${root}.`);
  const chosen = (sizes.length ? sizes : [on.has("mobile") ? NAMED_SIZES.phone! : NAMED_SIZES.desktop!]).map(size => ({ ...size, ...(height === undefined ? {} : { height }), ...(on.has("mobile") && size.width < 1_100 ? { mobile: true } : {}) }));
  if (pages.length * chosen.length > MAX_SHOTS) throw refuse(`${pages.length * chosen.length} pages and widths; ${MAX_SHOTS} at most in one command.`);
  const wait = one.get("wait"), sheet = one.get("sheet"), columns = one.get("columns"), quality = one.get("quality"), scale = one.get("scale");
  return { pages, images, sizes: chosen.filter((size, index) => chosen.findIndex(other => other.width === size.width && other.height === size.height) === index), at, full: full || tiles, tiles,
    ...(element === undefined ? {} : { element }), ...(wait === undefined ? {} : { waitMs: duration(wait, "wait") }), ...(one.has("waitFor") ? { waitFor: one.get("waitFor")! } : {}),
    scale: scale === undefined ? 1 : decimal(scale, "scale", 0.25, 4), dark: on.has("dark") || scheme === "dark", reduceMotion: on.has("motion"),
    jpeg: type !== "png" && !pdf, transparent: on.has("transparent"), ...(pdf ? { paper: paperOf(sheetSize ?? "letter", on.has("landscape")) } : {}), ...(media === undefined ? {} : { media }), quality: quality === undefined ? 85 : whole(quality, "quality", 1, 100), timeoutMs: one.has("timeout") ? duration(one.get("timeout")!, "timeout") : 30_000,
    ...(root === undefined ? {} : { root }), ...(file === undefined ? {} : { file }),
    out: file ? path.dirname(file) : out === undefined ? path.join(os.tmpdir(), `newton-browser-shots-${randomBytes(3).toString("hex")}`) : path.resolve(cwd, out),
    ...(sheet === undefined ? {} : { sheet: sheet && path.resolve(cwd, sheet) }), ...(columns === undefined ? {} : { columns: whole(columns, "columns", 1, 20) }) };
}

/** `390,1440`, `390x844`, `phone,desktop`; `1440,900` after an option that takes one window's width and height. */
function sizesOf(value: string, option: string): Size[] {
  const pair = /^(\d{3,4})\s*,\s*(\d{3,4})$/u.exec(value);
  if (pair && /viewport|window/iu.test(option)) return [{ width: Number(pair[1]), height: Number(pair[2]) }];
  return value.split(",").map(part => part.trim()).filter(Boolean).map(part => {
    const [, width, height] = /^(\d{3,4})(?:px)?(?:[x×](\d{3,4}))?$/iu.exec(part) ?? [];
    if (width) return { width: whole(width, option, 200, 5_000), height: height ? whole(height, option, 100, 5_000) : Number(width) < 600 ? 844 : Number(width) < 1_000 ? 1_024 : 900 };
    const name = /phone|mobile|pixel|galaxy/iu.test(part) ? "phone" : /tablet|ipad/iu.test(part) ? "tablet" : /desktop|laptop/iu.test(part) ? "desktop" : undefined;
    if (!name) throw refuse(`--${option} takes widths (390,1440), sizes (390x844) or phone, tablet and desktop, not "${part.slice(0, 40)}".`);
    // A device by name is that device, not only its width.
    return option === "device" && name !== "desktop" ? { ...NAMED_SIZES[name]!, mobile: true } : NAMED_SIZES[name]!;
  });
}
/** `A4`, `letter`, `1280x720` (page pixels), `210x297mm`, `8.5x11in`. */
function paperOf(value: string, landscape: boolean): Paper {
  const [, width, height, unit = "px"] = /^(\d+(?:\.\d+)?)\s*(?:px)?[x×](\d+(?:\.\d+)?)\s*(px|mm|cm|in)?$/iu.exec(value.trim()) ?? [], inch = { px: 96, mm: 25.4, cm: 2.54, in: 1 }[unit.toLowerCase()]!;
  const paper = width ? { width: Number(width) / inch, height: Number(height) / inch } : PAPERS[value.trim().toLowerCase()];
  if (!paper || Math.min(paper.width, paper.height) < 1 || Math.max(paper.width, paper.height) > 200) throw refuse(`--paper is ${Object.keys(PAPERS).join(", ")} or a size (1280x720, 210x297mm), not "${value.slice(0, 40)}".`);
  return landscape && paper.width < paper.height ? { width: paper.height, height: paper.width } : paper;
}
function decimal(value: string, option: string, least: number, most: number): number {
  const number = Number(value);
  if (!value.trim() || !(number >= least && number <= most)) throw refuse(`--${option} is a number from ${least} to ${most}.`);
  return number;
}
function whole(value: string, option: string, least: number, most: number): number {
  const number = decimal(value, option, least, most);
  if (!Number.isInteger(number)) throw refuse(`--${option} is a whole number.`);
  return number;
}
/** Milliseconds, or seconds where only they make sense (30 or less): `2s`, `1.5`, `2`. */
function duration(value: string, option: string): number {
  const [, number, unit] = /^(\d+(?:\.\d+)?)\s*(ms|s)?$/u.exec(value.trim()) ?? [];
  if (number === undefined) throw refuse(option === "wait" ? "--wait is a time in milliseconds; for something to appear use --wait-for with its CSS selector." : `--${option} is a time in milliseconds.`);
  const ms = Number(number) * (unit === "s" || unit === undefined && Number(number) <= 30 ? 1_000 : 1);
  if (ms > 120_000) throw refuse(`--${option} is at most 120000 ms.`);
  return ms;
}

function addresses(given: readonly string[], base: string | undefined, sheet: boolean, cwd: string): { pages: Page[]; images: string[]; trailing?: string } {
  const pages: Page[] = [], images: string[] = [], absent: string[] = [];
  const web = (text: string): string => { try { return normalizeEngineUrl(text); } catch { throw refuse(`"${text.slice(0, 200)}" is not an address this opens.`); } };
  let site = base === undefined ? undefined : web(fullAddress(base) ?? base);
  for (const text of given) {
    if (/^https?:/iu.test(text)) { const url = web(text); site ??= url; pages.push({ url, name: nameOf(url) }); continue; }
    const local = /^file:/iu.test(text) ? localPath(text) : { file: path.resolve(cwd, text), suffix: "" };
    // A file may be written with the query or anchor its page reads.
    const cut = fs.existsSync(local.file) ? -1 : local.file.search(/[?#]/u);
    const file = cut < 0 ? local.file : local.file.slice(0, cut), suffix = local.suffix || (cut < 0 ? "" : local.file.slice(cut));
    if (SAVED.test(file)) { (fs.existsSync(file) && IMAGE.test(file) ? images : absent).push(file); continue; }
    if (fs.existsSync(file)) {
      const page = fs.statSync(file).isDirectory() ? path.join(file, "index.html") : file;
      if (!fs.existsSync(page)) throw refuse(`${file} is a folder with no index.html; give its pages.`);
      pages.push({ file: page, suffix, name: path.basename(page) === "index.html" ? path.basename(path.dirname(page)) : path.basename(page).replace(/\.[^.]+$/u, "") });
      continue;
    }
    // `/pricing` is a page of the site named before it.
    if (text.startsWith("/") && site !== undefined) { const url = web(new URL(text, site).href); pages.push({ url, name: nameOf(url) }); continue; }
    const address = fullAddress(text);
    if (!address || /\.x?html?$/iu.test(text) && !text.includes("/")) throw refuse(`there is no file ${file}${text.startsWith("/") ? "; for a page of a site, name the site first or with --base" : ""}.`);
    const url = web(address); site ??= url; pages.push({ url, name: nameOf(url) });
  }
  // `page out.png`: a last image beside pages is where to save, unless a sheet is asked for that would hold it.
  const last = given.at(-1);
  const trailing = pages.length && !sheet && last !== undefined && SAVED.test(last) && images.length + absent.length === 1 ? last : undefined;
  if (absent.length && trailing === undefined) throw refuse(`there is no picture ${absent[0]}.`);
  return { pages, images: trailing === undefined ? images : [], ...(trailing === undefined ? {} : { trailing }) };
}
function localPath(text: string): { file: string; suffix: string } {
  try { const url = new URL(text), suffix = url.search + url.hash; url.search = ""; url.hash = ""; return { file: fileURLToPath(url), suffix }; } catch { throw refuse(`"${text.slice(0, 200)}" is not a file on this computer.`); }
}
function nameOf(url: string): string {
  const { hostname, port, pathname } = new URL(url);
  const words = decodeURI(pathname).replace(/\.x?html?$/iu, "").split("/").filter(Boolean).slice(-2).join("-");
  return (words || `${hostname.replace(/^www\./u, "")}${port ? `-${port}` : ""}`).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 60);
}

/** Takes the pictures; `print` gets a line for each as it is done. Resolves to whether every page was pictured. */
export async function takePictures(plan: PicturesPlan, print: (line: string) => void, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const token = randomBytes(24).toString("hex"), servers = new Map<string, Promise<LocalFolder>>();
  const family = resolveFamily(loadBrowserPreference({ directory: configDirectory(env), env }), env);
  const executable = discoverBrowserExecutable({ family, ...(env.NEWTON_BROWSER_BROWSER_EXECUTABLE ? { explicitPath: env.NEWTON_BROWSER_BROWSER_EXECUTABLE } : {}), env });
  if (!executable) throw Object.assign(new Error("browser_unavailable: no Chrome or Edge found on this computer"), { code: "browser_unavailable" });
  fs.mkdirSync(plan.out, { recursive: true });
  const private_ = fs.mkdtempSync(path.join(os.tmpdir(), `newton-browser-shots-profile-${process.pid}-`));
  // A hosted deployment limits owned browsers to public addresses; this one too.
  let egress: Awaited<ReturnType<typeof startEgressProxy>> | undefined;
  let connection: Awaited<ReturnType<typeof ownedEngineConnection>> | undefined;
  const interrupted = new AbortController(), interrupt = () => interrupted.abort();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, interrupt);
  try {
    if (env.NEWTON_BROWSER_EGRESS === "public") egress = await startEgressProxy();
    const profileStore = openProfileStore(path.join(private_, "identities"));
    connection = await ownedEngineConnection({ executablePath: privateBrowserExecutable(executable, configDirectory(env)), browserFamily: family, profileStore, identityId: createNewtonIdentity(profileStore, { browserFamily: family }).id, ephemeralIdentity: true,
      ...(egress ? { proxyServer: egress.proxyServer } : {}), transportFactory: (readable, writable) => new CdpPipeTransport(readable, writable, { maxMessageBytes: 16 * 1024 * 1024 }) });
    const tabs = new Tabs(connection.wire, token), used = new Set<string>();
    const open = (root: string) => { const server = servers.get(root) ?? LocalFolder.open(root, token); servers.set(root, server); return server; };
    const shots: Shot[] = plan.pages.flatMap(page => plan.sizes.map(size => ({ page, size, pictures: [], problems: [], failed: false })));
    // Named before any is taken, so the names do not depend on which page is done first.
    const names = shots.map(shot => freeName(plan, shot, shots.length, used));
    await sideBySide(shots.entries(), async ([index, shot]) => {
      if (interrupted.signal.aborted || connection!.signal.aborted) { shot.failed = true; shot.problems.push("not started"); return; }
      const tab = await tabs.open(shot.size, plan);
      try {
        let url: string;
        if ("url" in shot.page) url = shot.page.url;
        else {
          const root = plan.root ?? path.dirname(shot.page.file);
          tab.server = await open(root);
          url = `${tab.server.origin}/${path.relative(root, shot.page.file).split(path.sep).map(encodeURIComponent).join("/")}${shot.page.suffix}`;
        }
        await Promise.race([tab.picture(url, plan, names[index]!, shot), new Promise<never>((_, reject) => interrupted.signal.addEventListener("abort", () => reject(new Error("interrupted")), { once: true }))]);
      } catch (error) { shot.failed = true; shot.problems.unshift(("url" in shot.page && egress?.why(shot.page.url)) || reason(error)); }
      finally { shot.problems.push(...tab.found); await tab.close(); }
      for (const line of lines(shot)) print(line);
    });
    if (plan.sheet !== undefined && !interrupted.signal.aborted) {
      const pictures = [...plan.images, ...shots.flatMap(shot => shot.pictures.map(picture => picture.file))];
      if (pictures.length) print(`sheet  ${await contactSheet(tabs, token, pictures, plan)}`);
    }
    for (const server of await Promise.all(servers.values())) if (server.missed) print(`Only ${server.root} was served for its pages; --root DIRECTORY serves a wider folder.`);
    return !shots.some(shot => shot.failed) && !interrupted.signal.aborted;
  } finally {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(signal, interrupt);
    await Promise.all([connection?.close().catch(() => undefined), egress?.close(), ...[...servers.values()].map(server => server.then(item => item.close(), () => undefined))]);
    fs.rmSync(private_, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function sideBySide<T>(items: Iterable<T>, run: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  await Promise.all(Array.from({ length: Math.min(SIDE_BY_SIDE, left.length) }, async () => { for (let item = left.shift(); item !== undefined; item = left.shift()) await run(item); }));
}
function freeName(plan: PicturesPlan, shot: Shot, total: number, used: Set<string>): string {
  const wide = plan.sizes.filter(size => size.width === shot.size.width).length > 1 ? `${shot.size.width}x${shot.size.height}` : String(shot.size.width);
  const own = plan.file ? path.basename(plan.file).replace(/\.[^.]+$/u, "") : undefined;
  const base = own === undefined ? plan.paper ? shot.page.name : `${shot.page.name}-${wide}` : total === 1 ? own : plan.paper ? `${own}-${shot.page.name}` : plan.pages.length === 1 ? `${own}-${wide}` : `${own}-${shot.page.name}-${wide}`;
  let name = base;
  for (let copy = 2; used.has(name.toLowerCase()); copy++) name = `${base}-${copy}`;
  used.add(name.toLowerCase());
  return name;
}
const lines = (shot: Shot): string[] => {
  const where = "url" in shot.page ? shot.page.url : `${shot.page.file}${shot.page.suffix}`, shown = [...new Set(shot.problems)];
  return [...shot.pictures.map(picture => `${picture.file}  ${picture.pages === undefined ? `${picture.width}x${picture.height}` : `${picture.pages} page${picture.pages === 1 ? "" : "s"}`}`), ...(shot.failed ? [`FAILED  ${where} at ${shot.size.width}: ${shown.shift() ?? "no picture"}`] : []),
    ...shown.slice(0, 5).map(problem => `    ${problem}`), ...(shown.length > 5 ? [`    and ${shown.length - 5} more problems`] : [])];
};
function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return /^(?:cdp_|connection_)/u.test(text) ? `the browser stopped answering (${text})` : text.slice(0, 300);
}

type Params = Record<string, unknown>;
const object = (value: unknown): Params => value && typeof value === "object" ? value as Params : {};
/** `held` false: nothing waits for its end, so neither does the command. */
const pause = (ms: number, held = true): Promise<void> => new Promise(resolve => { const timer = setTimeout(resolve, ms); if (!held) timer.unref(); });

/** The browser's tabs, each in a context of its own: no page sees another's cookies. */
class Tabs {
  readonly wire: EngineWire;
  private readonly token: string;
  private readonly open_ = new Map<string, Tab>();
  constructor(wire: EngineWire, token: string) {
    this.wire = wire; this.token = token;
    wire.onEvent(event => { if (event.sessionId) this.open_.get(event.sessionId)?.event(event.method, event.params); });
  }
  async open(size: Size, look: Pick<PicturesPlan, "scale" | "dark" | "reduceMotion"> & Partial<Pick<PicturesPlan, "transparent" | "media">>): Promise<Tab> {
    const { browserContextId } = await this.wire.send("Target.createBrowserContext", {});
    const { targetId } = await this.wire.send("Target.createTarget", { url: "about:blank", browserContextId });
    const sessionId = String((await this.wire.send("Target.attachToTarget", { targetId, flatten: true })).sessionId);
    const tab = new Tab(size, look.scale, (method, params = {}) => this.wire.send(method, params, sessionId), async () => { this.open_.delete(sessionId); await this.wire.send("Target.disposeBrowserContext", { browserContextId }).catch(() => undefined); });
    this.open_.set(sessionId, tab);
    // What lets this browser, and nothing else on the computer, read the folder served for a local page.
    await this.wire.send("Storage.setCookies", { browserContextId, cookies: [{ name: COOKIE, value: this.token, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Strict" }] });
    await Promise.all(["Page.enable", "Network.enable", "Runtime.enable", "Log.enable"].map(method => tab.send(method)));
    await tab.send("Emulation.setScrollbarsHidden", { hidden: true });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: look.scale, mobile: size.mobile === true });
    if (size.mobile) {
      const version = /Chrome\/(\d+)/u.exec(String((await this.wire.send("Browser.getVersion", {})).userAgent))?.[1] ?? "140";
      const brands = ["Chromium", "Google Chrome"].map(brand => ({ brand, version }));
      await tab.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await tab.send("Emulation.setUserAgentOverride", { userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Mobile Safari/537.36`, userAgentMetadata: { brands, platform: "Android", platformVersion: "10", architecture: "", model: "", mobile: true } });
    }
    if (look.transparent) await tab.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    const features = [...(look.dark ? [{ name: "prefers-color-scheme", value: "dark" }] : []), ...(look.reduceMotion ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [])];
    if (features.length || look.media) await tab.send("Emulation.setEmulatedMedia", { features, ...(look.media ? { media: look.media } : {}) });
    return tab;
  }
}

class Tab {
  readonly send: (method: string, params?: Params) => Promise<Params>;
  readonly close: () => Promise<void>;
  server: LocalFolder | undefined;
  /** The window in the page's own pixels: a phone shows a page made without a phone in mind smaller. */
  private size: Size;
  private readonly window: Size;
  private shrunk = 1;
  private readonly scale: number;
  readonly found: string[] = [];
  private readonly loading = new Map<string, string>();
  private lastRequest = 0;
  private loaded = false;
  constructor(size: Size, scale: number, send: (method: string, params?: Params) => Promise<Params>, close: () => Promise<void>) { this.size = this.window = size; this.scale = scale; this.send = send; this.close = close; }
  event(method: string, params: Params): void {
    const id = String(params.requestId ?? "");
    if (method === "Page.loadEventFired") this.loaded = true;
    // A dialog holds the page still until it is answered.
    else if (method === "Page.javascriptDialogOpening") void this.send("Page.handleJavaScriptDialog", { accept: params.type === "beforeunload" }).catch(() => undefined);
    else if (method === "Network.requestWillBeSent") { this.lastRequest = performance.now(); if (!/^(?:Media|EventSource|WebSocket|Ping)$/u.test(String(params.type))) this.loading.set(id, String(object(params.request).url ?? "")); }
    else if (method === "Network.responseReceived") {
      const response = object(params.response), status = Number(response.status), url = String(response.url ?? "");
      if (status >= 400 && !/\/favicon\.ico$/u.test(url)) { this.found.push(`${status} ${this.shown(url)}`); if (this.server && url.startsWith(this.server.origin)) this.server.missed = true; }
    } else if (method === "Network.loadingFinished") { this.loading.delete(id); this.lastRequest = performance.now(); }
    else if (method === "Network.loadingFailed") {
      const url = this.loading.get(id); this.loading.delete(id); this.lastRequest = performance.now();
      if (url && params.canceled !== true && !/ABORTED|BLOCKED_BY_(?:ORB|CLIENT)/u.test(String(params.errorText))) this.found.push(`${String(params.errorText).replace(/^net::/u, "")} ${this.shown(url)}`);
    } else if (method === "Runtime.exceptionThrown") {
      const details = object(params.exceptionDetails);
      this.found.push(`script error: ${String(object(details.exception).description ?? details.text ?? "").split("\n")[0]!.slice(0, 200)}`);
    } else if (method === "Runtime.consoleAPICalled" && params.type === "error") this.found.push(`console error: ${(params.args as Params[]).map(arg => String(arg.value ?? arg.description ?? "")).join(" ").split("\n")[0]!.slice(0, 200)}`);
    // Requests that failed are said above.
    else if (method === "Log.entryAdded" && object(params.entry).level === "error" && object(params.entry).source !== "network") this.found.push(`console error: ${String(object(params.entry).text).split("\n")[0]!.slice(0, 200)}`);
  }
  private shown(url: string): string { const own = this.server && url.startsWith(this.server.origin); return own ? url.slice(this.server!.origin.length) : url.slice(0, 160); }

  async picture(url: string, plan: PicturesPlan, name: string, shot: Shot): Promise<void> {
    const started = performance.now(), until = started + plan.timeoutMs;
    const gone = await Promise.race([this.send("Page.navigate", { url }), pause(plan.timeoutMs, false).then(() => ({ errorText: `no answer in ${plan.timeoutMs / 1_000} seconds` }))]);
    if (gone.errorText) { this.found.length = 0; throw new Error(String(gone.errorText).replace(/^net::/u, "")); }
    while (!this.loaded && performance.now() < until) await pause(25);
    if (!this.loaded) shot.problems.push(`still loading after ${plan.timeoutMs / 1_000} seconds`);
    await this.quiet(5_000);
    if (plan.waitFor !== undefined && !await this.box(plan.waitFor, Math.max(2_000, until - performance.now()))) { shot.failed = true; shot.problems.push(`${plan.waitFor} did not appear`); }
    await pause(plan.waitMs ?? 500);
    if (this.size.mobile) {
      const view = object((await this.send("Page.getLayoutMetrics")).cssVisualViewport), width = Math.round(Number(view.clientWidth));
      if (width > this.window.width + 1) {
        this.shrunk = this.window.width / width; this.size = { ...this.window, width, height: Math.round(this.window.height / this.shrunk) };
        shot.problems.push(`shown smaller, as a phone does: the page is laid out ${width} wide`);
      }
    }
    if (plan.paper) { await this.walk(shot); shot.pictures.push(await this.pdf(plan.paper, path.join(plan.out, `${name}.pdf`))); return; }
    const wide = await this.layout();
    if (wide.contentWidth > this.size.width + 1) shot.problems.push(`scrolls sideways: the page is ${wide.contentWidth} wide`);
    const save = async (clip: Params, label: string) => { shot.pictures.push(await this.save(clip, plan, path.join(plan.out, `${name}${label}`))); };
    if (plan.element !== undefined) {
      const first = await this.box(plan.element, 2_000);
      if (!first) throw new Error(`${plan.element} is not on the page, or has no size`);
      await this.scrollTo(first.y - 80); await this.quiet(3_000); await pause(300);
      const { x, y, width, height } = await this.box(plan.element, 0) ?? first;
      await save({ x, y, width, height }, "");
    } else if (plan.at.length) {
      for (const [index, place] of plan.at.entries()) {
        // Twice, since what loads on the way down can move an element.
        for (let pass = 0; pass < (/^\d+$/u.test(place) ? 1 : 2); pass++) {
          const y = /^\d+$/u.test(place) ? Number(place) : (await this.box(place, 1_000))?.y;
          if (y === undefined) throw new Error(`${place} is not on the page, or has no size`);
          await this.scrollTo(/^\d+$/u.test(place) ? y : y - 80);
          await this.quiet(3_000); await pause(plan.waitMs ?? 500);
        }
        const { pageY } = await this.layout();
        await save({ x: 0, y: pageY, ...this.size }, plan.at.length > 1 ? `-${index + 1}` : "");
      }
    } else if (plan.full) {
      const height = await this.walk(shot);
      const part = plan.tiles ? this.size.height : Math.floor(MAX_SIDE / this.scale / this.shrunk), parts = Math.max(1, Math.ceil((height - 1) / part));
      if (parts > 1 && !plan.tiles) shot.problems.push(`${height} high, more than one picture holds: saved in ${parts} parts`);
      for (let index = 0; index < parts; index++) await save({ x: 0, y: index * part, width: this.size.width, height: Math.min(part, height - index * part) }, parts > 1 ? `-${String(index + 1).padStart(2, "0")}` : "");
    } else await save({ x: 0, y: (await this.layout()).pageY, ...this.size }, "");
  }
  /** A page of this module's own, once it says it is ready, whole. */
  async sheet(url: string, file: string, jpeg: boolean, quality: number): Promise<string> {
    await this.send("Page.navigate", { url });
    const all = await this.box("#ready", 30_000);
    if (!all) throw new Error("the sheet was not drawn");
    return (await this.save({ x: 0, y: 0, width: Math.ceil(all.width), height: Math.min(MAX_SIDE, Math.ceil(all.height)) }, { jpeg, quality }, file.replace(/\.[^.]+$/u, ""))).file;
  }
  /** Down the page a screen at a time and back, so what loads or appears on the way is there. The page's height. */
  private async walk(shot: Shot): Promise<number> {
    let screens = 0;
    for (let ends = 0, end = Infinity;; screens++) {
      const { pageY, contentHeight } = await this.layout(), at = pageY + this.size.height;
      if (at >= contentHeight - 2) break;
      // A feed has no end, nor does a page whose own movement makes it longer.
      if (at >= end - 2 && ++ends === 3) { shot.problems.push("grows each time its end is reached: stopped there"); break; }
      end = contentHeight;
      if (screens === MAX_SCREENS) { shot.problems.push(`longer than ${MAX_SCREENS} screens: what appears further down only when reached may be missing`); break; }
      if (!await this.wheel(this.size.height * 0.8)) break;
      await pause(120);
    }
    if (screens) { await this.quiet(3_000); await this.scrollTo(0); await pause(400); }
    return Math.ceil((await this.layout()).contentHeight);
  }
  private async scrollTo(y: number): Promise<void> {
    for (let turn = 0; turn < 4; turn++) {
      const { pageY, contentHeight } = await this.layout();
      const to = Math.max(0, Math.min(y, contentHeight - this.size.height));
      if (Math.abs(to - pageY) < 2 || !await this.wheel(to - pageY)) return;
    }
  }
  /** One turn of the mouse wheel at the page's edge, clear of what scrolls inside it. Whether the page moved, once it stands still. */
  private async wheel(deltaY: number): Promise<boolean> {
    const from = (await this.layout()).pageY, asked = performance.now();
    await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 2, y: Math.round(this.window.height / 2), deltaX: 0, deltaY: deltaY * this.shrunk });
    // The wheel glides, and a busy page moves in jumps: there, or still for a while.
    for (let last = from, since = asked;;) {
      await pause(30);
      const { pageY } = await this.layout(), now = performance.now();
      if (pageY !== last) { last = pageY; since = now; }
      if (Math.abs(pageY - from - deltaY) < 2 || now - since > 400 || now - asked > 3_000) return pageY !== from;
    }
  }
  private async layout(): Promise<{ pageY: number; contentWidth: number; contentHeight: number }> {
    const metrics = await this.send("Page.getLayoutMetrics"), content = object(metrics.cssContentSize), view = object(metrics.cssVisualViewport);
    return { pageY: Number(view.pageY), contentWidth: Number(content.width), contentHeight: Math.max(this.size.height, Number(content.height)) };
  }
  /** Until nothing has been loading for a moment, `most` milliseconds at the longest. */
  private async quiet(most: number): Promise<void> {
    for (const until = performance.now() + most; performance.now() < until; await pause(25)) if (!this.loading.size && performance.now() - this.lastRequest > 300) return;
  }
  /** Where the first match with a size is on the page. */
  private async box(selector: string, within: number): Promise<{ x: number; y: number; width: number; height: number } | undefined> {
    const until = performance.now() + within;
    let replaced = 0;
    for (;;) {
      const root = object((await this.send("DOM.getDocument", { depth: 0 })).root);
      const { nodeIds } = await this.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector }).catch((error: Error): Params => {
        // The page took another document between the two calls: look in that one.
        if (/Could not find node/iu.test(error.message) && replaced++ < 100) return {};
        throw /not a valid selector|SyntaxError/iu.test(error.message) ? refuse(`"${selector}" is not a CSS selector.`) : error;
      });
      if (!nodeIds) { await pause(20); continue; }
      for (const nodeId of (nodeIds as number[]).slice(0, 20)) {
        const border = object((await this.send("DOM.getBoxModel", { nodeId }).catch((): Params => ({}))).model).border as number[] | undefined;
        if (!border) continue;
        const [xs, ys] = [border.filter((_, index) => index % 2 === 0), border.filter((_, index) => index % 2 === 1)];
        const x = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs) - x, height = Math.max(...ys) - top;
        if (width >= 1 && height >= 1) return { x: Math.max(0, x), y: Math.max(0, top + (await this.layout()).pageY), width, height };
      }
      if (performance.now() >= until) return undefined;
      await pause(100);
    }
  }
  private async pdf(paper: Paper, file: string): Promise<Picture> {
    const { stream } = await this.send("Page.printToPDF", { paperWidth: paper.width, paperHeight: paper.height, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, printBackground: true, preferCSSPageSize: true, transferMode: "ReturnAsStream" });
    const parts: Buffer[] = [];
    for (let end = false; !end;) { const part = await this.send("IO.read", { handle: stream, size: 1_048_576 }); parts.push(Buffer.from(String(part.data), part.base64Encoded ? "base64" : "latin1")); end = part.eof === true; }
    await this.send("IO.close", { handle: stream });
    const bytes = Buffer.concat(parts);
    fs.writeFileSync(file, bytes);
    return { file, width: 0, height: 0, pages: bytes.toString("latin1").match(/\/Type\s*\/Page\b/gu)?.length ?? 0 };
  }
  private async save(clip: Params, plan: Pick<PicturesPlan, "jpeg" | "quality"> & { transparent?: boolean }, base: string): Promise<Picture> {
    const beyond = Number(clip.width) > this.size.width || Number(clip.height) > this.size.height || Math.abs((await this.layout()).pageY - Number(clip.y)) > 1;
    const shoot = (format: "png" | "jpeg", quality?: number) => this.send("Page.captureScreenshot", { format, ...(quality === undefined ? {} : { quality }), clip: { ...clip, scale: this.shrunk }, captureBeyondViewport: beyond || Number(clip.x) > 0 });
    let jpeg = plan.jpeg, taken = await shoot(jpeg ? "jpeg" : "png", jpeg ? plan.quality : undefined).catch(error => { if (!/too_large/u.test((error as Error).message)) throw error; return undefined; });
    // One the browser's pipe does not hold as a PNG is saved as a JPEG.
    for (const quality of plan.transparent ? [] : [80, 55, 30]) if (!taken) { jpeg = true; taken = await shoot("jpeg", quality).catch(() => undefined); }
    if (typeof taken?.data !== "string") throw new Error("the picture is too large; use --tiles or a smaller --scale");
    const file = `${base}.${jpeg ? "jpg" : "png"}`;
    fs.writeFileSync(file, Buffer.from(taken.data, "base64"));
    return { file, width: Math.round(Number(clip.width) * this.scale * this.shrunk), height: Math.round(Number(clip.height) * this.scale * this.shrunk) };
  }
}

const COOKIE = "newton_browser_shots";
const TYPES: Readonly<Record<string, string>> = { html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", xhtml: "application/xhtml+xml", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", avif: "image/avif", ico: "image/x-icon", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wasm: "application/wasm", txt: "text/plain; charset=utf-8", xml: "text/xml", pdf: "application/pdf" };
/** One folder on a loopback address while the command runs, for this command's browser only. */
export class LocalFolder {
  readonly origin: string;
  readonly root: string;
  /** A page asked for something that is not in it. */
  missed = false;
  private readonly server: http.Server;
  private constructor(server: http.Server, root: string) { this.server = server; this.root = root; this.origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`; }
  /** `extra` are addresses answered from what is given: text as a page, a path as that file. */
  static async open(root: string, token: string, extra: ReadonlyMap<string, { text: string } | { file: string }> = new Map()): Promise<LocalFolder> {
    const real = fs.realpathSync(root);
    const server = http.createServer((request, response) => {
      const answer = (status: number) => { response.writeHead(status, { "content-length": 0 }); response.end(); };
      if (request.method !== "GET" && request.method !== "HEAD") return answer(405);
      if (!String(request.headers.cookie ?? "").split(/;\s*/u).includes(`${COOKIE}=${token}`)) return answer(403);
      let wanted: string;
      try { wanted = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname); } catch { return answer(400); }
      const own = extra.get(wanted);
      if (own && "text" in own) { response.writeHead(200, { "content-type": TYPES.html }); response.end(own.text); return; }
      let file = own?.file, size: number;
      try {
        file ??= [wanted, path.join(wanted, "index.html"), `${wanted}.html`].map(name => path.join(real, name)).find(name => fs.statSync(name, { throwIfNoEntry: false })?.isFile());
        if (!file) return answer(404);
        file = fs.realpathSync(file);
        // Neither `..` nor a link in the folder leads out of it.
        if (!own && !file.startsWith(real.endsWith(path.sep) ? real : real + path.sep)) return answer(403);
        ({ size } = fs.statSync(file));
      } catch { return answer(404); }
      const range = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? ""), start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (range && start > end) return answer(416);
      response.writeHead(range ? 206 : 200, { "content-type": TYPES[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream", "content-length": size ? end - start + 1 : 0, "accept-ranges": "bytes", "cache-control": "no-store", ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) });
      if (request.method === "HEAD" || !size) { response.end(); return; }
      fs.createReadStream(file, { start, end }).on("error", () => response.destroy()).pipe(response);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    return new LocalFolder(server, root);
  }
  close(): Promise<void> { this.server.closeAllConnections(); return new Promise(resolve => { this.server.close(() => resolve()); }); }
}

/** All the pictures on one, each under its name, at one scale: a phone beside a desktop is as much smaller as it is. */
async function contactSheet(tabs: Tabs, token: string, pictures: readonly string[], plan: PicturesPlan): Promise<string> {
  const named = plan.sheet || path.join(plan.out, `sheet.${plan.jpeg ? "jpg" : "png"}`), jpeg = /\.jpe?g$/iu.test(named);
  fs.mkdirSync(path.dirname(named), { recursive: true });
  const escaped = (text: string) => text.replace(/[&<>"]/gu, letter => `&#${letter.charCodeAt(0)};`);
  const page = `<!doctype html><meta charset="utf-8"><style>html{scrollbar-width:none}body{margin:0;padding:12px;background:#d8d8dc;font:13px/18px system-ui,sans-serif;color:#222;width:max-content;box-sizing:border-box}div{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px}figure{margin:0}figcaption{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}img{display:block;background:#fff}</style>`
    + pictures.map((file, index) => `<figure><figcaption>${escaped(path.basename(file).replace(/\.[^.]+$/u, ""))}</figcaption><img src="/${index}"></figure>`).join("")
    + `<script>addEventListener("load",()=>{const all=[...document.querySelectorAll("figure")],size=all.map(f=>[f.lastChild.naturalWidth||400,f.lastChild.naturalHeight||300]);
let best;for(let columns=${plan.columns ?? 1};columns<=${plan.columns ?? Math.min(12, pictures.length)};columns++){const rows=[];for(let i=0;i<all.length;i+=columns)rows.push(size.slice(i,i+columns));
const wide=Math.max(...rows.map(row=>row.reduce((sum,[w])=>sum+w,0))),scale=Math.min(1,(1576-12*(Math.min(columns,all.length)-1))/wide),tall=rows.reduce((sum,row)=>sum+30+scale*Math.max(...row.map(([,h])=>h)),0),off=Math.abs(Math.log(tall/1100));if(!best||off<best.off)best={off,columns,scale}}
for(let i=0;i<all.length;i+=best.columns){const row=document.createElement("div");document.body.append(row);all.slice(i,i+best.columns).forEach((f,j)=>{const w=Math.max(40,Math.round(size[i+j][0]*best.scale));f.style.width=f.lastChild.style.width=w+"px";row.append(f)})}
document.body.id="ready"})</script>`;
  const folder = await LocalFolder.open(path.dirname(named), token, new Map<string, { text: string } | { file: string }>([["/", { text: page }], ...pictures.map((file, index) => [`/${index}`, { file }] as const)]));
  const tab = await tabs.open({ width: 1_600, height: 900 }, { scale: 1, dark: false, reduceMotion: false });
  try {
    return await tab.sheet(`${folder.origin}/`, named, jpeg, plan.quality);
  } finally { await tab.close(); await folder.close(); }
}
