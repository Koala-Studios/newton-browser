# Driver

The session engine. It is given a browser connection and does not start browsers, speak MCP, store sign-ins or call a model.

- `session-engine`: the session's queue, commands and receipts, cancel and stop.
- `page-executor`: actions, reads and pictures on a page, uploads, dialogs, recovery from a hung page.
- `page-directory`, `target-resolver`: which pages and frames exist, and which element a target means now.
- `native-input`, `key-description`, `native-edit-selection`, `text-edit-range`: mouse, keyboard and text editing.
- `control-reader`, `structured-reader`, `table-reader`, `document-reader`, `geometry-reader`, `ax-snapshot`: the kinds of read.
- `readonly-world`: the separate script world that reads run in.
- `page-pulse`: tells a wait when the page changed.
- `capture-marks`: what a picture showed, so a click on it finds the same control.
- `raster-mask`, `native-sensitive-regions`, `frame-mask-geometry`: covering sensitive fields in pictures.
- `session-watch`, `session-downloads`, `session-diagnostics`: watching for a change, downloads, console and network records.
- `session-live`: frames and input for a person who watches or takes over.

Package exports: `session-engine`, `page-executor`, `connection`, `session-live`.
