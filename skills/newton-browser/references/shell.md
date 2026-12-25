# Newton Browser from a shell

The same browser as the `browser.*` tools, as short commands. The first `open` starts what it needs, which ends by itself after ten minutes without a session. Where the shell does not know `newton-browser`, the server's instructions give the command that runs there.

```bash
newton-browser open https://example.com/pricing          # prints the page's controls, each with a ref
newton-browser find "per month"                          # controls and lines of text that have it; find "/price|plan/i"
newton-browser click "Reject all"; newton-browser select e12 "10,000 profiles" --snapshot
newton-browser fill Email a@example.com; newton-browser click 'button "Send"' --screenshot
newton-browser close
```

Each command is short so that several go in one line: `;` goes on after a failure, `&&` stops there. Send every step you already know in one line; your own turns cost most of the time.

| | |
| --- | --- |
| Go | `open <address>`, `goto <address>`, `back`, `forward`, `reload` |
| Act | `click`, `dblclick`, `rightclick`, `hover`, `check`, `uncheck <target>`; `fill <target> <text> [--submit]`; `select <target> <option>`; `type <text>` into the focused field; `press Enter`, `press Control+a`; `upload <target> <file>`; `drag <from> <to>`; `scroll down`, `up`, `<target>` or `<x> <y>`; `resize 390 844` |
| Read | `snapshot [target]` the controls, then the text; `find <text>`, also in closed lists; `text [target]`; `screenshot [target] [--full-page]`; `console [--errors]`; `network [--failed]` |
| Wait | `wait "Saved"`, `wait Saving --gone`, `wait settled`, `wait 2000` |
| Tabs and questions | `tabs`, `tab-select 1`, `tab-close 1`, `dialog-accept [text]`, `dialog-dismiss` |
| Session | `sessions`, `close` |

- **Target:** a ref (`e12`), the words on a control (`"Save"`, a part will do), `button "Save"`, a CSS selector, or `getByRole('button', { name: 'Save' })`. Embedded frames are searched too.
- **Options:** a part of an option's words will do in `select` when only one has them; `hit` says which.
- **No pauses.** A step waits until its target is there and usable. What you read next waits for what the step set off.
- **Read in the same call:** `--snapshot`, `--text` or `--screenshot` on a step. Pictures are files, in `--out DIRECTORY` if you give one; open the path printed.
- **Several workers on one computer:** give yours a name, `-s NAME` on every command, or set `NEWTON_BROWSER_SESSION`. `open` under your name goes on in your session; without a name it never takes over another one.
- **Anything else:** `newton-browser call <tool> '<json>'` takes every tool, and `newton-browser tools <tool>` shows its arguments.

`error … The page got the input` means the step may have taken effect: look before you repeat it.
