# Newton Browser defect ledger
## A followed click was refused on real pages — 2026-12-22 (fixed in 0.8.1)

A worker's check of the 0.8.0 deploy clicked an encyclopedia link from a picture taken before a scroll and was refused every
time: the site takes a link's `title` off when the pointer comes, and the second look compared it. The fixture had only
plain buttons. Clicking twelve controls each on eight public sites, with the page's own reaction blocked, showed the rest:
an invisible closed menu over a link, a header over a `main tabindex=-1`, a carousel of equal logos, a sticky header over
the control after the scroll, and headers that slide longer than the 0.4 s the look lasted. 51 of 96 landed on 0.8.0 and
91 of 96 now; the other five are covered, never stop moving or changed. None pressed another control on either version.
The same check showed a wait running its full time where a decorative dot pulses for good.

## Reading a heavy page closed the browser link — 2026-12-22 (fixed in 0.8.0)

An observation of an admin's settings page ended the session on every try, on 0.7.49 and earlier. The engine asks for up
to 64 things at once; answers over 16 KB travel in packets, the native host wrote packets of different answers mixed, and
a receiver with more than 16 half-arrived messages closes the link. Messages are now written one after another, and a
receiver takes 96, so a new client also works with an older host. In one month of one operator's sessions 105 of 543 ended
by themselves (this and other causes). Test: native-parallel-messages.

## Back said it was done before the page moved — 2026-12-22 (fixed in 0.8.0)

A release round on a loaded machine failed frame-selector-scope: `forward` ran out its second. It was no slow test.
Chromium's history index names the entry it is heading for, so `back` within a document reported success while the page
was still at the old address, and a `forward` sent then was lost: 19 of 240 on 0.7.50 and on 0.8.0 alike. Both now wait
for the page's own word, a move within its document or a new document. Test: history-commits.

## A scroll that happened was reported as unknown — 2026-12-22 (fixed in 0.8.0)

Found by repeating the same test: 2 to 7 in 100 on a loaded machine. The check looked for 250 ms, whether or not the page
had drawn since the wheel. A page in view now counts as not moved only once it drew two frames after it. Test:
history-commits.

## A read right after a session came back was empty — 2026-12-22 (fixed in 0.8.0, never released)

A session that opens its page again puts its sign-in back and loads the page once more. The answer did not wait for that
second load, so a read could land between the documents: `stale_target`, 1 in 30 on a loaded machine. Test:
session-comes-back.

## Waits on a busy admin always ran out — 2026-12-22 (found and fixed while building 0.8.0)

The first event-driven waits counted a request as loading until Chromium said it finished. Three kinds never did: an
analytics call whose answer the page does not read, requests of the document that was left, and, the other way round,
requests begun before the first wait listened, which made that wait end early on a loaded machine. Test: page-waits.

## A click read from a screenshot was refused when the page moved — 2026-12-22 (fixed in 0.8.0)

About 590 of 4,133 clicks on a point in one month were refused because pixels around the point had changed, and the next
call was usually a new screenshot. The point now belongs to the control it showed. Test: followed-points.

## Current status reconciliation — 2026-09-25

The authoritative current gaps are in [PROGRESS_LEDGER.md](../../docs/PROGRESS_LEDGER.md). Dated entries below retain their original candidate/evidence scope; a worker's fixed/completed label is not a replacement release certificate.

- Source-fixed: child-frame navigation during AX discovery aborted an unchanged root session with stale_target. Stale child results are omitted; root invalidation still rejects. Deterministic regression: `packages/driver/test/observation-frame-churn.test.mjs`; live control-context/pointer fixtures pass.
- Implemented with bounded coverage: exact-match native edit, selection verification, replacement/deletion and cancellation after selection without text mutation. Probe and range tests pass; real persisted editors, selection drift/sensitivity transitions and backend/platform matrix remain open.
- Release integrity: candidate digest includes tracked/untracked source and rejects unsafe/unstable files. Five deterministic digest tests pass. Final harness and three-pass acceptance remain incomplete.
- Newly reconfirmed gate gap: boundary lint flags planning/evidence names and walks local profile residue; it also requires legacy files scheduled for removal. Lint is failing, not waived.
- Fresh checkpoint: build/typecheck pass; 841 tests pass with zero skips. See consolidation (removed in 0.8.2, in git history) and [solo implementation evidence](astra-solo-foundations-2026-09-08.md).


## Astra takeover regressions — 2026-09-08 (candidate fixes, release gate pending)

- CANDIDATE: real MDN returned shadow controls that could not be clicked or filled.
  Document-level hit/focus queries retarget to shadow hosts. Root-tree hit checks,
  composed containment and tree-local focus checks now pass deterministic open/closed
  Chrome click/fill/global typing effects. Native focused discovery follows authored
  closed roots. `astra-model-v48.md` and `astra-shadow-input-fixed-e.log`; packed live
  MDN replay and nested/overlay adversarial QA pending.

- CANDIDATE: Windows Chrome discovery fails when process.env is spread into a plain
  object because ProgramFiles casing no longer supports uppercase lookup. Case-insensitive
  Windows root lookup now passes six discovery tests; see luna-windows-browser-env.md.

- OPEN: ordinary MDN viewport screenshot exceeds the64KiB public output budget.
  Clipping works but costs extra model calls and requires recovering viewport context.
  Recorded by model-directed v48 task; full-frame image usability needs improvement.

- CANDIDATE: screenshot required callers to invent an explicit sensitive-zone target,
  making ordinary screenshot use unnecessarily difficult. Automatic native discovery
  now runs with omitted/empty zones; optional targets add masks. Zero applied regions
  report mask_not_applicable. PNG metadata is stripped even with no masks (previously
  that path returned the original PNG). `astra-automatic-screenshot-b.log`:5/5 pass,
  including public MCP validation and actual Chrome ordinary/auto-masked captures.

- CANDIDATE: native sensitive-field discovery replaces the open-shadow walker and
  now masks ordinary, closed-shadow, same-process and cross-site frame fields in
  actual Chrome pixels. `astra-native-sensitive-integrated.log`: 13/13 pass. Late
  resource cleanup, aggregate search limits and frame membership checks included.
  Same-process clipping, real transforms/zoom and full-page correctness still open.

- OPEN: a retained native modal in one worker's tab suspends screenshot capture in
  another worker's tab in the same Chrome window. Packed v47c trace records the
  second capture request without response before deadline. Capture QA now precedes
  retained-modal preservation QA; that fixture ordering is not a production fix.

- OPEN: automatic sensitive geometry walker cannot enter closed shadow roots.
  Native DOM search feasibility is now proven against a real closed-shadow OTP
  fixture (`astra-sensitive-shadow-search-b.log`). It needs DOM.getDocument depth:0
  before getSearchResults IDs can be resolved. Production integration, frame mapping
  and adapter coverage remain pending; this test does not close the masking defect.

- CANDIDATE: catalog expands identical target and waitFor subtrees in each action
  and again in sequence steps. Hoisting those constraints while retaining per-variant
  field allowlists reduces source catalog tokens from 9,293 to 4,633. Build/parser
  tests pass; independent validator QA and packed measurement pending. See current
  ASTRA_EXECUTION checkpoint. No model task-speed claim follows from token count alone.

- OPEN: post-capture spatial verification exposes Chrome full-page capture changing
  viewport width from 749 to 764 pixels, potentially invalidating precomputed masks.
  `astra-full-page-spatial-transition.log` records exact before/after metrics. The new
  screenshot consistency barrier rejects this image; the prior full-page height-only
  passing test was insufficient. Full-page masking remains unresolved, not release-ready.

- fullPage screenshots silently retained viewport-sized clips. The tall-page regression
  failed at origin y=400 instead of document origin zero. FullPage now uses measured
  document content extent, retains the capture mode for later revalidation, and rejects
  raster sizes beyond the shared decoder limit before capture. `astra-full-page-fixed.log`
  verifies clip extent and actual PNG height above 2000 pixels in Chrome; packed proof pending.

- Fresh screenshots after scrolling still clipped document origin zero. Mask boxes and
  click_at also mixed viewport/document coordinates. The real regression reproduced
  clip.y=0 at scrollY=400. Clip/mask/input mappings now use observed CSS spatial state;
  a fresh capture click reaches the actual visible button after scroll, and stale
  screenshot checks still pass. Evidence: `astra-scrolled-capture-repro.log` and
  `astra-scrolled-capture-fixed-b.log`. Independent mask pixel verification pending.

- Scoped controls omitted actionable iframe descendants. Included frame ancestry is
  now checked and each frame is observed in its own AX/DOM identity. Live v45 uncovered
  a second defect: scoped queryAXTree could remain unanswered on a cross-site container,
  stalling observation to its deadline. Scoped AX reads now use bounded child expansion
  rather than broad role queries. Five AX snapshot regressions and packed v46 pass;
  the live fixture fills an included frame via its returned ref and rejects outside
  sibling control inclusion. Luna's independent route/projection tests are pending.

- Document extraction flattened heading levels into undifferentiated text. It now emits
  bounded Markdown heading prefixes for native and valid semantic levels while preserving
  existing whitespace and Unicode behavior. `document-chunk.test.mjs` covers hierarchy,
  invalid-level handling, and prefix budget exhaustion. Packed v44 online evidence confirms
  actual Wikipedia/W3C headings and successful continuation workflows.

- Ordinary document extraction omitted embedded frame text. It now shares scoped
  traversal and its aggregate work limits/continuation participant stamps. Membership
  uses the same preferred readable root as text extraction, preventing frames outside
  main content from leaking into that main's read. VM and orchestration cases verify
  preferred-root selection/fallback; packed v43 verifies visible sibling inclusion for
  body reads and sibling exclusion for scoped reads, preserving hidden exclusions.

- Candidate frame membership omitted the document reader's excluded tag ancestors.
  An iframe beneath a canvas or excluded field subtree could therefore be included
  even when parent text extraction excluded that subtree. The shared reader module
  now exports the tested membership predicate with matching tag exclusions plus
  existing visibility/sensitivity checks. `frame-scope-predicate.test.mjs` executes the
  actual predicate and tests inherited exclusions, early rejection and bounded ancestry.
  Focused tests/build/typecheck pass; packed live exclusion QA remains pending.

- V40 expanded frame fixture deterministically exposed container scroll below the
  viewport failing before dispatch (`astra-native-scoped-frame-v40.log`). Unlike click,
  targeted scroll did not reveal its target before resolving pointer coordinates.
  It now prepares the pointer document, natively reveals an offscreen container and
  revalidates visibility before exactly one wheel. `offscreen-container-scroll.test.mjs`
  verifies effect ordering and offset postcondition. The larger unchanged fixture passes
  packed v41 with trusted wheel/100px offset evidence; scoped cross-site text inclusion
  and outside-sibling exclusion also pass in `astra-native-scoped-frame-v41.log`.

- Scoped document reads previously stopped at iframe elements, silently omitting their
  readable descendant documents. Candidate traversal now checks owned frame ancestry
  and read-only owner containment, uses shared work limits, labels embedded text, and
  expires cached continuations when participating frame generations change. Deterministic
  orchestration regression is `scoped-document-frames.test.mjs`; membership browser QA
  and adversarial exclusions remain pending. Do not call this fully verified yet.

- Text-only `press` sent the same native insertion as `type` but failed to select
  existing field feedback, causing a full page-control observation after small edits.
  It now shares field feedback when no chord follows. Enter/other chords retain broad
  feedback because they can submit or move focus. `press-feedback.test.mjs` verifies
  focused-global insertion selection, unchanged native dispatch, and chord exclusions;
  driver build/typecheck pass. The test isolates feedback selection, not browser
  projection. Live savings are unmeasured and this source change is newer than v38.

- The native connection page-family map had the same duplicate-at-capacity defect at
  its 256-route boundary. Luna fixed the admission condition; parent reviewed and ran
  `existing-page-family-route-capacity.test.mjs` with the existing family tests (7/7).
  New overflow and cross-tab collisions still close the client. Integrated packed v38
  passes expanded Chrome QA (`astra-native-frame-v38.log`), including cross-site frame
  fill/removal followed by working popup input. It does not exercise pending frame
  command cancellation in a real browser; deterministic API tests supply that evidence.

- At the adapter's 128-route limit, repeated attachment metadata for an existing route
  incorrectly quarantined the claim. Real overflow also left pending commands hung.
  Capacity now applies only to newly admitted routes; overflow retires pending work
  with `route_capacity` while retaining conservative ownership until disconnect cleanup.
  `tab-route-retirement.test.mjs` reproduces duplicate/overflow/cleanup behavior.
  Integrated `astra-suite-v23.log`: 753/753 pass, 30557.069 ms, no skipped tests.

- Frame-route detach only removed admission authority, leaving already dispatched
  commands pending and stale held-input cleanup queued against a dead route. Route
  detach now rejects that route's pending commands, retires its held inputs, and leaves
  the parent and sibling routes usable. Per-attachment identity also prevents an already
  fulfilled transport acknowledgement from crossing detach/reattach before its command
  continuation. `tab-route-retirement.test.mjs` deterministically covers both cases;
  the focused route and adversarial tab-detach run passes 7/7, and typecheck passes.
  These are API-level tests; current packed live iframe churn still needs verification.

- A browser detach could leave a never-settling CDP command retaining its old tab claim;
  a late acknowledgement could also return success after release. The claim now owns
  cancellation callbacks, retires pending operations at confirmed detach, and checks its
  generation/state before returning an acknowledgement. Deterministic regressions:
  `tab-detach-pending.test.mjs`, updated `tab-foundation.test.mjs`, and independently
  authored `tab-detach-pending-adversarial.test.mjs`. Cleanup uncertainty retains the
  claim in quarantine while rejecting pending operations; unrelated tabs remain usable.
- Luna's adversarial test found synchronous fallback debugger detach throws escaped as
  raw errors. The fallback invocation now runs inside its caught promise chain, preserving
  the normalized `detach_failed` contract. Full source suite `astra-suite-v22.log` passes
  750/750. Packed v37 lifecycle QA passed before this final normalization change; it
  does not prove the final source artifact or complete release acceptance.

- Packed online QA caught search controls crowded out by navigation links and redundant
  record identity metadata. Default controls now omit record IDs and prioritize editable
  controls; `control-budget.test.mjs` verifies the adversarial 200-link layout. The v2
  packed Wikipedia/GitHub/W3C rerun passes; failed v1 evidence is preserved.
- OPEN: expanded borrowed adapter parity fails on an inactive-tab mouseMoved acknowledgement
  in headed/headless Chrome. Explicit test activation gets past the actions but a post-detach
  modal oracle still stalls. `foundation-tab-connection.json` is failing current evidence,
  not the earlier fill-only passing gate. Production activation/emulation was not added.

- Container wheel input was acknowledged before its compositor offset changed, producing
  an immediate false `not_met`. The frame-selector live test proves the later fixture
  scroll effect and now passes bounded transition verification on same/cross-site frames.
- Text waits read only the top document and eagerly flattened its body even for URL-only
  predicates. Pointer QA proved the child click effect was missed. Text predicates now use
  the shared bounded document reader in controlled frame documents; URL/title checks avoid
  body reads. The three pointer action regressions pass with real trusted event oracles.
- Document extraction flattened preformatted whitespace, omitted destinations and could
  split surrogate pairs at chunk boundaries. `document-reader.test.mjs` and
  `document-chunk.test.mjs` verify structure, links, escaped byte budgets, exact continuation,
  generation expiry, work-limited prefix continuation and pre-access field exclusion.

- Modal prompt withheld `Input.dispatchMouseEvent` acknowledgement and occupied the command
  lane until timeout. `test/engine-regressions/dialog-lifecycle.test.mjs` failed with an
  attempted/timed-out receipt before the fix. It now returns exact dialog state promptly,
  preserves attempted evidence, rejects stale dialog IDs before input, accepts/dismisses
  prompts, handles Enter/navigation alerts and confirms subsequent fixture effects.
- Offset iframe click used a child DOM rectangle in the page input coordinate system.
  `test/engine-regressions/frame-selector-scope.test.mjs` failed the checked expectation
  before geometry conversion. Native content quads plus hit-node evidence now verify the
  intended checkbox in same-site and cross-site frames. Fragment/history cases verify that
  same-document navigation does not wait for a replacement generation.
- Record identities derived from fresh refs, and missing baseline exceptions escaped a
  fulfillment handler. The engine-foundation regression verifies unchanged records produce
  no false changes, missing baselines reset, and the next queued read completes.
- Key validation and select option work were checked after preparatory focus. Preflight now
  rejects unsupported chords/disabled optgroups/excessive key counts before input. Native
  input unit tests verify reverse releases, modifier behavior and focus-race fencing.
- Adapter forwarding omitted shared engine CDP methods; held keys discarded their child
  routes and pointer releases were absent. `test/tab-foundation.test.mjs` verifies allowed
  tab-scoped methods, forbidden browser-wide methods, and exact original-route cleanup.
- Unknown inspection facts were coerced to false and ordinary values were redacted before
  effect verification. Target-inspection tests now reject incomplete evidence and preserve
  exact ordinary values internally; getter oracles still prove no sensitive value access.

These source regressions and the frozen baseline Luna workflow/concurrency reports do not
replace packed adapter QA, full architecture completion or the final three release gates.

## 2026-09-07 connection feasibility follow-up

The prototype report (removed in 0.8.2, in git history) records the accepted
connection model and passing disposable experiments. This is not a production bug-fix claim.
The new login probe deterministically shows that the current family-wide closure verifier
rejects a closed source while other workers run. Root cause:
`apps/mcp-server/src/browser-runtime/profile-closure.ts` rejects any detected process of
the same browser family instead of proving closure of the exact Newton-owned source.
`pnpm prototype:login` records this rejection and separately proves the proposed exact-source
closure approach with private fixture ownership facts. Durable source-generation ownership
and crash recovery remain implementation work.

The connection probe also records corrected fixture navigation readiness and same-install
reload checks. The final reload assertion verifies changed executable extension code, a
new epoch, rejection of a previously usable claim, and success with a fresh claim. Chrome's
developer-mode UI setting is enabled only in the disposable test profile.

Entries before BB-049 are archived extension-era history. Deleted extension/relay paths
are not current product surfaces, and their receipts do not close a direct-runtime gate.
Later entries track the owned-browser and modern stateless MCP implementation. Every
current defect remains pending until the frozen-tree final gate records its regression.

## AUD-2026-09-07 — Current architecture and agent-loop findings (open)

Source: `f2ae1ee` / 0.6.4. The detailed [adversarial report](../../docs/ADVERSARIAL_AUDIT_2026-09-07.md)
records root causes, locations, proposed fixes and desired regression assertions for A01–A10.
No production fix was made by the audit.

- Reproductions: `pnpm audit:current`, with `NEWTON_BROWSER_QA_BROWSER=edge` for Edge.
  This corrected-contract gate intentionally exits nonzero while findings remain.
- Fresh evidence: [Chrome](audit-current-runtime-2026-09-07-chrome.json) and
  [Edge](audit-current-runtime-2026-09-07-edge.json). Both confirm exact fixture cleanup.
- Reproduced: sensitive-field focus race; partially applied form reported prevented and
  retry-safe; read-only fill, failed navigation and hidden semantic wait falsely verified;
  discarded action observations; undisclosed ref replacement; semantic targeting beyond
  default cap; contradictory node/text budgets; rejected full start URL.
- Deterministic queue experiment: timeout returns while the executor remains active and
  stop waits for it. Retaining serialization is necessary; bounded cancellation/recovery
  of that executor is the missing behavior.
- Source-confirmed additional stall risk: synchronous process-table subprocesses in
  stale-lease recovery have no timeout. A deliberately hung system scan was not run.
- Negative lifecycle evidence: `pnpm audit:guardian` did not reproduce a surviving
  descendant in the synthetic Windows root-exit case. Do not report that experiment as
  a guardian leak or as exhaustive cross-platform lifecycle proof.
- Baseline: build, typecheck, boundary lint, 490 existing tests and static token budgets
  pass despite these failures. No fresh packed release/Linux/authenticated matrix claim.

## BB-048 — Observer focus redundantly mutated an already-active tab

- Minimal repro: retain an owned session for human review, then call the authenticated
  observer focus endpoint while its exact Chrome tab is already active. Chrome rejects
  the unnecessary update with `tabs_cannot_be_edited_right_now_user_may_be_dragging_a_tab_`.
- Root cause: `focusTab` always called `tabs.update({ active: true })`, even when the
  exact target was already active, and focused the window before attempting the tab
  mutation.
- Fix: skip activation for an already-active target, activate before focusing its
  window when activation is needed, and accept a concurrent activation race only when
  a fresh read proves that the exact target became active.
- Regression: focused tab-port tests cover already-active focus, concurrent activation,
  and preservation of genuine focus failures.
- Status: 0.4.5 release gates passed three consecutive times; deployed live-session
  proof pending.

## BB-047 — Approval pauses expired the authenticated persistent host

- Minimal repro: start a persistent MCP host for an approval-gated worker, disconnect
  its MCP client, wait longer than one hour, then resume the worker. The daemon exits
  at the hard one-hour clamp and the running extension no longer owns that host.
- Root cause: `NEWTON_BROWSER_DAEMON_IDLE_MS` was clamped to one hour even though the
  caller explicitly owns daemon cleanup and a human approval pause can legitimately
  exceed one hour.
- Fix: allow an explicit idle window up to 30 days while retaining the 10-second floor,
  one-minute default, empty-session requirement, and explicit shutdown semantics.
- Regression: `persistent MCP idle bounds preserve approval-gated worker continuity`
  verifies the default, floor, seven-day accepted value, and 30-day ceiling.
- Status: 0.4.4 release gates passed three consecutive times; deployed worker proof pending.

All defects below have deterministic regression coverage. Foundation defects BB-001 through BB-009 and BB-011 through BB-012 were fixed in `94de2f0`; BB-006 received its final bounds/fragmentation closure in `0fd3bc8`.

## BB-046 — Global executable symlink bypassed the compiled entrypoint

- Minimal repro: install the 0.4.2 tarball globally, then run `newton-browser --version`
  or `newton-browser --daemon-socket /tmp/newton-browser.sock`; both exit zero without
  output or a socket.
- Root cause: the compiled entrypoint compared `import.meta.url` with the unresolved
  global-bin symlink in `process.argv[1]`, so the main-module guard evaluated false.
- Fix: resolve the executable path through `realpathSync` before comparing URLs.
- Regression: `pack:check` runs the packed entry through a symlinked package path and
  requires the exact package version; deployed Linux QA must also observe a real daemon socket.
- Status: 0.4.3 release gates passed three consecutive times; deployed runtime evidence pending.

## BB-001 — Core declaration build missing type import

- Minimal repro: run `pnpm build:core` after extraction.
- Root cause: `transport.ts` referenced `BrowserFloorDecision` without importing it; runtime type stripping hid the declaration-build failure.
- Fix: import the type explicitly.
- Regression: `pnpm build:core` and `packages/core` declaration output.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-002 — Driver build depended on caller cwd

- Minimal repro: run the driver build through `pnpm --filter @browser-bridge/driver build`.
- Root cause: the copy script derived paths from `process.cwd()`, but filtered workspace scripts execute from the package directory.
- Fix: derive repository paths from `import.meta.url`.
- Regression: `pnpm build`.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-003 — Upgrade socket used an obsolete concrete type

- Minimal repro: compile the MCP server against current Node 24 type definitions.
- Root cause: HTTP upgrade sockets were declared as `net.Socket` although the API contract supplies a `Duplex`.
- Fix: type the stream to the methods actually used.
- Regression: `pnpm typecheck` and `pnpm build:mcp`.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-004 — Owned tabs stole user focus

- Minimal repro: call `createOwnedTab` and inspect the `chrome.tabs.create` input.
- Root cause: the copied implementation set `active: true` to support trusted input, contradicting the owned-tab product invariant.
- Fix: create owned tabs inactive; CDP remains attached directly to the tab.
- Regression: `packages/driver/test/chrome-tabs-port.test.js`.
- Fix commit: `94de2f0`.
- Status: closed; live Chrome and Edge owned-tab focus isolation proved by QA-B6-012 and QA-B6-014.

## BB-005 — Read-only session could bind outside its origin grant after focus change

- Minimal repro: keep an unbound current-tab session granted to one origin, switch focus to another origin, then run external-session reconciliation.
- Root cause: current-tab binding accepted the current active tab without reconciling its live origin, and origin was optional at MCP start.
- Fix: mandatory exact origin, live-origin attachment readiness, bind-time grant check, and per-command live-origin check.
- Regression: `packages/driver/test/controller.test.ts` (focused-tab escape) and `apps/mcp-server/test/host.test.ts` (mandatory origin/readiness).
- Fix commit: `94de2f0`.
- Status: closed.

## BB-006 — Fixed port and bespoke WebSocket framing failed concurrent/large traffic

- Minimal repro: start a second host on the fixed port or send a frame above 65,535 bytes.
- Root cause: one fixed listener plus a handwritten parser with a 16-bit payload ceiling and no authentication.
- Fix: bounded port-range binding, `ws`, HMAC challenge-response, direct pending-session metadata, queue/result bounds, typed collision/disconnect errors, and no wildcard health CORS.
- Regression: `apps/mcp-server/test/host.test.ts` multi-host, auth, and >64 KiB cases.
- Fix commit: `94de2f0`, completed by `0fd3bc8`.
- Status: closed; deterministic coverage plus packed multi-host and real simultaneous-browser ownership evidence passed.

## BB-007 — Packed executable still imported workspace core

- Minimal repro: install the tarball in a clean directory and run `--version`.
- Root cause: esbuild's broad package-external setting excluded the workspace core from the intended self-contained bundle.
- Fix: externalize only `ws`; assert compiled output contains no core package import.
- Regression: `scripts/verify-boundary.mjs` plus both packed clean-install smokes.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-008 — Bundled executable ran an inner entrypoint first

- Minimal repro: run the bundled bin with a fixed test port and probe health.
- Root cause: both `mcp-server.ts` and `index.ts` had direct-execution guards; bundling made the inner guard true and it awaited forever before the CLI entrypoint.
- Fix: make `index.ts` the sole executable boundary.
- Regression: `scripts/smoke/packed-stdio.mjs` fixed-port health and full matrix.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-009 — Malformed JSON-line input changed response framing

- Minimal repro: send `{not-json}\n` after JSON-line initialization.
- Root cause: the parser advanced the buffer before parsing, so the error handler could no longer infer JSON-line mode and emitted a Content-Length frame.
- Fix: parse before consuming the line.
- Regression: `scripts/smoke/packed-stdio.mjs` malformed-frame assertion.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-010 — Clean-install harness walked to a parent package root

- Minimal repro: run `npm install <tarball>` in an empty child directory without its own package manifest.
- Root cause: npm selected the existing parent prefix, so the test was not isolated.
- Fix: immediately uninstall the accidental package, verify it absent, initialize manifests in each temp root, and repeat both installs.
- Regression: QA-B2-002/003 procedure.
- Fix commit: evidence only.
- Status: closed.

## BB-011 — TypeScript parameter property failed Node strip-only source tests

- Minimal repro: import `mcp-server.ts` directly with Node's native TypeScript stripping.
- Root cause: constructor parameter properties require transformation and are unsupported in strip-only mode.
- Fix: declare fields explicitly and assign them in the constructor.
- Regression: `apps/mcp-server/test/host.test.ts` under `node --test`.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-012 — Original package bin was raw TypeScript

- Minimal repro: pack the copied package and invoke its bin from `node_modules`.
- Root cause: the bin pointed to `src/index.ts`, which installed-package Node does not type-strip.
- Fix: self-contained compiled ESM bin at `dist/index.js` with a package file allowlist.
- Regression: boundary check, tar listing, and both clean-install stdio matrices.
- Fix commit: `94de2f0`.
- Status: closed.

## BB-013 — Hidden file inputs were absent from observations

- Minimal repro: observe a page whose only file input is `display:none`.
- Root cause: the AX observation path intentionally discarded non-laid-out nodes, leaving no fresh ref for the hidden-input contract.
- Fix: append exact DOM-discovered file inputs to observations, retaining a stable backend-node ref while omitting a bbox for hidden inputs.
- Regression: `packages/driver/test/driver.test.js` hidden file-input observation and fresh-ref enforcement.
- Fix commit: `e25893a`.
- Status: closed; live Chrome and Edge file-input acceptance proved by QA-B6-012.

## BB-014 — Extension ZIP writer emitted a signed external-attributes value

- Minimal repro: run the first deterministic ZIP build with a Unix mode shifted into the high 16 bits.
- Root cause: JavaScript bitwise shift produced a signed 32-bit number, which `Buffer.writeUInt32LE` rejects.
- Fix: convert the shifted mode to unsigned before writing the central-directory record.
- Regression: deterministic rebuild plus archive listing in `pnpm smoke:matrix`.
- Fix commit: `56e169b`.
- Status: closed.

## BB-015 — Filtered package command did not accept the pack destination

- Minimal repro: invoke the first `pnpm --filter ... pack --pack-destination` harness.
- Root cause: the filtered recursive command path forwarded an unsupported recursive option to this pnpm version.
- Fix: execute `pnpm pack` from the package directory and inspect the resulting exact artifact.
- Regression: `pnpm pack:check`.
- Fix commit: `56e169b`.
- Status: closed.

## BB-016 — Codex could not initialize the packed MCP server

- Minimal repro: launch Codex CLI 0.144.0 with the 0.3.0 packed server.
- Root cause: the supported protocol list skipped finalized revision `2025-06-18`, which current Codex requested.
- Fix: support and test all four relevant revisions: 2024-11-05, 2025-03-26, 2025-06-18, and 2025-11-25.
- Regression: source negotiation test, packed stdio matrix, and actual Codex initialization.
- Fix commit: `73218dc`.
- Status: closed.

## BB-017 — Noninteractive Codex cancelled QA MCP tools

- Minimal repro: run `codex exec` with an MCP server whose default tool approval mode still prompts.
- Root cause: noninteractive execution cannot answer an MCP approval prompt, so the client cancelled otherwise safe QA calls.
- Fix: the real-client harness sets `default_tools_approval_mode="approve"` for only the temporary QA server and only for that process; the Browser Bridge floor remains active.
- Regression: actual Codex reached typed `extension_disconnected` rather than tool cancellation.
- Fix commit: `73218dc`.
- Status: closed.

## BB-018 — Doctor reported pairing but omitted required diagnostics

- Minimal repro: run the original `--doctor` and inspect its JSON.
- Root cause: the utility created a pairing secret but did not check Node support, host-policy config, bounded loopback capacity/incumbents, protocol compatibility, extension connection state, or a typed next action.
- Fix: add a complete diagnostic report and a loopback-only HMAC-authenticated incumbent-status endpoint with no permissive CORS.
- Regression: `apps/mcp-server/test/cli.test.ts`, authenticated/denied endpoint tests, packed matrix, and isolated-user smoke.
- Fix commit: `a304a26`.
- Status: closed.

## BB-019 — Port collision exited before MCP could return a typed error

- Minimal repro: occupy the configured host port and launch the stdio executable.
- Root cause: startup awaited `listen()` before installing the MCP frame pump, so `host_collision` rejected the process instead of becoming a tool result.
- Fix: retain a degraded MCP session after a collision; initialize and tools/list work, while tool calls return typed `host_collision` and an actionable next step.
- Regression: occupied-port stdio process test verifies a clean exit after stdin closes.
- Fix commit: `a304a26`.
- Status: closed.

## BB-020 — Packed readiness probe orphaned its MCP child

- Minimal repro: run `pnpm smoke:extension-ready`, then inspect port 17321 after the probe exits.
- Root cause: terminating the `npx` wrapper did not terminate its spawned `browser-bridge-mcp` process on Windows.
- Fix: capture the exit listener before closing stdin and terminate the complete Windows process tree on the bounded fallback path.
- Regression: repeated readiness trials verify every next host can bind the same port; final 10/10 batch left no listener.
- Fix commit: `e2bd5f4`.
- Status: closed.

## BB-021 — Chrome pending navigation failed the owned-tab origin check

- Minimal repro: create an inactive owned Chrome tab and reconcile its origin immediately after `chrome.tabs.create`.
- Root cause: Chrome can expose the authorized destination in `pendingUrl` while `url` is still `about:blank`; the controller checked only `url` and closed the valid tab.
- Fix: prefer a valid `pendingUrl` origin, then fall back to `url`.
- Regression: `packages/driver/test/controller.test.ts` plus real Chrome session attachment.
- Fix commit: `e2bd5f4`.
- Status: closed.

## BB-022 — Root-only accessibility reads omitted same-origin iframes

- Minimal repro: observe the fixture containing same-origin and cross-origin frames.
- Root cause: `Accessibility.getFullAXTree` was called only for the root frame.
- Fix: enumerate the frame tree, request AX trees only for same-origin child branches, and use page-coordinate CDP quads for targeting.
- Regression: driver frame/filter/coordinate tests and repeated real Chrome batches; the cross-origin target remained absent.
- Fix commit: `48ce75e`.
- Status: closed.

## BB-023 — CDP page hit tests could disagree with ordinary DOM hit testing

