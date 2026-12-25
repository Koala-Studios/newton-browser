import { EngineError, type EnginePointer } from '@newton-browser/core';
import type { CommandContext } from './command-context.ts';
import type { NodeBinding } from './page-directory.ts';
import { keyDescriptor, normalizeKey } from './key-description.ts';

type Params = Record<string, unknown>;
type Held = { route: string; method: string; params: Params };
interface Transport {
  route(binding: NodeBinding): string;
  send(binding: NodeBinding, method: string, params: Params): Promise<unknown>;
  release(route: string, method: string, params: Params): Promise<unknown>;
}
const modifiers: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
/** On macOS, Chromium resolves Command shortcuts through the application menu,
 * which trusted CDP key events never reach; the renderer only performs the
 * editing command when the key event names it. Other platforms bind these
 * shortcuts in the renderer and must not receive duplicate commands. */
const macEditingCommands: Record<string, string> = { 'Meta+a': 'selectAll', 'Meta+c': 'copy', 'Meta+x': 'cut', 'Meta+v': 'paste', 'Meta+z': 'undo', 'Meta+Shift+z': 'redo' };
function macEditingCommand(keys: readonly string[], platform: NodeJS.Platform): string | undefined {
  if (platform !== 'darwin') return undefined;
  const normalized = keys.map(normalizeKey), key = normalized.at(-1)!.toLowerCase();
  const held = ['Meta', 'Shift'].filter(modifier => normalized.slice(0, -1).includes(modifier));
  if (held.length !== normalized.length - 1) return undefined;
  return macEditingCommands[[...held, key].join('+')];
}
/** On macOS, a key event carrying a native key code is also routed through
 * AppKit's main-menu key-equivalent search, which in headless Chrome costs
 * seconds per key and stalls the whole browser. The renderer only needs the
 * DOM key, code and Windows key code, so macOS events carry no native code. */
export function platformKey<T extends object>(event: T, platform: NodeJS.Platform = process.platform): Omit<T, 'nativeVirtualKeyCode'> {
  if (platform !== 'darwin') return event;
  const { nativeVirtualKeyCode: _native, ...rest } = event as T & { nativeVirtualKeyCode?: number };
  return rest;
}
function describeChord(keys: readonly string[]) {
  const normalized = keys.map(normalizeKey);
  if (!normalized.length || normalized.length > 8 || new Set(normalized).size !== normalized.length
    || normalized.slice(0, -1).some(key => !modifiers[key])) throw new EngineError('invalid_arguments', undefined, 'keys is one chord: modifiers first, then one key, such as ["Control","a"]. Press keys one after another in steps of a sequence.');
  let mask = 0;
  const descriptions = normalized.map(key => {
    mask |= modifiers[key] ?? 0;
    try { return keyDescriptor(key, mask); } catch { throw new EngineError('invalid_arguments', undefined, `${JSON.stringify(key.slice(0, 40))} is not a key. A key is one character or a name such as Enter, Tab, Escape, ArrowDown, PageDown or F5; a chord lists its keys, ["Meta","a"]; words to type go in text.`); }
  });
  return { descriptions, mask };
}

