# Newton Browser

A browser that AI agents drive on your own computer, over MCP or from a shell. An agent works in one of two places:

- **Your own Chrome**, in tabs of its own, signed in where you are signed in. Several agents can work at once; each tab
  belongs to one of them, and your other tabs stay yours.
- **A separate browser** that nobody sees, one per session, optionally with a sign-in you saved for agents.

Every action comes back with a receipt: whether the input reached the page, whether the expected result was seen, and
what the page shows now. Nothing is sent to a Newton service; there is none.

## Start

You need Chrome (or Edge) and Node.js 24 or newer. Download `newton-browser-VERSION.tgz` from the
[newest release](https://github.com/Koala-Studios/newton-browser/releases), then in a terminal:

```bash
root="$HOME/Library/Application Support/NewtonBrowser/package"      # Linux: "$HOME/.local/share/newton-browser"
npm install --prefix "$root" --ignore-scripts --no-audit --no-fund --offline ~/Downloads/newton-browser-VERSION.tgz
nb="$root/node_modules/newton-browser/dist/index.js"
node "$nb" install claude-code                                      # or: install codex
node "$nb" adapter setup                                            # to work in your own Chrome
```

The last command prints a folder. In `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and
select it. Then start a new agent session and ask:

> Open example.com in my Chrome with Newton Browser and tell me what the page says.

[Setup](docs/SETUP.md) has each step with its check, updating, and what to do when it stops.

## Read more

| | |
| --- | --- |
| [Setup](docs/SETUP.md) | Install, connect Chrome, first task, update, when it stops, settings |
| [Worker guide](skills/newton-browser/SKILL.md) | How an agent should use the tools |
| [How it works and what it protects](docs/ARCHITECTURE.md) | The parts, ownership, receipts, privacy, limits |
| [Development](CONTRIBUTING.md) | Build from source, test, release |
| [Changelog](CHANGELOG.md) | What each version changed |
| [Open defects](test/evidence/bugs.md) | Known problems and lessons |
| [Report a security problem](docs/SECURITY.md) | |

Releases are GitHub prereleases, used and checked on macOS with Chrome. Windows, Linux and Edge are supported by the
code and less checked.

[MIT License](LICENSE)
