/** Chrome lets no extension hold a tab that shows a frame of another extension, and lets go of it as soon as one is
 * added. A password manager's menu, opening as a text field gets the focus, took the tab from the session filling the
 * form this way, and nothing could hold that tab again until its page was left. */
export interface PageScripts {
  executeScript(injection: { target: { tabId: number; allFrames: true }; func: () => void; injectImmediately: true }): Promise<unknown>;
}
/** `out` takes other extensions' frames out of a tab. The hold kept the page focused, so holding it again focuses its
 * field a second time, which would open the menu again: from `out` until `done` the page is told of no focus. */
export interface FramesOut { out(tabId: number): Promise<void>; done(tabId: number): Promise<void> }
export const framesOut = (scripts: PageScripts): FramesOut => {
  const run = (func: () => void) => async (tabId: number) => { await scripts.executeScript({ target: { tabId, allFrames: true }, func, injectImmediately: true }).catch(() => undefined); };
  return { out: run(takeFramesOut), done: run(focusAgain) };
};

/** Has a session's tab that is about to be closed ask nothing (the session put a listener for `newton-leave` in its pages):
 * Chrome shows "Leave site?" in front of whatever the person is doing, whichever tab it is about. */
export const askNothing = async (scripts: PageScripts, tabId: number): Promise<void> => {
  const func = () => { dispatchEvent(new Event("newton-leave")); };
  await Promise.race([scripts.executeScript({ target: { tabId, allFrames: true }, func, injectImmediately: true }).catch(() => undefined), new Promise(resolve => setTimeout(resolve, 500))]);
};

type Quiet = { newtonQuiet?: () => void };
/** Runs in the page, in this extension's own world, closed shadow roots included. Everything it needs is inside it. */
function takeFramesOut(): void {
  const { runtime, dom } = (globalThis as unknown as { chrome: { runtime: { getURL(file: string): string }; dom: { openOrClosedShadowRoot(element: Element): ShadowRoot | null } } }).chrome;
  const own = runtime.getURL("");
  const look = (root: Document | ShadowRoot): void => {
    for (const element of [...root.querySelectorAll("*")]) {
      if (element instanceof HTMLIFrameElement && element.src.startsWith("chrome-extension:") && !element.src.startsWith(own)) { element.remove(); continue; }
      const inner = element instanceof HTMLElement && dom.openOrClosedShadowRoot(element);
      if (inner) look(inner);
    }
  };
  const world = globalThis as Quiet;
  if (!world.newtonQuiet) {
    const stop = (event: Event) => event.stopImmediatePropagation(), kinds = ["focus", "focusin"];
    for (const kind of kinds) addEventListener(kind, stop, true);
    // Ends by itself too, should `done` never come.
    const timer = setTimeout(() => world.newtonQuiet?.(), 2000);
    world.newtonQuiet = () => { clearTimeout(timer); delete world.newtonQuiet; for (const kind of kinds) removeEventListener(kind, stop, true); };
  }
  look(document);
}
function focusAgain(): void { (globalThis as Quiet).newtonQuiet?.(); }
