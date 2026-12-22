import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 6_000;

/** The operator's own notes about sites they use a lot, one Markdown file per host: `<folder>/shop.example.com.md`, or
 * `example.com.md` for every host under it. A session gets a site's note once, when it first lands there, so nobody has
 * to look for it. The words are the operator's, never the page's. Newton Browser ships none. */
export class SiteNotes {
  private readonly directory: string;
  private readonly given = new Map<string, Set<string>>();
  constructor(directory: string) { this.directory = directory; }
  /** The note for `url` that this session has not had yet. */
  take(sessionId: string, url: string | undefined): { site: string; note: string } | undefined {
    let host: string;
    try { const parsed = new URL(url ?? ""); if (!/^https?:$/u.test(parsed.protocol)) return undefined; host = parsed.hostname.toLowerCase(); } catch { return undefined; }
    if (!/^[a-z0-9.-]{1,253}$/u.test(host)) return undefined;
    const given = this.given.get(sessionId) ?? new Set<string>();
    if (given.has(host)) return undefined;
    given.add(host); this.given.set(sessionId, given);
    if (this.given.size > 256) this.given.delete(this.given.keys().next().value!);
    const labels = host.split(".");
    for (let index = 0; index < Math.max(1, labels.length - 1); index++) {
      const site = labels.slice(index).join("."), note = this.read(site);
      if (note === undefined) continue;
      // The same note for a sibling host was read already.
      if (given.has(`note:${site}`)) return undefined;
      given.add(`note:${site}`);
      return { site, note };
    }
    return undefined;
  }
  private read(site: string): string | undefined {
    const file = path.join(this.directory, `${site}.md`);
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
      return fs.readFileSync(file, "utf8").trim() || undefined;
    } catch { return undefined; }
  }
}
