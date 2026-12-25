# Setup

From a new Mac to a working session in about ten minutes. Linux takes the same steps; Windows differences are at the end.

## 1. Before you start

- Chrome (or Edge), opened at least once.
- Node.js 24 or newer: `node --version`. If it is missing, install it from [nodejs.org](https://nodejs.org/).
- An agent client: Claude Code, Codex, or another MCP client with local (stdio) servers.

## 2. Install

Download `newton-browser-VERSION.tgz` from the [newest release](https://github.com/Koala-Studios/newton-browser/releases).
Do not install `newton-browser` by name from npm: the version there is an old, different product.

```bash
shasum -a 256 ~/Downloads/newton-browser-VERSION.tgz        # compare with the release notes
root="$HOME/Library/Application Support/NewtonBrowser/package"      # Linux: "$HOME/.local/share/newton-browser"
npm install --prefix "$root" --ignore-scripts --no-audit --no-fund --offline ~/Downloads/newton-browser-VERSION.tgz
nb="$root/node_modules/newton-browser/dist/index.js"
node "$nb" doctor --live
```

`doctor --live` opens one page in a throwaway browser and answers `"runtimeVerified": true`.

Every command on this page is `node "$nb" …`; set `root` and `nb` again in a new terminal. `install` needs this form: it
refuses to run through the short `newton-browser` name that npm creates.

Register it with your client, then start a new session there:

```bash
node "$nb" install claude-code      # check: claude mcp list
node "$nb" install codex            # check: the entry in ~/.codex/config.toml
node "$nb" install generic          # prints the entry for any other client
```

The first two check that the server starts and lists its tools before they change anything. `--dry-run` shows the change
without making it, and `--force` replaces an existing entry.

## 3. Connect your own Chrome

Skip this if agents only need separate browsers.

1. `node "$nb" adapter setup` (`--browser edge` for Edge). It prints a `directory`.
2. In Chrome open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select that directory. On a
   Mac it is `~/Library/Application Support/NewtonBrowser/tab-adapter`; press ⌘⇧G in the file dialog to paste a path.
3. `node "$nb" adapter status` starts with `"state":"ready"` while Chrome is open.

This gives agents a way in, not permission to use it: an agent works in your Chrome only when you ask for it. Chrome shows
a bar while a tab is being driven; **Cancel** on it takes the tabs back.

## 4. First task

In a new agent session:

> Open example.com in my Chrome with Newton Browser, tell me what the page says, then stop the session.

A background tab opens and closes again. Without step 3, leave out "in my Chrome".

To give agents a [guide](../skills/newton-browser/SKILL.md) to the tools, copy the folder `skills/newton-browser` to your
client's skills folder (Claude Code: `~/.claude/skills/`).

## 5. Sign in for separate browsers (optional)

```bash
node "$nb" source login --id default --browser chrome
```

Sign in yourself in the window that opens, then press Enter in the terminal; closing the window cancels. Each new session
starts with its own copy of that sign-in. Sessions already running keep theirs, and nothing a session does is copied back.

## Update

1. Install the newer file with the `npm install` command of step 2.
2. `node "$nb" install claude-code --force`, and the same for `codex`. A running server newer than 0.8.3 changes over when its
   agent next starts a session with none open. For an older one, restart the client once.
3. If you use your own Chrome, run these while no agent is working in it:

```bash
node "$nb" adapter setup            # the helper program; Chrome uses it from its next start
node "$nb" adapter status           # note connectionId, instanceId and the tabId of an ordinary web page
node "$nb" adapter update --connection CONNECTION_ID --instance INSTANCE_ID --tab TAB_ID
```

`updated` and `no_update` are both fine. On `rolled_back` the earlier version is back in place. If an update was interrupted,
`adapter status` says `recovery_required`: run `node "$nb" adapter recover --tab TAB_ID`.

## When it stops

First run `node "$nb" doctor --live`, and `node "$nb" adapter status` for your own Chrome.

| What you see | What to do |
| --- | --- |
| The agent has no `browser.*` tools | Start a new session. If `claude mcp list` does not show `newton-browser`, run `install` again. |
| `server_invocation_unavailable` | Run the command as `node "$nb" …`, not through the short name. |
| `codex_mcp_candidate_incompatible` | The package did not start or list its tools; nothing was changed. Install the file again. |
| Codex starts without the tools | Run `install codex --force`; it also turns on the protocol setting Codex needs. |
| `browser_launch_failed`, `configured_browser_unavailable` | Check that Chrome opens. Choose between installed browsers with `setup --browser chrome`. The error's `phase` says where it stopped. |
| `adapter status`: `not_installed` | Do step 3. |
| `adapter status`: `not_ready` | Open Chrome and switch tabs once. If it stays, check in `chrome://extensions` that the add-on is on, then run `adapter setup` again and restart Chrome. |
| `native_connection_capacity` | Agents hold every connection to Chrome. Stop sessions that are no longer needed. |
| `page_reopened` | Normal after 30 minutes without a call, or a lost connection: the page was opened again and nothing was pressed. The agent looks and goes on. |
| `connection_lost` in your Chrome | The agent tries again by itself. If a password manager's menu keeps ending sessions, update the add-on, or turn off that menu inside pages. |
| A site asks to sign in | Your Chrome: sign in there. A separate browser: step 5, then a new session. |
| Saved sign-in stuck (`maintenance.lock`, `publication.lock`) | With no sign-in window open: `source recover --id default --browser chrome`. |
| The agent lost its MCP connection in the middle of work | Use the bridge, below. |

Errors an agent sees say what happened and what to do next in `detail`. Report a problem that repeats as a
[GitHub issue](https://github.com/Koala-Studios/newton-browser/issues), without private page content.

## Without MCP

The same tools work from a shell on macOS and Linux. Leave `bridge` running in one terminal and call from another:

```bash
node "$nb" bridge
node "$nb" call session.start --url https://example.com/
node "$nb" call observe --session-id SESSION_ID
node "$nb" tools                    # every tool; "tools act" shows one tool's arguments
```

Pictures of pages or HTML files need no session at all: `node "$nb" shots https://example.com --width 390,1440 --out shots`.

## Settings

Everything is kept in one folder: `~/Library/Application Support/NewtonBrowser` on macOS, `~/.config/newton-browser` on Linux,
`%LOCALAPPDATA%\NewtonBrowser` on Windows. `NEWTON_BROWSER_CONFIG_DIR` names another.

| In that folder | |
| --- | --- |
| `sites/HOST.md` | Your notes about a site, up to 6 KB. A session gets the note once, when it first lands on that host or one under it. |
| `calls/` | Make this folder to keep a local log of calls (facts only, no page content, 60 days). Delete it to stop. |
| `config.json` | `{"browser": "chrome"}` or `"edge"`, written by `setup --browser`. |

| Variable | |
| --- | --- |
| `NEWTON_BROWSER_BROWSER` | `auto`, `chrome` or `edge`; overrides `config.json`. |
| `NEWTON_BROWSER_BROWSER_EXECUTABLE` | One exact browser program; needs the browser named as well. |
| `NEWTON_BROWSER_LOGIN_SOURCE` | The saved sign-in that new sessions copy, instead of `default`. |
| `NEWTON_BROWSER_EGRESS=public` | Separate browsers reach public internet addresses only. |

## Other clients

The server speaks MCP `2026-07-28` over stdio, one JSON message per line. A client that opens with the older `initialize`
handshake (`2025-11-25`, `2025-06-18` or `2025-03-26`) gets the same tools. Give calls a time limit of at least 150 seconds,
since one may wait for 120. Codex takes this as `tool_timeout_sec = 150` in its entry.

## Windows

Use PowerShell, `$root = Join-Path $env:LOCALAPPDATA "NewtonBrowser\package"` and
`$nb = "$root\node_modules\newton-browser\dist\index.js"`. The first `adapter setup` needs Node 25.5 or newer. There is no
`bridge`.