/** Action-scoped held input. Cleanup can only release primitives this scope attempted. */
export class NativeInput {
  private readonly held = new Map<string, Held>();
  private readonly context: CommandContext;
  private readonly transport: Transport;
  constructor(context: CommandContext, transport: Transport) { this.context = context; this.transport = transport; }
  get pending(): boolean { return this.held.size > 0; }
  preflight(keys: readonly string[], additionalInputs = 0): void {
    const { descriptions, mask } = describeChord(keys);
    this.context.ensureInputCapacity(additionalInputs + descriptions.length * 2 + (descriptions.at(-1)?.text && !(mask & 7) ? 1 : 0));
  }
  /** `beforeInput` runs before each part; "left" says the page is gone, so nothing but the release follows. */
  async chord(binding: NodeBinding, keys: readonly string[], beforeInput?: () => Promise<void | "left">, platform: NodeJS.Platform = process.platform): Promise<void> {
    const { descriptions, mask } = describeChord(keys);
    const command = macEditingCommand(keys, platform);
    this.context.ensureInputCapacity(descriptions.length * 2 + (descriptions.at(-1)?.text && !(mask & 7) ? 1 : 0));
    const route = this.transport.route(binding);
    let left = false;
    for (const descriptor of descriptions) {
      if (await beforeInput?.() === "left") { left = true; break; }
      const { text: _text, unmodifiedText: _unmodified, ...key } = platformKey(descriptor, platform);
      this.context.checkpoint();
      this.held.set(`key:${descriptor.key}`, { route, method: 'Input.dispatchKeyEvent', params: { type: 'keyUp', ...key, modifiers: descriptor.modifiers & ~(modifiers[descriptor.key] ?? 0) } });
      const commands = command && descriptor === descriptions.at(-1) ? { commands: [command] } : {};
      await this.context.input(() => this.transport.send(binding, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key, ...commands }));
    }
    const last = descriptions.at(-1)!;
    if (!left && last.text && !(mask & 7) && await beforeInput?.() !== "left") { await this.context.input(() => this.transport.send(binding, 'Input.dispatchKeyEvent', { type: 'char', ...platformKey(last, platform) })); }
    for (const descriptor of [...descriptions].reverse()) {
      const held = this.held.get(`key:${descriptor.key}`);
      if (!held) continue;
      // Key release remains on its original CDP route even if Enter committed a document.
      await this.context.input(() => this.transport.release(held.route, held.method, held.params), true);
      this.held.delete(`key:${descriptor.key}`);
    }
  }
  async click(binding: NodeBinding, x: number, y: number, { button = 'left', clickCount = 1, modifiers: keys = [] }: EnginePointer = {}, beforeRepeat?: () => Promise<void>): Promise<void> {
    if (!Number.isSafeInteger(clickCount) || clickCount < 1 || clickCount > 3 || !['left', 'right', 'middle'].includes(button)) throw new EngineError('invalid_arguments');
    this.context.ensureInputCapacity(2 * clickCount);
    const route = this.transport.route(binding), mask = keys.reduce((sum, key) => sum | modifiers[key]!, 0);
    for (let count = 1; count <= clickCount; count++) {
      if (count > 1) await beforeRepeat?.();
      const id = `mouse:${button}`;
      this.held.set(id, { route, method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: count, modifiers: mask } });
      await this.context.input(() => this.transport.send(binding, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: button === 'left' ? 1 : button === 'right' ? 2 : 4, clickCount: count, modifiers: mask }));
      const held = this.held.get(id)!;
      await this.context.input(() => this.transport.release(held.route, held.method, held.params), true);
      this.held.delete(id);
    }
  }
  /** Press at the first point, move through the others in steps and release at the last. When the browser intercepted a native
   * HTML5 drag, `intercepted` returns its data and the drop is delivered at `to` before the release. */
  async drag(binding: NodeBinding, path: readonly { x: number; y: number }[], intercepted: () => Promise<Params | undefined>): Promise<boolean> {
    const from = path[0]!, to = path.at(-1)!, legs = path.length - 1, steps = Math.max(1, Math.ceil(8 / legs));
    this.context.ensureInputCapacity(steps * legs + 6);
    const route = this.transport.route(binding);
    const move = (x: number, y: number, buttons: number) => this.context.input(() => this.transport.send(binding, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: buttons ? 'left' : 'none', buttons }));
    await move(from.x, from.y, 0);
    this.held.set('mouse:left', { route, method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1 } });
    await this.context.input(() => this.transport.send(binding, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 }));
    for (let leg = 1; leg <= legs; leg++) {
      const start = path[leg - 1]!, end = path[leg]!;
      for (let step = 1; step <= steps; step++) await move(start.x + (end.x - start.x) * step / steps, start.y + (end.y - start.y) * step / steps, 1);
    }
    const data = await intercepted();
    if (data) for (const type of ['dragEnter', 'dragOver', 'drop']) await this.context.input(() => this.transport.send(binding, 'Input.dispatchDragEvent', { type, x: to.x, y: to.y, data, modifiers: 0 }));
    const held = this.held.get('mouse:left')!;
    await this.context.input(() => this.transport.release(held.route, held.method, held.params), true);
    this.held.delete('mouse:left');
    return data !== undefined;
  }
  async selectRange(binding:NodeBinding,commands:readonly string[]):Promise<void>{
    const allowed=new Set(['selectAll','moveToBeginningOfDocument','moveToEndOfDocument','moveForward','moveBackward','moveForwardAndModifySelection','moveBackwardAndModifySelection']);
    if(!commands.length||commands.length>4096||commands.some(command=>!allowed.has(command)))throw new EngineError('invalid_arguments');
    this.context.ensureInputCapacity(2);
    const route=this.transport.route(binding),params={type:'keyUp',key:'Unidentified'};
    this.held.set('key:Unidentified',{route,method:'Input.dispatchKeyEvent',params});
    await this.context.input(()=>this.transport.send(binding,'Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Unidentified',commands}));
    await this.context.input(()=>this.transport.release(route,'Input.dispatchKeyEvent',params),true);
    this.held.delete('key:Unidentified');
  }
  async finish(): Promise<void> {
    if (!this.held.size) return;
    const held = [...this.held.values()].reverse(); this.held.clear();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Start only narrowly authorized release operations; never block the session lane
      // indefinitely on a lost renderer acknowledgement.
      await Promise.race([
        // A frame that left took the key or button held in it along.
        Promise.all(held.map(input => this.transport.release(input.route, input.method, input.params).catch((error: unknown) => {
          if (!(error instanceof EngineError) || error.code !== 'stale_target') throw error;
        }))),
        new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new EngineError('cleanup_uncertain')), 200); }),
      ]);
    } catch { throw new EngineError('cleanup_uncertain'); }
    finally { if (timer) clearTimeout(timer); }
  }
}
