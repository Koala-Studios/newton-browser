# Core

What the engine, the server and the add-on share. No browser, process, file or network code belongs here.

- `command-contract`: actions, targets, receipts, limits, error codes and what each code means.
- `command-json-schema`: the published schema of a command.
- `argument-diagnostics`: names the first wrong field of a call and what it expected.
- `accessible-name`: names as a person reads them, for showing and for matching.
- `receipt-encoding`: results as MCP content, within the size limit.
- `text-redaction`: removes keys, tokens and similar from page text.
- `native-packets`: long messages between Chrome and its helper program, in pieces.