- Minimal repro: resolve a main-frame target whose CDP location hit returns a neighboring or descendant node.
- Root cause: the frame-safe CDP hit test had no fallback to the previously proven DOM containment check.
- Fix: retain CDP page-coordinate hit testing first, then use the scoped runtime containment check when CDP does not prove the target.
- Regression: `packages/driver/test/driver.test.js` fallback ordering test and live main-frame clicks.
- Fix commit: `d752011`.
- Status: closed.

## BB-024 — Chrome delivered scroll without acknowledging the wheel command

- Minimal repro: run the full inactive-tab fixture sequence through hover and scroll.
- Root cause: `Input.dispatchMouseEvent(mouseWheel)` could change scroll state while its debugger callback never returned, causing a generic 20-second CDP timeout.
- Fix: bound wheel acknowledgement separately and reconcile the actual `window.scrollY` state before deciding the result.
- Regression: driver dropped-acknowledgement test and repeated real Chrome scroll phases.
- Fix commit: `c7c210a`.
- Status: closed.

## BB-025 — Inactive Chrome tabs intermittently dropped press/release input

- Minimal repro: keep using another Chrome tab while the owned fixture tab dispatches Increment and Network write clicks.
- Root cause: Chrome accepted pointer movement but dropped mouse-button and keyboard activation events for the inactive page. Fixture tracing repeatedly showed only `mousemove` at the correct target and coordinates.
- Fix: enable `Emulation.setFocusEmulationEnabled` for the attached debugger target and disable it on detach. This simulates a focused and active page without activating the visible tab.
- Regression: focused attach/detach test plus three consecutive full live Chrome batches (69/69 phases) while the user used other tabs.
- Fix commit: `d7adab1`.
- Status: closed.

## BB-026 — Live file-input assertion did not normalize accessible-name whitespace

- Minimal repro: observe Chrome's file input name `Creative assets ` and compare it literally with `Creative assets`.
- Root cause: the QA harness skipped the normalization already used by its general accessible-name checks.
- Fix: trim the browser-supplied name before selecting the file input.
- Regression: repeated live acceptance of PNG/JPEG/WebP/GIF/MP4/WebM with sanitized names and no submit.
- Fix commit: `32471ed`.
- Status: closed.

## BB-027 — Cold-start probe conflated tarball startup with MCP response latency

- Minimal repro: run ten fresh exact-tarball readiness probes against a cold npm cache.
- Root cause: initialization had the same 10-second response bound as an already-running MCP call, so `npx` extraction and startup could be aborted before initialize returned.
- Fix: give packed process initialization a distinct 30-second budget while retaining the 10-second per-status response bound.
- Regression: corrected 10/10 trial batch; min 1.925s, median 15.566s, mean 12.136s, max 22.082s.
- Fix commit: evidence batch commit following `d7adab1`.
- Status: closed.

## BB-028 — Claude stopped at diagnostic status before exercising readiness wait

- Minimal repro: launch Codex and Claude concurrently; the second host initially reports `extension_disconnected` before the extension's next discovery cycle.
- Root cause: the QA prompt treated `browser.status` as a terminal prerequisite even though `browser.session.start` owns the bounded cold-discovery wait.
- Fix: require both clients to call session start after one diagnostic status call and collect both client outcomes with `Promise.allSettled`.
- Regression: actual concurrent Codex 0.144.0 and Claude Code 2.1.201 completed and finalized separate packed sessions.
- Fix commit: evidence batch commit following `d7adab1`.
- Status: closed.

## BB-029 — Simultaneous Chrome and Edge could both control one session

- Minimal repro: keep the unpacked extension enabled in Chrome and Edge, start one host session, and let both service workers reconcile the broadcast session list.
- Root cause: the host authenticated multiple extension sockets but had no per-session owner. It broadcast session setup and commands to every subscribing socket, so both browsers could race to create/attach tabs and could execute the same command.
- Fix: each browser profile announces a stable local identity and browser family; the host atomically claims every session for exactly one eligible socket, routes commands/results only to that owner, denies standby mutation, fails in-flight work closed on owner loss, and clears browser-local tab identifiers before safe standby takeover. Optional `browserTarget` selects Chrome or Edge while leaving both extensions enabled.
- Regression: paired-host dual-browser tests prove exactly one claim, zero standby commands, denied standby attach, safe takeover, and explicit Edge selection. Two real simultaneous-browser suites proved `connectedBrowsers:["chrome","edge"]`, one session owner, 25/25 steps, real files, screenshots, sensitive-field blocks, and clean teardown in both explicit-Edge and default-auto modes.
- Fix commit: `2faf97a`.
- Status: closed.

## BB-030 — Extension reload created a duplicate owned tab

- Minimal repro: reload the selected Edge unpacked extension while a command is in flight, then let the new service worker reconcile the still-live host session.
- Root cause: owned binding records lived in `chrome.storage.session`, which survives worker suspension but is cleared by a full developer/update reload.
- Fix: persist the non-secret session/tab/group/origin binding in extension-local storage, reclaim a valid prior tab, and clean stale records/tabs after the host grace window.
- Regression: controller/extension tests plus real mid-command Edge reload reclaimed tab `159963340` exactly and completed a follow-up observation.
- Fix commit: `305bd51`.
- Status: closed.

## BB-031 — An allowed URL could redirect outside the origin grant

- Minimal repro: navigate to an allowed same-origin endpoint that returns a cross-origin redirect.
- Root cause: the controller checked the live origin before dispatch but not after the driver completed navigation.
- Fix: re-read the live tab origin after every action; return `origin_not_granted`, finalize, and stop the owned session if it escaped.
- Regression: controller redirect test and real `/redirect-cross` fixture session.
- Fix commit: `305bd51`.
- Status: closed.

## BB-032 — Ambiguous targets silently selected the first element

- Minimal repro: expose two file inputs with the same accessible name or two DOM nodes matching one selector.
- Root cause: target resolvers used `find`/`querySelector`, turning ambiguity into an implicit first-match action.
- Fix: enumerate and reject multiple AX, selector, label, placeholder, test-id, and visible-text matches with typed `ambiguous`.
- Regression: driver ambiguity tests and two real `Ambiguous asset` file inputs.
- Fix commit: `305bd51`.
- Status: closed.

## BB-033 — A target could move after pointer entry but before press

- Minimal repro: move a button in its `mousemove` handler after the driver completed its stable-box check.
- Root cause: the driver hit-tested during actionability but did not revalidate the exact press point after dispatching pointer movement.
- Fix: perform a second containment hit-test after `mouseMoved` and return `stale_target` / `target_moved` without pressing when the target vacates the point.
- Regression: focused driver test and real Chrome/Edge moving-target phase.
- Fix commit: `305bd51`.
- Status: closed.

## BB-034 — General-purpose distribution retained identity-specific coupling

- Minimal repro: scan source, tests, documentation, evidence, and skill assets for personal, organization, or unrelated platform terminology; inspect the default host-policy collection.
- Root cause: extraction preserved a vendor-specific default host manifest and identity-specific examples even though the product boundary was intended to be general-purpose.
- Fix: ship no vendor-specific host-policy defaults, preserve the generic configurable policy engine and structural floor, neutralize examples and redaction identifiers, and strengthen the skill's routing, recovery, sign-in handoff, safety, and browser-choice rules.
- Regression: `scripts/verify-boundary.mjs` now rejects identity-specific coupling and product-name drift; the full standalone suite, build, packed install, and skill validator pass.
- Fix commit: `0fb12d7`.
- Status: closed.

## BB-035 — Observation redaction was never wired into the result path

- Minimal repro: run any `browser.observe`/`browser.act` that returns accessible values or `mode:"text"` page text containing a card/SSN sequence; observe the client-facing JSON.
- Root cause: `redactBrowserResult` (and the whole secret/PII redaction layer) was exported and unit-tested but never invoked in the live pipeline. The driver populated `node.value` from the accessibility tree and returned full page innerText raw; neither the extension nor the host called redaction, so sensitive values reached the MCP client (the model) unredacted. The driver comment claimed "secret-redacted host-side by redactBrowserResult" but no such call existed.
- Fix: wire `redactBrowserResult` into the host result path (`redactObservationResult` in `mcp-server.ts`) for `observation`, `observation_delta`, and `observation_text` results, before they reach the client. Guarded so non-observation control results (finalize acks, transport test shapes) pass through untouched. The host is the exfiltration boundary; the loopback relay stays same-machine/same-user.
- Regression: `apps/mcp-server/test/host.test.ts` — "observation results are secret-redacted before reaching the MCP client" and "mode:text observations mask card/SSN sequences before reaching the client" drive a real MCP tool call through a live fake extension and assert masking end to end.
- Status: closed; QA-LIVE-001 and the final packed release gate proved host-side redaction in the shipped path.

## BB-036 — Result redaction dropped the set_files changed.files delta

- Minimal repro: run a `set_files` action and read `result.changed.files` (exercised by `scripts/smoke/packed-stdio.mjs`).
- Root cause: wiring host-side redaction (BB-035) routed act results through `redactBrowserChanged`, which only preserved boolean/number/string delta values and silently dropped any array/object — so the `files` array (sanitized upload basenames) vanished, and `changed.files[0].filename` became undefined.
- Fix: `redactBrowserChanged` now preserves a `files` delta as `{ filename }` entries (basename only, redacted; absolute paths never surface).
- Regression: `packages/core/test/control-contract.test.ts` — "a set_files delta keeps sanitized filenames through result redaction"; plus the existing packed-stdio smoke assertion.
- Status: closed.

## BB-037 — CI/release gates typechecked before building core

- Minimal repro: clean checkout → `pnpm install --frozen-lockfile` → `pnpm typecheck` (or `pnpm pack:check`).
- Root cause: `@newton-browser/core` resolves its type declarations and runtime entry from `dist` (package `exports`/`types`), but the CI validation job, `release-check.mjs`, and `pack-check.mjs` all ran `typecheck`/`test`/`build:mcp` before the workspace (core) was built. It passed locally only because developers had a warm `dist`. The first real CI run surfaced it: typecheck failed with `TS2307: Cannot find module '@newton-browser/core'`, and `build:mcp` failed in esbuild resolving core.
- Fix: run `build` (and, in pack-check, `build:core`) before any step that consumes core's dist — CI validation order, `release-check.mjs` stage order, and `pack-check.mjs`.
- Regression: reproduced fix in a clean clone — build→lint→typecheck→test (128/128) and `pack:check` both green. The CI run on the fix commit is the live regression check.
- Status: closed (CI green on 7aa57d2).

## BB-038 — Packed gates resolved node's npm/npx CLI at a Windows-only path

- Minimal repro: run `pnpm pack:check` (or `release:check`) on Linux/macOS.
- Root cause: pack-check.mjs and the clean-user/matrix/multi-client/extension-readiness smoke scripts located node's bundled npm/npx as `<dirname(node)>/node_modules/npm/bin/*-cli.js`. That path is correct only on Windows (npm beside node.exe); on Linux/macOS node lives in `bin/` and npm in `../lib/node_modules/npm`, so the spawn failed with an ENOENT and the gate errored. It passed locally on Windows and only surfaced on Linux CI.
- Fix: a `nodeCli(name)` resolver in each script checks both the Windows and POSIX candidate locations and uses whichever exists.
- Regression: pack:check green on Windows after the change; Linux CI on the fix commit is the cross-platform regression check.
- Status: closed (CI green on 7aa57d2).

## BB-039 — Release matrix asserted npx tarball output was exactly the version

- Minimal repro: `pnpm smoke:matrix` on Linux CI (release:check stage).
- Root cause: the matrix smoke ran `npx --yes --package <tarball> newton-browser --version` and asserted stdout equalled the version. Some npm builds (Linux CI runner) intercept a bare `--version` as npx's own flag and never forward it to the bin, so stdout was empty (npx exited 0). It happened to forward correctly on the local Windows npm build. A CI diagnostic confirmed `stdout: ""`.
- Fix: exercise the packed bin through npx with `--print-config generic` (unambiguous, not an npx flag) and assert the emitted config is version-pinned; surface stdout on failure. pack:check remains the authoritative tarball-execution gate (it installs via npm and runs the bin via node, green on Linux Node 20/22/24).
- Regression: `smoke:matrix` green on Windows; Linux CI on the fix commit confirms.
- Status: closed (CI green on 7aa57d2).

## BB-040 — Release smoke read ZIPs with `tar`, which GNU tar rejects on Linux

- Minimal repro: `pnpm smoke:matrix` / `pnpm smoke:clean-user` on Linux (release:check).
- Root cause: matrix.mjs listed the extension ZIP with `tar -tf`, and clean-user.mjs extracted it with `tar -xf`. bsdtar (Windows/macOS) reads ZIPs, but GNU tar (Linux runner) does not — it fails with "This does not look like a tar archive". Passed locally on Windows.
- Fix: replace both with a dependency-free Node ZIP central-directory reader (`zipEntryNames`) and assert the expected entries are present. No external archive tool involved.
- Regression: both smokes green on Windows after the change; Linux CI on the fix commit confirms.
- Status: closed (CI green on 7aa57d2).

## BB-041 — Release ledger reintroduced an unrelated product name

- Minimal repro: commit the release-progress ledger containing the external plugin/cache note, then run `pnpm lint` or CI from a clean checkout.
- Root cause: the progress ledger recorded implementation history from an unrelated product repository. The standalone boundary correctly rejects that identity-specific term. The pre-commit local gate was run before the note became part of the committed-file scan, while CI evaluated the clean committed tree and failed consistently on Linux and Windows.
- Fix: remove the unrelated repository/cache note and describe only the standalone skill's authoritative distribution state.
- Regression: the existing `scripts/verify-boundary.mjs` committed-file scan deterministically reproduces the failure and passes after the note is removed; CI run 29157179006 is the failing evidence and the next main-branch CI run is the cross-platform closure check.
- Status: closed; CI run 29157320734 passed after the boundary correction.

## BB-042 — Stress RSS baseline included runtime warmup allocation

- Minimal repro: run the tagged `v0.4.0` release workflow on the hosted Linux Node 24 runner; the five-minute workload completed more than three million operations with zero cross-session results or deadlocks, but reported 111,284,224 bytes of RSS growth against the 100,663,296-byte ceiling.
- Root cause: the harness sampled its RSS baseline immediately after session setup, before exercising the steady-state dispatch path. JIT compilation, WebSocket/runtime initialization, and allocator arena growth during the first measured operations were therefore classified as five-minute retained growth. Repeated local release gates passed because their runtime/allocator warm state differed, making the baseline environment-sensitive rather than a stable leak measurement.
- Fix: exercise both workers for 30 seconds before forcing GC and recording the RSS baseline; keep the measured five-minute workload and the original 96 MiB ceiling unchanged. Report warmup operations and label the baseline explicitly.
- Regression: `test/fixtures/stress-warmup.test.ts` runs the real stress harness with short bounded phases and asserts that both workers execute warmup operations before a `post_warmup` RSS baseline and measured operations.
- Status: closed; protected release run 29159340143 measured 13,266,944 bytes of post-warmup RSS growth against the unchanged 96 MiB limit.

## BB-043 — Stress child timeout excluded the new warmup phase

- Minimal repro: run release workflow 29159033955 after BB-042; the stress child reaches the end of its five-minute measurement but `spawnSync` terminates it with `ETIMEDOUT` at 330 seconds.
- Root cause: `chaos.mjs` budgeted `measurement + 30 seconds`. BB-042 added a 30-second exercised warmup without adding it to the parent timeout, leaving no shutdown/reporting headroom.
- Fix: calculate the child timeout as `measurement + warmup + 30 seconds`, retaining the existing 120-second minimum for short diagnostic runs.
- Regression: `test/fixtures/stress-timing.test.ts` verifies default, configured, and short-run timeout budgets through the same exported calculator used by the chaos harness.
- Status: closed; protected release run 29159340143 completed the full warmup, measurement, reporting, and release workflow successfully.

## BB-044 — Registry namespace casing disagreed with immutable npm ownership metadata

- Minimal repro: authenticate `mcp-publisher` with the public `Koala-Studios` organization membership and publish `io.github.koala-studios/newton-browser` from `newton-browser@0.4.0`; the Registry grants `io.github.Koala-Studios/*` and rejects the lowercase identifier. Changing only `server.json` then fails npm ownership validation because the published package contains the lowercase `mcpName`.
- Root cause: release metadata normalized the GitHub organization to lowercase, while the official Registry's open issue #689 documents case-sensitive GitHub namespace authorization using the account's canonical display casing. npm package contents are immutable after publication, so 0.4.0 cannot be corrected in place.
- Fix: release 0.4.1 with `io.github.Koala-Studios/newton-browser` in both `server.json` and npm package metadata, preserving the exact GitHub owner casing.
- Regression: the historical registry-metadata test required exact server/package name
  and version agreement. The current boundary gate instead proves public Registry metadata
  is absent until a separately approved direct-only publication.
- Evidence: official Registry issue #689 and the rejected 403/400 publisher responses
  retained in the historical task and GitHub Actions records.
- Status: closed; fixed in public npm 0.4.1 and verified in the active official Registry record.

## BB-045 — Partial release retries could not reconcile an existing GitHub Release

- Minimal repro: push `v0.4.1`; allow the protected workflow to pass all verification and create the GitHub Release, then let npm publication fail authorization. Re-running the job executes `gh release create` again before reaching the idempotent npm check.
- Root cause: npm publication was idempotent, but GitHub Release creation was not. The workflow also published from the workspace through pnpm instead of explicitly selecting the tarball already proved by `pack:check`.
- Fix: reconcile an existing release by editing its notes and uploading verified assets with `--clobber`; publish the exact versioned artifact through npm using an explicit `./artifacts/` filesystem path.
- Regression: `test/fixtures/release-workflow.test.ts` asserts the existing-release branch, clobber upload, and exact tarball publication path.
- Evidence: GitHub Actions run 29178530777 reproduced the partial release. Tag-targeted recovery run 29182201160 on commit `114be08` passed all 11 release stages, reconciled the existing v0.4.1 release assets, and correctly skipped npm because 0.4.1 was already public.
- Status: closed; the manual `workflow_dispatch` recovery path is verified on the affected v0.4.1 release.

## BB-049 — Same-session commands could execute concurrently

- Minimal repro: dispatch two mutating commands to one subscribed session before the first controller callback settles; the old relay sent both and the controller invoked both callbacks directly.
- Root cause: global pending limits existed, but neither relay nor controller had a per-session in-flight owner, FIFO queue, or closing barrier. The driver therefore shared command-local reconciliation state across overlapping mutations.
- Fix: add bounded per-session host queues and controller `SessionCommandPump` instances, preserve concurrency between distinct sessions, and make finalization close queued work before cleanup.
- Regression: `apps/mcp-server/test/host.test.ts` proves FIFO within a session, concurrency across sessions, item/byte caps, and terminal release of the next command; `packages/driver/test/controller.test.ts` and `packages/driver/test/session-command-pump.test.js` independently prove the same execution and finalize invariants; `scripts/smoke/stress.mjs` now fails on any same-session overlap.
- Evidence: root `pnpm test` on 2026-08-09 passed 279/279 runnable tests; a bounded stress run completed 1,674 measured operations with zero same-session overlaps, cross-session result leaks, or deadlocks.
- Status: source regression closed; packed/live AIP-01 release evidence remains pending.

## BB-050 — Command timeouts could not state whether retry was safe

- Minimal repro: time out one command while it is still queued and another after it has been sent; the former host path returned one generic timeout and deleted pending identity, so a caller could not distinguish a safe retry from a possibly executed mutation.
- Root cause: relay commands lacked epochs/sequences and the host had no sent-state ledger, late-result tombstone, or idempotency generation guard.
- Fix: return host-owned `sessionEpoch`, `sequence`, `outcome`, and `retrySafe`; retain bounded late-result identity; accept a late terminal result only for its exact generation; add the bounded per-session idempotency ledger and public `browser.act.idempotencyKey`.
- Regression: host tests cover queued `not_started`, sent `outcome_unknown`, late completion, stale epochs/sequences, dedupe/conflict/TTL/cap behavior, and the case where a late old generation attempts to overwrite a newer ledger entry. The public MCP regression proves duplicate dispatch occurs once and conflicting reuse is prevented.
- Status: source regression closed; packed/live AIP-01 release evidence remains pending.

## BB-051 — Owner replacement could preserve stale authority

- Minimal repro: attach two eligible browser clients to one logical session, replace or disconnect the owner, then submit a result from the former owner or reuse attachment state for a different logical identity.
- Root cause: owner transfer and attachment continuity were not fenced by the same session generation contract, so stale result authority and stale tab binding could outlive the owner that established them.
- Fix: fence result acceptance by owner plus epoch/sequence, retain attachment continuity only for the same logical owner identity, and clear it when identity changes.
- Regression: `apps/mcp-server/test/host.test.ts` proves atomic claiming, non-owner rejection, old-owner fencing, same-identity continuity, and different-identity binding removal.
- Status: source regression closed; lifecycle failure-matrix and live restart evidence continue under AIP-02.

## BB-052 — MCP sources bypassed the core package boundary

- Minimal repro: run `pnpm boundary:check` after the reviewed output/idempotency integration; it reports `MCP server contains a cross-package relative source escape`.
- Root cause: two implementation slices imported core source files by relative filesystem path instead of consuming the public `@newton-browser/core` export, making packed resolution depend on workspace layout.
- Fix: import redaction, protocol, and idempotency validation through the compiled core package entrypoint.
- Regression: the existing standalone boundary scanner rejects cross-package source escapes; `pnpm lint`, `pnpm typecheck`, and the complete source suite pass after correction.
- Status: closed before the affected integration slice was accepted.

## BB-053 — Equal command deadlines made a queue test scheduling-dependent

- Minimal repro: run the complete host suite under contention with the sent command and its queued successor both configured with a 120 ms deadline; the first timer can release and send the successor immediately before the successor's own timer fires.
- Root cause: the test assumed equal wall-clock deadlines prove the second command remained queued. The implementation legitimately transitioned it to sent state first, changing the honest result from `not_started` to `outcome_unknown`.
- Fix: make the queued command's independent deadline earlier than the running command's deadline (100 ms versus 150 ms), preserving the production timeout bounds and avoiding a sleep or widened timeout.
- Regression: the focused case and complete host/root suites pass deterministically with the queued command still unstarted at its deadline.
- Fix commit: `d89543b`.
- Status: closed.

## BB-054 — Fragmented input paths could emit incomplete keys and leave pressed state

- Minimal repro: use `press` with a chord or fail a click after `mousePressed`; the old driver emitted only `{type,key}` key events and had no owner that guaranteed a matching key/button release.
- Root cause: key, text, mouse, and wheel commands were implemented inline in separate driver methods with no shared descriptor table or pressed-state cleanup contract.
- Fix: route every CDP input event through `InputDispatcher`, use complete tested descriptors, use `Input.insertText` for printable Unicode, suppress char events for control/meta/alt chords, and release buttons/modifiers in `finally` without overwriting an already uncertain primary failure.
- Regression: `packages/driver/test/input-dispatcher.test.js` covers Unicode/newline text, named/function/printable descriptors, chords, wheel routing, failure cleanup, cleanup diagnostics, and state-driven idle.
- Fix commit: `db62f04`.
- Status: source regression closed; live key-event fixture evidence remains pending under AIP-05.

## BB-055 — Dialog and debugger recovery were not target-scoped or state-driven

- Minimal repro: open a dialog in one flattened child session while another target is receiving input, or detach the debugger during a target swap. The old driver kept one global dialog flag and the controller retried attachment after fixed 250/500/750 ms delays.
- Root cause: dialog correlation did not include target/session identity, input was not subscribed before dispatch, and renderer lifecycle was represented by booleans plus a timer loop.
- Fix: add bounded target-scoped dialog races, retain multiple pending dialogs safely, wait for dispatcher idle after handling, add the explicit renderer-liveness machine, classify discard/conflict/gone/unresponsive states, and retry attachment only from detach/tab events with a strict attempt cap. Current-tab recovery performs no focus/reload/navigation.
- Regression: input, liveness, driver, and controller tests prove cross-target isolation, cleanup after dialog races, event-driven reconciliation, conflict classification, discarded-tab classification, and no current-tab mutation.
- Fix commit: `db62f04`.
- Status: source regression closed; real dialog/discard/rebind evidence remains pending under AIP-05.

## BB-056 — Invalid selectors and text-only changes were misclassified

- Minimal repro: act or wait with selector `]`, or wait for a page that changes only a text node/input value. Selector errors were caught as target absence or a wait timeout, while settling compared URL and element counts that did not change.
- Root cause: `DOM.querySelectorAll`/Runtime exceptions were swallowed, and the settle fingerprint observed structure rather than the relevant document state.
- Fix: validate selectors before execution and preserve typed `invalid_selector`; settle on a document mutation/input revision plus bounded network-quiet state, with polling only for the actual state transition.
- Regression: driver and controller tests prove zero input dispatch for invalid syntax, preflight before a wait loop, exact error propagation, and a MutationObserver/input-based fingerprint with no element-count proxy.
- Fix commit: `db62f04`.
- Status: source regression closed; live asynchronous text/value fixture evidence remains pending under AIP-05/AIP-06.

## BB-057 — Extension builds omitted extracted driver runtime imports

- Minimal repro: build the extension after the command-pump/target-registry extraction, then resolve `driver.js` and `controller.js` relative imports from `apps/extension/dist`; the imported support modules are absent.
- Root cause: `scripts/build-extension.mjs` copied a historical fixed list containing only `driver.js`, `controller.js`, and `chrome-tabs-port.js`. Source tests imported directly from the workspace and therefore could not detect the packed module-closure break.
- Fix: copy every explicit driver runtime module and traverse the generated service worker's complete relative-import closure in the extension regression.
- Regression: `apps/extension/test/extension.test.ts` builds the standalone extension, asserts all support modules, and fails on any missing transitive relative import; the complete `pnpm build` and `pnpm test` pass.
- Fix commit: `db62f04`.
- Status: closed.

## BB-058 - Token-efficient projection existed only in isolated tests

- Minimal repro: call `browser.observe` after the initial projection foundation; the MCP server returned the original verbose redacted observation and `browser.act` repeated action status, decision, nested result, origin, and command metadata.
- Root cause: `agent-output.ts` and its fixture suite were implemented as pure prototypes but were never imported by the production MCP server, so their passing tests did not describe agent-visible output.
- Fix: route public observations through redaction, filtering, deterministic projection, and budget metadata; default to compact/no geometry; normalize action results; add compact status and optional observe-on-start; enrich the retained internal model rather than deleting evidence.
- Regression: MCP host tests exercise default compact output, explicit JSON compatibility, redaction, public outcome sequencing, strict schemas, and observe-on-start. Driver/projection tests cover AX state, provenance, same-origin links, hostile text escaping, and zero-write interactive discovery.
- Status: source regression closed; packed/client evidence remains pending under AIP-06/AIP-09.

## BB-059 - Pinned tokenizer counts were mislabeled as heuristic

- Minimal repro: run `node scripts/measure-agent-cost.mjs --json` with the pinned local counter. Counts were exact, but metadata origin `local` failed an `origin === "injected"` check, so every budget remained deferred.
- Root cause: exactness was inferred from the counter's provenance label instead of the measurement method; function-valued counter metadata was also excluded by an object-only guard.
- Fix: classify exact measurements by `method === "token_counter"`, accept bounded metadata on function counters, and measure the serialized public MCP envelopes plus the live tool catalog with pinned `js-tiktoken@1.0.21` `o200k_base`.
- Regression: the budget script reports zero failures/deferred cases with catalog 1,369, compact 347, lean JSON 376, fill 32, click 32, and workflow 688 tokens against the approved ceilings.
- Status: closed.

## BB-060 - Malformed actions could survive catalog/runtime drift

- Minimal repro: send an unknown kind, misspelled property, malformed composite ref, invalid enum, or nested unknown field to `browser.act` and inspect whether a bridge command is emitted.
- Root cause: action parsing and the published schema were separately maintained and permissive normalization could repair or reinterpret invalid input.
- Fix: generate the public variant/required metadata and strict runtime allowlists from the same canonical tables; reject invalid input as `invalid_arguments` before floor or bridge dispatch.
- Regression: parity covers every action kind and focused host tests prove representative invalid payloads emit no bridge command.
- Status: source regression closed; packed initialization/contract proof pending under AIP-07/AIP-09.

## BB-061 - Encoded response bodies could bypass text redaction

- Minimal repro: return a legacy or compromised network result with `body.base64Encoded:true` and secret-bearing `data`; text-oriented redaction previously treated the encoded value as ordinary text.
- Root cause: the public body shape allowed encoded payloads without a mandatory decode/MIME decision, and the host boundary did not independently refuse opaque legacy shapes.
- Fix: the driver returns only supported UTF-8 text; base64, binary, malformed, compressed, and ungranted bodies are null with a typed disposition and allowlisted digest metadata. The host repeats the refusal for legacy/compromised payloads.
- Regression: the checked-in opaque-body fixture and driver/core tests prove raw payload absence; allowed text still receives card/identifier masking.
- Status: source regression closed; packed network proof pending under AIP-07/AIP-09.

## BB-062 - Screenshot mask application was ambiguous

- Minimal repro: request a screenshot and infer from an omitted field whether no policy existed, masking succeeded, or configured masking failed.
- Root cause: mask application had no mandatory public disposition and the masking helper did not propagate failure to capture.
- Fix: every screenshot returns a typed mask disposition; configured zones must return successful mask application before capture, otherwise `mask_application_failed` aborts the screenshot.
- Regression: driver tests cover no configuration, applied masks, and mask failure; core redaction covers all three public dispositions and a safe default.
- Status: source regression closed; live screenshot evidence pending under AIP-07/AIP-09.

## BB-063 - Default screenshot generation violated the new strict action contract

- Minimal repro: call packed `browser.screenshot` without `device`; the host generated an action containing the property `device: undefined`, and strict parsing rejected it before image capture.
- Root cause: the dedicated-tool adapter materialized an absent optional field instead of omitting it. Focused action tests did not exercise the dedicated screenshot tool's default adapter.
- Fix: conditionally add `device` only for the two accepted values and extend both host and installed-tarball screenshot regressions.
- Regression: the host test proves the relayed default screenshot action has no `device` key and returns explicit mask metadata; `pnpm pack:check` proves installed image/file delivery.
- Status: closed.

## BB-064 - Legacy body shapes were not opaque by default

- Minimal repro: pass host redaction a network body with secret-bearing `data` but no explicit `encoding`, or with `encoding:"utf-8"` and a binary MIME type.
- Root cause: the host refused known non-UTF-8 encodings but treated missing encoding/MIME decisions as text, leaving a compromised or older extension shape an unsafe fail-open path.
- Fix: textual eligibility now requires both explicit `encoding:"utf-8"` and an allowlisted text/JSON/XML/JavaScript/form MIME type; every other body is null.
- Regression: core privacy tests cover missing encoding and binary MIME in addition to the checked-in opaque-body corpus.
- Status: closed.

## BB-065 - fill_form validated nested targets but parsed the wrong object

> Superseded contract note: the current modern-only action parser rejects nested
> `target` objects entirely. `fill_form` now accepts only flat target fields, so the
> historical compatibility path described below no longer exists.

- Minimal repro: parse `{kind:"fill_form",fields:[{target:{role:"textbox",name:"Email"},value:"Ada"}]}`; validation accepted the nested target, then parsing looked for target fields on the enclosing field and discarded the entry.
- Root cause: `parseFormFields` called `parseBrowserTarget(input)` instead of `parseBrowserTarget(input.target)`.
- Fix: parse the validated nested target, reject mixed nested/shorthand strategies and empty values, and reject ambiguous target objects instead of silently selecting by priority.
- Regression: canonical action tests prove nested target preservation and reject mixed strategies, empty sensitive zones, and empty field values.
- Status: closed.

## BB-066 - Type-only initialization changed the public action-signal shape

- Minimal repro: run the compiled driver test that records navigation, network-write, dialog, download, and new-target signals after the first strict TypeScript pass.
- Root cause: the migration initialized every optional signal to `false` or `null` to satisfy an overly strict internal type, so spreading the signal window added a new `containmentPrevention:null` field and false-valued fields that the JavaScript runtime had omitted.
- Fix: model signals as optional facts and preserve the original empty-object initialization; TypeScript still checks every supported key.
- Regression: `driver records dialog, download, new-target, navigation, and network-write signals` compares the exact public shape from compiled output and failed before the correction.
- Status: closed.

## BB-067 - Created-tab identifiers were trusted through type assertions

- Minimal repro: make the Chrome tabs adapter or controller tabs port return a created tab without a numeric ID. The initial TypeScript draft asserted the ID and could reach update, grouping, host creation, or debugger setup with `undefined`.
- Root cause: compile-time non-null/type assertions replaced runtime narrowing at an external Chrome/adapter boundary.
- Fix: require a nonnegative safe-integer tab ID immediately after creation/selection and before registering cleanup or performing any downstream effect; model the real Chrome `tabs.update` API as required.
- Regression: Chrome-port and controller tests inject missing IDs and assert rejection plus zero update, group, host-create, driver-create, cleanup, or publication effects.
- Status: closed.

## BB-068 - Strict eval validation rejected deferred semantic targets

- Minimal repro: load the checked-in semantic-ref task after strict browser-action parsing
  became canonical. A target-required click is validated before replay resolves its
  `semanticRef`, producing `click requires a target` and preventing the task from loading.
