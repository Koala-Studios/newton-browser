type Tab = { id?: number; url?: string; active?: boolean; windowId?: number };
export interface BrowserTabs {
  create(properties: { url: string; active: false; openerTabId?: number; windowId?: number }): Promise<Tab>;
  remove(tabId: number): Promise<void>;
  get(tabId: number): Promise<Tab>;
}
export interface BrowserWindows {
  getAll(query: { windowTypes: ["normal"] }): Promise<unknown[]>;
  create(properties: { url: string; focused: false; type: "normal" }): Promise<{ id?: number; tabs?: Tab[] }>;
  get(windowId: number): Promise<{ focused?: boolean }>;
}

/** Tabs for sessions. A running browser may have no window (its last one closed, or it restarted itself for an update),
 * and then a tab has nowhere to open: it gets a window of its own, behind the person's work. */
export function sessionTabs(tabs: BrowserTabs, windows: BrowserWindows, askNothing?: (tabId: number) => Promise<void>): BrowserTabs {
  const opened = new Set<number>();
  return {
    async create(properties) {
      if (properties.openerTabId !== undefined) {
        const { windowId } = await tabs.get(properties.openerTabId);
        return tabs.create({ ...properties, ...(windowId === undefined ? {} : { windowId }) });
      }
      if ((await windows.getAll({ windowTypes: ["normal"] })).length) return tabs.create(properties);
      const window = await windows.create({ url: properties.url, focused: false, type: "normal" });
      if (window.id !== undefined) opened.add(window.id);
      return window.tabs?.[0] ?? {};
    },
    async remove(tabId) { await askNothing?.(tabId); await tabs.remove(tabId); },
    /** A window opened here always shows one of its tabs; a person is looking only once they went to that window. */
    async get(tabId) {
      const tab = await tabs.get(tabId);
      if (!tab.active || tab.windowId === undefined || !opened.has(tab.windowId)) return tab;
      return { ...tab, active: (await windows.get(tab.windowId)).focused === true };
    },
  };
}
