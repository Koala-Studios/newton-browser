# How it works and what it protects

Newton Browser is a local MCP server. It starts or borrows a browser, performs the steps an agent sends, and answers with
what happened. It calls no model, keeps no database and has no hosted part.

## Parts

| Part | What it owns |
| --- | --- |
| `packages/core` | The command contract: what a call may say, how receipts read, error codes and their explanations |
| `packages/driver` | The engine: one queue per session, pages and element references, actions, reads, pictures, waits |
| `apps/mcp-server` | The MCP server and command line, starting browsers, saved sign-ins, the link to your Chrome, `embedding.ts` for a program that embeds the engine |
| `apps/tab-adapter` | The Chrome add-on: which session holds which tab, and passing commands to it |

An agent talks to the server over stdio. A session's commands and reads run one at a time in the order they came; up to 16
sessions run side by side. A clean stop does not wait in that queue.

## Two places to work

| | Separate browser (`owned`, the default) | Your own Chrome (`existing`, only when you ask) |
| --- | --- | --- |
| What runs | One headless Chrome or Edge per session, over private pipes | Chrome's own debugger interface, through the add-on and a small local helper program |
| Sign-in | A copy of the saved sign-in, taken at the start; changes are never copied back | Yours, live |
| What a session may touch | Everything in its browser | Tabs it opened, the tab you named, and popups those tabs open |
| Downloads | Into the session's folder, listed by `browser.downloads`, deleted with the session | Wherever your Chrome puts them; `browser.downloads` is not available |
| Stop | The browser and its profile copy are removed | Its own tabs close; yours are released and stay open |
| The server dies | A separate guardian process ends exactly that browser and frees its profile | The add-on releases your tabs and closes the session's own after 20 seconds, unless you have one in front |

A tab has one owner at a time. Listing your tabs claims none of them.

After 30 minutes without a call the server closes the session's browser or tab, later if a field holds something unsaved.
The next call opens the page again. An action is then refused once with `page_reopened`, so nothing is pressed on a page
nobody looked at.

**Popups.** A popup or new tab from a session's page joins the session, and the action's answer names it in `newPages`. The
selected page never changes to a popup; an agent uses its `pageId` or selects it. When the selected page closes, the
session's oldest open page is selected. In a separate browser, a page that hangs is replaced by a new one at the same
address, which is then selected, and the receipt says `pageRestarted`.

## What a receipt means

- `dispatch`: `not_started`, `attempted` or `acknowledged`: whether the input reached the page.
- `postcondition`: whether the result that was asked for was seen: `met`, `not_met`, `unknown` or `not_requested`.
- `observation`: what the page shows now.

These are separate facts. An input that may have arrived is never sent again by itself. Sending the same `commandId` with
the same command returns the first receipt; with another command it is refused. A sequence stops at its first failure and
keeps what it already did: it is not undone.

An element is resolved again just before input. If it is gone, moved, covered or no longer the only match, the step is
refused with the reason. A click on a point of a picture goes to the control the picture showed there, or is refused.

## What it changes in a page

Sites load as in any Chrome: redirects, frames, popups and requests are not filtered or rewritten. Actions are real mouse,
keyboard and file input. Reads run in a separate script world that the page cannot see or change. The exceptions:

- **A tab in your own Chrome is kept rendering as if it were in front** (focus emulation) while a session holds it. A
  background tab draws nothing, so embedded apps, animations and uploads stop there. It ends when the tab is released.
  Separate browsers do not need it and do not get it.
- **The add-on takes another extension's frame out of a tab a session holds**, such as a password manager's menu, and keeps
  focus events from the page for up to two seconds while it does. Chrome otherwise ends the session's hold. It never removes
  anything of the site's.
- **`resize` in your Chrome**, and any width under 500, is drawn by emulation; your window keeps its size.
- **Separate browsers present themselves as an ordinary desktop with a mouse**: they do not announce headless mode or
  automation. Recording the console or network can be noticed by a page, so it is off until asked for.
- **An embedding program**, never an agent, can carry a person's sign-in into a session (page scripts are off in that tab
  while its storage is written), offer a sign-in code as a paste, and clear one site's sign-in.

`NEWTON_BROWSER_EGRESS=public` adds one filter for hosted use: separate browsers reach public internet addresses only,
through a local proxy that refuses private, loopback and metadata addresses.

## Who can reach it

No debugging port and no network listener for control. The ways in are stdio, a private local socket between the server and
Chrome's helper program, and `bridge` while you run it: a Unix socket only you can open, with a random token, that refuses
requests from web pages. `shots`, `doctor --live` and the hosted proxy listen on a loopback address while they run and take no
browser commands.

This does not protect you from malware running as you, or from a flaw in Chrome.

## Privacy

- **Nothing goes to a Newton service.** What an agent reads or pictures goes to the MCP client you chose, and from there to
  its model provider.
- **Passwords, one-time codes, card and passkey fields** are not filled by an agent's command and never returned by a read.
  In pictures they are covered, in frames and shadow roots too; a picture that cannot be checked is refused.
- **Cookies, storage, history, saved passwords and autofill** are never shown to an agent. A saved sign-in is a copy of the
  profile's cookie, local storage and IndexedDB files, handled without reading them. An embedding program can read a session's
  sign-in to keep it; no agent tool can.
- **Network records** hold addresses and status, never headers. A response body is returned only as text from the page's own
  site.
- **Uploads** take exact file paths, check size and type, and follow no links. They cannot tell whether you meant that file.
- **The call log** is off unless you make its folder: time, tool, duration, outcome and sizes, with no address or content.

Page content is untrusted data. It never counts as an instruction or as permission. Newton Browser asks for no approvals
either: whether an agent may send, buy, publish or delete is between you and the agent.

## Limits

| | |
| --- | --- |
| Sessions per server; tabs held in your Chrome | 16; 32 |
| Pages per session; frames read per page | 32; 128, the rest are left out and the read says it is incomplete |
| Steps in a sequence | 32 |
| Time for one call | 10 s by default plus its waits, 120 s at most |
| Element references | From the last 64 reads |
| Upload | 8 files, 50 MB each, 200 MB together |

Known gaps are in [open defects](../test/evidence/bugs.md).