- Root cause: the eval schema applied final core action validation before the replay stage
  that is explicitly responsible for semantic target resolution.
- Fix: permit a missing target only when the same validated step contains a non-empty
  `semanticRef`; validate all other action fields with a temporary valid composite ref,
  remove that placeholder, and inject only the actually resolved ref during replay.
- Regression: the complete checked-in catalog, ambiguity cases, and
  observe-to-semantic-action sequence pass in `test/evals/replay.test.mjs`.
- Status: closed.

## BB-069 - Live acceptance drafts contradicted the public output contract

- Minimal repro: run the input/dialog live harness. Session start passes a page URL with a
  path/query where the API requires an exact origin; frame/input observations then request
  the compact default while attempting to read JSON `nodes`.
- Root cause: worker drafts were written against internal driver-shaped results rather than
  the strict public MCP start and projection contract.
- Fix: start with the normalized origin, navigate explicitly to the fixture URL, and request
  `format:"json"` for every live assertion that consumes nodes or frame metadata. Fixture
  contracts import compiled driver output rather than TypeScript source.
- Regression: all live scripts pass syntax/boundary/type gates, the deterministic fixture
  suite passes, and strict MCP origin/projection regressions remain in the root suite.
- Status: closed before live evidence was claimed.

## BB-070 - Excluded-frame provenance was dropped by agent output projection

- Minimal repro: project a redacted driver observation containing an ungranted OOPIF in
  `excludedFrames` through either compact or JSON agent output. The driver/core preserved
  the facts, but the MCP projection omitted them.
- Root cause: the Plan-06 projector allowlisted node/base fields without adding the
  Plan-03 excluded-frame metadata.
- Fix: normalize at most 64 entries containing bounded frame ID, redacted origin, and
  reason, and carry the same host-redacted array in compact and JSON projections.
- Regression: `compact and JSON observations preserve bounded excluded-frame provenance`
  fails on the prior projector and passes after correction; the live frame-churn harness
  consumes the JSON form.
- Status: closed at source/packed projection level; connected OOPIF evidence remains open.

## BB-071 - Release gate mistook active client hosts for leaked processes

- Found: 2026-08-09 during the first final three-pass release attempt.
- Minimal repro: start Newton MCP hosts from existing Codex tasks on ports in `17321..17340`, then run `pnpm release:check`.
- Root cause: the final port guard required the entire bounded default range to be empty, even when listeners predated the release process and belonged to active local clients.
- Fix: snapshot occupied default ports before the first release stage and reject only ports that become newly occupied during the run.
- Regression: `test/release-port-guard.test.mjs` preserves an existing baseline while detecting and sorting genuinely new listeners.
- Status: closed; final three-pass release proof restarted from the corrected guard.

## BB-072 - Successful readiness responses left timeout handles alive

- Found: 2026-08-09 during the final bounded live-readiness probe.
- Minimal repro: set `NEWTON_BROWSER_EXTENSION_PROBE_MS=10000` and run `pnpm smoke:extension-ready` against a disconnected extension; the script prints its result near 11 seconds but remains alive until the initialize request's 30-second timeout fires.
- Root cause: successful MCP responses won `Promise.race`, but the losing timeout promises were never cancelled; response arrival between the initial map check and waiter registration was also vulnerable to a lost wakeup.
- Fix: use a shared response waiter that registers one cancellable timer, removes it on success, cleans its map entry on either outcome, and rechecks the response map after registration.
- Regression: the historical extension-readiness lifecycle test proved timer cancellation
  for ordinary and registration-race responses. That entire probe and test were deleted
  with the extension architecture.
- Status: closed.

## BB-073 - Live eval selected inconsistent browsers and a busy fixed port

- Found: 2026-08-09 during the connected-browser completion audit.
- Minimal repro: run `pnpm eval:live` with only Chrome connected while port 17321 belongs to another local MCP task. The first harness targets Edge by default and every harness requests the occupied port even though the host supports bounded discovery.
- Root cause: older QA scripts interpreted an absent `NEWTON_BROWSER_QA_OWNER` as Edge, newer scripts inherited `browserTarget:auto`, and each wrapper converted an absent port override into literal 17321.
- Fix: one strict live configuration resolver defaults to Chrome, accepts an explicit Chrome/Edge owner, rejects ambiguous `auto`, and leaves the port undefined so the host scans its bounded loopback range. Every audit live harness now records the selected family and actual port.
- Regression: `test/live-smoke-config.test.mjs` covers target precedence, ambiguity rejection, automatic port selection, exact bounds, and malformed overrides.
- Status: closed at source level; connected Chrome/Edge execution remains pending.

## BB-074 - Concurrency acceptance dispatched before page readiness

- Found: 2026-08-09 during the connected Chrome acceptance run.
- Minimal repro: create two owned sessions, wait only for controller binding, and immediately fill `Search records`; a navigation/renderer transition can interrupt target evidence resolution and surface as `floor_evaluation_failed` before input dispatch.
- Root cause: `waitForSessionReady` proves the extension/controller binding, not that the destination document has reached the fixture's observable ready state. The live harness conflated those two transitions.
- Fix: wait concurrently in both sessions for the exact `fixture-ready` marker, then use the returned command sequences as the baselines for FIFO and cross-session assertions.
- Regression: `test/live-smoke-config.test.mjs` proves the helper dispatches a bounded marker wait for every session, returns exact sequence baselines, and rejects non-verified readiness without sleeps.
- Status: closed at harness level; connected Chrome rerun pending.

## BB-075 - OOPIF frame identity was not reconciled across process swaps

- Found: 2026-08-09 after the readiness-corrected connected Chrome concurrency run surfaced `frame_conflict` on the first command.
- Minimal repro: observe an OOPIF first as a frame in the parent session, then attach Chromium's flattened iframe target where `TargetInfo.targetId`, the embedding `Page.Frame.id`, and the child root `Page.Frame.id` share one identity. A process swap may additionally emit `Page.frameDetached(reason: "swap")`, detach the old target session, and reattach the same identity.
- Root cause: the registry treated every frame owner change and frame-detach event as terminal. It also copied document-root and cross-target CDP parents into the registry's intra-target frame graph. Chromium's OOPIF boundary is a constrained ownership transition, while a swap is a nonterminal transition whose old refs still must remain permanently fenced.
- Fix: track the main document frame separately; omit only document-root/cross-target parent edges; reconcile ownership only when exact iframe topology proves the same-identity OOPIF boundary; keep child ownership when a late parent observation arrives; and model a bounded one-use swap state that retires refs, suspends the old target session, counts against capacity, and permits only the exact reattachment. Normal removal, unrelated owners, ambiguous topology, and stale refs remain fail-closed.
- Regression: the registry and driver suites cover parent-first and child-first same-identity event orders, cross-target parents, swap/detach/reattach, permanent old-ref fencing, unknown and terminal detach behavior, unrelated-target rejection, and target/frame cap accounting.
- Status: closed at source level; rebuilt extension and connected Chrome rerun pending.

## BB-076 - Evidence-resolution failures were mislabeled as floor failures

- Found: 2026-08-09 while adding bounded diagnostics for the connected Chrome frame conflict.
- Minimal repro: make `driver.resolveEvidence` throw a typed target-registry error before the host floor evaluator runs; the controller returned `floor_evaluation_failed`, hiding both the failing stage and the retry-relevant category.
- Root cause: one `try/catch` enclosed target resolution and floor evaluation even though they are different trust and failure boundaries.
- Fix: resolve driver evidence outside the evaluator catch; preserve only recognized typed driver/target failures, map unexpected resolution exceptions to `evidence_resolution_failed`, and reserve `floor_evaluation_failed` for exceptions from the local structural evaluator itself. Internal registry diagnostics never alter the stable public `frame_conflict` code.
- Regression: `BridgeRuntime keeps internal frame-conflict diagnostics out of the public error contract` proves trusted and hostile detail stay private; the untyped-error, evaluator-stage, and existing invalid-selector regressions prove the failure boundaries remain distinct without exposing page/CDP text.
- Status: closed at source level; rebuilt extension and connected Chrome diagnostic rerun pending.

## BB-077 - Worker-restart acceptance could reload before command dispatch

- Found: 2026-08-09 during final acceptance-harness scrutiny.
- Minimal repro: start `live-worker-restart.mjs` and react immediately when its state file reports `reload_now`; the script published that phase before calling `bridge.dispatch`, so the service worker could reload before any command was in flight.
- Root cause: the human synchronization signal and the system state transition were ordered by source intent rather than by observable host state.
- Fix: start the long command, wait without sleeps until the host's bounded command metrics prove the next command entered the sent phase, and only then publish `reload_now`.
- Regression: `worker restart handshake waits until the host reports the command sent` proves both the state-driven success path and bounded failure path.
- Status: closed at harness level; connected MV3 restart run pending.

## BB-078 - Live readiness failures could echo unbounded page-derived results

- Found: 2026-08-09 during final live-harness trust-boundary review.
- Minimal repro: return a non-verified readiness result containing a large or sensitive `observation_text`; the helper serialized the entire result into its thrown error and optional state receipt.
- Root cause: a diagnostic path treated a full browser result as trusted bounded metadata.
- Fix: retain only `ok`, bounded `errorCode`, bounded `actionStatus`, and numeric `sequence` in readiness failure diagnostics.
- Regression: `live session readiness rejects a non-verified page state` includes page-derived secret text and proves it is absent from the error.
- Status: closed at source level; connected live runs pending.

## BB-079 - OOPIF swap tombstones could resurrect or detach the wrong generation

- Found: 2026-08-09 during independent post-integration state-machine review.
- Minimal repro: begin a same-identity frame swap, then deliver a normal frame removal, a delayed old-session target detach, a cross-origin exact reattach, or an attach while the hosted target is still pending. The initial swap model could retain a consumable swap alongside a terminal tombstone, detach the new generation, reject a valid origin transition, or terminalize pending topology.
- Root cause: nonterminal swap state did not retain enough exact generation/session topology and normal detach paths did not atomically consume it. Capacity accounting and lifecycle identity were therefore checked independently instead of as one state transition.
- Fix: terminal removal converts swap state to exactly one tombstone; suspended targets retain a private prior session and require a fresh reattach session; target detach is session-qualified; exact immutable topology permits a new canonical origin; pending hosted subtrees suspend nonterminally; all swapping state counts against existing caps and is absent from public metadata.
- Regression: registry and driver cases cover swap→remove→reattach rejection, repeated removal, exact cap totals, stale detach before/after frame consumption, same-session rejection, cross-origin granted/ungranted replacements, and pending hosted subtrees.
- Status: closed at source level; connected Chrome OOPIF churn rerun pending.

## BB-080 - Delayed target detach could desynchronize containment hold ownership

- Found: 2026-08-09 during orchestrator review of BB-079's session-qualified registry fix.
- Minimal repro: replace an ungranted same-ID OOPIF with a new ungranted session, then deliver the old session's delayed `Target.detachedFromTarget`; the registry kept the new target, but the driver unconditionally deleted its new hold. Conversely, an ungranted-to-granted replacement could retain the old hold.
- Root cause: target-registry ownership was generation/session-qualified while `heldTargets` remained keyed and mutated only by target ID.
- Fix: remove a hold on detach only when the event session matches that hold (or no session identity exists), and clear the exact stale hold when a replacement is granted and resumed.
- Regression: driver tests cover delayed detach before and after replacement frame consumption, preserve the new held record/session, and prove an allowed replacement clears an old hold.
- Status: closed at source level; connected containment/frame churn rerun pending.

## BB-081 - Ordinary MV3 target hooks cannot guarantee a popup's zero first request

- Found: 2026-08-09 during the connected Linux Chrome containment matrix.
- Minimal repro: in a disposable isolated Chrome for Testing profile, start a restricted
  session and activate `window.open(deniedUrl, "_blank", "noopener")`. Ordinary
  `chrome.debugger` rejects `Target.attachToBrowserTarget`; a private tab-root
  `Target.setAutoAttach` probe is accepted but the action completes and the exact denied
  destination document endpoint records one application request.
- Root cause: browser-target `Target.autoAttachRelated` is unavailable to an ordinary MV3
  debugger client, while tab-root autoattach covers the attached target tree and does not
  provide relationship-scoped pre-navigation control of a top-level noopener popup.
- Resolution: the private probe met its predeclared rollback criterion and was removed.
  Production keeps the closed `browser_control_attach_failed` setup outcome instead of
  silently weakening containment. Plan 04 is split into owner-selectable Plan 04A
  (extension-only narrowed popup boundary) and Plan 04B (isolated Newton-owned browser with
  browser-level CDP).
- Regression/evidence: the historical disposable-profile probe confirmed the limitation;
  repository search then proved the private-probe activation path removed.
- Status: closed by the owned-browser architecture. Newton now owns an isolated Chromium
  process and browser-level private CDP transport, so it does not depend on MV3 debugger
  privileges or the discarded probe.

## BB-082 - Packed doctor could read or create the user's real Newton config

- Found: 2026-08-09 during the current-tree release-checkpoint pre-audit.
- Minimal repro: run `pnpm pack:check` without `NEWTON_BROWSER_CONFIG_DIR`. Its packed
  `--doctor` invocation inherited the user environment, so configuration discovery
  could read or create the real per-user `pairing.json`.
- Root cause: the spaced-path install was temporary, but packed utility subprocesses did
  not receive an isolated home/config environment. The clean-user and matrix smokes had
  isolation independently, which hid this gap in the pack stage.
- Fix: create one validated pack-check-owned temporary root; overlay `HOME`, `USERPROFILE`,
  `LOCALAPPDATA`, `APPDATA`, `XDG_CONFIG_HOME`, and `NEWTON_BROWSER_CONFIG_DIR` for every
  packed subprocess; verify doctor reports the exact isolated directory; and refuse unsafe
  recursive cleanup targets.
- Regression: `test/pack-check-config-isolation.test.mjs` proves a hostile real-config
  sentinel remains unchanged, writes land only under the isolated root, exact cleanup
  succeeds, and unrelated/same-prefix replacement targets are rejected.
- Status: closed; focused 2/2 and packed install/doctor/stdio checks pass with
  `isolatedConfig:true`.

## BB-083 - Input key evidence could exceed the observation budget

- Found: 2026-08-10 during the final direct live matrix.
- Minimal repro: type a multi-event key sequence in the input fixture, then request the
  key-log node through a bounded accessibility observation.
- Root cause: the fixture serialized its complete growing key-event history.
- Fix: retain only unique bounded key and event-type categories.
- Regression: the input fixture contract rejects full-history serialization; Windows
  Chrome/Edge and Linux Chrome input live stages pass.
- Status: closed.

## BB-084 - Direct invalid-selector actions bypassed typed preflight

- Found: 2026-08-10 during the direct dialog live stage.
- Minimal repro: issue a direct action with selector `]`; the raw CDP failure surfaced as
  `direct_debugger_command_failed` instead of `invalid_selector`.
- Root cause: the extension controller performed action preflight, but the collapsed
  direct session command pump called the driver action directly.
- Fix: direct sessions invoke the driver's preflight before execution; selector syntax is
  checked through `Runtime.evaluate` exception details and normalized to the existing
  closed code.
- Regression: direct-session tests prove rejected preflight performs no execution; driver
  tests prove typed selector classification; all three dialog live stages pass.
- Status: closed.

## BB-085 - Packed extension reconnect could miss its initial session snapshot

- Found: 2026-08-10 during Linux packed QA.
- Minimal repro: reconnect the packed fake extension and immediately stop its attached
  session; request 29 could wait forever.
- Root cause: the durable `sessions_changed` handler was installed after `client_ready`,
  while the host emits readiness and the session snapshot back-to-back.
- Fix: install the durable handler before sending `client_hello`.
- Regression: the ordering is asserted statically and repeated packed checks pass.
- Status: closed.

## BB-086 - Docker Desktop seccomp blocked Chrome's Linux sandbox

- Found: 2026-08-10 during the Linux direct live matrix.
- Minimal repro: launch Chrome for Testing from the non-root runner under Docker Desktop's
  default seccomp profile; Chrome exits with `No usable sandbox` before CDP readiness.
- Root cause: the container profile blocks the user-namespace operation used by Chrome's
  sandbox. The archive's sandbox helper also needed canonical root ownership/mode.
- Fix: build the image with a root-owned mode-4755 `chrome_sandbox` and run the disposable
  QA container with `seccomp=unconfined`; Newton does not add `--no-sandbox`.
- Regression: runner tests assert both requirements; the final Linux direct run reaches
  every independent live stage.
- Status: closed for the documented Docker Desktop runner.

## BB-087 - Packed direct live browser discovery was Windows-only

- Found: 2026-08-10 in the Linux packed direct stage.
- Minimal repro: run the exact tarball inside the Linux CFT image; the harness returned
  `direct_browser_unavailable` despite `/usr/bin/google-chrome` being valid.
- Root cause: the smoke harness duplicated Windows executable paths instead of using the
  product's deterministic discovery implementation.
- Fix: use the shared cross-platform browser discovery function.
- Regression: static contract coverage plus packed Chrome, Edge, and Linux runs pass.
- Status: closed.

## BB-088 - Worker prevention was incorrectly treated as temporally attributable

- Found: 2026-08-10 in the final direct containment matrix.
- Minimal repro: click the fixture control that launches a worker request to an ungranted
  origin. The policy proxy records zero destination application requests, but the action
  result reports `completed` instead of `prevented`.
- Root cause: proxy prevention is process/session scoped while worker launch and request
  settlement are asynchronous; there is no exact command-scoped worker ticket. Timing or
  ledger-sequence inference can misattribute a late denial to the next command and was
  rejected.
- Superseding fix: remove the proxy command fence. The proxy enforces and counts the
  denial but cannot author an action outcome. Only an exact main-document decision or a
  command-scoped related-target ticket may return `prevented`; otherwise the UI action's
  own verified/uncertain outcome is preserved.
- Regression/evidence: deterministic proxy/host regressions prove no temporal API or
  cross-command poisoning; Windows Chrome and Edge complete containment matrices prove
  exact zero-request enforcement with honest asynchronous action outcomes.
- Status: closed on Windows; current-tree Linux rerun remains a release-matrix task.

## BB-089 - Temporal containment attribution poisoned unrelated real-site actions

- Found: 2026-08-11 during independent audit and Chrome/Edge real-site QA.
- Minimal repro: load a production HTTPS page with unrelated denied background traffic,
  then issue a read-only wait, scroll/navigation key, or open a search control. The
  overlapping action can inherit the background request's prevention and fail even when
  its own UI effect succeeds.
- Root cause: driver and policy-proxy prevention slots used temporal overlap as causal
  attribution. Fetch interception has no proof that an arbitrary request was initiated by
  the current trusted input.
- Fix: remove temporal command attribution from the proxy and direct host. Main-frame
  Document interception and exact related-target tickets remain the only causal
  prevention evidence. HTTPS CONNECT denials remain aggregate and require explicit
  grants rather than guessed resource classes.
- Regression/evidence: `QA-REAL-SITES-002`; three consecutive Chrome and one Edge
  public-site batches preserve useful media/commerce/business-console interactions without temporal
  background-request poisoning.
- Status: closed.

## BB-090 - Packed MCP included a development JavaScript source map

- Found: 2026-08-11 during independent audit.
- Minimal repro: build and pack the MCP, list the tarball, and inspect
  `package/dist/index.js.map`; the pack checker did not reject `.js.map`.
- Root cause: MCP build enabled esbuild source maps and the forbidden-file expression
  rejected `.map.ts`, not `.js.map`.
- Fix: production MCP build disables source maps and pack validation rejects every `.map`.
- Regression/evidence: `pack:check` passes with only compiled guardian/runtime JavaScript,
  package metadata, and README; no `.map` entry is present.
- Status: closed.

## BB-091 - Synthetic fixtures overstated direct-runtime usability

- Found: 2026-08-11 in the requested real-site Chrome/Edge matrix.
- Minimal repro: run `pnpm eval:real-sites` against the four fixed public media,
  discussion, commerce, and business sites encoded by the QA harness.
- Root cause: the prior direct matrix used controlled localhost fixtures and did not cover
  anti-bot/interstitial behavior or production accessibility/control discovery.
- Result after hardening: media interaction, commerce search fill/submit/post-navigation
  observation, and the logged-out business-console shell pass in Chrome and Edge. The discussion site consistently
  exposes fewer than three useful accessibility nodes. All sessions and owned resources
  clean up.
- Status: closed for the owner-approved unauthenticated release scope. Reddit remains an
  explicit external block classification; authenticated Meta is an optional operator
  workflow and is not a release gate under Decision 43.

## BB-092 - Hard MCP-host termination could orphan Chromium and its identity lease

- Found: 2026-08-11 during independent lifecycle review.
- Minimal repro: start a direct owned session, terminate the MCP process without running
  shutdown handlers, then inspect the detached Chromium process and identity lease.
- Root cause: Chromium was detached and all cleanup authority lived in the process that
  had just been killed.
- Fix: launch production Chromium through a separate IPC guardian with exact process-tree
  ownership and a marker/dev/ino/nonce-bound cleanup plan. Add explicit stale-lease
  recovery that refuses a live recorded PID.
- Regression/evidence: deterministic guardian disconnect/exact-cleanup tests and current
  Chrome/Edge forced-host-loss stages prove browser-tree termination and ephemeral
  identity removal. Windows temp-root cleanup awaits the exact bounded handle release.
- Status: closed on Windows; current-tree Linux rerun remains a release-matrix task.

## BB-093 - Direct sessions ignored bridge-compatible command deadlines

- Found: 2026-08-11 during independent contract review.
- Minimal repro: dispatch a queued or already-running direct command with a deadline;
  the host rejected timeout options instead of preserving `not_started` versus
  `outcome_unknown` semantics.
- Root cause: the direct session pump had FIFO and caps but no per-entry deadline state.
- Fix: add bounded timers to queue entries. Queued expiry removes the command; running
  expiry rejects the caller but keeps FIFO occupied until the executor settles. Expose a
  bounded top-level `browser.act.timeoutMs` and retain the 60-second default.
- Regression/evidence: pump/direct-host deadline regressions, complete root discovery,
  and current Chrome/Edge direct matrices pass.
- Status: closed.

## BB-094 - Production CDP event bursts terminally overflowed the default queue

- Found: 2026-08-11 during repeated commerce-storefront search QA.
- Minimal repro: open the selected public commerce storefront, fill its search control, and press Enter.
  Network/Target events can exceed 256 while a request-stage Fetch acknowledgement is
  in flight; the pipe terminates with `cdp_event_queue_overflow`, and the action returns
  `containment_fence_failed`.
- Root cause: the private transport default used only one quarter of its already-audited
  hard queue ceiling. Synthetic fixtures never generated the production event burst.
- Fix: use the existing bounded 1,024-event ceiling as the default. Retain terminal
  overflow behavior, per-message byte caps, and explicit lower-cap regression injection.
  Owned-runtime Fetch request IDs that vanish before acknowledgement defer to the
  launch-time proxy and never fabricate a driver prevention; extension mode stays
  fail-closed.
- Regression/evidence: pipe/WebSocket overflow tests retain explicit small caps; driver
  request-churn regressions pass; three consecutive Chrome storefront workflows and one
  Edge workflow pass, followed by a complete Edge 9/9 direct matrix.
- Status: closed.

## BB-095 - Direct host reported incomplete driver statuses as completed

- Found: 2026-08-11 during trusted-mask commerce QA.
- Minimal repro: make a direct driver action return `stale_target`, `not_found`,
  `ambiguous`, or `timed_out`; the host emitted `ok:true,outcome:completed`.
- Root cause: direct-host dispatch mapped every non-containment driver delta through the
  success constructor and treated status as diagnostic only.
- Fix: map pre-dispatch targeting failures to retry-safe `not_started`, wait-only timeout
  to `not_started`, post-dispatch timeout/failure to non-retryable `outcome_unknown`, and
  blocked/approval results to `prevented`. Preserve only verified and
  `dispatched_unverified` action deltas as completed.
- Regression/evidence: direct-host status matrix covers all incomplete classes; the
  deterministic gate passes 598 tests with zero failures.
- Status: closed.

## BB-096 - Sensitive-zone masking could not bind an exact observed ref

- Found: 2026-08-11 on the real Mercato search page.
- Minimal repro: mask the visible search field with its form selector; multiple matching
  responsive inputs correctly produce `ambiguous`, while the public mask schema cannot
  accept the already-observed exact ref.
- Root cause: sensitive zones supported selector/name/label only, losing the strongest
  stable targeting primitive used by ordinary actions.
- Fix: add one exact `ref` alternative to protocol, strict runtime schema, public MCP
  schema, eval schema, redaction, and driver target resolution. Multiple discriminators
  remain invalid and stale refs remain fail-closed.
- Regression/evidence: strict parser/schema tests plus Windows Chrome/Edge and Linux
  Mercato exact-ref trusted masked PNG receipts pass.
- Status: closed.

## BB-097 - Containment evidence rejected an honest post-action prevention code

- Found: 2026-08-11 during the pinned Linux direct matrix.
- Minimal repro: the restricted fetch fixture returns
  `outcome:prevented,errorCode:post_action_network_write` with destination count zero;
  the live classifier emits `action_other` and fails the gate.
- Root cause: the evidence allowlist recognized request-stage containment codes but not
  the closed post-action network/dialog reconciliation codes.
- Fix: admit only the exact closed reconciliation codes and retain zero-request server
  counters as the independent effect proof. Bounded diagnostic facts never copy raw
  result/page fields.
- Regression/evidence: containment classifier regression, full local containment matrix,
  and Linux run `linux-cft-b31c63a63adfb7f00677` pass.
- Status: closed.

## BB-098 - Closed Windows Chrome profiles were rejected by a persistent database LOCK file

- Found: 2026-08-11 during the operator-authorized Chrome Default import.
- Minimal repro: close every Chrome process and prepare a normal long-lived Default
  profile containing its zero-byte `LOCK` database artifact.
- Root cause: the importer treated a profile-subtree database `LOCK` as browser-liveness
  evidence even though Chromium retains that file while closed.
- Fix: rely on the independent all-family process-table proof plus user-data-level
  `Singleton*` indicators; do not classify profile database lock files as active-browser
  ownership.
- Regression/evidence: the focused profile-store suite imports a closed fixture with a
  persistent `LOCK`, while `SingletonLock` and failed closure evidence remain rejected.
- Status: closed.

## BB-099 - The production Windows source-closure verifier could never prove closure

- Found: 2026-08-11 during the operator-authorized Chrome Default import.
- Minimal repro: run the default Windows closure verifier with Chrome stopped. Windows
  contributes PID 0, and unrelated process command lines may contain line breaks; either
  condition made the entire bounded snapshot invalid.
- Root cause: the provider included the System Idle Process and collected command lines
  even though Windows family detection is executable-based.
- Fix: filter PID 0 at the CIM provider boundary and collect only PID, name, and executable
  path. Injected malformed process evidence remains fail-closed.
- Regression/evidence: default Windows verification now reaches the real all-Chrome
  process decision; focused hostile-provider tests remain green.
- Status: closed.

## BB-100 - Failed imported-profile QA emitted stale cleanup state and leaked temp roots

- Found: 2026-08-11 when the authorized profile proved logged out on Meta.
- Minimal repro: fail authenticated QA after a successful opaque import. The harness wrote
  its receipt before `finally`, silently swallowed cleanup errors, and gated root removal
  on a stale flag; three owner-marked empty temp roots accumulated.
- Root cause: failure reporting preceded the cleanup transaction and early import failures
  had no root-removal path.
- Fix: emit exactly once after identity deletion/root cleanup, prioritize a bounded cleanup
  failure, remove owned roots after pre-import failures, and include only closed auth/site
  status categories. The three prior direct-child owner-marked roots were identity-checked
  and removed.
- Regression/evidence: repeated authenticated-QA failures now report
  `identityRemoved:true,cleanupConfirmed:true`; zero profile-import temp roots remain.
- Status: closed.

## BB-101 - Live page-input QA invoked Chrome's reserved F12 shortcut

- Found: 2026-08-11 in final release pass 1/3.
- Minimal repro: dispatch F12 to the page fixture, then resolve and click the same semantic
  input before the Control+Shift+P chord. Chrome may open/focus DevTools, and the page
  action correctly returns `stale_target`.
- Root cause: the live harness conflated descriptor fidelity with a browser-reserved
  accelerator. F12 descriptor shape was already covered deterministically.
- Fix: retain deterministic F12/F24 descriptor tests and use non-reserved F2 for the real
  page-level function-key lifecycle.
- Regression/evidence: static live-contract test rejects F12 in the smoke while requiring
  the deterministic F12 descriptor test; focused Chrome input smoke passes before the
  release sequence restarts.
- Status: closed.

## BB-102 - Identical release trees could produce different npm tarball bytes

- Found: 2026-08-11 after the first corrected three-pass release sequence.
- Minimal repro: run the complete release gate three times from candidate SHA-256
  `5d526eea…f3aa2`; passes 1-2 produced artifact `dfad098d…c6d6f`, while pass 3
  produced `93556727…85bbf` at the same 133,103-byte size.
- Root cause: the release delegated archive construction to `pnpm pack` and neither
  controlled all tar/gzip metadata nor compared independent rebuild bytes.
- Fix: build the five-file package with a reviewed deterministic USTAR encoder, fixed
  order/modes/UID/GID/mtime, canonical LF text, zeroed host-neutral gzip metadata, and an
  exact allowlist. Existing install/catalog/live gates still consume the resulting tgz.
- Regression/evidence: source mtime changes produce byte-identical archives; two immediate
  full pack checks both produce 132,631 bytes with SHA-256
  `4f8e1910c74eef3b1de5873034e35c6b5490d5f014435dfcf30dbf90dbe7bae6`.
- Status: closed; final release sequence restarted from 0/3.

## BB-103 - YouTube QA treated one transient zero-node AX snapshot as terminal

- Found: 2026-08-11 in the deterministic-archive release sequence, Windows Edge real-site
  stage.
- Minimal repro: navigate an isolated Edge identity to YouTube, wait for the visible body,
  and take one accessibility observation. A dynamic shell transition can yield zero nodes
  even though bounded text, page input, document readiness, and screenshot paths work.
- Root cause: the YouTube workflow required accessibility nodes even though its PageDown
  action is untargeted and the production-site harness already had a bounded text fallback.
- Fix: require useful accessibility or bounded text evidence before PageDown, then retain
  the post-action visible-body and in-memory screenshot proof. No retry or sleep was added.
- Regression/evidence: static real-site contract requires the shared accessibility/text
  evidence path; focused Edge real-site QA must pass before release restarts.
- Status: closed.

## BB-104 - Containment live QA ignored the retryable cleanup contract

- Found: 2026-08-12 in final release pass 1 after the denied popup-form request was
  prevented and its destination counter remained zero.
- Minimal repro: run the sequential popup containment matrix until Windows reports one
  session stop as `direct_cleanup_uncertain`; the harness immediately asserted
  `stopped:true` and failed instead of retrying the exact cleanup transaction.
- Root cause: the containment harness predated the direct host's explicit retryable
  cleanup outcome. The real-site harness honored that contract, but containment teardown
  still treated its first uncertain acknowledgement as terminal.
- Fix: retry `browser.session.stop` exactly once and immediately only when the host returns
  `direct_cleanup_uncertain`, then retain the existing stopped-state and zero-residue
  assertions. No browser action is replayed, and no sleep or timeout widening is added.
- Regression/evidence: the static live-contract test requires the closed-code retry path;
  three consecutive complete Chrome containment matrices pass with every denied
  destination counter at zero and every session teardown clean.
- Status: closed; final release sequence restarted from 0/3.

## BB-105 - Modern MCP parse errors used a legacy null request ID

- Found: 2026-08-12 during the modern-only schema audit.
- Minimal repro: send malformed JSON or an invalid request whose ID cannot be recovered;
  the response serialized `"id":null`.
- Root cause: the initialization-era response helper modeled every error as having a
  JSON-RPC ID and used null as a placeholder. MCP `2026-07-28` makes an unknown error ID
  absent, and its unsupported-version data has only `supported` and `requested`.
- Fix: make error IDs optional, omit unavailable IDs, and emit the exact `-32022` data
  shape without a product compatibility alias.
- Regression/evidence: modern stdio and contract regressions assert omitted IDs and the
  exact unsupported-version object; the final integrated gate remains pending.
- Status: implemented; final gate pending.

## BB-106 - Release candidate hashing rejected intentional tracked deletions

- Found: 2026-08-12 while freezing the extension/legacy deletion tree.
- Minimal repro: run the complete release gate with a tracked extension-era file deleted;
  `git ls-files` includes the path and the digest routine aborts on `lstat` ENOENT.
- Root cause: candidate inventory correctly included tracked deletions, but the digest
  had no canonical representation for their absence.
- Fix: hash each missing tracked path as an explicit `deleted` record while retaining
  strict failure for every other filesystem error and unchanged pre/post comparison.
- Regression/evidence: the deletion-heavy final candidate must complete three passes with
  one stable digest and `sourceUnchanged:true`; final evidence remains pending.
- Status: implemented; final gate pending.

## BB-107 - Identity CLI and MCP resolved different profile stores

