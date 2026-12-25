# Setup and troubleshooting

The full page, with install, update and a table of errors, is
[Setup](https://github.com/Koala-Studios/newton-browser/blob/main/docs/SETUP.md). Installing, connecting Chrome and signing in are
the user's steps; you may run the checks.

`newton-browser` below stands for the command the server's instructions give, usually
`node "<package folder>/node_modules/newton-browser/dist/index.js"`. `install` works only in that form.

| Problem | Do |
| --- | --- |
| No `browser.*` tools | The user runs `newton-browser install claude-code` or `install codex` and starts a new session. |
| Browser does not start | `newton-browser doctor --live` opens one page in a throwaway browser and says where it stops. |
| The user's Chrome does not answer | `newton-browser adapter status`. `not_installed`: the user runs `adapter setup` and loads the folder it prints in `chrome://extensions`. `not_ready`: they open Chrome and switch tabs once. |
| The MCP connection dropped in the middle of work (macOS, Linux) | Keep `newton-browser bridge` running in the background; make each call with `newton-browser call session.start --url https://example.com/` or `newton-browser call act '<json>'`. Sessions last between calls, and pictures are saved to files. Sessions of the old connection are not taken over. |
