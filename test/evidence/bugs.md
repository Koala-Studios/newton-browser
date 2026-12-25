# Open defects and lessons

What is known to be wrong now, and what is worth knowing before changing something here. A fixed defect leaves this page; its fix is
in the changelog, and its test is named there.

## Open

**Install and update**

- `install …` through the `newton-browser` link npm creates is refused with `server_invocation_unavailable`, because the file it runs
  from must not be a link. `node …/dist/index.js install …` works, and the documents say so.
- The helper program for the user's Chrome is built again for each change, and older builds stay in `tab-adapter-native/builds`. One
  is about 130 MB on a Mac, as it holds its own Node.
- A server from 0.8.3 or older does not take over a new version by itself: restart its client once.

**Sessions**

- `browser.downloads` gives a file's name, state and size but not where it is, and no tool saves it elsewhere. The file goes when the
  session stops. In the user's Chrome the tool is refused.
- A click by `ref` inside a cross-site frame that is hidden or out of reach is still sent.
- A closed shadow root that holds only text, no element, is not read, and the read does not say so.
- A wait does not count a canvas or GIF spinner, or a page that asks its server less than once a second, as work, so it can end early.
  A plain text counter counts as standing still.
- A click within about 15 pixels of the bottom or right edge can land on Chrome's own scrollbar.
- `shots` does not wait for video, does not show Safari, and cannot picture a page that needs a sign-in.

**Seen once, cause unknown**

- Chrome let go of a tab on a sign-in page without another extension's frame in it.
- The connection broke around a navigation that asked "Leave site?".
- An open dialog in one tab held up pictures of another tab in the same window.

**Checked less than the rest**

- The fix for password managers' menus is tested with a stand-in extension, not with a real password manager.
- Windows and Linux: the GitHub checks fail on `main`, and releases are checked on macOS.

## Lessons

**Chrome's debugger interface**

- `DOM.getDocument` forgets the node ids of other frames. Take object ids first.
- `DOM.getNodeForLocation` finds the wrong element for fixed content on a scrolled page.
- A role query in a cross-site frame that is not drawn may never be answered. Give it its own time limit.
- A session that detached never answers its open requests. End them yourself.
- A background tab runs no animation frames, so anything waiting for one waits forever.
- Taking a picture scales the page for a moment. Input sent meanwhile lands somewhere else.
- A headless browser reports no mouse and no hover unless told to, and sites then show their touch layout.

**macOS**

- Leave `nativeVirtualKeyCode` out of key events, and send the editing command with a Command shortcut.
- A Unix socket path holds at most 104 bytes (108 on Linux). Use a short folder.
- A running Chrome has two hard links to its program, so a check for "exactly one link" refuses it.
- Do not start Chrome with a changed `HOME`: it asks for the keychain. `NEWTON_BROWSER_CONFIG_DIR` is enough.

**Tests**

- Wait for a state, never for a length of time. A longer limit hides a race.
- Write only in a temporary folder or `test/evidence/runs/`. A file in the source tree breaks the release check.
- All files run in one process, in order of path: put back what a test changes.
- Try a change to the add-on in a real Chrome from the packed file. A fake Chrome cannot show how it detaches.