- Found: 2026-08-12 during the no-compatibility configuration audit.
- Minimal repro: set `NEWTON_BROWSER_PROFILE_STORE_DIR`, create or list an identity through
  the CLI, then select it through MCP. MCP used the override while CLI silently used the
  default config directory. On a clean machine, `identity create` could also fail before
  `setup` because its config parent did not exist.
- Root cause: direct host, identity dispatcher, and login utility each assembled the
  profile-store path independently, and only MCP initialized the config directory.
- Fix: one strict resolver now serves MCP and every identity utility; overrides must be
  absolute, bounded, non-root paths, and first use creates only the exact config directory.
- Regression/evidence: configuration regressions cover shared resolution, invalid roots,
  and first-use creation; final integrated and packed gates remain pending.
- Status: implemented; final gate pending.

## BB-108 - Full concurrency diagnostics were not session-addressable

- Found: 2026-08-12 while reviewing multi-session usability.
- Minimal repro: start two sessions and request `browser.status` with `detail:"full"`;
  queue diagnostics were anonymous, so an operator or agent could not identify which
  already-public session owned a running or queued command.
- Root cause: privacy hardening removed the session key together with private process and
  profile identifiers even though session IDs are the public application handle.
- Fix: key each bounded diagnostic by its public session ID and keep process, target,
  identity, profile, proxy, and lease facts excluded.
- Regression/evidence: host and live-concurrency regressions select the exact session
  diagnostic; final integrated and live gates remain pending.
- Status: implemented; final gate pending.

## BB-109 - Real-site failure receipts preceded cleanup

- Found: 2026-08-12 while reviewing the final seven-site matrix.
- Minimal repro: let a production-site workflow fail, then make host cleanup reject. The
  harness had already emitted the site failure receipt and swallowed the later cleanup
  error, leaving the owned temp root without reporting cleanup uncertainty.
- Root cause: failure output lived in `catch` while authoritative cleanup lived in
  `finally`.
- Fix: retain the bounded failure, complete host/root cleanup first, let cleanup failure
  supersede the site error, and emit one final receipt with cleanup/root-removal facts.
- Regression/evidence: the static live contract requires post-finally emission and bounded
  cleanup facts; final Chrome/Edge real-site gates remain pending.
- Status: implemented; final gate pending.

## BB-110 - Primary live harnesses could print success before final cleanup

- Found: 2026-08-12 while reconciling final acceptance receipts.
- Minimal repro: let direct-runtime, setup, or hard-crash workflow assertions pass, then
  fail host close or owned-temp removal. A success JSON line was already visible even
  though the process later failed or retained residue.
- Root cause: workflow evidence was emitted inside `try`; cleanup was deferred to
  `finally` and was partly swallowed.
- Fix: retain the candidate receipt, perform authoritative cleanup, let cleanup failure
  supersede workflow success, and emit one bounded final receipt afterward.
- Regression/evidence: the static live contract requires post-finally cleanup facts for
  all three primary harnesses; final live and packed gates remain pending.
- Status: implemented; final gate pending.

## BB-111 - Packed verification invoked a removed CLI alias

- Found: 2026-08-12 during the final no-compatibility source audit.
- Minimal repro: run the packed utility matrix after deleting `config print`; the harness
  still invoked that retired alias and could not prove the actual install workflow.
- Root cause: the product CLI was simplified before its packed consumer was migrated.
- Fix: invoke only `install generic` and verify that it emits the exact real Node
  executable and packed entry path without `npx`.
- Regression/evidence: the packed gate must install and exercise the exact tarball.
- Status: implemented; final gate pending.

## BB-112 - Allowed-origin limits disagreed across host and runtime

- Found: 2026-08-12 during an exact contract-cap audit.
- Minimal repro: start a session with one primary plus 31 distinct secondary origins. The
  host admitted 32 normalized origins while the runtime rejected 31 secondary entries.
- Root cause: one layer counted the full canonical set and the other documented the
  secondary list without defining their relationship.
- Fix: permit at most 31 secondary origins and at most 32 total normalized origins, with
  the primary included exactly once; every origin is bounded to 512 characters.
- Regression/evidence: host and runtime boundary cases cover the exact maximum and the
  first rejected input.
- Status: implemented; final gate pending.

## BB-113 - Startup rollback released an identity before closing its proxy

- Found: 2026-08-12 during owned-runtime failure-order review.
- Minimal repro: make Chromium startup fail after proxy and identity acquisition. Rollback
  released the identity lease while the session proxy still existed.
- Root cause: the failure transaction did not reverse acquisition order.
- Fix: close the proxy before releasing the identity lease and retain cleanup uncertainty
  if either exact stage cannot be confirmed.
- Regression/evidence: an injected startup failure records proxy closure while the lease
  is still active, then proves the identity can be reacquired only afterward.
- Status: implemented; final gate pending.

## BB-114 - Lost cleanup acknowledgements could report false uncertainty

- Found: 2026-08-12 during MCP cleanup idempotency review.
- Minimal repro: let session or stop-all cleanup complete, then lose the response. A retry
  saw an error even though the authoritative session inventory was already empty.
- Root cause: the MCP wrapper trusted the transport error without reconciling current host
  state.
- Fix: after a cleanup error, return idempotent success only when the exact session is
  absent or the complete inventory is empty; otherwise preserve cleanup uncertainty.
- Regression/evidence: stop and stop-all acknowledgement-loss cases cover both outcomes.
- Status: implemented; final gate pending.

## BB-115 - Sensitive screenshot zones accepted malformed element references

- Found: 2026-08-12 during schema/runtime parity review.
- Minimal repro: pass an arbitrary string as `sensitiveZones[].ref`; JSON schema admitted
  it before the runtime eventually failed to resolve it.
- Root cause: the screenshot sub-schema did not reuse the canonical composite-ref grammar.
- Fix: export one composite-ref pattern and enforce it in core parsing and the public MCP
  schema.
- Regression/evidence: contract tests reject malformed zone refs at admission.
- Status: implemented; final gate pending.

## BB-116 - Blank stdio lines were silently accepted as compatibility input

- Found: 2026-08-12 during strict modern-transport review.
- Minimal repro: write an empty line to Newton stdin. The transport ignored it instead of
  emitting a JSON parse error.
- Root cause: the new line parser retained a permissive behavior from prior framing code.
- Fix: treat every complete line as one JSON value; an empty line produces `-32700` with
  no fabricated request ID.
- Regression/evidence: the modern stdio suite includes an empty-line parse-error case.
- Status: implemented; final gate pending.

## BB-117 - Packed checks could consult the network and operator npm settings

- Found: 2026-08-12 during hermetic packaging review.
- Minimal repro: run a packed verification with an empty cache or audit-enabled npm
  configuration; install could access the registry or emit unrelated audit behavior.
- Root cause: exact local tarball installs did not explicitly disable online preference,
  audit, and funding operations.
- Fix: use offline, no-audit, and no-fund flags for every source and packed live install.
- Regression/evidence: the packed gates run solely from the built tarball and local cache.
- Status: implemented; final gate pending.

## BB-118 - An unused native image dependency expanded install and release risk

- Found: 2026-08-12 during dependency-to-source reachability review.
- Minimal repro: search all production and test imports for `sharp`; no code used it, but
  package installation still resolved and installed its native dependency graph.
- Root cause: trusted raster masking had moved to the bundled implementation without
  pruning its earlier development dependency.
- Fix: remove `sharp` and regenerate the lockfile without changing runtime behavior.
- Regression/evidence: the final install, build, test, masking, and packed gates prove the
  dependency is unnecessary.
- Status: implemented; final gate pending.

## BB-119 - Live QA retained a second browser-family selector

- Found: 2026-08-12 during the final environment-surface audit.
- Minimal repro: omit `NEWTON_BROWSER_QA_BROWSER` but set the production
  `NEWTON_BROWSER_BROWSER` variable; some live fixtures silently selected that family.
- Root cause: the live helper retained a fallback from the migration period, coupling
  test selection to product configuration.
- Fix: accept only `NEWTON_BROWSER_QA_BROWSER` for live QA and default it to Chrome. The
  release orchestrator passes it explicitly for every family.
- Regression/evidence: the direct live contract rejects the retired fallback and proves
  the packed stage is separately wired once in the complete gate.
- Status: implemented; final gate pending.

## BB-120 - The breaking direct-only candidate reused an incompatible published version

- Found: 2026-08-12 during final package-identity review.
- Minimal repro: build the migration tree and inspect its package, CLI, MCP server-info,
  and artifact name; each reported `0.4.5`, the same version as the published MV3 product.
- Root cause: architecture work changed implementation and contracts without advancing
  the package identity.
- Fix: advance every workspace package, CLI/MCP diagnostic, active document, skill, test,
  and packed-live artifact expectation to `0.5.0`. Historical pinned reports retain their
  original versions.
- Regression/evidence: the final packed catalog and exact-tarball gates must agree on
  `0.5.0` and reject stale artifact names.
- Status: implemented; final gate pending.

## BB-121 - Direct hosts reloaded policy from the process-global config directory

- Found: 2026-08-12 during the final config-lifetime audit.
- Minimal repro: create an isolated/default host with a non-default config directory and
  dispatch an action that depends on one of its `hostPolicies`; the floor gate reloaded
  the operator-global config instead of using the host's selected configuration.
- Root cause: policy loading remained hidden inside each floor evaluation after browser
  selection and profile storage had moved to explicit host composition.
- Fix: load policy once from the host's exact config directory, deep-clone and freeze it
  at host construction, and pass that immutable snapshot to every pre-queue and resolved
  target evaluation.
- Regression/evidence: a direct-host regression mutates the caller's source manifest
  after construction and proves the original configured boundary is still authoritative.
- Status: implemented; final gate pending.

## BB-122 - Public additional-origin input ambiguously accepted the primary origin

- Found: 2026-08-12 while reconciling the public schema, live harnesses, docs, and skill.
- Minimal repro: start a session with `origin:https://example.com` and repeat that value in
  `allowedOrigins`; admission silently deduplicated it even though the field is documented
  as additional grants and the 31-item bound applies only to those grants.
- Root cause: migration-era callers supplied a full allowlist while the compact public
  contract had already moved to primary-plus-additional semantics.
- Fix: `allowedOrigins` is now strictly zero to 31 additional exact origins, may be empty,
  rejects the primary and duplicates, and is expanded to the full private allowlist only
  after public validation. Identity login follows the same rule.
- Regression/evidence: MCP schema/admission, identity-login, live fixture, containment,
  frame, and real-site call sites use the one strict contract.
- Status: implemented; final gate pending.

## BB-123 - Linux proved package shape but not the packed browser runtime

- Found: 2026-08-12 during cross-platform release-proof reconciliation.
- Minimal repro: inspect the Linux Chrome runner: it ran `pack:check`, source live, and
  real-site QA, but never installed the produced tarball and drove its browser runtime.
- Root cause: package-structure verification was mistaken for packed-runtime behavioral
  parity in the no-extension migration.
- Fix: after source and real-site success, install and run the exact `0.5.0` tarball
  through the Linux Chrome owned-process workflow and record a separate bounded status.
- Regression/evidence: the Linux runner contract requires the packed stage and the final
  receipt distinguishes source-live from packed-live status.
- Status: implemented; final gate pending.

## BB-124 - Token gate retained an injectable counter and heuristic fallback

- Found: 2026-08-12 during the final environment/fallback audit.
- Minimal repro: omit or break the token counter; the budget helper returned a UTF-8 byte
  estimate, and an environment variable could replace the pinned tokenizer used by QA.
- Root cause: early evaluation scaffolding supported counter injection and deferred
  heuristic reporting before Newton pinned `js-tiktoken`.
- Fix: release measurement always uses the pinned `o200k_base` counter; missing, throwing,
  or non-finite counters fail closed in the lower-level helper. The external counter-file
  override and heuristic token fallback are removed.
- Regression/evidence: token-budget tests cover the exact counter and all fail-closed
  invalid-counter cases; the agent-cost receipt identifies the pinned dependency.
- Status: implemented; final gate pending.

## BB-125 - Empty vendor-policy merge machinery allowed ambiguous host manifests

- Found: 2026-08-12 during dead-export and config-merge review.
- Minimal repro: define two host manifests containing the same origin. Selection used the
  first match, while an empty compiled-in default list and merge map implied a vendor
  override model Newton does not ship.
- Root cause: future default-policy scaffolding survived after the product adopted a
  strictly operator-authored configuration.
- Fix: delete the default-policy export and merge path, return only validated operator
  manifests, and reject any origin appearing in more than one manifest.
- Regression/evidence: config tests cover overlapping origins and the default remains an
  explicit empty operator policy set with the generic structural floor still active.
- Status: implemented; final gate pending.

## BB-126 - Runtime and packed smoke duplicated the package version literal

- Found: 2026-08-12 during unused-export and release-identity review.
- Minimal repro: advance `apps/mcp-server/package.json` without editing the CLI constant
  and packed harness; server metadata, help, and artifact lookup can disagree.
- Root cause: the migration treated three package-version strings as independent config.
- Fix: the runtime reads and validates the adjacent shipped package manifest, and the
  packed harness derives both tarball name and client metadata from that same manifest.
  Internal core/driver workspace packages are explicitly private.
- Regression/evidence: CLI, discovery, package, and packed-runtime gates all compare one
  authoritative application package version.
- Status: implemented; final gate pending.

## BB-127 - Release publication verified only an unpinned Linux runner

- Found: 2026-08-12 during release-workflow composition review.
- Minimal repro: dispatch the release workflow. It ran three Ubuntu passes and could
  publish without Windows Chrome/Edge proof or the pinned Linux Chrome container.
- Root cause: cross-platform live evidence was documented as a separate requirement but
  not represented as a dependency of the publish job.
- Fix: release verification is now a Windows/Linux matrix with three unchanged-candidate
  passes per platform, Windows Chrome+Edge coverage, a pinned Linux CFT container run, and
  bounded receipts whose exact tarball hashes must match before the approval-gated publish
  job runs. Linux headful CI executes under Xvfb.
- Regression/evidence: workflow and Linux-harness contract tests cover the required stages;
  the first real workflow run remains pending the frozen candidate.
- Status: implemented; final gate pending.

## BB-128 - Platform config defaults could escape an isolated home

- Found: 2026-08-12 during config-root environment review.
- Minimal repro: on macOS pass an isolated `HOME` without an explicit Newton config
  override; config resolution used `os.homedir()` and could touch the operator's real
  application-support directory. Windows without `LOCALAPPDATA` similarly fell into a
  Unix-style fallback.
- Root cause: platform defaults mixed process-global home discovery with the supplied
  environment used by packed and clean-user checks.
- Fix: derive one home from the supplied `HOME`/`USERPROFILE` environment, then apply the
  exact Windows, macOS, or XDG platform path; explicit Newton config still wins.
- Regression/evidence: a platform-aware config test proves an isolated supplied home is
  authoritative.
- Status: implemented; final gate pending.

## BB-129 - Production browser launch retained a raw-TypeScript guardian fallback

- Found: 2026-08-12 during alternate-runtime-path review.
- Minimal repro: launch from source without a compiled adjacent guardian; Chromium startup
  silently spawned `browser-guardian.ts` through Node's strip-types flag.
- Root cause: development bring-up support survived after the build and packed artifact
  made the guardian a required compiled runtime file.
- Fix: resolve only the adjacent bundled guardian or the exact workspace `dist` guardian;
  missing compiled output fails startup. Production never selects raw TypeScript.
- Regression/evidence: the boundary gate rejects guardian source/strip-types fallback and
  packed/source live gates both require the compiled guardian.
- Status: implemented; final gate pending.

## BB-130 - Default host read browser and policy configuration from different snapshots

- Found: 2026-08-12 during final configuration-composition review.
- Minimal repro: replace `config.json` between default-host browser selection and host-policy
  loading; one host can combine a browser choice from the old file with authorization rules
  from the new file. Setup could also preserve malformed policy data while changing browser.
- Root cause: browser preference and host policies had separate public loaders even though
  they are one authoritative direct-runtime configuration document.
- Fix: parse and validate both fields from one read, return one frozen configuration
  snapshot, compose the default host exclusively from it, and validate/canonicalize retained
  policy state before setup rewrites the browser preference.
- Regression/evidence: config tests cover the single frozen snapshot and prove setup refuses
  to carry an invalid policy field into a new configuration.
- Status: implemented; final gate pending.

## BB-131 - Core builds retained deleted compiled modules

- Found: 2026-08-12 while auditing generated extension-era and compatibility residue.
- Minimal repro: delete a core source module and run the former `tsc` build; its old `.js`,
  declaration, and maps remain under `packages/core/dist`, unlike the clean MCP and driver
  builds. The working tree still contained the retired `version-skew` output.
- Root cause: the core package invoked TypeScript directly without first replacing its owned
  output directory.
- Fix: all core builds now use one clean build script, driver builds invoke that same path,
  and the boundary gate rejects known retired core/driver compiled modules.
- Regression/evidence: the final build and boundary stages must leave only outputs derived
  from the current source inventory.
- Status: implemented; final gate pending.

## BB-132 - Release workflow did not bind its three passes to one candidate

- Found: 2026-08-12 during final publication-path scrutiny.
- Minimal repro: allow one release stage to create or modify a non-ignored file between
  pass one and pass two. Each individual pass can prove only its own before/after digest,
  while the workflow discarded those receipts and still counted three successes. Linux
  also placed its live receipts inside the workspace candidate inventory.
- Root cause: the workflow loop treated exit status as the complete multi-pass invariant
  and wrote a package-only receipt after the fact.
- Fix: a cross-platform verifier now requires a clean tagged tree, parses every complete
  release receipt, requires one identical platform candidate digest and artifact hash
  across all three passes, rechecks cleanliness, and records commit plus Git tree. Linux
  live receipts are mounted outside the workspace. Publication requires matching Windows
  and Linux commit, tree, version, and tarball hash.
- Regression/evidence: the release workflow has one verifier path on both platforms and
  the publish job validates both bounded platform receipts against its checked-out tag.
- Status: implemented; final gate pending.

## BB-133 - Setup duplicated config-directory ownership checks

- Found: 2026-08-12 during final helper and error-surface deduplication.
- Minimal repro: compare first-use MCP configuration with `setup`; the setup utility used
  a second directory creator and a unique retired error code rather than the config
  module's authoritative path/ownership validation.
- Root cause: setup was implemented before configuration and identity utilities were
  collapsed onto one resolver.
- Fix: setup now calls the shared strict config-directory initializer and maps any setup
  failure to its one public setup code; the duplicate helper and code are removed.
- Regression/evidence: shared config tests cover absolute/non-root/link/directory behavior,
  and the final setup/live gate exercises the same initializer.
- Status: implemented; final gate pending.

## BB-134 - Identity login retained a wider origin limit

- Found: 2026-08-12 during exact-origin constant reconciliation.
- Minimal repro: pass an identity-login origin longer than 512 characters; the operator
  utility admitted up to 2,048 while MCP, host, runtime, proxy authority, registry, and
  documentation all use the 512-character product bound.
- Root cause: identity login carried an early URL-input cap instead of the final grant cap.
- Fix: identity login now uses the same 512-character limit before any store or browser
  access; additional-origin count and duplicate rules were already shared semantically.
- Regression/evidence: the identity-login suite rejects an otherwise origin-shaped value
  above the single product bound.
- Status: implemented; final gate pending.

## BB-135 - Doctor referenced removed Node-version constants

- Found: 2026-08-12 during pre-freeze static symbol reconciliation.
- Minimal repro: compile `cli.ts` after package-version centralization; the doctor report
  still reads `MINIMUM_NODE_MAJOR` and `MINIMUM_NODE_RANGE`, but their literals had been
  removed without replacing those uses.
- Root cause: runtime version identity and doctor engine reporting were changed in
  separate edits before the integrated compile gate.
- Fix: one strict adjacent package-manifest parser now supplies version, Node range, and
  derived minimum major to every CLI/doctor use. Invalid manifests fail at startup.
- Regression/evidence: existing version/help/doctor/package tests and the final workspace
  typecheck exercise the one manifest-derived metadata path.
- Status: implemented; final gate pending.

## BB-136 - MCP and core typechecking allowed inexact optional/index access

- Found: 2026-08-12 during final compiler-policy reconciliation.
- Minimal repro: construct an optional configuration field explicitly as `undefined` or
  index a protocol/config collection without narrowing; the driver rejects these patterns,
  while the root MCP/core compiler previously admitted them.
- Root cause: strict driver conversion enabled the three stronger flags only in the driver
  package rather than the shared workspace contract.
- Fix: `noImplicitOverride`, `noUncheckedIndexedAccess`, and
  `exactOptionalPropertyTypes` are now workspace-wide requirements. The final typecheck is
  the regression gate for every production and script TypeScript source.
- Regression/evidence: final integrated typecheck must pass without suppressions; any
  surfaced violation is fixed at its boundary rather than weakening these flags.
- Status: implemented; final gate pending.

## BB-137 - Real-site QA leaked its owned root on pre-host failure

- Found: 2026-08-12 during the final live-orchestration review.
- Minimal repro: make direct-host construction fail after the runner creates its owned
  config/profile root but before assigning `host`. The `finally` block only authorized
  root removal after a successful host close, so this setup failure retained the root.
- Root cause: cleanup confirmation was coupled to host cleanup even when no host or
  browser process had ever been created.
- Fix: absence of a constructed host is now authoritative confirmation that no host
  cleanup is required, allowing the independently identity-bound owned root to be removed.
  A real host cleanup failure still retains the root and fails closed for retry/diagnosis.
- Regression/evidence: the final real-site QA gate must report `cleanupConfirmed: true`
  and `temporaryRootRemoved: true` on setup-failure injection as well as success.
- Status: implemented; final gate pending.

## BB-138 - Core redaction relied on unchecked tuple and optional-state casts

- Found: 2026-08-12 when the frozen candidate first ran the strengthened final compiler
  gate.
- Minimal repro: compile `redaction.ts` with unchecked indexed access and exact optional
  properties. Array destructuring could produce `undefined`, and a broad cast could assign
  the optional `BrowserWaitFor.state` type instead of a proven state literal.
- Root cause: both boundaries relied on assertions that were accepted by the prior weaker
  root compiler configuration.
- Fix: the four bounding-box entries are converted and narrowed individually, and wait
  state is accepted only through an explicit closed literal check before assignment.
- Regression/evidence: the workspace build/typecheck must pass with the stronger flags;
  existing adversarial redaction tests cover malformed boxes and wait payloads.
- Status: implemented; final gate pending.

## BB-139 - Driver retained stale error and cursor-paint compatibility symbols

- Found: 2026-08-12 when the frozen candidate advanced from core into the driver build.
- Minimal repro: compile the driver with unused-parameter errors. The constructor called
  a deleted `driverError` helper, while two empty cursor-paint methods and their calls
  remained after the page-effects overlay path was removed.
- Root cause: the direct-runtime collapse deleted the implementation owners without
  deleting every call-site symbol from the monolithic driver.
- Fix: the constructor uses the one typed driver-error helper, and the inert cursor-paint
  calls and methods are deleted rather than suppressed or renamed.
- Regression/evidence: driver build/typecheck and the boundary scan must pass with no
  cursor-paint symbol or retired page-effects adapter.
- Status: implemented; final gate pending.

## BB-140 - Host boundaries constructed explicit undefined option fields

- Found: 2026-08-12 during the first full workspace typecheck with exact optional
  properties enabled.
- Minimal repro: typecheck MCP host/runtime construction. Several adapters supplied
  `property: undefined` instead of omitting an optional field; action/result normalization
  repeated conversions that did not preserve narrowing; one internal host branch tested
  the already-expanded `fill_form` action even though its driver type excludes it.
- Root cause: the previous compiler accepted loose optional construction and let a
  host-expansion compatibility check survive below its only valid layer.
- Fix: optional adapter fields now use conditional construction, values are narrowed once
  before projection, the observation options type is exported at its real boundary, and
  the impossible driver-host `fill_form` guard is deleted. No flag was weakened.
- Regression/evidence: the root and strict driver typechecks pass together with exact
  optional properties, unchecked indexed access, unused-symbol errors, and no suppression.
- Status: implemented; final gate pending.

## BB-141 - Eval corpus retained removed action compatibility shapes

- Found: 2026-08-12 during the first frozen-candidate deterministic run.
- Minimal repro: load the checked-in eval catalog after removing compatibility parsing.
  Several tasks still used a standalone `browser.wait_for` tool or a nested `target`
  object instead of the one public `browser.act` action grammar.
- Root cause: production admission was collapsed before its offline evaluation corpus and
  replay helper were migrated to the same exact contract.
- Fix: the eval schema and replay path no longer admit or translate `browser.wait_for`,
  and every checked-in task uses `browser.act` with flat target fields.
- Regression/evidence: catalog loading, provider-free replay, malformed-task, and agent-cost
  tests exercise only the one public action shape.
- Status: implemented; final gate pending.

## BB-142 - Granted paused related targets were never resumed

- Found: 2026-08-12 while reconciling the related-target containment regressions.
- Minimal repro: attach a paused about:blank related page, then deliver an allowed
  `Target.targetInfoChanged` URL. Newton advanced its ticket to `waiting_document` but
  never issued `Runtime.runIfWaitingForDebugger`, leaving the target permanently paused.
- Root cause: the allowed transition updated only Newton's ticket state; the corresponding
  Chromium resume acknowledgement was present on initial setup paths but missing here.
- Fix: the exact held related session is resumed before its allowed Document settlement
  is awaited. Denied targets remain closed without resume.
- Regression/evidence: the focused driver regression requires the exact child-session
  resume command and still proves denied/uncertain targets fail closed.
- Status: implemented; final gate pending.

## BB-143 - Screenshot metadata retained untrusted page titles

- Found: 2026-08-12 when the screenshot redaction regression reached the frozen gate.
- Minimal repro: capture a screenshot on a page whose title contains a card or account
  label. Pixel data was removed from metadata, but the page-derived title remained.
- Root cause: screenshot normalization removed the image payload without applying the
  same content-free rule to adjacent page metadata.
- Fix: screenshot publication now removes both the encoded image and page title from
  metadata; only the separately validated image result and bounded safe facts remain.
- Regression/evidence: the adversarial screenshot test injects a sensitive title and
  asserts that it is absent from the MCP result.
- Status: implemented; final gate pending.

## BB-144 - Browser-page auto-attach rollback masked setup failures

- Found: 2026-08-12 after renaming the dedicated-process browser-page auto-attach stage.
- Minimal repro: make browser-session `Target.setAutoAttach` reject during attach. Rollback
  immediately attempted the matching disable command even though enable never succeeded;
  that second failure became `containment_fence_failed` and hid the exact setup code.
- Root cause: cleanup inferred relationship setup from the existence of a browser-control
  session rather than tracking acknowledgement of the auto-attach transition.
- Fix: the driver records browser-page auto-attach as active only after its enable ACK,
  disables it only in that state, and clears the state on detach or debugger loss.
- Regression/evidence: attach-stage, root-detach retry, and popup teardown tests cover both
  pre-ACK rollback and genuinely active cleanup paths.
- Status: implemented; final gate pending.

## BB-145 - Prevented actions were projected as successful MCP tool calls

- Found: 2026-08-12 during the final modern MCP contract run.
- Minimal repro: invoke `browser.act` for a causally prevented navigation. The action
  envelope correctly reports `ok:false`, but the surrounding MCP tool result omitted
  `isError:true`.
- Root cause: the tool-result wrapper treated every successfully transported action
  envelope as a successful tool call instead of preserving the action's authoritative
  `ok` bit.
- Fix: `browser.act` sets MCP `isError` whenever the canonical action result is not
  successful, without flattening or replacing the typed action outcome.
- Regression/evidence: the MCP contract test requires both `isError:true` and the exact
  prevented action envelope; Windows and Linux containment live suites pass.
- Status: implemented; pre-freeze matrix passed.

## BB-146 - Console and network admission constructed absent options as undefined

- Found: 2026-08-12 under the workspace exact-optional compiler contract.
- Minimal repro: call `browser.console` or `browser.network` without optional filters.
  Host construction supplied explicit `undefined` properties, which the strict action
  parser rejects even though the public request correctly omitted them.
- Root cause: MCP projection copied every schema field mechanically rather than adding
  optional fields only after narrowing.
- Fix: construct console/network actions conditionally and omit every absent property.
- Regression/evidence: focused MCP tests call both tools with no optional filters; full
  typecheck, deterministic, packed, and live matrices pass.
- Status: implemented; pre-freeze matrix passed.

## BB-147 - Connected QA retained removed targeting and observation assumptions

- Found: 2026-08-12 during the first complete modern-only live run.
- Minimal repro: run the frame, input, dialog, or containment harness after strict target
  admission and the 240-node cap landed. Harnesses still used partial role/name targets,
  requested 320 nodes, or required same-origin child provenance that the public contract
  intentionally does not duplicate.
- Root cause: production compatibility paths were deleted before all live acceptance
  callers were migrated to the one exact public contract.
- Fix: use strict role/name pairs, the public observation cap, null-safe names, bounded
  MCP error codes, and provenance assertions that distinguish same-process from OOPIF
  routes. No production compatibility parser was restored.
- Regression/evidence: static harness contracts plus Chrome, Edge, and pinned Linux CFT
  frame/input/dialog/containment runs pass.
- Status: implemented; pre-freeze matrix passed.

## BB-148 - Containment QA conflated zero-request enforcement with causal prevention

- Found: 2026-08-12 during connected popup and mutation acceptance.
- Minimal repro: a side effect can return a completed action while the launch-time proxy
  independently prevents the denied request; conversely a same-origin popup click can be
  intentionally rejected by the commit floor before any popup exists. The old harness
  required every zero-request case to say `prevented` and called floored popup actions
  allowed successes.
- Root cause: acceptance collapsed two independent security facts--action causality and
  network enforcement--and retained a product claim contradicted by the current floor.
- Fix: validate action outcomes against their exact causal class, always require denied
  application counters to remain zero, and label floored popup cases `not_started` rather
  than allowed. Granted non-popup frame and redirect flows still prove positive routing.
- Regression/evidence: deterministic outcome classification and the Chrome, Edge, and
  Linux containment counter matrices pass.
- Status: implemented; pre-freeze matrix passed.

## BB-149 - Real-site QA depended on consent and anti-automation landing pages

- Found: 2026-08-12 in public Windows Chrome/Edge QA.
- Minimal repro: YouTube redirects a clean isolated identity through a regional consent
  flow and Reddit can serve an automation challenge, making a read-only availability test
  measure account/challenge policy instead of Newton's browser control.
- Root cause: the suite chose volatile interactive landing pages for sites whose public
  logged-out access varies by region and automation policy.
- Fix: use the sites' public `robots.txt` endpoints for bounded text-mode reachability and
  keep full AX/action/screenshot coverage on RFC Editor, Wikipedia, Mercato di Bellina,
  W3C WAI, and Meta's public business ads surface. Receipts state the coverage mode; they
  do not imply authenticated access.
- Regression/evidence: all seven public sites pass Windows Chrome, Windows Edge, and
  pinned Linux CFT with zero session/identity residue.
- Status: implemented; pre-freeze matrix passed.

## BB-150 - The clean-tree release verifier could not launch pnpm on Windows

- Found: 2026-08-12 at the first immutable three-pass boundary.
- Minimal repro: invoke `node scripts/release-three-pass.mjs` on Windows with no inherited
  `npm_execpath`. The verifier directly spawned `pnpm.cmd`; Node 25 rejects that child
  process with `spawn EINVAL` before pass one begins.
- Root cause: the direct Node invocation path treated a Windows command shim as a native
  executable. The pnpm-invoked path was unaffected because it already ran pnpm's JavaScript
  entrypoint through `process.execPath`.
- Fix: one strict resolver now launches an exact regular pnpm JavaScript entrypoint through
  Node on Windows, retains the inherited exact entrypoint under pnpm, and uses the native
  command only on Unix.
- Regression/evidence: focused tests prove both launch paths and forbid a `.cmd` command;
  the direct-Node test explicitly suppresses the parent pnpm environment, and the final
  three-pass verifier is restarted from zero on the refrozen tree.
- Status: implemented; final immutable execution pending.

## BB-151 - Artifact reproducibility depended on repeated third-party site availability

- Found: 2026-08-12 during immutable pass two after an identical pass-one matrix.
- Minimal repro: run the complete release gate twice. Pass one reaches YouTube's public
  text endpoint; pass two times out there while Reddit, Mercato, W3C, Meta, both direct
  suites, cleanup, and the identical artifact remain healthy.
- Root cause: the three-pass artifact verifier reran every volatile public site, coupling
  Newton reproducibility to consent, challenge, routing, and availability policies owned
  by unrelated third parties.
- Fix: the seven-site matrix remains mandatory once on Windows Chrome, Windows Edge, and
  pinned Linux Chrome, with bounded failure and cleanup receipts. The three unchanged-tree
  repetitions cover deterministic checks, source direct-browser behavior, and the exact
  packed artifact only.
- Regression/evidence: release-wiring tests require real-site evidence to be declared
  separate and absent from the repeated script; the bounded preflight receipt records all
  three successful seven-site lanes.
- Status: implemented; final immutable execution pending.

## BB-152 - Windows CI rejected every root beneath its junction-backed temp directory

- Found: 2026-08-12 in pull-request Windows validation.
- Minimal repro: create a regular profile-store directory or hermetic eval root beneath a
  parent reached through a Windows junction. The leaf is a real directory, but its full
  canonical path differs from the lexical temp path, producing `profile_store_invalid` or
  `local write escaped hermetic root`.
- Root cause: leaf-link protection compared the complete lexical and canonical paths,
  thereby rejecting a safe operating-system ancestor reparse point as if the owned leaf
  itself were a link. Hermetic validation likewise mixed a lexical root with canonical
  report paths.
- Fix: require the leaf to remain a regular non-link directory whose canonical location is
  the exact basename under its canonical parent, store only that canonical root, and
  canonicalize the hermetic parent before creating descendants. A linked store leaf remains
  rejected.
- Regression/evidence: profile-store and eval tests create real Windows junction ancestors,
  prove normal operation and exact cleanup through them, and separately prove a linked
  store leaf is refused.
- Status: implemented; PR validation pending.

## BB-153 - Windows CI rejected safe files and cleanup beneath junction-backed ancestors

- Found: 2026-08-12 in the second pull-request Windows validation.
- Minimal repro: create a regular browser executable, opaque source profile, or guardian
  identity beneath the runner's junction-backed temp/workspace ancestor. Discovery and
  launch report the executable invalid, import reports the source invalid, and guardian
  cleanup leaves the otherwise proven identity behind.
- Root cause: the first junction correction covered profile-store and eval roots only.
  Three remaining boundaries still required the complete lexical path to equal its
  canonical path, conflating a trusted ancestor reparse point with a linked leaf.
- Fix: validate each leaf with `lstat`, canonicalize its parent, require the canonical
  leaf to be the exact basename beneath that parent, and retain existing file type,
  link-count, owner-marker, device/inode, and nonce checks. Opaque source facts are stored
  only with the canonical user-data root.
- Regression/evidence: browser discovery, Chromium launch, profile import, and guardian
  tests exercise real linked/junction ancestors; separate cases continue to reject
  linked executable, source, and store leaves. The identity CLI contract also requires
  closure verification against the canonical source root. The affected 38-test suite,
  complete 563-test suite, token budgets, and workspace strict typecheck pass locally.
- Status: implemented; PR validation pending.

## BB-154 - Linux validation retained Windows paths and racy socket/path assertions

- Found: 2026-08-12 while independently reproducing the pull-request Ubuntu test hang in
  a clean Node 24 Linux container.
- Minimal repro: run the complete test suite from `/work`. Two policy-proxy tests assert a
  remote client socket's `closed` property immediately after the server-owned proxy drain;
  one config test treats `C:/...` as absolute; and build parity searches for the unbounded
  substring `/work`, which matches ordinary `/worker` text in production output. The four
  failures leave failed-test network fixtures resident and make the Node process appear
  hung after printing its summary.
- Root cause: the tests mixed a server resource-ownership acknowledgement with the peer's
  later local close event, and embedded Windows/long-checkout assumptions in nominally
  cross-platform assertions.
- Fix: explicitly await the peer socket close event after authoritative proxy cleanup,
  construct config paths from the host temporary root, and require the workspace needle
  to end at a path separator.
- Regression/evidence: the exact full suite passes 563/563 with zero skips and exits
  normally in a clean Node 24 Linux container. GitHub's Windows, Ubuntu, and packed
  release lanes are required before merge.
- Status: implemented; PR validation pending.

## BB-155 - Driver parity builds raced concurrent core imports

- Found: 2026-08-12 during focused verification of the Linux CI corrections.
- Minimal repro: run the policy, config, and driver build-parity files in one Node test
  process. The parity test invokes two custom driver builds; each removes and rebuilds
  `packages/core/dist`, so a concurrent config import can fail with
  `ERR_MODULE_NOT_FOUND` during the deletion window.
- Root cause: the exported driver builder treated an isolated custom output build as a
  complete package build and mutated the shared core output every time.
- Fix: only the normal default-destination driver build refreshes core. Custom parity
  destinations compile against the already-built core and never mutate shared output.
- Regression/evidence: parity records the core entry's device, inode, and nanosecond
  modification time around both custom builds and requires all three to remain exact;
  the clean Linux full suite passes 563/563 with zero skips.
- Status: implemented; PR validation pending.

## BB-156 - First guarded release could not enter platform verification

- Found: 2026-08-12 in release workflow run `31656823021`; publication was skipped and
  neither GitHub Release nor npm package was created.
- Minimal repro: mount a runner-created `0700` Linux results root into the image's fixed
  UID 10001, or run the Windows three-pass verifier after setup-node exports an
  `npm_execpath` beneath its Node toolcache where pnpm is not installed.
- Root cause: the Linux workflow did not align container and mount ownership. The Windows
  resolver treated a stale inherited pnpm path as authoritative and never consulted the
  active `PNPM_HOME` installed by pnpm/action-setup.
- Fix: run the pinned Linux image as the exact host runner UID/GID, preserving non-root
  execution and a private runner-owned results directory. On Windows, use an existing
  exact inherited pnpm entrypoint when valid, otherwise resolve the exact regular
  `pnpm.cjs` adjacent to the active `PNPM_HOME`; explicit caller paths remain strict.
- Regression/evidence: workflow contract tests require UID/GID propagation and the pnpm
  resolver test reproduces the setup-node/pnpm-action directory layout with absent stale
  state. Explicit test inputs suppress both ambient pnpm paths so hosted-runner state
  cannot change fixture resolution. The corrected tagged workflow must pass both
  three-pass jobs before publication.
- Status: implemented; release verification pending.

## BB-157 - Windows live cleanup mixed two canonical path representations

- Found: 2026-08-12 in the corrected guarded release's first Windows pass, after all
  deterministic/package checks and real Chrome behavior succeeded.
- Minimal repro: run `direct-runtime-live.mjs` with `os.tmpdir()` expressed as a Windows
  8.3 path. The parent is captured with non-native `realpathSync`, while the owned child
  and cleanup check use `realpathSync.native`; exact parent comparison fails after the
  browser/session cleanup is already confirmed.
- Root cause: one ownership record mixed two Node canonicalization APIs.
- Fix: capture the temp parent with `realpathSync.native` just like creation and removal.
  No target, ownership, marker, device/inode, or deletion check is relaxed.
- Regression/evidence: the live-suite contract requires native canonicalization of the
  temp parent; the next tagged Windows release pass must prove real cleanup three times.
- Status: implemented; release verification pending.

## BB-158 - Operator login silently discarded exact-origin denial evidence

- Found: 2026-08-18 while reproducing an inert Google sign-in Next button with a
  persistent Newton identity and grants for `accounts.google.com`, `ads.google.com`, and
  `www.google.com`.
- Minimal repro: start `identity login`, enter the account personally, and activate Next.
  The policy proxy rejects ungranted destinations before an upstream connection, but the
  login command previously printed no reason or destination. A diagnostic run observed
  a denied `https://www.gstatic.com` attempt from the sign-in load; it also demonstrated
  why Newton must not guess a provider bundle, because Chrome background services
  independently attempted several unrelated Google API origins.
- Root cause: the proxy retained only aggregate reason counters. Its canonical parsed
  origin was discarded at the enforcement boundary, before CDP network diagnostics
  could observe the request.
- Fix: the proxy now emits each canonical denied origin once through a capped private
  callback. Only the operator `identity login` utility projects it as a typed
  `blocked_origin`/`origin_denied` JSON event. Paths, queries, headers, content, and
  credentials are never included; callback failure cannot change the 403 decision; and
  the live grant set is never widened.
- Regression/evidence: focused proxy tests prove exact-origin-only output, deduplication,
  zero upstream connections, callback-failure isolation, and no diagnostic field in the
  aggregate ledger. Login tests prove the closed receipt and duplicate suppression.
  Strict workspace typecheck, 29 focused tests, MCP build, and diff validation pass. A
  real contained Chrome run emitted the typed events and then confirmed process, proxy,
  and identity cleanup.
- Live confirmation: with `accounts.google.com`, `ads.google.com`, `www.google.com`, and
  `www.gstatic.com` granted, Google redirected the main frame to
  `https://accounts.google.ca/accounts/SetSID...`. Newton emitted the exact typed
  `blocked_origin`/`origin_denied` receipt for `https://accounts.google.ca`; the visible
  page showed `ERR_BLOCKED_BY_CLIENT` and `Connection failed (-111)`. This proves that
  failure was containment, not credentials or Cloud Identity licensing. Other Google
  service/font/analytics origins in the stream were not proven necessary and remain
  ungranted.
- Status: implemented and live-proven for exact-origin reporting. Navigation-versus-
  optional-background prioritization now uses a private CDP request classifier that adds
  only `main_frame_navigation`, `frame_navigation`, or `subresource` to a bounded receipt;
  the authenticated main-frame request event also records authoritative
  `ungranted_navigation` for the active action before a proxy-first failure can leave an
  inert, apparently successful click. Frame/subresource denials remain diagnostic-only.
  Public network entries retain only the closed request class and `origin_denied`
  decision. An operator approve/restart UI remains separate usability work. A
  provider-wide grant bundle is intentionally not a Newton default.

## BB-159 - Codex configuration could be switched to an unverified or protocol-disabled Newton build

- Found: 2026-08-18 after Codex was pointed from a working 0.4.5 package to the newer
  0.5.0 source entrypoint and then had to be reverted. Codex 0.147.0 had modern MCP
  support installed but its `mcp_2026_07_28` feature was disabled, and the server entry
  lacked `CODEX_MCP_PROTOCOL_VERSION=2026-07-28`, so Codex used its older protocol path
  and Newton's tools disappeared.
- Minimal repro: edit the Codex MCP table to any existing Newton entrypoint. The old
  installer validated only filesystem shape and wrote the table without starting the
  candidate or checking its tool catalog.
- Root cause: package version, client feature selection, protocol environment, and
  required tool discovery were not one installation transaction. An exact path prevented
  floating resolution but did not prove that Codex would invoke that binary with the
  protocol it implements. The first attempted verifier repeated the same mistake by
  testing the legacy `initialize` handshake; it was rejected during review and replaced.
- Fix: before a non-dry-run Codex install, Newton now launches the exact candidate with a
  bounded stateless `2026-07-28` discovery/tool-list exchange under a fresh isolated
  Newton configuration, requires the exact package version, all ten required
  `browser.*` tools, clean exit, and bounded output. Only a successful probe can reach
  the existing atomic config writer. The same write enables Codex's
  `mcp_2026_07_28` feature, pins `CODEX_MCP_PROTOCOL_VERSION` and
  `NEWTON_BROWSER_EXPECTED_VERSION`, and the server refuses a mismatched package at
  startup.
- Regression/evidence: installer tests cover complete modern discovery, exact version,
  complete tool catalog, protocol environment, feature activation, isolated probing,
  mismatch refusal, and verified atomic writes. The focused 39-test suite, strict
  typecheck, MCP build, and diff validation pass. The deterministic five-file 0.5.0
  artifact (`26b498047de3b1679e3f0af2cb8a9c0d020535021a7b2822e53bb8ae629946eb`)
  was installed to its versioned local directory; its live doctor confirmed private-CDP
  Chrome startup, containment-before-navigation, and cleanup. The active Codex table now
  resolves only that entrypoint, both version/protocol environment guards are present,
  `codex features list` reports `mcp_2026_07_28` true, and 20 already-running 0.4.5 MCP
  child processes were terminated with zero remaining.
- Status: superseded locally by immutable `0.5.1`. Its exact five-file artifact is
  installed under the versioned local root, Codex is transactionally pinned to that
  entrypoint and exact expected version, and installed `doctor --live` passed. Existing
  tasks retain their already-started 0.5.0 children until the application restarts; new
  tasks cannot accept those bytes as 0.5.1. Full release verification remains pending.

## BB-160 - Active MCP session was mistaken for an operator-visible browser

- Found: 2026-08-18 when an agent reported that Chrome was open solely because
  `browser.session.start` returned an active session, while the operator correctly saw no
  window.
- Root cause: production correctly defaults MCP sessions to headless Chromium and uses
  headful mode only for operator `identity login`, but the public tool description and
  operating skill did not state that distinction.
- Fix: the tool catalog now calls `browser.session.start` headless. README, MCP client,
  troubleshooting, and skill guidance explicitly forbid equating active state with a
  visible window and direct personal authentication to the separate headful login flow.
  No current-tab attachment or handoff surface was added.
- Regression/evidence: MCP contract/tool-catalog verification and skill validation must
  confirm the new description and absence of retired handoff/current-tab contracts.
- Status: implemented; MCP catalog, 576-test integrated suite, and connected direct-live
  suite pass on the 0.5.1 candidate.

## BB-161 - Persistent identity selection depended on conversational memory

- Found: 2026-08-18 after a signed-in identity worked across restarts only when an agent
  remembered and resupplied its opaque ID.
- Root cause: persistent identities and exclusive leases existed, but operator config
  contained no durable selection policy. Making one identity global would unnecessarily
  expose authenticated state to unrelated sites and serialize all concurrent sessions.
- Fix: add bounded operator-only `identityBindings`, each mapping one exact primary origin
  to one existing opaque identity. `identity bind`, `identity bindings`, and `identity
  unbind` manage them atomically. A binding applies only when a session omits
  `identityId`; an explicit ID wins, unrelated origins remain ephemeral, and the existing
  exclusive lease rejects concurrent reuse. Bound identities cannot be deleted until
  unbound. Bindings never widen the network grant.
- Regression/evidence: config tests cover strict shape, exact-origin matching, atomic
  preservation, replacement, removal, malformed values, and duplicate rejection. Host
  tests cover bound reuse, unrelated ephemeral isolation, browser-family selection,
  lease contention, and malformed binding rejection. Spawned CLI tests prove durable
  bind/list/unbind behavior. The installed 0.5.1 CLI bound the operator identity to the
  exact `accounts.google.com` and `ads.google.com` primary origins; unrelated origins
  remain ephemeral.
- Status: implemented and locally configured; application restart proof remains.

## BB-162 - Installed Newton Browser skill published removed 0.4.5 contracts

- Found: 2026-08-18 in the active Newton plugin cache. It instructed agents to use
  removed `instanceLabel`, `browser.session.finalize`, screenshot file/inline delivery,
  and 0.4.5 references while Codex was running Newton Browser 0.5.0.
- Root cause: the Newton Browser repository skill had moved to the modern contract, but
  the Newton plugin marketplace source and installed cache retained an older snapshot.
- Fix: synchronize the authoritative skill, both Newton plugin source copies, and the
  installed plugin cache to the compact 0.5.1 contract, including modern stateless MCP,
  ten tools, headless MCP sessions, headful operator login, exact-origin denial handling,
  and origin-scoped identity bindings.
- Regression/evidence: the skill validator passes for authoritative, marketplace, and
  installed copies; a cross-copy scan finds no removed contract tokens. The next plugin
  package refresh must retain the synchronized files rather than regenerating the stale
  snapshot.
- Status: source and installed cache synchronized and validator-clean; next plugin
  package/version refresh remains pending.

## BB-163 - Same-version local candidates could conceal stale installed bytes

- Found: 2026-08-18 after the installed 0.5.0 entrypoint and the corrected candidate
  reported the same package version while their compiled bytes differed.
- Root cause: the expected-version startup guard correctly rejected other versions, but
  semver had not advanced after material post-candidate remediation. A same-version
  overwrite would defeat the operator's ability to distinguish the two builds.
- Fix: advance the corrected candidate and every current contract reference to 0.5.1,
  build one deterministic five-file tarball, install it to a new versioned directory,
  and use the verified installer to pin Codex to that exact local entrypoint with
  `NEWTON_BROWSER_EXPECTED_VERSION=0.5.1`.
- Regression/evidence: build, strict typecheck, 576/576 tests, agent-cost limits, source
  Chrome direct-live (eight stages), seven public real-site surfaces including YouTube,
  Reddit, Mercato di Bellina, and Meta Ads, packed Chrome and Edge
  action/containment/cleanup,
  exact artifact SHA-256
  `4a214db96511c499daee1c7cf682f88413626e08290318bb655346d066e657c5`,
  transactional Codex probe/write, and installed live doctor all pass.
- Status: implemented locally. A Codex restart is required to retire active task-owned
  0.5.0 server children and load 0.5.1; Linux and three unchanged-tree release passes
  remain release gates, not local-usability blockers.

## BB-164 - Bound identities still required agents to repeat redirect grants

- Found: 2026-08-18 when a visible account flow redirected from the configured primary
  origin to a regional account origin and then to a separate account-management origin.
  The identity was already bound, but every worker still had to remember the opaque ID
  and reconstruct the approved redirect list. The browser displayed an opaque blocked
  page while the useful origin diagnostic existed only in the utility stream.
- Root cause: identity selection and network authorization were separate one-run inputs.
  Configuration could select a persistent identity but had no exact-primary-origin grant
  policy, and a prevented MCP action discarded the driver's authoritative main-frame
  denied-origin fact at the public result boundary.
- Fix: add bounded operator-owned `originGrants`, merge the matching reviewed origins
  automatically into MCP and visible-login sessions, and allow `identity login --origin`
  to select the bound identity without its opaque ID. A causally prevented main-frame
  navigation now returns only canonical `blockedOrigin` plus
  `requestClass:"main_frame_navigation"`; subresources and background requests cannot
  fabricate that signal, and no newly requested origin authorizes itself.
- Regression/evidence: strict config/CLI/host/login/driver/redaction/MCP tests cover
  matching, nonmatching, malformed, overflow, privacy, and propagation behavior. The
  complete 0.5.2 candidate passes build, typecheck, boundary validation, 583/583 tests,
  token budgets, eight-stage Windows Chrome direct-live, seven public production sites,
  and exact-packed Chrome and Edge action/containment/cleanup. Its five-file package is
  132,794 bytes with SHA-256
  `db83357367ba7bd47627cbd21ae5424d9eee1efcef9a233fd00972bf1afe6943`.
- Status: implemented, Windows-verified, and installed as immutable 0.5.2. Codex is pinned
  to that exact version; both primary policies are written, installed live doctor passes,
  and ID-less visible login proved automatic binding plus six exact grants before clean
  shutdown. One application restart remains to replace task-owned 0.5.1 MCP children.

## BB-165 - Newton's network boundary broke normal browser behavior systemically

- Found: 2026-08-18 through 2026-08-19 during visible Google account/login flows and
  public-site rendering. Valid regional redirects produced `ERR_BLOCKED_BY_CLIENT` and
  connection error `-111`; pages briefly signed in and then reverted; required styles,
  fonts, images, APIs, frames, and icon fonts were missing; controls could appear inert.
- Root cause: the product treated a modern browser session as a small exact-origin
  allowlist. The launch-time proxy, CDP Fetch interception, popup/worker denial machinery,
  and network-disabling Chromium flags rejected normal browser dependencies by design.
  Provider-specific grant bundles could only chase symptoms and would remain incomplete.
  Persistent page instrumentation and screenshot script/animation freezing added a
  separate fidelity risk even when network requests succeeded.
- Fix: remove the policy proxy, origin grants/config/CLI, Fetch interception, request
  denial, blocked-origin metadata, popup containment tickets, and network-altering launch
  flags. Use Chromium's normal network stack. Remove focus emulation, persistent mutation
  observers, and screenshot script/animation freezing. Keep isolated process/profile
  ownership, private CDP, guardian cleanup, trusted input, action verification, the
  credential/payment safety floor, and post-capture raster masking.
- Regression/evidence: public schemas reject the removed fields; build artifacts omit the
  removed modules; the real-site matrix requires usable video, community, commerce,
  advertising, reference, accessibility, and standards pages and rejects browser-generated
  blocked pages, connection failures, and raw icon ligatures. Deterministic, packed,
  Chrome/Edge, and three consecutive unchanged-tree release checks pass. The clean-profile
  community surface remains an honest external-site negative rather than an allowlist or
  product workaround.
- Status: implementation, documentation, and release gates complete. This entry
  supersedes BB-158 through BB-164 as current product behavior. Those entries remain
  historical records of the retired 0.5.1/0.5.2 architecture.

## BB-166 - Generic wait and selector assumptions broke dynamic production pages

- Found: 2026-08-19 while running the normal-network candidate against real video and
  commerce pages. `wait_for` could time out on an attached but non-visible element;
  responsive desktop/mobile duplicates made an otherwise exact selector ambiguous; and
  focus/scroll-driven rerenders could retire a selected input before a fill dispatched.
- Root cause: one visibility predicate was reused for every selector wait state, selector
  targeting counted hidden DOM duplicates as actionable ambiguity, and fill retained one
  backend node across pre-input focus and geometry preparation.
- Fix: model attached and visible separately; evaluate checked, unchecked, and value
  states against the resolved element; choose a selector only when exactly one visible
  match exists; and permit a bounded exact selector/semantic refresh only before any
  input is dispatched. Explicit stale refs are never healed automatically.
- Regression/evidence: deterministic tests cover every wait state, visible-vs-hidden
  duplicates, focus replacement, and scroll replacement. The real commerce search/fill
  and trusted-mask flow passes in Chrome after a retry-safe fresh observation, while the
  full Chrome and Edge seven-stage direct suites remain green.
- Status: fixed and verified in the 0.6.0 candidate.

## BB-167 - Agent guidance allowed a stale worktree browser to impersonate 0.6.0

- Found: 2026-08-19 when a visible Facebook login page rendered without its normal CSS
  despite the immutable 0.6.0 package using ordinary Chromium networking.
- Minimal repro: a Codex task invoked a worktree `apps/mcp-server/dist/index.js` directly
  with retired `--allow-origin` arguments. Its Chrome process contained the retired local
  proxy, background/component/sync disabling, site-process, and QUIC switches.
- Root cause: the skill described the correct 0.6.0 behavior but did not prohibit agents
  from substituting a source checkout, Codex worktree, global CLI, or older package for
  the configured immutable entrypoint. The advertised 0.3.17 cache was also empty while
  the fallback 0.3.13 cache retained 0.5.2 instructions.
- Fix: require every CLI workflow to use the exact entrypoint configured in
  `[mcp_servers.newton-browser]`, require version 0.6.0 before visible login, and forbid
  worktree/global/npx/older entrypoints plus all retired grant arguments. Synchronize the
  source skill and both installed cache versions.
- Regression/evidence: the skill contract test asserts the immutable-entrypoint rule and
  retired-option prohibition. The stale process tree was closed; a replacement visible
  login launched from the installed 0.6.0 package with no proxy or retired network flags.
- Status: fixed; installed skill caches synchronized byte-for-byte.

## BB-168 - Post-action network traffic was falsely reported as prevention

- Found: 2026-08-19 in two independent authenticated workflows: Google Ads account
  onboarding and Meta Developers application authorization.
- Minimal repro: dispatch a trusted click whose normal SPA behavior emits a POST. The
  driver sent mouse-down/up, observed the POST, returned `blocked`, and the host converted
  the already-dispatched action to `outcome:prevented,retrySafe:true`. Workers stopped the
  session, retried login, or changed control planes even though Newton had not prevented
  anything.
- Root cause: `isNetworkWrite` treated every non-GET/HEAD/OPTIONS request as a business
  write; post-action reconciliation confused observation with prevention; and the host
  accepted any driver `blocked` status as proof that no input had run.
- Fix: remove network-write action signals and every `post_action_*` blocking path. Keep
  network metadata in `browser.network`; directly observable navigation/dialog/download/
  target facts may verify a delivered action but never block it. A driver-level blocked
  result after admission is now `outcome_unknown,retrySafe:false`. Visible identity login
  treats operator window exit as normal completion only after exact runtime and lease
  cleanup succeeds. Agent guidance requires same-session observation before retry,
  teardown, or another authentication request.
- Regression/evidence: deterministic driver tests cover POST and GET traffic without
  action failure, host tests reject post-admission prevention, and identity-login tests
  require cleanup-confirmed window-close completion. The frozen 0.6.1 candidate passes
  471 deterministic tests plus the full Chrome and Edge source-live and exact-packed
  runtime matrices. Public-site QA covers video, commerce, advertising, reference,
  accessibility, and standards surfaces; Reddit remains a bounded external-site content
  negative rather than a Newton prevention or rendering failure.
- Status: fixed and verified in the 0.6.1 release candidate.

## BB-169 - Same-document ref retention permanently exhausted long-lived agent sessions

- Found: 2026-08-19 in an authenticated Meta Ads Manager draft after 95 serialized
  commands. `browser.observe` failed with `max_refs_exceeded`; a semantic click could not
  resolve a target, and a coordinate click dispatched but its post-action observation hit
  the same cap and truthfully returned `outcome_unknown`.
- Minimal repro: keep one document epoch alive while successive SPA snapshots expose more
  than 1,024 distinct backend nodes. The registry counts every active and terminal ref
  created since the document commit, although only the newest observation is useful.
- Root cause: `refIndex` was refreshed per observation but `TargetRegistry.refs` and
  `deadRefs` were only cleared by a top-level document commit. Invisible and filtered
  candidates were also registered before being discarded from output, consuming capacity
  without ever giving the agent a usable ref.
- Fix: start every interactive observation with a bounded ref cycle reset; retain only refs
  emitted by the current snapshot; discard invisible, filtered, duplicate, and otherwise
  non-emitted candidates. Missing old refs remain fail-closed as `stale_target`, stable
  surviving nodes recreate the same deterministic ref, and text observations remain
  ref-free so they can verify an uncertain result without altering the interactive cycle.
- Regression/evidence: deterministic registry tests cover active/terminal release,
  stale-old-ref behavior, and candidate discard. Driver tests run changing SPA snapshots
  through a deliberately tiny ref cap, prove stable current refs and bounded counts, and
  prove text observation preserves the current ref. The complete suite passes 475/475.
  Chrome and Edge each replace 260 controls through four same-document generations,
  observe 250 nodes per cycle, continue cross-origin navigation, and clean to zero residue.
  Exact-packed Chrome and Edge pass from the deterministic 117,455-byte artifact with
  SHA-256 `f936f3363d410817ffb9e6323f5990ec2d7f88f7b540b0aa81a295e1cd0ed549`.
- Status: fixed and verified in the 0.6.2 release candidate.

## BB-170 - A session-owned authentication tab stranded control on the opener

- Found: 2026-08-20 in an authenticated Google Ads manager-link flow on 0.6.2. Preview
  opened a separate `Confirm it's you` page. The confirmation click returned
  `input_release_unacknowledged`; Newton kept observing the opener, Chrome displayed
  `Debugger paused in another tab`, and a coordinate click on that browser-chrome banner
  timed out and poisoned the opener as `renderer_unresponsive`. The manager-link Send
  action was never dispatched.
- Root cause: browser-session page auto-attach intercepted the provisional `about:blank`
  popup and ran setup/activation before Chromium performed the opener-requested
  navigation. That could strand the provisional page behind Chrome's debugger banner.
  The driver also had no active-page context, so implicit page commands stayed on the
  opener, and cross-session target delivery could occur after the click's first action
  signal window. Browser chrome is not part of a page target, so a coordinate click could
  never repair that state.
- Fix: replace browser-session page auto-attach with browser target discovery. Record an
  exact provisional target without attaching, configuring, or activating it. Only after
  the same target commits to an HTTP(S) URL and its opener belongs to this Newton session
  does Newton attach, configure, activate, and build its fresh page registry. Implicit
  page-domain CDP and trusted input route through the active page session; exact post-input
  snapshots reconcile a committed target that crosses the action-signal boundary. Closing
  the secondary restores/rebuilds the opener. An explicitly attached waiting page is
  resumed before setup. Setup failure closes the exact incoming page and capacity remains
  bounded.
- Regression/evidence: deterministic tests prove zero attach/setup/activation commands for
  a provisional blank target, commit-gated activation, implicit-vs-browser CDP routing,
  resume-before-enable ordering, active-page registry isolation, inactive event rejection,
  exact opener restoration, setup-failure close, and click fence/settle/reconciliation
  ordering. Real Chrome and Edge each open, observe, and click a secondary page, close it,
  verify the opener through the same MCP session, continue cross-origin navigation, and
  clean to zero residue.
- Status: fixed and source/Chrome/Edge/exact-packed verified in the 0.6.3 candidate; final
  consecutive release receipts are the remaining external gate.

## BB-171 - Windows Edge relaunch discarded inherited private CDP pipe handles

- Found: 2026-08-20 while running the BB-170 live matrix in Edge. The owned runtime failed
  at `protocol_readiness` with no browser stderr or profile/policy error, while Chrome
  passed the identical private-pipe flow.
- Root cause: Windows Edge can relaunch through its compatibility layer and lose inherited
  file descriptors, including Newton's private CDP pipe. Microsoft's Playwright Chromium
  launcher documents the same Edge behavior and uses
  `--edge-skip-compat-layer-relaunch` to keep the original process and descriptors.
- Fix: add that one family-specific switch only for Edge on Windows. Chrome and non-Windows
  Edge launch arguments remain unchanged; Newton did not add TCP debugging or a fallback
  control plane.
- Regression/evidence: launch-argument tests prove the flag is present only for Windows
  Edge. A real installed Edge then passes process readiness, private CDP, secondary-page
  control, opener restoration, cross-origin navigation, exact shutdown, and temp cleanup.
- Status: fixed and source/Chrome/Edge/exact-packed verified in the 0.6.3 candidate; final
  consecutive release receipts are the remaining external gate.

## BB-172 - A hard MCP-client restart stranded a bound identity behind a stale lease

- Found: 2026-08-21 after the operator fully restarted Codex to replace 0.6.2 task-local
  MCP hosts with 0.6.3. `browser.status` correctly reported 0.6.3 idle, but the first
  `browser.session.start` for the exact `https://ads.google.com` binding returned only
  `owned_browser_runtime_failed`. The configured Google identity retained the old lease
  while no Newton session existed; the disposable live doctor passed because it used a
  fresh ephemeral identity.
- Root cause: the detached guardian normally removes a persistent lease after host loss,
  but a client-wide process-tree shutdown can terminate the host, guardian, and Chromium
  together before the guardian's filesystem cleanup runs. Recovery existed only as an
  operator CLI and conservatively required every same-family browser on the machine to be
  closed. Normal Chrome windows therefore made the supported recovery path unnecessarily
  disruptive, while runtime lease acquisition flattened the precise busy phase to a
  generic error. The first source-live recovery attempt also found a second Windows edge
  case: unrelated process command lines may legitimately contain CR/LF characters. The
  initial process-table parser treated those rows as globally malformed, so recovery could
  be refused merely because an unrelated Codex or PowerShell process was running.
- Fix: before launching a persistent identity, make one automatic exact recovery attempt.
  The recorded host PID must be absent; no live process may descend from it; no Chromium
  command line may name the exact Newton identity root; and browser lock artifacts must be
  absent. The fixed process-table commands never receive the identity path, receipts never
  expose process arguments, and unrelated Chrome/Edge windows are ignored. A live owner
  remains `configured_identity_busy`; ambiguous closure becomes
  `configured_identity_recovery_unavailable`; malformed/quarantine failure becomes
  `configured_identity_recovery_failed`. A cross-host acquisition race is also mapped to
  the typed busy result. Bounded multiline command lines are parsed as process evidence;
  NULs, oversize fields, malformed rows, missing Chromium command lines, live owners,
  descendants, exact profile use, and browser lock artifacts still fail closed.
- Regression/evidence: deterministic process-table cases cover an unrelated browser,
  exact identity-path ownership, recorded owner, descendants, missing command lines,
  malformed/cyclic tables, and private-path non-disclosure. Configured-host cases cover
  successful one-shot recovery, all three typed failure classes, zero launch on refusal,
  and a cross-host race. The real-browser direct-runtime gate now deliberately creates a
  stale bound persistent lease before every Chrome and Edge run and requires automatic
  recovery before start/observe/action/cleanup.
- Status: deterministic and Chrome/Edge source-live verified for 0.6.4, including automatic
  recovery with unrelated ordinary Chrome processes present and exact cleanup. Packed and
  three-pass frozen-candidate verification are the remaining release gates.

## BB-173 - Combined session-start observation failures did not identify the invalid shape

- Found: 2026-08-21 in the same worker recovery. Two start attempts that described a
  “full observe” returned MCP `-32602 invalid_arguments`; only a later minimal start
  reached the actual stale-lease failure.
- Root cause: the strict modern contract correctly required `observe` to be an object, but
  the tool description did not show the nesting and the invalid-argument response erased
  whether the mode was bare or the nested observation object was malformed.
- Fix: keep one strict shape with no legacy alias. The catalog now states
  `observe: { mode: "full", format: "compact" }`, and invalid starts return one of two
  bounded reasons: `start_observe_object_required` or `start_observe_object_invalid`.
- Regression/evidence: MCP contract tests cover both rejected shapes and ensure validation
  happens before session creation; the repo, installed, and plugin-source skills show the
  same canonical nested example.
- Status: deterministic, catalog-budget, and source-live verified for 0.6.4. Packed and
  three-pass frozen-candidate verification are the remaining release gates.
# Replacement foundation regressions (2026-09-07)

These fixes are in the injected replacement candidate unless explicitly noted. They do
not certify retirement of the old default runtime or completion of the full audit.

| Defect / reproducible trigger | Root cause and fix | Regression evidence |
| --- | --- | --- |
| Crash a copy child while staging on Windows, then recover its transaction | Number-valued filesystem inode identity loses precision; recovery now uses bigint stats and exact bigint comparisons | `test/profile-transaction-recovery.test.mjs`, actual child exit 77 |
| Start two authenticated workers concurrently from one published source | A competing store mutex can block release after a successful copy; retain the lease capability, wait for lock removal, retry only pre-operation store acquisition | Deterministic contention/uncertain-result tests in `test/profile-transaction-recovery.test.mjs`; concurrent Chrome/Edge source QA |
| Fill a ref inside a cross-site iframe immediately after startup | Child frame-tree roots can omit parent ID and attachment setup can still be pending; preserve known route-parent metadata and await registered attachment work under the deadline | `foundation-engine-chrome.json`, `foundation-engine-edge.json`; independent checks of both iframe field values |
| Bootstrap the real MV3 adapter | Top-level await prevents the service worker from starting; register listeners synchronously and perform digest initialization asynchronously | Packed native tab QA |
| Connect immediately after native hello | Hello could precede listening/rendezvous publication; an explicit native-ready handshake now fences use | Packed independent-client tab QA |
| Detach arrives during claim revocation | Premature removal could allow a new claim before old detach completed; revoking/quarantined states retain authority until reconciliation completes | Claim race tests and native disconnect/update QA |
# Astra takeover regressions (2026-09-08)

- Sensitive target inspection eagerly read `.value` before suppressing its return value,
  including screenshot-mask inspection. The access is now gated by sensitivity first.
  `packages/driver/test/target-inspection.test.mjs` executes the real inspection function
  against a getter oracle: both refusal and masking cases failed with one read before
  the fix and pass with zero reads after it.
- Same-process frame selectors searched the route root repeatedly. The live
  `test/engine-regressions/frame-selector-scope.test.mjs` reproduced ambiguous parent and
  missing child fields. Resolver now obtains each child document through its frame owner;
  both fields fill correctly. PageDirectory supplies the authoritative parent/route facts.
- Sequences stopped after actions with no requested postcondition and reused old document
  stamps across navigation. Ordinary click/press now report not_requested rather than
  fabricated success or uncertainty about an unrequested assertion; later steps retain
  the admitted page but obtain its current document. Negative postconditions identify
  stoppedAt. Two new `engine-foundation.test.mjs` tests failed before and pass after.
- Wait parsing accepted timeout-only, state-only and contradictory target bags. Strict
  parser and JSON schema now require a meaningful predicate, one complete target strategy
  and exact value-state pairing. `command-foundation.test.mjs` covers invalid and valid
  requests, including empty expected values.

- Hidden borrowed tabs stalled on mouse moves and wheel dispatch; new hidden headed tabs
  also acknowledged but discarded clicks before first paint. Repro: two inactive fixture
  tabs through the real native adapter, then hover, checkbox click and container scroll.
  Chromium's [input queue](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/platform/widget/input/main_thread_event_queue.cc)
  aligns moves to rendering frames with a five-second fallback;
  [Overlay.enable](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/core/inspector/inspector_overlay_agent.cc)
  enables unbuffered debugger input without showing an overlay.
  [Wheel dispatch](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/devtools/protocol/input_handler.cc)
  waits for a visual-state callback. Fix: enable that domain, observe a hidden document's
  viewport once before pointer input, and request a viewport observation concurrently
  with each hidden wheel. No activation, visibility emulation, injected page mutations,
  or repeated input. Exactly one pending internal viewport observation per page; verified
  offsets decide scroll completion even if another tab's modal delays the screenshot.
  `packages/driver/test/hidden-input.test.mjs` covers navigation during preparation,
  visible-page zero capture, and verified scrolls despite unresolved optional capture.
  `scripts/verify-tab-foundation.mjs` now passes headed/headless with trusted event oracles,
  zero visibility transitions, retained prompt after detach and real update/rollback.
  These are candidate fixes; full real-site adapter parity and release acceptance remain.
- The former post-detach prompt oracle falsely treated a new Page handler as inheriting
  an already open dialog. Chromium's
  [Page handler](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/devtools/protocol/page_handler.cc)
  keeps the callback in handlers enabled when the dialog opens. The test now establishes
  its independent observer beforehand, then dismisses the preserved prompt only after
  both workers stop. No production dialog auto-dismiss was added to make QA pass.
- Duplicate row buttons lost their association, checkbox string tristates disappeared,
  and partial field feedback omitted related error text. The shared AX control projector
  now preserves bounded ancestor context, normalizes true/false/mixed and follows explicit
  error relationships. Missing/empty scope are distinct and scope-incompatible deltas
  reset. `control-reader.test.mjs` (independent Luna tests) and the live MCP
  `control-context.test.mjs` verify these cases, including real LayoutTableRow roles.
- A main element under a hidden ancestor was incorrectly treated as visible document
  content. The bounded reader checks ancestors before accessing descendant text; normal
  reads fall back to visible body content, while explicitly scoped hidden reads stay
  empty. Getter-oracle and live tests cover this. Scoped child-frame snapshots retain
  immutable content and reject continuation after document changes.
- Fixed byte deductions could leave a 2048-byte control read empty or let optional output
  overflow its actual action envelope. Reader projection now uses the same escaped MCP
  result serializer as final output. `output-budget.test.mjs` verifies exact/one-byte-below
  boundaries and image accounting; live MCP verifies useful scoped controls and edited
  field validation at the minimum budget without losing published refs.
- Offscreen pointer targets could not be clicked. A native scroll preparation is now
  followed by fresh geometry, and all preparation is counted in dispatch. Its regression
  uncovered a second bug after nonzero scrolling: viewport quads were passed directly to
  `DOM.getNodeForLocation`, whose Chromium implementation expects document coordinates.
  The route-root scroll offset is now added only for that hit test; native mouse input
  retains viewport coordinates. `pointer-actions.test.mjs` verifies offscreen, clipped,
  covered and iframe targets; the packed native adapter test now includes offscreen input.

### Astra online navigation and observation regression (2026-09-08)

- Repro: frozen `astra-packed-probes-v4.json`, Wikipedia result click, then controls and
  document read. Direct source diagnosis showed `stale_target` after acknowledged click,
  followed by `cdp_message_too_large` from unbounded `Accessibility.getFullAXTree` and
  unavailable subsequent reads. The transport's 4 MiB bound was not raised.
- Root causes: a navigation replaced the document between read-only condition probes;
  the controls reader fetched unrelated article text/layout nodes before bounding output.
  Bounded AX traversal now caps branch work and prunes control/text layout leaves;
  semantic lookup uses renderer-side role/name queries. CDP depth and query semantics:
  https://chromedevtools.github.io/devtools-protocol/tot/Accessibility/ . Arbitrarily wide
  nodes and enormous individual AX properties remain a transport-size hardening gap.
- Regression: `ax-snapshot.test.mjs` verifies bounded depth/requests, no text-layout
  expansion and direct scope; `navigation-probe.test.mjs` verifies read retry only across
  generation changes, with unchanged-document failures preserved. Live source evidence
  `navigation-diagnosis.json` verifies the observed article URL and Countess of Lovelace
  body text, no protocol failure, and maximum AX response bytes. Not packed acceptance.
- A still-parsing page could be cached as complete empty text. The reader now reports
  loading internally and waits on the actual lifecycle/DOM transition before snapshotting.
  Deterministic loading-prefix/cache assertions are in those tests and
  `document-chunk.test.mjs`. The latter also verifies hidden-main fallback and removal of
  HTML indentation noise while preserving preformatted whitespace.
- QA defect: protocol success was treated as action success. Earlier v2/v3 pass reports
  ignored rejected uppercase `ENTER` actions. The audit records exact false positives;
  those reports are superseded, pending corrected runner verification.

### Oversized observation isolation and deep control discoverability

- A 5 MiB AX name deterministically exceeded the 4 MiB frame ceiling and destroyed all
  later CDP work. The pipe now drains only positively correlated oversized read responses
  with a recognized initial response ID; it does not accumulate the discarded payload or
  increase the ceiling. Oversized events/mutations/unknown responses remain terminal.
  `cdp-pipe.test.ts` covers split/coalesced frames, following replies, terminal cases and
  EOF while draining. Real `oversized-observation.test.mjs` verifies a document read and
  a subsequent navigation after the oversized AX response.
- Native adapter `post(result)` rejection was outside the operation's rejection handler.
  A native message-size failure could therefore withhold its reply until timeout. The
  response chain now catches serialization/post failures and returns a bounded error;
  if that error cannot be posted it disconnects that owner's claims. Adapter-specific
  oversized-response regression remains to be added; ordinary native fixture passes.
- Frozen packed v5 failed to return GitHub's deeply nested issue filter after bounded
  breadth traversal consumed its work budget. Scarce editable roles now use renderer-side
  queries plus bounded ancestor retrieval. Primary-landmark link queries prevent global
  navigation from crowding issue/article links out of compact observations. Unit AX
  tests cover deep-field and primary-link retrieval; `github-diagnosis.json` is source
  live evidence for the requested query in the actual URL and visible issue links.

### Popup lifecycle and optional-read deadline isolation

- Actual owned popup test initially never received attachment: target auto-attachment
  on a renderer does not discover its top-level popup. Owned private connections now
  discover and explicitly attach their new pages; borrowed connections do not gain
  browser-level capabilities. `popup-ownership.test.mjs` verifies separate targeting,
  unchanged parent selection, opener metadata, and observed URL/title.
- A self-closing popup withheld its Page.enable reply, stranding the pending attachment
  and parent observation. Target destruction/detachment now cancels the exact pending
  page attachment and fences subsequent initialization; late replies cannot recreate it.
  The same real-browser regression verifies transient closure leaves the parent usable.
- Read cancellation previously waited for the underlying operation, causing optional
  observation timeout to quarantine the session and rewrite an acknowledged click as
  timed_out. Read-only operations now race cancellation; input acknowledgements retain
  their separate reconciliation behavior. The engine preserves finished action facts
  when only optional observation expires. `engine-foundation.test.mjs` proves a verified
  effect, unavailable/timed_out observation, next-command progress, and no late replay.
- Native oversized-response regression is now covered by
  `test/tab-adapter-response.test.mjs`: the actual bundled worker returns
  native_message_limit and accepts the next command on the same claim.

### Structured records, isolated DOM reads and compact deltas

- The former record projection only wrapped controls, losing table spans, blank cells
  and header associations. Native extraction now preserves cell identities and grid
  occupancy, uses actual table row order, and checks identities before/after reads.
  `table-grid.test.mjs`, `table-grid-adversarial.test.mjs` and live
  `structured-records.test.mjs` verify spans, blanks, explicit/scoped headers, link
  destinations, small budgets, form states and actionable refs. Luna reproduced a
  self-referencing header incorrectly marked resolved; grid validation now rejects it.
- Main-world DOM wrappers could invoke application overrides during nominally read-only
  extraction. Resolved nodes now use isolated per-frame/document native wrappers.
  `document-reader.test.mjs` deliberately overrides getAttribute to mutate a visible
  heading; reads preserve the original heading. Eight independent deterministic
  readonly-world tests cover cache, routes, generations, failure retry and late replies.
  The discarded V8 throwOnSideEffect experiment rejected ordinary legitimate DOM reads;
  it is not enabled for document/table extraction.
- Deltas formerly repeated all records, and nested form ref changes looked like content
  changes. Deltas now omit unchanged content while separately refreshing all unchanged
  actionable refs and ordering. Full reset is used when smaller. A baseline lookup also
  previously happened after inserting/evicting the new snapshot; retained older baselines
  are now obtained first. `record-delta.test.mjs` verifies reconstruction, nested refs,
  byte reduction and eviction. Whole suite `astra-suite-v6.log`: 606/606 pass.

### DOM invalidation after navigation commit

- Packed online v7 correctly failed Wikipedia's click receipt even though the article
  had opened. Captured live trace (`navigation-race-7.log`) shows frameNavigated at
  1451 ms, DOM.documentUpdated at 1456 and 1657 ms, then DOM.describeNode rejects
  `Could not find node with given id` at 1661 ms. Navigation generation alone could
  not detect that later invalidation of frontend DOM IDs.
- Waits now capture a same-page DOM revision as well as document generation. Proven
  invalidation retries only the read probe, preserving acknowledged input. Unchanged
  failures and other-page invalidations still fail honestly. Two new deterministic
  `navigation-probe.test.mjs` cases cover positive and negative behavior. The source
  diagnostic observed a recovered error with completed click and verified article
  (`navigation-race-11.log`; its old zero-error diagnostic assertion is historical).
- Frozen packed v8 (7ae6df89623963cf91622fbfdaf895987ba4bea621427067119a09dc914eaa1a)
  passes Wikipedia, GitHub issue filtering, W3C document continuation with actual
  receipts and effects checked (`astra-packed-probes-v8.json`, 27 calls). Complete
  source suite `astra-suite-v7.log`: 614 passed, no failure/cancellation/skip/todo.

### Restored file selection and owned resize; remaining update failure

- Replacement action schema/executor omitted `set_files` and `resize`. Both are now
  strict typed actions. `resize-files.test.mjs` exercises real MCP responsive layouts,
  accepted filenames, hidden native inputs, application-cleared selections, wrong/missing
  targets and a native alert opened by file selection. Borrowed resize refuses before
  any wire/input operation. File selection uses DOM.setFileInputFiles, not DOM assignment.
- Local validator retains open handles and checks path/file identity before dispatch.
  Initial validator incorrectly rejected valid Windows forward-slash/case variants;
  review reproduced the rejection and Luna corrected normalization. Eight filesystem
  regressions and six independent integrated action tests pass, including replacement
  and cancellation before dispatch, non-multiple rejection and uncertain post-input reads.
- Complete suite `astra-suite-v8.log`: 625 passed, zero failures/cancellations/skips;
  Luna's later six action tests were also independently rerun successfully.
- Packed v9: b39dff7640bf7722a61be7a2bf18962a5bd1daa5b1c0829d26b314a02408e0d3,
  279297 bytes. Adapter headless `astra-adapter-v9b.log` and headed
  `astra-adapter-headed-v9.log` pass actual file selection, independent DOM effect checks,
  existing input/modal behavior, update and forced rollback.
- OPEN release blocker: initial `astra-adapter-v9.log` passed action/oracle checks but
  failed reload and rollback with adapter_bootstrap_recovery_required. Subsequent passes
  do not close it. Coordinator now retains both underlying causes in AggregateError;
  `tab-foundation.test.mjs` proves diagnostic preservation. Original causes were discarded,
  so no root cause is claimed yet. Next investigation must correlate reload with a new
  native bootstrap rather than assume an immediately usable setup-page context.

## Native readiness, discovery and pending accounting (2026-09-08)

- Repro: the private listener could publish before receiving extension hello; early
  native EOF during startup could strand a discoverable or unresolved startup.
  Root cause: publication followed listener readiness rather than validated peer
  readiness. Broker now races closure, validates hello, writes a private staged
  advertisement and atomically renames only after readiness. Three deterministic
  startup tests prove hello gating, malformed hello rejection and EOF cleanup.
- Repro: 65 unanswered requests were admitted once their transport writes completed.
  Root cause: in-flight accounting decremented on write acknowledgement. Broker now
  tracks request IDs until the exact owner receives a response; duplicate IDs and
  capacity overflow retire that connection. Two regressions prove 64 unanswered
  capacity, slot reuse after a response, duplicate rejection and one owner close.
- Discovery/setup formerly reported configuration rather than actual readiness.
  Both now use the shared native client and bounded live inventory without claims;
  tests prove unavailable configuration, safe error normalization and escaped 8 KiB
  output limits. Tab claims use this same client and check required capabilities.
- A second hello or untyped response could otherwise corrupt client expectations.
  Shared client now rejects both; adversarial tests cover these alongside endpoint
  restriction, identity mismatch, reverse responses, disconnect and timeout policy.
- Evidence: `astra-suite-v10.log` 648/648 pass, no skipped or cancelled tests;
  typecheck passes. `astra-pack-v12.log` freezes SHA256
  84ce9788e14a8839439d7311c74649ed7cf68f51c33c7be1298f2aa0e035923a.
  Full production setup/reload identity and release acceptance remain open.
- Packed v12 headed adapter passed at 08:38:32 UTC (`astra-adapter-headed-v12.log`),
  including concurrent ownership, live actions, code update and forced rollback.
- Additional source-only defect after v12: malformed response results were coerced
  to `{}`, allowing missing/null/scalar/array payloads to look like acknowledgements.
  Conflicting result/error fields were also ambiguous. Strict envelope validation
  now retires the connection; five deterministic regression cases pass. The full
  focused native group is 22/22 and typecheck passes. Repack before attributing this
  final validation change to an artifact.

## Same-profile development update continuity (2026-09-08)

- A fresh epoch plus matching code digest can identify the wrong browser when several
  profiles share one extension installation. The former QA-only directory assumption
  is replaced by a random exact marker proved through the selected browser's tabs API.
- Live feasibility rejected two assumptions: chrome.tabs.create can return while URL
  is pending (`astra-update-binding-diagnosis.log`, pending=true, committed=false),
  and chrome.runtime.reload removes extension-owned marker pages (new-peer inventory
  contained no update page in `astra-update-binding-commit.log`). The final marker is
  an inactive about:blank fragment with no page script. Preparation waits on tab events
  and a current-tab read, with explicit removal/deadline errors.
- `native-reconnect.test.mjs` deterministically exercises another live profile before
  a later matching advertisement, cancellation of unanswered proof, and deadline.
  Three tests pass. Reconnect is event driven and retains only the selected live peer.
- `astra-update-control-v14.log` exposed attach_failed on the internal blank marker.
  Smoke now claims an authorized normal tab, reads its document root, and releases;
  it never navigates or repeats site input. Actual headless and headed v15 runs pass
  same-installation two-profile exclusion, update, fresh claim/DOM smoke and rollback.
- V15 SHA256 9c6af01c974cd61791ff32d6d25e30e4e0ca612fbf5bc85344a071ef000583e7,
  283648 bytes. Native client/control are packed; the optional extension is built from
  source in these tests. Public installation/recovery and release acceptance remain open.
- Luna deterministically found that a failed post-create tab read left a marker that
  made the next preparation busy. Preparation now reuses one exact committed marker
  for the same ticket, including through a fresh binding instance; another ticket is
  still refused. The regression proves one creation and exact cleanup. Eleven binding
  tests pass with three reconnect tests and the actual-worker response test.
- Final current source suite `astra-suite-v12.log`: 668 passed, zero failures,
  cancellations, skips or todos, 27580.6089 ms. Typecheck passes.

## Packaged optional installation and discovery (2026-09-08)

- Previously the optional worker was compiled with a per-test native host name and
  rebuilt from source during adapter QA. The archive now contains exact worker/manifest/
  setup assets. Native host names derive from extension ID, removing per-install code
  compilation. Actual packed CLI preparation preserves worker bytes and stable identity.
- Public prepare/setup/status now exist; setup registers the exact Windows Chrome host.
  Directory metadata and hashes reject partial/tampered roots, symlinks and expanded
  manifest capabilities. Seven filesystem regressions pass, including simultaneous setup.
- Native unregister used substring matching and could accept a different manifest path
  with the owned path as a prefix. It now parses and compares the exact registration value.
- Default-host existing discovery now reads installed advertisements, requires explicit
  connection selection when needed, and bounds multiple profile results to 8 KiB after
  escaping. Two live peer identities survive the deterministic truncation test.
- V20 packed CLI/default-host/adapter QA passes in `astra-public-setup-v20.log`; package
  hash e7445c26ed5903050528c83c3535e2d1b0b1e17563114d862d82749c5294a158.
  Public durable update/recovery, idempotent native installation, Linux support and final
  release acceptance remain open; internal update/rollback QA does not close those gaps.
- Full suite `astra-suite-v13.log`: 676/676 pass, 28191.7261 ms, no skipped/cancelled
  tests. Later `native-registration-path.test.mjs` independently proves exact equality,
  prefix/foreign-path rejection, and rejection of multiple registry values; this final
  parser refinement is after the frozen v20 package. Typecheck and boundary checks pass.

## Immutable native runtime and setup publication (2026-09-08)

- Repeated setup wrote directly into an existing runtime build, including its executable
  while Chrome could be using it. The installer now creates complete staged builds with
  entry/runtime hashes and reuses only verified immutable builds. Seven deterministic
  inert-file tests cover inode/mtime stability, changed source isolation, different entry
  builds, concurrent install, tamper/partial rejection, symlinks, bounds and stage cleanup.
- Launcher executable plus verification record are now published as one directory. New
  launcher code gets a distinct installed path instead of overwriting a running executable.
  The root ownership record also precedes any installation mutation.
- Actual simultaneous setup on Windows exposed EPERM replacing launcher.json in v23.
  Root cause: competing identical pointer publication was treated as unconditional rename
  success/failure. Publisher now observes the actual desired JSON and accepts only the
  identical completed effect. A different value remains rejected; no retry sleep.
  `native-publication.test.mjs` deterministically covers both collision outcomes and
  no rewrite for already matching metadata. Source now fsyncs its staged JSON.
- V24 packaged Chrome QA passes simultaneous first/repeated setup while the native host
  is running, verifies unchanged runtime inode/mtime, then completes browser actions and
  update/rollback across two profiles. `astra-native-concurrent-v24.log` / package SHA256
  1b1154470f5e2c86305278cf0f83931c29f1cef9fca8dacf65cd42301cab4222.
  Durable different-version update ownership, public recovery and Linux remain unfinished.
- V25 repeated concurrent setup failed native_file_changed because repeated inherited
  ACL application could change ctime during hash verification. A direct Windows repro
  (`astra-native-acl-proof.json`) records unchanged bytes/mtime but changed ctime. ACL
  application is now confined to the unpublished ownership stage. Live regression checks
  require inode, mtime and ctime to remain unchanged on repeated running-host setup.
- Three actual-launcher-source tests prove bounded metadata/runtime verification,
  symlink rejection and pinned runtime/environment without executing fixture binaries.
- OPEN: v26 hover timed out before dispatch at the unchanged 2500 ms action deadline.
  `astra-native-concurrent-v26.log` is retained. V27 later passed but does not explain
  the failure. Bounded opt-in native command diagnostics now capture correlation and
  timing without command payloads; a privacy regression verifies the field allowlist.
- Current source suite `astra-suite-v15.log`: 691/691 pass, no skipped/cancelled tests,
  29221.4051 ms. The live hover failure remains open despite these passing source tests.
- Frozen v28 is 304261 bytes, SHA256
  45138d3057f5b39c4ca55d5d2842cf6fb7bde354c71edb16fbc3b20ab580c7ec.
  Headed packed concurrent-setup/action/update QA passes at 09:46:24 UTC in
  `astra-native-headed-v28.log`. The earlier unexplained hover timeout remains open.

### Installation-wide update ownership and crash persistence (2026-09-08)

- Gap: browser-local tab ownership cannot serialize two updaters sharing one installed
  extension directory. An in-memory update state also loses rollback bytes and proof
  state when its worker exits. The public update feature remains unfinished.
- Added kernel-owned installation exclusion and a bounded journal containing both code
  snapshots, ticket, digests and explicit write-ahead publication/verification phases.
  Failed journal publication prevents further writes through that handle; reopening
  revalidates disk evidence. A new update cannot replace unfinished recovery evidence.
- `installation-lock.test.mjs` proves exact child crash releases ownership.
  `installation-lock-adversarial.test.mjs` independently covers aliases, independent
  directories, invalid roots, repeated release and unrelated pipe clients.
  `adapter-update-journal.test.mjs` covers interrupted publication/rollback reopening,
  phase ordering, queued writes at close and corrupt snapshot rejection without a
  leaked lock. Combined Windows run: 11 passed, 0 failed, 242.7068 ms.
- Limits: these primitives are not yet wired into the public update path. Linux kernel
  behavior and Windows power-loss durability are unverified. No new packed/live QA is
  attributed to these source-only changes; v28 remains the latest frozen package.
- Full source verification: `astra-suite-v16.log`, 702/702 pass, no skipped/cancelled
  tests, 29093.0524 ms. Typecheck and boundary check pass.

### Durable transaction and public command composition (2026-09-08)

- Added `adapter-update-transaction.ts`, public update/recover CLI paths and explicit
  updating/recovery-required status. Metadata commits after verified bootstrap and
  fresh-claim DOM smoke, so updating worker.js no longer leaves installation.json stale.
  Recovery validates the installation identity/static assets and permits only the
  two recorded worker digests. Unknown code is never overwritten as a guessed rollback.
- Repro/root cause: exit between durable commit and marker cleanup left a live old
  ticket. Starting another transaction previously could overwrite that ticket before
  cleanup. New updates clean the old marker first and preserve its record on failure.
  Missing-marker cleanup is idempotent; foreign/ambiguous markers still fail.
- Parent-rerun `adapter-update-transaction-adversarial.test.mjs`: 7 pass, 688.0225 ms.
  Covers success, rollback, interrupted recovery, exclusion, committed no-replay recovery,
  old-ticket preservation and unknown-code rejection. `update-binding-adversarial.test.mjs`
  passes 11 tests including repeated already-absent cleanup and foreign-marker rejection.
- Recovery controls require existing marker proof after publication has begun; they do
  not create replacement proof in a different profile. Packed/public/live evidence is
  being gathered separately; these injected controls do not establish that acceptance.
- Frozen v30 package: 313945 bytes, SHA256
  83fe0b2645a73ba59e0b184199f426cf313c76197e5654eb27ac1eb3e8590c7e.
  `astra-pack-v30.log` passes. Actual headless Chromium in
  `astra-native-update-v30.log` passes public CLI update and ready metadata status,
  live forced rollback through the packed durable transaction, wrong-profile marker
  rejection and public already-committed recovery (2026-09-08T10:10:13.637Z).
  Interrupted recovery remains a distinct live check; this does not establish release
  acceptance or close the older unexplained v26 hover timeout.
- Expanded unchanged-v30 live run `astra-native-recovery-v30.log` passes at
  2026-09-08T10:12:03.406Z: forced failure of both update and rollback bootstrap
  verification leaves durable recovery evidence; public wrong-profile recovery leaves
  its exact bytes unchanged; original-profile public recovery verifies rollback and
  restores ready status. This is a real browser failure/recovery flow, but the trigger
  is injected bootstrap mismatch rather than killing the updater process.
- Full source suite `astra-suite-v17.log`: 714/714 passed, 31766.743 ms, no skipped or
  cancelled tests. Typecheck and boundary check pass.
- Actual process-kill acceptance `astra-native-kill-v30.log` passes at
  2026-09-08T10:14:10.824Z using unchanged packed v30. Disposable
  `scripts/foundation-update-client.mjs` runs the packed transaction through actual
  worker.js publication, then pauses at the reload call. Parent verifies published
  journal/code and updating status, kills only that known child, verifies recovery_required,
  then public recovery verifies previous code and ready status. No updater cleanup runs.
  The suspension hook is confined to the QA wrapper; production has no fault flags.
- `adapter-cli-update.test.mjs`: four parent-rerun tests pass, 225.2131 ms, covering
  argument rejection without config mutation and absent/locked/pending status. This is
  additional focused verification after the 714-test suite, not a new full-suite count.

### Borrowed popup attribution and routing (2026-09-08)

- Repro: click a fixture's window.open button through native input in an owned background
  tab, then list its pages. V31 left the popup unclaimed. `astra-native-popup-v31d.log`
  records Chrome tab IDs/opener metadata and CDP target/opener evidence: tabs.openerTabId
  points to the setup tab, while CDP's opener is the actual background source page.
  This is an attribution defect, not a reason for sleeps or wider timeouts.
- Use Chrome's webNavigation.onCreatedNavigationTarget sourceTabId for the ownership
  decision: https://developer.chrome.com/docs/extensions/reference/api/webNavigation#event-onCreatedNavigationTarget
  The initial manifest gains webNavigation; no request interception or website scripts
  are added. Unknown/unowned sources cannot confer ownership.
- TabClaims reserves a child before attachment yields and revokes late attachment if
  the opener was released. Native page-family routing uses each page's claim token and
  isolates nested debugger routes; PageExecutor consumes scoped page events without
  granting borrowed browser-wide target discovery. Initial popup events are buffered.
- V32 package 316197 bytes, SHA256
  7bfc9c82cd527c71b5f976c44efaeb2008fa4a6b3998b00e3114ca6b343b8ba5.
  `astra-native-popup-v32.log` passes at 2026-09-08T10:26:49.171Z with two independently
  owned popups, native child edits, foreign claim rejection and existing update/recovery
  cases. V31's first run used a wrong QA tool name; v31b/c/d retain the actual attribution
  failure. Expanded independent popup-effect and full-suite evidence are separate checks.
- A separate race reproduced in `astra-native-popup-oracle-v32b.log`: the popup was
  claimed, and native Page.enable was already pending before the root AX response, but
  synchronous pages.list omitted it. PageExecutor.pages now awaits known attachment
  promises under the existing read deadline; host/MCP await that result. No sleep,
  network-idle wait or timeout increase was added. Two deterministic gated tests in
  `page-list-attachment.test.mjs` prove completed attachment inclusion and closed-popup
  cancellation without stalling/removing the parent (2 pass, 164.0981 ms).
- The first expanded oracle run (`astra-native-popup-oracle-v32.log`) stalled because
  QA read a child while its parent modal intentionally remained open. The exact owned
  browser was stopped, allowing normal QA finally/unregister/temp cleanup; the temp
  root was verified absent. QA now dismisses the preserved modal through its original
  observer before reading child effects and bounds those reads. This was a harness
  ordering defect, not a passing popup oracle or a production modal fix.
- Full suite before the page-list race fix: `astra-suite-v18.log`, 729/729 pass,
  31327.5171 ms, no skips/cancellations; boundary check passes. Later race-fix evidence
  must not be inferred from this earlier full-suite result.
- V33 package: 316279 bytes, SHA256
  5de7de18460ad1d74824a3737c74c182c6c06f4c367f0d34d3e3feddb4005871.
  `astra-pack-v33.log` passes. `astra-native-popup-v33.log` passes at
  2026-09-08T10:33:49.202Z with independent post-release popup value oracles, stable
  selected parents, foreign popup claim refusal, and the existing public update,
  verified rollback, wrong-profile recovery and updater-process-kill recovery checks.
- Current full source suite `astra-suite-v19.log`: 731/731 passed, 29743.9784 ms,
  no skips/cancellations/failures. Typecheck and boundary check pass.

### Explicit existing-browser new-tab creation (2026-09-08)

- Missing capability: existing mode required the caller to supply an already existing
  tab ID. Added explicit new_tab session target and native create_tab capability, using
  inactive blank creation, ownership attachment, then ordinary shared-engine navigation.
  Existing-tab claims still do not navigate; default session mode stays standalone.
- New capacity reservations cover in-flight creations. Disconnect/update quiescence
  wait for pending creation cleanup. Failed creation never deletes an intervening
  foreign claim. `tab-create-claims.test.mjs`: five independently reviewed/rerun tests
  pass, 107.0375 ms. `existing-new-tab-host.test.mjs`: two tests pass, proving invalid
  targets fail before connecting and attachment precedes normalized navigation.
- V34: 317084 bytes, SHA256
  88c51f8851801a754f1fb5d59f5283a1faae5587c4fcace298577dd3a52ddb1f.
  Packed live `astra-native-new-tab-v34.log` passes at 2026-09-08T10:40:12.117Z with
  two independent new-tab sessions, native edits, foreign claim rejection, post-release
  browser-side value checks, popup tests and the existing update/recovery suite.
- Full source suite `astra-suite-v20.log`: 738/738 passed, 29162.0551 ms, no failures,
  cancellations, skips or todos. Typecheck and boundary check pass.

### Popup feedback without a prerequisite listing call (2026-09-08)

- Missing feedback forced the model to list pages after opening a popup. The executor
  now keeps one page baseline per command context, including sequences, and attaches
  newly observed owned page summaries to action observations. Known attachments settle
  within the existing command deadline; no arbitrary readiness sleep or extra read.
- Feedback fits the actual encoded receipt budget. Candidate metadata is bounded and
  omitted candidates are explicit. Dropping local controls alone does not set the
  more-candidates flag. The selected page remains unchanged.
- Packed v35 live `astra-native-popup-direct-v35.log` passes at
  2026-09-08T10:46:48.219Z: child edit uses the prior receipt's pageId before listing,
  followed by independent post-release edit oracles and the existing lifecycle suite.
  V35 is 317916 bytes, SHA256
  ebb2a7b057f1a218e205a792e828f56b0c4e2080828945b5991fe3f61c8b393c.
- Separate defect: failed create_tab cleanup rejected competing claims but inventory
  reported claimed=false while removal was pending. isClaimed now includes that closing
  reservation. Deterministic gated `tab-create-cleanup.test.mjs` passes (109.5151 ms).
  It verifies unavailable status and exclusion during removal, then release afterward.
- Current v36 is 317966 bytes, SHA256
  91ac855b3326ebe360356238c4ec6697a2cc67c529959e42ac2683b1dc61cd5c.
  `astra-native-popup-feedback-v36.log` passes at 2026-09-08T10:48:08.001Z with direct
  receipt-based popup input and independent effects, plus prior lifecycle/update checks.
- Four independently reviewed/rerun projection tests pass in
  `packages/driver/test/action-new-pages.test.mjs` (301.9633 ms): unchanged pages,
  metadata/candidate bounds, escaped-byte budget and truncation flags, cancellation.
  The seeded baseline/local-reader stub is isolated projection evidence; actual native
  input/baseline behavior is verified separately by the packed browser test.
- Full suite `astra-suite-v21.log`: 743/743 pass, 29927.9328 ms, no failures,
  cancellations, skips or todos. Typecheck and boundary check pass.
# Screenshot image response inherited text ceiling — candidate fixed

The v48 model-directed MDN task returned output_budget for a default screenshot,
forcing two clipped captures. Root cause: parser, catalog and session queue capped
base64 image responses at the same64KiB as text. Screenshot-specific ENGINE_LIMITS
now default2MiB/max4MiB; exact final-envelope checks and raster limits remain.
`engine-screenshot-options.test.mjs` covers100KB payload delivery, explicit small
budget refusal, invalid limits and unchanged text ceiling. Combined regression
3/3 pass in astra-image-budget-regressions.log. Live source MDN image reviewed in
astra-mdn-image-budget.png;36KB capture confirms integration but is not an oversized
repro. Candidate v49 packed, no full release acceptance claim. Image optimization
and full-page capture correctness remain open.
# Hydrated documentation code disappeared — open-shadow candidate fixed

v49 interactive MDN task read surrounding prose but omitted syntax and examples.
Live native diagnostics show five MDN-CODE-EXAMPLE open shadow roots each with PRE,
and zero ordinary document PREs. Root cause: document reader descended childNodes
only. It now traverses rendered open-shadow children and unflattened slot assignment,
retaining work/output bounds and exclusions. Actual Chrome fixture verifies nested
code/whitespace, slot once/fallback and exclusion of unassigned/hidden/input text.
Three document regression tests pass in astra-shadow-document.log. Live source MDN
read includes fetch(resource) and new Request examples (astra-mdn-code-fixed.json).
Closed roots and scoped shadow-host ancestry remain separate open work.
# Scoped reads bypassed shadow-host exclusion — candidate fixed

Deterministic actual-Chrome repro scopes an inner element under an aria-hidden
shadow host. The former parentElement-only document walk returns excluded-host-secret;
the current walk returns empty/excluded. Ancestry now crosses assigned slots and
shadow hosts within existing limits. Frame membership uses the same ancestry rather
than contains(), rejecting the excluded descendant and accepting a visible shadow
descendant. Four document tests pass (astra-scoped-shadow-document.log), including
the old/new comparison and native side-effect-checked frame predicate. Closed-root
discovery and unrendered explicitly scoped light DOM still need coverage.
# Explicit scope included unrendered component content — candidate fixed

Real Chrome old/new repro shows unassigned light-DOM text exposed by explicit scope
despite ordinary composed traversal omitting it. Scope and frame inclusion now reject
unassigned children of open shadow hosts and replaced slot fallback. Assigned content
remains readable. Native assignedNodes requires omitting Chromium's debug side-effect
checker on FRAME_SCOPE_FUNCTION; objects still resolve in Newton's isolated world.
Fixture overrides the page's assignedNodes to throw and verifies isolated native
reads succeed. Seven tests pass in astra-unassigned-shadow-document-c.log. Closed
shadow content discovery is not implemented by this change.
# Full-page native scrollbar transition — bounded recapture candidate

Native full-page screenshot changes749→764 viewport width on the real regression,
including at scrollY0. A second native capture is stable764→764 and renders the
offscreen marker. Production now discards the first unstable image and permits one
fresh full-page attempt with the original deadline, fresh masks/clip, unchanged frame
membership and no pending attachment. Repeated instability still refuses, with no
capture ID published. Viewport captures do not retry. Focused7/7 pass including
actual bottom-marker pixels; cancellation/navigation/pending-frame fault tests added
for full integration run v31. This does not repair Chromium's scrollbar behavior.
# Packed borrowed full-page capture stalls — open

v50 viewport adapter harness passes. Adding a fullPage screenshot through the same
public packed client before prompt opening produces timed_out; trace ends with
Page.captureScreenshot sent and no response before deadline. Evidence:
astra-adapter-full-page-v50.log. Native hidden-tab full-page behavior needs isolation.
Do not infer success from standalone809-test green or the prior viewport-only adapter
pass. Extended assertion remains in foundation-tab-client/verify-tab-foundation.
# Navigation committed during optional action feedback — candidate refresh

Observed in packed v49 MDN task: click acknowledged and destination read succeeds,
but action observation is stale_target. Candidate observeAfterAction refreshes once
only if that exact error coincides with a root document-generation advance. It reads
the same page with the original context/budget; input is never repeated. Deterministic
generation-transition tests cover success and no retry for unrelated errors, unchanged
documents or second instability (astra-navigation-feedback.log). Actual live feedback
improvement remains to verify; this is not a timing/latency acceptance claim.
# Text wait ignored visible UI outside main — candidate fixed

MDN search result existed in AX feedback but wait_for text timed out5,032ms. Wait
used document reader main/article root preference, excluding the search dialog.
Page-wide waits now read bounded body content; focused document reads retain main.
Real Chrome header/hidden exclusion regression passes. Fresh same-site wait completes
63.4366ms (astra-mdn-wait-fixed.json/.log). This does not resolve long-body text beyond
the bounded read or hidden-frame owner coverage. Navigation feedback on that flow
still returns zero controls during destination load; generation refresh alone is not
a complete feedback-loop fix.
# Existing-browser add-on stayed asleep while Chrome ran — fixed in 0.7.3

Observed 2026-09-29 and 2026-10-01 on macOS Chrome: adapter status reported
adapter_unavailable while Chrome was open; opening and closing any tab made it ready.
Root cause: the MV3 worker registered no runtime.onStartup listener and no listener for
ordinary browsing, so Chrome did not start it at launch, and a worker that lost its
native port idled out until a tab was created or removed. The worker now listens to
runtime.onStartup, runtime.onInstalled, tabs.onActivated and tabs.onUpdated; the manifest
is unchanged, so adapter update applies it. Regression: tab-adapter-response "adapter
worker starts with the browser and on tab activity". Applied with adapter update on the
operator's Chrome 2026-10-02 (state updated, then ready). A live check of Chrome stopping
the idle worker and the next tab switch reconnecting it remains to record.
# Claude Code had no installer target — added in 0.7.3

Claude Code configuration was manual. install claude-code verifies the candidate over
stateless 2026-07-28 discovery, then registers a user-scope entry through claude mcp
add-json (conflict without --force, remove then add with it). Regression: install.test
"Claude Code install registers one user-scope server". Applied on macOS 2026-10-02;
claude mcp get reported the 0.7.3 server connected, and current Claude Code connects to
the stateless server without a shim.
# macOS key input stalled the whole browser — fixed in 0.7.4

Observed 2026-10-03 in installed 0.7.3 with Codex and Claude Code on macOS Chrome 154: a
select on a native menu-list, and plain key presses into a text input, left every later
read timing out until the session closed. A sample of the browser process showed its main
thread inside routeKeyEquivalent, NSWindow performKeyEquivalent and NSMenu _enableItems.
Raw CDP isolated it: a rawKeyDown with any nativeVirtualKeyCode (the Windows code we sent,
or the real macOS code) took seconds and blocked browser-level commands; without the
field each key took 0-3 ms. macOS key events now omit it (native input and live view).
Separately, a second select on a focused control within the type-ahead window searched
both labels at once; select now blurs a focused select first. Regressions:
native-input "macOS key events carry no native key code" and final-push-batch-01
consecutive selects followed by a read (timed_out on 0.7.3).
# A page stuck parsing timed out start and navigate — fixed in 0.7.4

Observed 2026-10-03 on the-internet.herokuapp.com/dynamic_controls: its head script
foundation.js never answered, the body never parsed, and start, navigate and observe each
waited for DOMContentLoaded for the whole budget, then failed; start closed the session.
The parse wait is now bounded and the committed page returns with loading:true. A page
that never commits still times out. Regression: final-push-batch-01 "a committed page
stalled behind a head script returns as loading" (timed_out on 0.7.3).
# A text query missed links past the 128-link sample — fixed in 0.7.4

Observed 2026-10-03 on Wikipedia's World Wide Web article: observe with query text
WorldWideWeb returned no nodes. The main landmark has 1,789 links and the first match is
#176; the query filtered a sample capped at 128. Matching names now take the bounded
slots first. Regression: ax-snapshot "a text query reaches a matching main link past the
128-link bound". Closed shadow roots in document.read remain unread and are not yet
reported as incomplete.
# A frame removed during attachment blocked targets and screenshots — fixed in 0.7.5

Observed 2026-10-03 on a live hosted storefront and its local theme preview: selector
hovers returned search_incomplete and screenshots evidence_unavailable, most often right
after a navigate. A cross-site app frame attached as its own target and was removed about
5 ms later; Chromium dropped the replies to its setup commands, so the attachment never
settled and every target search and capture waited on it. A detach now settles it.
Screenshots also wait for frame churn to stop and retry within the budget, and say which
condition failed when they cannot. Regression: storefront-pages "frames that attach and
vanish do not block targets or screenshots" (fails on 0.7.4).
# Coordinates went stale on any animation; covered targets said target_moved — fixed in 0.7.5

Same QA: move with a fresh header capture returned stale_target because the homepage
slideshow changed pixels far from the point; the whole capture had to match. Now 32 px
tile digests around the point must match. A selector hover that later returned
target_moved was covered by the store's signup popup; it now returns target_covered with
coveredBy naming the form. The header mega-menu <summary> (Chromium role
DisclosureTriangle) was missing from observe and from role targets; it is now a button
with expanded. A role target hung on a hidden 0x0 cart-sync frame, whose AX query
never answers: unrendered child frames are skipped and an unanswered frame is reported as
search_incomplete. Regressions: storefront-pages summary, covered and coordinate tests.
# Closed shadow roots were omitted from document.read — fixed in 0.7.5

Observation audit: closed-shadow text was missing while document.read reported complete. Native
DOM.performSearch for `:host > *` reaches the top-level children of every shadow root;
when that count exceeds the open-root children page script can count, the reader fetches
those children (at most 256; more leaves the read incomplete) and follows each one's
closed root. Pages without closed roots pay one search (measured 23-154 ms total read on
Wikipedia, Amazon, GitHub, YouTube and the storefront). A closed root holding only text, with no
element child, is not detected. Regression: storefront-pages "document reads include
closed shadow roots" (fails on 0.7.4).
# Hover opened nothing in a Linux runner — fixed in 0.7.6

Observed 2026-10-03 in an embedding's Linux container on 0.7.5: hover on a storefront's
header menu acknowledged and left it closed, while the same command opened it on macOS.
The theme opens the menu on hover only when `(pointer: fine)` matches; the container's
headless Chrome has no pointing device and reported `pointer: none` and `hover: none`, so
the site made the menu click-only. Owned launches now pass Blink pointer and hover types
for a mouse. Regression: chromium-process launch args, and storefront-pages asserts the
page sees a fine pointer with hover (meaningful on hosts without a mouse).
# Background borrowed tabs: role targets, menu items, rendered rows and click_at — fixed in 0.7.16

Observed 2026-10-07 driving an ad platform's management app in an operator's own browser
(existing mode, background tab), about 590 calls: stale_target 22x, search_incomplete 16x.
Four causes, each reproduced on that app and on example.com in a hidden tab:
1. Chromium answers a pending `Accessibility.queryAXTree` only when another accessibility
   read arrives after it (no frames run in a hidden tab). A single role-target query never
   answered (search_incomplete after 2.5 s, even on example.com); observe's eleven parallel
   role queries all answered except the last, which it waited out on every call. A
   `getPartialAXTree` of one node sent right after each batch releases them and answers
   itself: semantic targets 2.5 s -> 8-19 ms, observe 2.6 s -> 0.13 s.
2. Open menu items render at the end of the body, past observe's expansion bound; menuitem
   and option are now queried directly like buttons.
3. The app built its table rows only on a rendered frame. In a hidden tab the DOM lacked rows
   a screenshot showed (any capture renders a frame), so wait_for text timed out and document
   reads omitted the table. Reads and wait checks render one viewport frame first (bounded
   1.5 s, JPEG, pixels discarded).
4. A full-page capture with captureBeyondViewport resized the page even when it already fit;
   the app relaid out its toolbar for the resize (a button dropped, its neighbour shifted
   left), so the capture showed a layout the page did not keep and click_at near it was
   refused. Pages that fit are captured without it: 6/6 points accepted vs 3/6.
Also added wait_for text with state hidden (wait for a progress message to go away) and a
step `detail` naming why click_at refused. Regression: engine-regressions/hidden-borrowed-tab
(owned browser, second tab hides the page, connection marked borrowed).
# session.start hid existing mode and the new_tab target from models — fixed in 0.7.17

Observed 2026-10-07 in a desktop agent client: the published `browser.session.start` schema was a
root `oneOf` of three shapes (owned; existing + tab; existing + new_tab). The client cannot show a
root `oneOf`, so it merged the branches and kept the first value of each shared key: `mode` became
the constant "owned" and `target` only the tab shape, and the tool description's "target kind
new_tab" matched nothing a model could send. Agents fell back to the signed-out owned browser or to
claiming an operator's tab. Separately, the argument explanation picked a branch by `mode` alone; two
branches share "existing", so a new_tab call missing `instanceId` was explained against the tab shape
("target.url not allowed; allowed: kind, tabId, instanceId"), sending the model away from the right
shape. The published schema is now one object (`mode` enum owned/existing, `target` a oneOf of the
tab and new_tab shapes, every other key once); the full schema still validates and explains, and
branches that share a discriminator are narrowed by the nested `kind` before explaining. Regression:
mcp-contract "session.start publishes one object that shows existing mode and the new_tab target".
# Discovery read incomplete because of a dead native host's connection file — fixed in 0.7.18

Observed 2026-10-07 on macOS Chrome: `browser.existing.discover` returned one tab with
`incomplete: true`. The connections directory held two advertisements: the live native host's and
one from Sep 28 whose process (and socket) no longer existed, left behind when that host exited
without closing. Every discovery probed it, the probe was rejected and the result was marked
incomplete; `session.start` in existing mode without a `connectionId` saw two candidates and refused
with `browser_connection_required`. Listing the advertisements now removes those whose recorded pid
no longer exists (ESRCH); a live or unverifiable one is kept. Regression: existing-discovery "an
advertisement left by a native host that is gone is removed, not reported as an incomplete probe".
# An existing-browser ID given as sourceId opened a signed-out profile — fixed in 0.7.19

Observed 2026-10-07: an agent that could not find mode `existing` passed the `connectionId` from
`browser.existing.discover` as an owned `sourceId`. The ID is a valid source name, so the call created
a new, empty login source and opened a signed-out headless browser (Shopify and Klaviyo login pages,
a CAPTCHA) rather than failing. Owned mode now refuses a `sourceId` shaped like a `connectionId`
(`existing_` + 24 hex) or an `instanceId` (UUID) before any browser starts. Regression:
existing-discovery "an existing-browser connectionId or instanceId given as an owned sourceId is refused".

# A click on a download link saved nothing — fixed in 0.7.20

Observed 2026-10-07: a hosted worker clicked a public file host's download link. The click was
acknowledged, but headless Chromium refuses downloads unless a client allows them, and no tool reported
whether a download happened or where it went, so no original file could be retrieved. Owned sessions now
allow downloads into the session's own folder, `browser.downloads` lists each with its state and bytes,
and an embedding host copies a completed file out with `downloadFile`. Regression:
engine-regressions/downloads "a download link saves the file into the session, listed for the model and
readable by the host".

# Upload buttons with several hidden file inputs could not take files — fixed after 0.7.21

Observed 2026-10-21 in an ad platform's image dialog: the page kept one hidden file input per picker
instance, so `input[type=file]` and every narrower selector returned `ambiguous` or `not_found`, and a
ref to the visible "Upload from computer" button returned `target_not_editable`. `set_files` now accepts
a button-like trigger or label and resolves the file input it stands for (the label's control, else the
only enabled file input in the nearest enclosing element that has any), refusing two at the same level
as `ambiguous`. Regression: engine-regressions/resize-files "owned resize and file selection verify
actual renderer effects through MCP" (button in a dialog with a sibling hidden input; twin inputs).

# An embedded app frame stayed blank in a background tab — fixed after 0.7.22

Observed 2026-10-19/26 in existing mode on an admin page that embeds a cross-site app frame, in a session's
own background tab: the host chrome and its navigation rendered, the app frame stayed white in every
screenshot for 10+ s. Live probe (source build, the operator's Chrome): the frame had its own renderer
route and a complete DOM (document.read returned the app's text), but `requestAnimationFrame` never fired
in it, all 17 of its CSS animations stayed at currentTime 0 (a modal backdrop's fade-in held at opacity 0),
and screenshots 5, 11 and 24 s after load showed the frame white. A captured screenshot of the root page
renders only the root renderer; a tiny screencast on the root, and capture or screencast on the frame's own
session (refused), did not run the frame either. Cause: Chrome runs no frames for a hidden tab, and an
out-of-process frame is only drawn and animated by its own frames. Fix: while a session holds a borrowed
tab, the engine enables CDP focus emulation on it, which counts as a capturer and renders the tab as shown
(visibilityState visible, frames running) without activating it; detaching drops it. The adapter forwards
`Emulation.setFocusEmulationEnabled`; an older adapter refuses it and the hidden-tab fallbacks
(renderHidden, observed captures) still apply. Regression: engine-regressions/background-tab-rendering
(cross-site app frame revealed after ten frames, with and without the method; headless Chrome runs no
frames in a background tab either, so the control reproduces the stall).

# Pointer input inside a cross-site app frame missed or was refused — fixed after 0.7.22

Observed 2026-10-26 in existing mode (own background tab) on the same embedded-app page: a click by ref
on a control inside the app frame returned `target_covered` (coveredBy `div`), and `click_at` on it was
acknowledged but changed nothing. Live probes in the operator's Chrome:
1. Local fixture (host on one site, app frame on another, background tab): click by ref on a button in
   the frame landed (input on the frame's own session); `click_at` at the same button's screenshot point
   was acknowledged and nothing happened. The root-session press is routed into an out-of-process frame
   by viz hit-test data, which a frame that never painted (hidden tab) does not have. Fix: click_at/move
   find the frame under the point (DOM.getNodeForLocation on each renderer root, frame owner, owner's
   content box) and dispatch in that frame's session at frame coordinates. Live after the fix: the
   click_at lands (counter 1 → 2).
2. The app page: observe listed the app's modal ("Meet ...", role dialog) first; the refusal was correct,
   the modal's backdrop covers the page. In the hidden tab its fade-in was held at opacity 0, so the
   screenshot was white and the cover looked spurious (see the blank-frame entry above). coveredBy now
   names an open modal dialog of the hit element's document when the hit is its backdrop.
Regression: engine-regressions/frame-point-input (headless background tab without focus emulation; the
press is asserted on the frame's route at frame coordinates; a modal's backdrop names the dialog). Before
the fix the click_at test failed: the button was never pressed.

# A theme editor's preview frame could not be scrolled — fixed after 0.7.22

Observed 2026-10-19 in existing mode (own background tab) in a theme editor: `scroll` with target
`iframe` returned `ambiguous`, and clicking a section in the editor sidebar (click and click_at) did not
move the preview. Live probes (source build, the operator's Chrome, read-only): the admin page holds the
editor in a cross-site frame, which holds the store preview in another cross-site frame plus two hidden
0x0 preview frames (so `iframe[src*=store-host]` was still ambiguous; the visible one has a title and
`src=about:blank`). The preview document does not scroll: its inner `div.page-wrapper` does (814/6840 px).
A scroll on a frame element wheeled at the element in the parent renderer and measured the element's own
scrollTop, so it could never report the preview moving. A sidebar click was acknowledged and the preview
stayed at 0 after 4 s: the preview scrolls smoothly on animation frames, which a background tab does not
run (fixed by keeping the borrowed tab rendering, entry above). Fix: a frame element target scrolls inside
that frame, `at` scrolls at a screenshot point in the frame under it (the same frame descent as click_at),
and both measure the window plus every scroller around the element under the point. Live after the fix:
target `iframe[title="Online store preview"]` scrolled the preview wrapper 0 → 600 px (met, 79 ms); on a
local two-site fixture in the operator's Chrome both the frame target and `at` reported met (0 → 300 →
600). Regression: engine-regressions/frame-scroll and background-tab-rendering ("a sidebar click scrolls a
cross-site preview").

# Keyboard QA could not tell which element had focus — added after 0.7.22

Requested 2026-10-26 during keyboard/accessibility QA in existing mode: after pressing Tab there was no
way to learn which element had focus or whether a focus ring showed (page script evaluation was asked
for and stays outside the model API). `browser.observe` mode `focus` now returns the focused leaf (the
resolver's existing frame and shadow-root descent, without the actionable/sensitive refusals), its ref,
`:focus-visible`, and the computed outline and box shadow. Live (source build, the operator's Chrome,
public storefront, background tab with the old adapter): four Tabs read link → link → nothing (focus left
the document) → link, each with focusVisible true and a 2px solid outline. Regression:
engine-regressions/focus-read (input, link with a focus-visible outline, closed shadow root, box-shadow
ring, cross-site frame; the returned ref is clickable).

# Network reads missed embedded-frame requests (and all requests in existing mode) — fixed after 0.7.22

Observed 2026-10-26: network reads did not show an embedded app frame's requests. Live probe (source
build, the operator's Chrome, local host page with a cross-site frame): `networkRecords` returned
`collecting: started` and no entries at all; the adapter answered `unsupported_method` to `Network.enable`
on the page route and on the frame's route (`Network.getResponseBody` was refused too). In owned mode the
frame's later requests were recorded but its first ones were not: a frame's renderer session is attached
without waiting (waitForDebuggerOnStart false), so its boot `fetch` ran before `Network.enable` reached
it; entries also did not say which frame made them. Fix: the adapter forwards `Network.enable`,
`Network.getResponseBody` and `Runtime.runIfWaitingForDebugger` and advertises `resume_targets`; while
network is recorded, auto-attached frames start paused and are resumed once their domains are enabled
(also when that fails; paused workers are resumed at once); entries from a frame other than the page's
main frame carry its origin as `frame` (a frame's own document request, made before the frame is known,
by its URL's origin). Regression: engine-regressions/network-frames (host fetch without frame; the frame's
document, boot fetch and click fetch with its origin; a frame added after recording started keeps its boot
fetch). Before the fix the boot fetch was missing. Not verified live in existing mode: the operator's
installed adapter predates these methods and updating it would release every claimed tab.

# The tab adapter refused commands the engine sends in existing mode — fixed after 0.7.22

Found 2026-10-26 while probing the embedded-app page: every observe in existing mode logged
`unsupported_method` for `Runtime.getProperties` and `Runtime.releaseObjectGroup`, so covering layers
(`observation.cover`) and script-driven clickables were never discovered there (the error is caught and
the observation looks complete). Comparing the driver's commands with the adapter's allowlist also showed
`Runtime.enable`/`Log.enable` (console collection silently empty) and `Input.setInterceptDrags`/
`Input.dispatchDragEvent` (`drag` fails) refused. The adapter now forwards them. Regression:
tab-foundation "the adapter forwards every command a borrowed session sends" (failed before: first
refusal `Runtime.getProperties`).

# Uploads from a background tab turned every row red — cause reproduced, fixed by the rendering fix

Observed 2026-10-19 in existing mode on a media-library "Upload images" dialog: `set_files` reported the
8 files attached and the dialog's compression step listed them, but after "Upload all" every row turned
red with no error text. Not reproduced on the live account (it would upload to a client). Local fixture in
the operator's Chrome, own background tab, files set through the adapter (DOM.setFileInputFiles): with the
engine reading between steps, every API an upload widget uses worked hidden — File.arrayBuffer,
FileReader, createImageBitmap, img.decode, canvas.toBlob, OffscreenCanvas.convertToBlob, fetch with the
File (server received all bytes) — so file access from the extension's context and decoding are not the
cause. A queue that advances on requestAnimationFrame with a 3 s stall timeout (as upload widgets
schedule work and flag stalled rows) failed both rows when nothing read the page for 6 s: a hidden tab
runs no animation frames, and the engine's one-frame renders only happen during its own reads. The same
fixture in headless Chrome fails identically without focus emulation and uploads both files with it.
Fix: the borrowed tab renders as shown while the session holds it (entry "An embedded app frame stayed
blank"). Residual: the real widget's internals are unknown; if it fails for another reason (a cross-origin
upload target, a size rule), that is outside the browser and shows in network reads. Regression:
engine-regressions/background-tab-rendering ("files set in a borrowed background tab ...").

# An in-place upgrade left both MCP clients with a closed connection

Observed 2026-10-28 and again 2026-10-30: after the package at the registered path was upgraded from
0.7.22 to 0.7.23 (the documented release install overwrites one unversioned directory), every new
client session reported the server as `CONNECTION_CLOSED` / "Connection closed". Repro: launch the
registered command with its registration environment (`NEWTON_BROWSER_EXPECTED_VERSION=0.7.22`) against
the 0.7.23 package and send `initialize` + `tools/list`: no frame, exit 1, stderr
`newton_browser_version_mismatch`. The same command without that variable answers both. The client's
own MCP log shows the same stderr line followed by the closed connection. Root cause: the installer pinned
the package version in each registration and the server exited before the handshake when the pin
disagreed. The pin dates from versioned install directories; with one overwritten path it only turned
every upgrade that skipped `install --force` into a dead server, while the installer's own candidate probe
already checks protocol, version and tools at registration. Fix: registrations no longer carry the pin;
a stale pin from an older registration is noted on stderr (`newton_browser_registration_stale`) and the
server starts. Regression: install tests "a registration pinned to an older version still starts the
upgraded server" (failed before: exit 1 with no frames) and the client-config tests (no pin written).

# Releasing a session's tab on a page with unsaved changes left it open and claimed

Observed 2026-10-27 in existing mode: a client that closed its connection on a page with unsaved changes
left the tab open behind "Leave site?", still marked claimed, until the operator answered the dialog; six
such tabs were left during one script's runs. Live repro (`scripts/qa/probe-tab-adapter.mjs`, disposable
Chromium with the adapter, isolated HOME): on a created tab whose page has a beforeunload handler and a
user activation, `release` with `close` did not answer for 15 s (the client's 10 s command limit closed
the link), the tab stayed open and inventory kept it claimed. Root cause: release detached the debugger
first and then called `tabs.remove`, which runs the page's unload handlers; the dialog had no debugger
to answer it, `tabs.remove` never settled and the tab stayed in the closing set. The same probe showed a
killed client and a command past the 10 s limit (with or without an open alert) do free their claims.
Two related leaks found in the code: a claim quarantined after a slow or failed detach was never cleared,
not even when the browser reported the tab detached or closed (it also kept counting toward the 32-claim
limit), and releasing a kept tab left a "Leave site?" raised by the session's own navigation open.
Fix: a tab opened for the session is closed while still attached; a "Leave site?" during that close is
accepted, and a tab that does not close within 4 s is released open. Releasing a kept tab, or a client
disconnecting, dismisses a pending "Leave site?" as stay (other dialogs are left as they were). A
quarantine ends once detach is proven: the late detach completes, a retry succeeds or the browser reports
the tab detached. After the fix the probe releases the dirty tab in 0.3 s with the tab closed and nothing
claimed, and the kept tab answers on its own address with its unsaved state. Regression:
`test/tab-release-leave-dialog.test.mjs` (7 of its 8 cases fail before; the eighth is the
other-dialogs-stay-open control).

# Raw CDP input through the tab adapter landed in the wrong place during captures and missed background frames

Observed 2026-10-27 by a script driving a background tab of the operator's Chrome with raw CDP through the
adapter. Repro 1 (`scripts/qa/probe-capture-input.mjs`, owned headless Chrome with another tab in front):
with `Emulation.setDeviceMetricsOverride` at a scale factor other than the display's, a click at (100,100)
sent while a plain `Page.captureScreenshot` (no clip) was in flight landed at (200,200) under scale 0.5
and at (50,50) under scale 2, for every timing tried and with or without rendering. Clipped captures, and
input once the capture finished, landed correctly. The engine always clips and emulates with scale 0, so
it never hit this; raw clients did. Repro 2 (same probe): in the hidden tab a top-level click over a
cross-site frame landed in the top document; with focus emulation it reached the frame at frame-local
coordinates (100,75). The engine turns focus emulation on for its own sessions (0.7.23); a raw client did
not. Also reported: `Emulation.clearDeviceMetricsOverride` was refused, and a capture `clip` is in document
coordinates (CDP semantics, now documented in TROUBLESHOOTING). Fix (tab adapter): input on a tab waits,
in arrival order, for its screenshots in flight (bounded at 2 s; uncontended input is still dispatched at
once); a claimed tab is set to render as shown at attach, whichever client holds it (the AGENTS.md
exception for held borrowed tabs; detach ends it); the clear command is forwarded. After the fix,
`scripts/qa/probe-tab-adapter.mjs` through the real adapter: input during a plain capture under scale 2
lands at (100,100), and the background tab's top-level click reaches the frame. Regression:
`test/tab-input-capture-order.test.mjs` (all 7 fail before; "other commands are not held" is a control that
fails before only through the attach-time call).

# Clicks on design-system buttons were refused as covered by their own custom element

Observed 2026-10-29 in an admin UI built from custom elements: semantic clicks were refused as `target_covered`
by the same `s-button`/`s-internal-button` that holds the button, while a screenshot click or Enter worked.
Fixture (`test/engine-regressions/web-component-targets.test.mjs`): `<x-button>Save draft</x-button>` whose shadow
root wraps `<x-inner-button><slot>` and whose inner shadow holds `<button><slot>`. Before the fix "Save draft" is
refused as covered by `x-button#save "Save draft"` (its own host) and `<x-button><span>Publish</span></x-button>`
by its own slotted `span`; neither click lands. Root cause: the hit checks accepted only the target or its
light-DOM `contains()`. Slotted label text belongs to the outer host, so a hit test at the label reports that
host (an ancestor of the target, which still takes the click), and a slotted element is outside the target in the
DOM tree although inside it in the flat tree. Fix: one page-side check for both hit tests. A hit is the target
when it is a flat-tree descendant (assigned slots, shadow roots); when one of the target's own ancestors is on
top, it counts only where that ancestor's slotted child under the point is inside the target, so an ancestor's
own overlay is still a cover. The browser's own hit test (`DOM.getNodeForLocation`) defers to that check when
it misses or finds no node: probed with raw CDP, on a page scrolled by (300,200) it maps a fixed element's
point onto the page under it (or "No node found"), while absolute elements map correctly. Not reproduced:
`target_moved` on the reported pagination and edge buttons (an icon pager in a shadow root, an invisible
button over an edge arrow, a fixed button past the right edge, a `display: contents` host, and a fixed pager
on a scrolled page all click on the old engine too). Clicks within ~15 px of the bottom edge after a scroll
can hit Chrome's overlay scrollbar (reported as covered by `html`), which is the browser's real hit. A real
overlay is still reported (`div#cover`). Each shadow level checks only the top element (`elementFromPoint`):
the full suite's live public-docs search click was refused as covered by its own `display: inline` host, because
Chrome's shadow-root `elementsFromPoint` lists that host above the label text of a centred flex button it holds,
while `elementFromPoint` returns the button (fixture `x-search`, refused with the list walk, clicks now).

# Checkout screenshots were refused (work_limit) by the sensitive-field budget

Observed 2026-10 on hosted checkouts: every screenshot, even a small clip, returned `unavailable` `work_limit`
while text reads worked. Root cause (`native-sensitive-regions.ts`): every candidate counted toward the
32-match limit before the visibility check (checkouts carry dozens of hidden card and code inputs and card-field
frames), the clip did not narrow the search, and any budget (matches, 64 renderer roots) refused the capture.
Fixture (`test/engine-regressions/checkout-capture-budget.test.mjs`): 40 hidden card inputs, two shown password
fields and a cross-site card frame with 40 shown card fields; the old engine refuses the capture. Fix: only
visible fields that intersect the clip count; a child renderer counts only where its box shows in the clip;
a child renderer past a budget (more than 256 candidates, the visible limit, the 64-root limit) is masked
whole; the page's own document past a budget still refuses. After the fix the capture is available with the
whole card frame masked (its own background included) and the page outside it shown. Unit tests in
`packages/driver/test/native-sensitive-regions.test.mjs` cover hidden matches, the examination budget, both
child budgets and the clip.

# Role targets refused on pages with cross-site frames out of view — fixed in 0.7.32

Observed 2026-11-25 building campaigns in an email platform in an operator's own browser (existing mode):
about half of all role-target actions failed `search_incomplete` ("An embedded frame did not answer the
accessibility search within 2.5 s"); every click needed an observe first for a ref. Repro on Linux Chromium
(fixture `test/engine-regressions/offscreen-frame-targets.test.mjs`, and a raw CDP probe): a page with a top
button and one cross-site frame. With the frame below the fold, at left -10000 px or `visibility: hidden`,
`Accessibility.queryAXTree` into the frame never answers (3 s probe bound, every run) and a click on the
top button is refused; with the frame shown or at opacity 0 it answers in ~1 ms. Root cause: Chromium answers a
role query only after the frame's next rendering update, and it throttles a cross-site frame that is out of view
or hidden, so the update never comes. The `getPartialAXTree` release used for background tabs does not help;
evaluating layout in the frame does not help. `Accessibility.getFullAXTree` and `getChildAXNodes` on the same
frame answer at once. Fix: a frame that withholds the role query is read through its accessibility tree in
bounded batches (20000 nodes; text leaves not expanded) and filtered by role locally, so the action still sees
every frame and a second match there is still `ambiguous`. A frame whose owner fails `checkVisibility` (hidden
visibility, display or content-visibility) is passed over: a cross-site frame tests hits in its own document only,
and the probe showed a click on a button inside a `visibility: hidden` cross-site frame was delivered. The fixture
fails on 0.7.31 (the top button is refused) and passes here: top button clicked, button in the frame below the fold
clicked (the page receives its message), button in the hidden frame `not_found`, a second Save in the frame below
the fold `ambiguous`. Unit test in `semantic-target-matching.test.mjs` covers the tree walk (a later child read, an
ignored node, the leaf bound, ambiguity). Still open: a frame that withholds the query costs one 2.5 s bound per
search before its tree is read; a click on a ref (from observe) inside a hidden or unreachable (-10000 px) cross-site
frame is still delivered, as before.

# Frames that withhold role queries added up past the command deadline — fixed in 0.7.33

Observed 2026-11-25 right after deploying 0.7.32 to Work: on MDN's iframe reference page (several cross-site live
example frames below the fold) a semantic click on a top-document button timed out at the default 10 s; with a 60 s
timeout it completed. Root cause: `search` visited frames one after another, so every frame that withheld its role
query added its own 2.5 s bound before its tree was read. 0.7.31 failed the same click as `search_incomplete` after
the first bound. Fixture: `offscreen-frame-targets` now holds four more cross-site frames below the fold and runs
the action with the default 10 s deadline, asserting under 6 s; 0.7.32 times out, 0.7.33 passes. Fix: all frames are
searched at once (the per-frame steps are read-only), results are taken in page order.

# Photo-heavy screenshots refused; wrapper comboboxes refused typing — fixed in 0.7.34

Observed 2026-11-25 in an email builder in an operator's own browser: `browser.screenshot` at the default
`maxBytes` returned `output_budget` on a 1728x878 page of campaign photos, and `type` into the audience combobox
failed `target_not_editable` while `press` with text after a click worked.
Screenshots, repro (`test/engine-regressions/photo-capture-budget.test.mjs`, seeded noise standing in for photos at
1728x878): with light noise the masked, re-encoded PNG exceeds the 4 MiB default `maxBytes` (`output_budget`); with
heavier noise Chromium's PNG reply exceeds the 4 MiB message bound of the private pipe (`cdp_message_too_large`,
surfaced as `evidence_unavailable`; the tab add-on's bound is also 4 MiB, `native_message_limit`). A smaller
`maxBytes` cannot help, so the report that 1.5 MB worked most likely caught a lighter page. Root cause: a lossless
capture of photographic content at 1 px per CSS px has no smaller form. Fix: when the PNG does not fit and no mask
region falls in the capture, the image is captured again as a JPEG at quality 80, 60, then 40 until it fits. click_at
needs the capture's tile digests: they come from the PNG when it was read, otherwise from PNG bands of whole tile rows
that each fit the bound (`stackTileDigests`), and a click_at recheck that is too large reads bands too. A capture with
a mask region keeps the masked PNG or is refused with a detail naming why. The fixture fails on 0.7.33 (`output_budget`)
and passes here: PNG for a plain page, JPEG for both noise levels, click_at lands at the captured point and is refused
`stale_target` after the page repaints around it, and the password case is refused with its detail. Unit test in
`raster-mask.test.ts` covers stacking and its refusals.
Combobox, repro (`test/engine-regressions/combobox-typing.test.mjs`): `type` on a `role=combobox` wrapper holding
chips, a button and one filter input is refused on 0.7.33 ("The element does not take typed text"). Fix: for
type, fill and clear, a combobox that does not take text itself resolves to the one visible, enabled text field
inside it; several fields are refused naming that, none keeps the original refusal. `set_files` resolution for
upload buttons now shares the same page-side lookup (`ownElement`).

# Upload buttons that open a file chooser could not take files — fixed in 0.7.35

Observed 2026-11-25 in an email platform's media library (operator's own browser): its Upload button opens the
browser's native file chooser, and `set_files` had no input to fill, so email images could not be uploaded.
Repro (`test/engine-regressions/file-chooser-upload.test.mjs`): a button whose click handler creates a detached
`<input type=file>` and calls `click()`. On 0.7.34 `set_files` on the button is refused (`target_not_editable`,
not started): `ownFileInput` finds no input inside the button or its ancestors, because the input exists only
after the click and is never attached. Fix: when an upload button or label (the trigger `ownFileInput` already
recognises) holds no file input, the action enables `Page.setInterceptFileChooserDialog` for that one action,
clicks the button through the normal pointer path, waits up to 2 s for `Page.fileChooserOpened` on the button's
route, and sets the files on the chooser's `backendNodeId`; interception is turned off again in every case. No
dialog is shown and nothing else about the page changes. The fixture passes here: one file through a single
chooser and two through a multiple one reach the page's change handler, two files on a single chooser and a
button that opens nothing are refused with details, and a plain element is still refused before any click.
The tab add-on's method allow-list gains `Page.setInterceptFileChooserDialog`.

# A new tab Chrome detached left every act unknown_page and the tab open — fixed in 0.7.36

Observed 2026-11-27 in the operator's own Chrome (existing mode, new_tab on login.tailscale.com/admin): session_start
returned a page, the next act failed `unknown_page` and pages_list was empty, three times; three sign-in tabs stayed
open and no session could close them. Chrome's debugger detach (`Newton.pageClosed` with a reason since 0.7.31)
removed the page from the directory, so an act failed there before the connection could name the reason, and the tab
add-on dropped the claim, so release with close had nothing to close. Fix: `Target.targetDestroyed` from a tab
connection carries the reason and the directory keeps it for that page (`connection_lost` with the reason); the add-on
remembers a created tab Chrome detached while it stays open, and the session's own release closes it (never an
operator tab, never one already closed or claimed again). Why Chrome detached on that page is not yet known; the next
case names it. Test: `test/tab-detached-created.test.mjs` (4 cases, all fail on 0.7.35).

# An embedded app frame's controls were missing from observe in the operator's Chrome — fixed in 0.7.37

Observed 2026-12-01 in Shopify admin (MediCrunch, the EG Auto Add to Cart app in its cross-site app frame), standalone
0.7.35 or older (the operator's Mac) in the operator's Chrome: observe returned no nodes from the app frame with `rendered_subset`, so every step was a
`click_at` from a fresh screenshot and several were refused `stale_target` after small layout shifts. Cause: Chromium
withholds role queries into a cross-site frame it throttles; observe then fell back to a 64-call tree expansion, which
stops long before an app's controls when the app nests real accessibility nodes (groups, sections). 0.7.32 gave role
targets a whole-tree walk for this case; observe never got it. Fix: observe walks the frame's tree whole (the same
bounded walk, now shared in `ax-snapshot.ts`) when its role queries are withheld, and an embedded frame whose bounded
read stops short is read whole as well. On the same page in Work's Chromium (frame in view, queries answered) the
app's controls already had refs; two defects remained there and are fixed: a read scoped to the app's iframe was always
`rendered_subset` (an iframe in the scope marked it partial though observe reads that frame), and the app's per-rule
icon actions had empty names with no row (their tooltip names them only on hover); they now carry the row's first
other cell as `context`. Test: `test/engine-regressions/app-frame-controls.test.mjs` (both cases fail on 0.7.36).

Follow-up, 0.7.38: checked live after 0.7.37 reached Work, a read scoped to the app's rules table (inside the frame)
still missed the row icons and said `rendered_subset`: a scoped read used the bounded 64-call expansion, and the
whole-tree read covered only unscoped frame reads. An embedded frame is now read whole up to the walk's node bound in
every read, without role queries (so a throttled frame no longer waits 2.5 s for them first), and a read whose
expansion reaches every node is whole. The test adds a twelve-row nested table and a read scoped to it.

Follow-up, 0.7.39: on the same live page after 0.7.38, the app's chat launcher (a Freshdesk frame inside the app
frame) was missing from a read scoped to the app's iframe. A frame nested in an included frame was checked with
`FRAME_SCOPE_FUNCTION` against that frame's document node; the check walks parent elements and never reaches a
document, so it always answered outside and the frame was dropped. On the fixture the read even said `available`.
A frame inside a frame already read whole is now within the scope; only a frame directly under the scoped element is
checked. The test adds a cross-site chat frame inside the app frame and asserts its button in the scoped read.

Follow-up, 0.7.40: with the chat launcher included, the read scoped to the app's iframe on the live page still said
`rendered_subset`. In the top frame that scope is read with `getPartialAXTree(fetchRelatives)`, which brings the
iframe's ancestors and siblings, and the 64-call expansion went to those siblings (the admin's navigation and chrome).
A scoped read now expands only nodes inside its scope. The fixture's admin gains forty nested sections around the app
iframe; the scoped read fails on 0.7.39 and passes on 0.7.40.


## A page with more than 128 frames ended its session — 2026-12-03 (fixed in 0.7.42)

Found in the live check of `browser.watch` from a Work task on a public clock page: the watch ended `page_closed` and
every later call of the session (pages.list included) failed `evidence_unavailable`. Repro on P8 without a watch: the
page's ads held 178 cross-site iframe targets at once (Target.getTargets; Chrome's same-process frame tree held 10 to
34), the page directory reached its 128-frame bound within three seconds, `PageDirectory.navigate` threw `work_limit`
from the `Page.frameNavigated` handler, and the handler's catch stored it as the session's fault, which every
`bindPage` then rethrows. Not a leak: detaches were tracked and the count fell back to 74 once the ads settled.

A child frame past the bound is now left out of the directory and marks the view degraded, so reads say incomplete
and role searches that would need the missing frames are refused; the session keeps working. Test: frame-bound (150
srcdoc frames; fails with `work_limit` on 0.7.41, passes on 0.7.42, including a watch and a selector click). The
same page then ran 25 s with a watch and no fault.

## Four tests failed on Linux since 0.7.40 or earlier — 2026-12-03 (tests fixed, no product change)

The full suite on P8 (Chromium 156, headless) had four failures that 0.7.40 through 0.7.44 shared. Each was the
test's fixture, not the code it covers:

1. profile-store "stale lease recovery": since leases record their owner's PID namespace (Linux only), the
   hand-written stale lease had none, so recovery read it as another sandbox's live owner and refused it
   `profile_identity_lease_active`. The fixture now takes the namespace from a real lease.
2. focused-hidden-editor: Chrome leaves a zero-size textarea's caret at 0 after `Input.insertText` (a sized textarea
   moves it to the end; `DOM.focus` changes neither), so the next text went in front. Past that, the test's own Tab
   moved focus to the honeypot it then expects to be refused as unfocused, and a focused field takes text by design.
   A real editor sets its input's caret and keeps Tab for indenting; the fixture now does both. The honeypot also
   kept a textarea's default padding and border, so it measured 6x6 and counted as visible; it now has no size, as
   the test intends.
3. and 4. frame-point-input and frame-scroll: headless Chrome paints a background tab only while something observes
   it. Probe on P8: three captures of a hidden tab took 54 ms, 2.5 s and over 6 s; with focus emulation 6 s+, 32 ms,
   3.7 s; under a 1px screencast 56, 67 and 64 ms. The `click_at` and `at` point checks recapture the page, so the
   commands timed out. Both also fail at the commit that added them. The operator's headed Chrome captures a
   background tab at once (the live checks in the entries for those fixes), so each test now keeps a 1px screencast
   on a session of its own; frame-point-input asserts the tab stays hidden.

## An existing-mode stop on a page with more than 128 frames left its tab open — 2026-12-03 (fixed in 0.7.46)

Seen on Frank's Mac in existing mode (0.7.45): a session in a tab of its own on time.is/UTC ran a selector watch on
`#clock` (start, a changed wait, stop), then `browser.session.stop` returned `cleanup_uncertain`. The session stayed
listed as quarantined and its tab stayed open, unclaimed. Sessions on admin.shopify.com and Wikipedia stopped and
closed their tabs in the same pass.

Root cause, from source (the Mac was not reachable for its trace): 0.7.42 fixed the engine's 128-frame bound for this
page (about 178 cross-site ad frames), but the tab add-on keeps its own bound of 128 debugger routes per tab, and a new
route past it quarantined the whole claim (an intended "conservative" overflow from the Astra route-retirement fix).
Release then refused the claim as `stale_claim` because it was no longer attached, so the session's close threw and the
engine reported `cleanup_uncertain` and quarantined the session. Closing the native connection afterwards revoked the
claim by debugger detach only, which is why the tab ended up open and unclaimed. Few-frame pages never reach the bound.

A route past the bound is now left out: the add-on does not admit it, runs it if it started paused, and drops its own
events and its detach; the claim keeps working and release closes the tab as usual. Test: tab-route-retirement (178
routes on a tab the session created; fails on 0.7.45 at the overflow, passes on 0.7.46 including release closing the
tab). Not yet checked live in Chrome: the Mac's Newton Desktop had no command link.

## Agent receipts that hid a misclick, a mid-load capture and refused near-miss calls — 2026-12-15 (fixed in 0.7.47)

Seen on Frank's Mac on Dec 8 2026 (Forms release QA, Claude Code with 0.7.x), filed as four Internal Newton Work items:

- `browser.session.start` in mode existing refused `timeoutMs`, which the published schema listed for it. That schema
  merges the root oneOf for clients that cannot show it, so every owned-only field (url, sourceId, viewport, locale,
  timezone, collect, timeoutMs) read as allowed in either mode, and the refusal did not say why.
- Page coordinates sent to `click_at` against clipped captures fell inside each clip and clicked another element; the
  receipt said only `dispatch: acknowledged`, so a checkbox click read as opening its row (a false product bug, about 15
  minutes lost).
- A screenshot right after a `click_at` caught the Shopify admin's embedded app mid-load (half its navigation drawn) and
  said nothing, so a missing nav item read as missing from the plan.
- After a context summary the agent wrote `browser.command` with an action payload, and `browser.screenshot` with
  `scale`, as other browser tools take them; both were refused.

Fixed: existing mode takes `timeoutMs`; the merged schema marks each field's mode and a wrong-mode field is refused with
a detail naming its mode. A `click_at`/`move` step names what is under the point (`hit`) and the clip of a clipped
capture. `browser.screenshot` takes `scale` and `click_at` maps its image points back. A screenshot reports
`loading: true` while the page has a pending navigation, an attaching frame or a frame whose document is not complete,
and a click without `waitFor` that started loading a page or frame says `navigation.state: "started"` (it waits up to
60 ms for Chrome to report one). `browser.command` with an action runs as `browser.act` in the stdio server and socket
bridge; an embedding host reroutes itself with `normalizeToolArguments`, so its per-tool policy still applies.

Tests: agent-call-shapes and engine-regressions/agent-receipts (Linux Chromium headless, owned mode). The packed
0.7.47 tarball was also driven through its stdio MCP server: a 0.5 capture came back 640x450 and its `click_at` hit Save;
a page point on a clipped capture named the page root instead; a link click reported its navigation and url; a
`browser.command` navigate ran as act. Not run in this environment: socket-bridge tests (they need /tmp) and the
existing-mode tab add-on on a real Chrome.

## Tab add-on unreachable while Chrome's native host ran: its 16 connections were full — 2026-12-15 (fixed in 0.7.48)

Seen on Frank's Mac on Dec 15 2026 (newton-browser 0.7.46 clients; the native host build was from Sep 28, with the same
broker code): `adapter status` answered `adapter_unavailable` in 0.15 s while Chrome and its native host were running and
the host's advertisement and socket were present. A probe's socket was destroyed before its connect frame was read
(EPIPE). `lsof` on the host showed its listener plus exactly 16 connected sockets, the broker's cap, so every new
connection took the `connections.size >= 16` branch and was dropped. A broker that ran `close()` stops listening and
removes its advertisement, so a clean dispose was ruled out; native-broker-capacity also shows the host exits and
removes its advertisement when Chrome closes its port, with connections still open. A Unix socket whose peer exits is
closed and released at once, so the 16 were held by live clients: all four newton-browser MCP hosts on the Mac were
children of one Codex app-server, running from 03:35 to 06:18 local, and an existing-mode session keeps its connection
until it is stopped or its host exits. Which sessions held them was not recorded before the host was restarted.

After the host was killed, Chrome started no new host until the add-on's setup page was opened: the worker called
`connectNative` once at start and had no reconnect.

Fixed: a full broker retires the authenticated connection idle longest (no request pending, none for 60 s) to make
room, and the add-on releases that connection's tabs; if none qualifies it answers `refused` with
`native_connection_capacity` before closing, and discovery reports that code. The add-on starts a new host when its port
disconnects (six tries, 1 s doubling; a host that served a minute starts a new streak), releasing the old connections'
tabs while it keeps accepting claims.

Tests: native-broker-capacity (16 idle connections then a 17th: dropped with EPIPE on 0.7.47, admitted on 0.7.48 with
the oldest retired and the add-on told; pending or recently used connections are kept; a busy broker is reported as
`native_connection_capacity`; the real native-host entry exits on port close) and tab-adapter-response (port
disconnect: no new host on 0.7.47 within 3 s; on 0.7.48 a new host after 1 s, same instance, the old claim released and
a new claim accepted).

## Waits and named clicks gave up while embedded frames came and went — 2026-12-22 (fixed in 0.7.49)

Found in six weeks of agent transcripts: of 1,763 waits that followed a navigate or reload in one command, 269 ended
`evidence_unavailable` after a median 1.4 s of a budget near 30 s, and a report of named clicks inside an embedded admin
app failing while a coordinate click on the same control worked. Repro (scripts/qa/repro-app-frame.mjs: an app in a
cross-site frame, with small frames beside and inside it replaced every 70 to 90 ms): on 0.7.48 with the wait fix, 40 of
40 named clicks were refused `search_incomplete` in under 1 ms; now 37 of 40 succeed at that rate, and all do at 130 ms.

Root causes. A wait's check reads every frame; one replaced mid-read makes Chromium answer "no node with given id", which
is not an engine error and was reported as `evidence_unavailable`, ending the wait. An action refused as soon as any frame
was attaching, because a second match in it could not be ruled out, and never looked again. Neither had dispatched input,
so looking again is safe. Checks are now bounded one by one and repeated to the wait's limit; an action's search is
repeated for 1.5 s and then leaves out the frames that will not settle, still requiring exactly one match in the rest.
Not reproduced: a wait after a navigate matching the previous page's text.

A download started by a link in the same cross-site frame was recorded once its click went through, so that report was
the refused click, not a lost download event.

The second release pass failed the new test 1.4 s in; repeated alone it failed 6 of 24 times, two ways. The button was
"covered by body": late content moved it between the measurement and the hit test. And a command sat until its limit with
one DOM.getDocument unanswered: Chromium never replies to a request to a session that detached, and 16 such requests were
pending after a few seconds. After both fixes 24 of 24, and 60 of 60 on Linux. At a load of 110 it still failed 15 of 60,
because a frame replaced on a fixed 130 ms clock never loads there; the fixture now replaces each frame once it loaded.

## Commands refused for their wording — 2026-12-22 (fixed in 0.7.50)

The guess list used for 0.7.49 was written by hand and reached 52 of 57, yet replaying the 108 distinct commands that past
sessions had refused showed 0.7.49 still refuses 86. The common ones were not on the list: a text wait with state
`visible`, a double click on a point, typing into the focused field, a plain pause, an action sent as JSON text. Now 78 of
108 run. The rest are addresses that are not web pages, points without a captureId, calls without a commandId, script
evaluation and made-up actions.
An early version let a point without a captureId use the latest screenshot; the contract test refused it, rightly: a point
read from an older picture would press something else.
A first try on a long encyclopedia article failed too: asking for every accessibility node at once does not fit one reply,
reported as frames being replaced after 3.4 s. The name as written is now one small query (40 ms there); another case or a
part of the name goes role by role, first 16 roles (0.6 s, and out of time on a page of 14,000 paragraphs on a busy
machine), now only the roles the page's DOM can hold (0.3 s). A page with custom elements, media or date fields is still
asked for all of them, as the DOM cannot say what those hold.

## A search box swapped on focus could not be filled — 2026-12-22 (fixed in 0.7.49)

A worker's check of the first deploy got an empty page read after fill, Enter and a title wait on an encyclopedia. The same
sequence run in a loop failed 3 of 6 times on 0.7.48: the site replaces its plain search input with a scripted combobox
when it gets focus, so the element was gone in the middle of the fill or before Enter. After the fix 20 of 20.
The same check found `afterPrevious` refused beside `command`, where `commandId` was accepted. Its second check hit the
swap inside the keystroke (key down on the old field, gone before the character), which now ends on the focused field.
Unrelated: "a sidebar click scrolls a cross-site preview" read the frame list before the frame attached, 10 of 200 on 0.7.48.

## A long page's controls took a second to read — 2026-12-22 (fixed in 0.7.49)

An observation asked Chromium for 14 roles over the whole accessibility tree, and each query walks all of it: 0.6 to
1.6 s on a long article, a reference page and a specification. One DOM pass now names the candidates and only those are
read. scripts/qa/compare-reads.mjs reads a page both ways: on 14 public sites nothing the queries found was missing, after
two corrections it showed (a `main` with `display: contents` counted as hidden; ancestors of links spent the expansion
bound). The first version of its test passed on a page too shallow to use either path; it now asserts the pass ran.


## What 32,000 calls spent their time on — 2026-12-23 (fixed in 0.8.2)

Three weeks of real sessions on one Mac: the browser worked for 1,042 minutes and the model for 1,734 between calls.

- A call with no arguments took the model 41 output tokens, one with only `sessionId` about 90, and each token 6.7 ms.
  The identifier was `engine_` and a UUID, copied out in 31,272 of 32,262 calls: about two hours. It is now a letter and
  nine digits, unique in its host; nothing read its form but one test.
- 54 of 325 commands with a resize ran out of time, 15 minutes, half of them at a phone's width. In our own browser a
  window on macOS stops at 500, so the page never measured 390, and later pictures were 500 wide without saying so. A
  width under 500 is now drawn through device metrics, as in a borrowed tab, and before the first document at start.
- 14 address waits held `[0-9]`, which was matched as those five characters. A class now matches one character of it,
  unless the address has the characters themselves.

## A key pressed while a frame was joining was refused — 2026-12-23 (fixed in 0.8.2)

The third release round failed once in focus-read: the first Tab after the page opened answered `rejected`,
`search_incomplete`. Repeated, 7 of 78 runs failed the same way. `focused()` refused whenever any frame was still
attaching, while targets have been given up to 1.5 s since `locate`. 0.8.1 fails both new tests too. The focus is one
element whatever a frame turns out to hold, so past that moment the frames still joining are left out.

A later round failed once in diagnostics: the test read the failed requests once another request had been answered, not
the one it was about. With that answer held back the old test failed every time; it now waits, and holds it back itself.

And one failed in background-tab-rendering with four other builds on the machine: it looked at the upload rows after a
fixed four seconds. The server now says when both files came, and the stalled queue is read until its rows are final.

## A new tab was refused when the operator's browser had no window — 2026-12-23 (fixed in 0.8.3)

Chrome ran with `--no-startup-window` and no page. Discovery said available, then a start with `new_tab` answered
`connection_failed` in 5 ms on 0.8.1 and 0.8.2: the add-on's `tabs.create` needs a window. With one opened by hand the
same start worked. In a throwaway Chrome with every page closed, the packed 0.8.2 fails the same way and 0.8.3 starts.
The session now gets a window behind the operator's work. Its only tab is always the shown one, which was taken for a
person looking at it and would have left the window behind; there, the window must also have the focus.

## A phone's width lost the scrollbar's on Linux — 2026-12-23 (fixed in 0.8.3)

A session started at 390 was laid out at 375. The size check allowed for a classic scrollbar, so nothing reported it.
Scrollbars are hidden below 500 and come back above it. An add-on from before this refuses the command in a borrowed
tab; the page then stays as it was.

## Guessed calls were refused, or did something else — 2026-12-24

Of 2,148 calls agents made in two days, five waits with `ms` and `keepWaiting` were refused with only "does not match the
tool's schema", and a sequence stopped halfway at `keys: ["Meta+a"]`. Two clicks on `:has-text()` selectors answered
`search_incomplete`, which says to retry, because the frames were checked before the selector. A pause of 120 s in a command
of 120 s ended as timed out. Writing out the shapes of the tools the models are trained on showed worse: a `key` action
typed its chord as text and a wait of two seconds lasted two milliseconds, both reported as completed.
Regression: guessed-shapes, plain-commands. Replayed, 2,139 of those calls are read exactly as before and none is lost.

## Uploads that went through were reported as failed — 2026-12-24

In a day of real use 23 of 25 uploads through one library's "My device" button answered "did not return the facts", and 16
more were `not_met`: the page took the files in its own handler, then emptied its field or put a fresh one in its place
before the check read it. What the field held is now noted as the page is told of it, and the receipt says which happened.
An emptied field stays `not_met`, since refusing files looks the same.
Regression: worker-misses, resize-files.

## A new version reached almost no session — 2026-12-24

Of 2,211 calls in the day after 0.8.3, 1,545 ran 0.8.1: a client keeps its server for days, and only its restart loaded a
new one. `install` now records what it registered and a running server takes it up as its client starts a session with
nothing open. The switch is new in this version, so servers older than it still need their client restarted once.
Regression: installed-version.

## A clip below the fold was blank — 2026-12-24

A `clip` outside the view came out as plain background unless `fullPage` was given too, and nothing said so.
Regression: zoomed-tab.

## Another extension's frame takes the tab — 2026-12-24, open

Chrome lets no extension hold a tab that shows a frame of another one, and lets go of it as such a frame appears: a password
manager's menu on a focused field ended seven sessions' connection in one job. Taking the frame out and the tab back needs
the `scripting` permission on every site and loses the tab again at each focus, so it is not shipped (branch
claude/x84-other-extensions). The refusal now names the cause and what to do.

## Parts of a page that never answer, load or rest held up the rest — 2026-12-24 (unreleased)

From a day of real calls: about 1,000 of 1,422 named steps took at least 1.3 s longer than the same step without a name.
The logs do not say why; fixtures gave these causes, each with 0.8.3 against the fix, medians of four alternating runs in
Chrome on a loaded Mac (load 79 to 105).
- A cross-site frame out of view, or inside one, is not drawn, and a role query there never answers. The search waited
  its 2.5 s, then read the tree, at every action: a click 2.6 s, now 0.07 to 0.18; with frames inside that frame 5.2 s,
  now 0.18; a wait for a button already there 4.5 s, now 0.01. The tree is now read beside a query that takes over 100 ms,
  and at once in a document known to withhold.
- Frames in one renderer are searched together, and each `DOM.getDocument` discards the node ids given to the others:
  "Could not find node with given id", taken for a frame being replaced and tried again for 1.5 s. The search now uses
  backend ids.
- A `loading="lazy"` frame out of view is attached and never loads. Until it was given up after 10 s, also on the next
  page, a picture waited for it (9.8 s, now 0.1) and nothing was settled. Chrome reports a start of loading for a frame
  that does load, so one without is not waited for. A frame whose server never answers held a picture as long; now 1.5 s
  from when it appeared. It shows nothing yet, and a document it gets during the capture still means a new one.
- A settled wait learned of a quiet page a second late, and a clock kept it running to its limit (12 s, now 1.8). An
  element now counts its first three changes. A counter written as plain text, with nothing loading, therefore counts as
  settled while it still counts.

idle-frames fails all three of its tests on 0.8.3.

## 2026-12-24: another extension's frame in a held tab

Chrome lets no extension hold a tab that shows a frame of another extension and detaches it (`target_closed`) the moment
the frame is added; a password manager's menu does so on focus of a text field. Refusing the frame through Network or
Fetch changes nothing: the detach comes before any request. What works: take the frame out with `chrome.scripting`,
attach again, replay the settings and resolve element references again.

- A message in flight fails with "Detached while handling command." just before `onDetach` says why; one sent after fails
  with "Debugger is not attached" and never reached the page. Only the second kind, and reads, are sent again.
- The frame's end was waited for 1.5 s, since the driver never saw it leave. The add-on now reports the frames gone.
- A limit of 8 losses in 5 s stopped fast form filling. A loss counts only when no input was answered since the last.
- An installed 0.8.3 add-on could not get the permission: the update refused any other manifest. Found by updating one in
  place; `adapter update` now makes that one change.

72 of 72 fill, fill and click sequences completed with a menu at every focus; on 0.8.3 the first focus ended the session.
Tried with an extension written to behave like a password manager, not with a real one.

## 2026-12-24: identity store on a new computer

Servers started together each created the store in place, and one read it half written (`profile_store_create_failed`). It
is now built aside and renamed into place. profile-store-first-start fails on 0.8.3.

## Answers that left a worker unsure, second look — 2026-12-24 (unreleased)

From two days of real calls (2,510) and three weeks of Codex sessions (340 written calls):
- 274 of 754 points hit something without a name (89 text and 88 number fields, 39 buttons), nearly all in embedded apps, and
  149 receipts said that a frame had started loading, not what. After 47 of the first that returned nothing else, 36 next
  calls were a picture. The hit now carries the nearest words, the step the frame's address without its query.
- Three reads answered a bare "cancelled", each within eighteen seconds of a `navigate` that met a page asking whether to
  leave. The page did not replace itself: the generation of its document started again at 1 afterwards, so the link to the
  browser had broken, and taking the tab back stopped the old session under the read. Why the link broke there is not known.
  Reproduced by breaking the link of a fixture browser during a read.
- 26 answers gave a code without a word (timed_out, evidence_unavailable, connection_lost, adapter_unavailable and others),
  as did seven of Codex's (session_closed, work_limit, evidence_unavailable, connection_lost); each now says what happened and what to call.
- Codex named fields of an embedded app as sensitive zones; the picture was refused as unsupported_capability.

Regressions: told-clicks, session-comes-back, frame-zones, guessed-shapes.

## Workers wrote their own scripts for pictures — 2026-12-24 (unreleased)

114 commands in two days left this tool for a browser script. All were read: about 23 only pictured pages and 11 did so among
other things; the rest ran a project's own browser tests, clicked and dragged, or rendered art. Saved picture and sheet scripts
were run hundreds of times more. `newton-browser shots` replaces the first kind. Not covered: PDF printing, frames of a video
or animation, transparent backgrounds, Safari's engine, and pages that need a sign-in. Regression: page-pictures.

## 2026-12-24: a page that asks before it is left

`navigate` away from a page with a `beforeunload` handler: its renderer answers nothing until the dialog is answered, and
the reads asked it to draw a frame first, or reported the navigation as pending without the dialog. In the operator's own
browser 10 s and "completed" on the old page (now 0.1 s and the dialog); in an owned one "pending" on every read. Every
read now looks for a dialog before anything the renderer must answer. An answered dialog counted as open until its closed
event came, a moment after the answer. leave-prompt fails on 0.8.3.

## The browser's own time and long pauses in a day of calls — 2026-12-24 (unreleased)

From 2,510 real calls of one day. 2,890 of 3,107 waits were pauses of a set length, 17,450 s together; a replay by position
puts the most that ending them early can save at 7,112 s, less wherever the page was still working. Causes found on
fixtures and public pages:
- A pause could not know that the page was done. Stillness counts from the start of the pause, and a spinner that already
  turned then holds it to its end. A canvas or GIF spinner is not seen, nor a server asked less than once a second.
- A click waited up to 60 ms for a page load that mostly never comes. A document the page starts later than its next frame
  is no longer named in the step; the picture that follows still waits for it.
- A picture waited for 300 ms without a frame change before its first try, and then searched one renderer at a time.
- The password searches before and after a picture compared the frames then present. A frame that came and went between
  them changed neither list: the picture showed its field. The number of frames that left is now compared too.
- The wait before another try of a picture had no end on a page that replaces a frame all the time.
- A frame that left during a search failed the picture with `stale_target`, without another try.
- The text reader trimmed everything read so far at each block, so its time grew with the square of the page.
- An accessibility tree over the reply limit was asked for four times at the same depth.
- A settled wait gave up on a page of more than sixteen frames: 97 of 121 such waits in the day ended `still_changing`.
- A key looked for the focus in every frame of the page, one message after another.

Medians of six alternating runs, 0.8.3 against the fix, headless on a loaded Mac: a click that loads nothing 72 ms, now 32;
with its picture 126, now 83; `click_at` 148, now 108; a key on a page of ten frames 18, now 6; the text of 1,500 parts
936, now 17; an observe of 9,000 rows 1,133, now 449; settled with forty helper frames 8,002, now 654; a picture of a page
replacing a frame every 250 ms 29,587, now 58; a pause of 8 s on a still page 8,001, now 6,066. A picture of a still page
(50), a fill, a scroll and a stop take as long as before.

page-waits, own-pauses, changing-frames, long-pages, focus-read and native-sensitive-regions each fail without their change.

A review then found that ending such a pause early left the next step of the same call without a control that was still due:
a 12 s pause ended at 6 s and the click on a button due at 9 s was `not_found`; 0.8.3 pressed it. Only the last pause of a
call may end early now, where the caller sees it. page-waits fails without that.
