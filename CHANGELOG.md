# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.7] - 2026-12-29

Four days of real calls, and two sessions whose worker said the browser was unavailable.

### Fixed

- On a Mac the person's own Chrome did not open while a hidden browser ran: both were the same app, and macOS gave the click to
  the one without a window. Hidden browsers run from a copy beside our other files now. It takes no disk space,
  is made in the background for each Chrome version, and is used once it has drawn a page. Test: private-app.
- The person's own Chrome no longer comes up in front of their work while a session uses a tab of it. Two things raised its window:
  Chrome's "Leave site?", which the add-on now has the tab it closes not ask, and which a session that goes elsewhere is told
  of without Chrome showing it; and a click on a link that opens a tab, which the add-on now opens in the background. What still
  does: a page's script that opens a window (a sign-in popup), and a click that itself leaves a page with unsaved text.
  Tests: leave-prompt, tab-links.
- The tab add-on stayed unreachable after its link had been down for a minute, until the person next used a tab: its last try came
  later than Chrome lets a worker idle. It tries at least every 20 seconds and never gives up. Test: tab-adapter-response.
- A page of hundreds of widgets with closed content could not be read (`evidence_unavailable`), and the step after it failed too:
  each element was let go of by its own message, which filled the queue to the browser. One message does it now. Test: page-waits.
- Requests beyond what the browser, or the link to the person's own, takes at once wait for their turn. They were refused.
  Tests: cdp-pipe, native-client-untrusted-replies.
- `wait_for` with `state: "settled"` ran its whole 8 seconds on every shop with tracking: the browser never says that a worker's
  own script has arrived. Test: page-waits.
- A `wait_for` for a control failed (`search_incomplete`), or ran to its end, when some other frame was replaced over and over: the
  browser never answers a search of a frame that has left. Test: page-waits.
- On a Mac, a Chrome that had been opened from a shell or by another agent could not be reached at all: it handed that
  shell's temporary folder to the add-on's helper, which refused it and stopped, every 20 seconds, for as long as that
  Chrome stayed open. The helper, the servers and the installation lock now ask the system for the folder.
  Run `newton-browser adapter setup` once to give Chrome the new helper. Test: native-endpoint.
- A browser that cannot be reached because its helper stops says so, with the reason, instead of "it is closed, or its tab
  add-on is off". Test: native-endpoint.
- A session was now and then refused as it started, within milliseconds (`evidence_unavailable`, `browser_launch_failed`), when
  another server started or stopped one at that moment: 187 of 8,861 starts in eight processes, now none of 9,154.
  Test: profile-transaction-recovery.
- After a click that left a page while one of its frames still loaded, as on shops, whose click starts a tracker first, every step
  on the next page waited 1.5 seconds for that frame. It is forgotten with its page. Test: shop-clicks.
- Such a click was told as one inside a frame (`inFrame`), or not told at all. The page's own navigation is told. Test: shop-clicks.
- A name in other capitals than the control's was refused, though the page's text may show it that way. It finds the control when
  none is named exactly so. Test: shop-clicks.

### Changed

- When the person's browser is not connected, on a Mac the answer says whether Chrome is open, and that the add-on comes back by itself.
- On a Mac the browser's version is read from its own file; asking the program started it.
- A `settled` wait of a second or more says how long it took (`waitedMs`), as a wait for a target does.

## [0.9.6] - 2026-12-25

### Fixed

- A click refused, after up to six seconds, because a link's card or a shop's hover menu covered the control: the pointer
  still lay where an earlier click had left it. It is taken off the page and the control looked for again, before anything
  is pressed. What a `hover` or `move` holds open stays. Test: step-waits.
- In the person's own Chrome a click that opened a page was told as one inside a frame, and nothing waited for that page: a
  step right after it acted on the page being left, and `back` did nothing. There a page goes by its tab and not by its
  main frame, which the engine took for one name. Test: tab-named-pages.
- A page that began to leave while it was read said that it "did not answer this read in time". The answer is now that the next
  document is loading, with its address. Test: navigation-feedback.

## [0.9.5] - 2026-12-25

### Fixed

- A click that opened a page now and then took 10 seconds instead of one: the page came while the one before it was still
  waited for, and something that moves on it for good (a pulsing dot on Wikipedia) was taken for work going on. Test: step-waits.
- An address the browser may not reach is refused in clearer words. Test: address-not-loaded.

## [0.9.4] - 2026-12-25

### Fixed

- On a Mac, every private session left a copy of the Chrome app behind, about 1,000 files each: Chrome removes its copy only
  when it quits by itself, and since 0.9.3 a throwaway browser is ended at once. It makes no copy now. Test: chromium-process.
- A click refused because its control is covered says `not_started`, also when the page was scrolled to look for a way round:
  nothing was pressed. Held to an approved control (`expectedRef`), it is `stale_target` with a new picture. Test: named-points.
- An address that does not load is refused with the browser's own reason (ERR_NAME_NOT_RESOLVED, ERR_CONNECTION_TIMED_OUT),
  which tells a wrong address from a site that is down. Where the browser may reach only the public internet, its proxy gives
  the reason: the browser itself knew only that a tunnel failed. Tests: address-not-loaded, egress-proxy.
- A stop was reported as failed when the ended browser needed more than 5 seconds to go, on a computer whose disk was busy.
  It is waited for longer; an ordinary stop takes as long as before. Test: process-supervisor.
- A picture of an element failed with "Could not find node" when the page took another document at that moment. It looks
  again. Test: page-pictures.

## [0.9.3] - 2026-12-25

### Fixed

- Stopping a private session takes half a second instead of up to 5: its pages are closed, and then its browser is ended
  rather than asked to finish its own start-up work first. What a page saves on leaving now arrives; it was lost before.
  Test: session-stop.
- In the person's own browser, a click or a visit whose page needed more than 10 seconds to answer ended the whole session.
  It now has as long as its command, and a page that hangs longer than that no longer ends the session: the next call goes
  back to its tab. Tests: native-client-untrusted-replies, session-comes-back.
- A forgotten private session kept its browser open for good when its page asked a question, had frozen, or showed a site
  that was down. It is closed after its idle time like any other, and comes back signed in. Test: session-comes-back.
- A sign-in copied or put back while its page is frozen is refused after a while instead of holding the call for good, and a
  page put back without an address is waited for before it is read. Test: session-comes-back.
- An ended browser leaves no socket folder among the temporary files. Test: session-stop.

## [0.9.2] - 2026-12-25

### Fixed

- A read or picture after a wait whose condition came is no longer held up by whatever else the page goes on loading: half
  a second at the most, and `loading` says so. In 0.9.0 and 0.9.1 it took 5 seconds on pages that never stop fetching.
  Test: step-waits.
- A look after a page opened, or after a scroll or hover, waits 1.5 seconds at the most for what the page goes on loading;
  only what was pressed or filled is given longer. Shops that never stop calling their own site held each up for 5
  seconds, as did a page with a part marked busy for good. Test: step-waits.
- A wrong name on a page that never stops fetching is refused within three seconds or so when nothing was pressed for ten; it
  took up to 15. Test: step-waits.
- On macOS, a session that waited for another to finish copying the saved sign-in could wait 5 seconds, or fail after 55,
  although the copy was done: it relied on a folder watch, which macOS starts late. Rare, and starts are no faster. Finding
  Chrome again after an add-on update relied on the same. Test: profile-transaction-recovery.
- The same control pressed again waits for its first press to do its work only while nobody has waited or looked since,
  and 5 seconds at the most. A request that never ends held it up for 15. Test: step-waits.

## [0.9.1] - 2026-12-24

### Fixed

- `back`, `forward`, `reload`, and keys and scrolls without a target wait for the page the step before them opened. They
  ran before it had come: `back` went one page too far or nowhere, and the link's page opened after all. Found on a live site; every
  version before did the same. Test: history-commits.
- A sequence that stops at a step whose result did not come says so in words (`detail`), and that later steps did not run.
- A link whose text runs over several lines is clicked on its widest visible line. Over two lines it was refused as covered
  by its own paragraph, over three as `evidence_unavailable`. Test: wrapped-links.
- `account` on `browser.session.start` takes a single object too.

## [0.9.0] - 2026-12-24

### Added

- A step waits until its target is there and usable, so no pauses belong between steps: it gives up once the page stands
  still and loads nothing, after 15 seconds at the most. What is read after a step waits for what the step set off,
  embedded apps included. `ms` beside a condition is how long to wait for it. Test: step-waits.
- The browser from a shell in short commands: `newton-browser open`, `click "Save"`, `fill Email a@example.com`,
  `find "/price/i"`, `snapshot`, `screenshot`, `close`, with other tools' names for them. The first `open` starts what it
  needs, which ends by itself. `-s NAME` keeps workers apart. Test: short-commands.
- A checkbox or radio hidden under the label drawn for it, as in shops' filters, is listed with its state, found by the
  words on it, clicked and checked; so is what only a script makes a button, by name, also in embedded apps. Test:
  unlisted-controls.
- A target written as a Playwright locator works: `getByRole('button', { name: 'Save' })`, `getByText`, `locator`.
- An option goes by a part of its words when only one has them (`hit` says which), a list by the option it shows, and a
  refusal names the options there are. "Covered by" names the control really on top, not a menu waiting off screen. Enter
  that sends the page on is done; it was reported as a lost element. Test: named-refusals.
- The call log says how long steps waited and how many fixed pauses a worker added (`waitedMs`, `pauses`, `pauseMs`).
- A click made from a picture can say beforehand what it will press: `browser.observe` with `point` names the control
  under a screenshot pixel, as the click would find it, also after the page moved or scrolled, and sends nothing.
  `click_at` with that ref as `expectedRef` presses that control or nothing, also when another comes up under the
  pointer. Test: named-points.
- A site note also reaches a worker for an app shown inside another site's page: the note for the app's own host comes
  as `appNote`, once a session, when the app first shows. Hidden and tiny frames get none. Test: embedded-app-notes.
- `browser.session.start` takes `account`, the store or account the session is kept to, for sign-ins that reach several.
  An action on a page of another is refused before any input (`other_account`), saying where the page is and how to go on.
  An address says which (`.../store/acme`), or the control on the page that shows the name. Reading, scrolling and
  navigating work anywhere, as do sign-in pages, pop-ups on other sites and choosing the account. Off unless given. Test:
  session-account.
- An action's answer brings the page's text (`observe: "document"`) and takes the options of the call it replaces:
  `{ kind: "screenshot", scale, fullPage, clip }`, `{ kind: "document", scope }`. Of 1,576 real actions 217 were followed
  by such a call. Test: look-after-action.
- A new tab in the operator's own browser starts from `{ mode: "existing", url }`, without listing their tabs first, when
  one browser is connected; with several, the refusal says to choose. Test: existing-new-tab-host.
- Calls written the way other browser tools take them run: Claude's browser and computer tools (`action`, `coordinate`,
  `{ name, input }` batches, `form_input`), Playwright MCP (`browser_fill_form`, `element` beside `ref`, `textGone`,
  `button:has-text("Save")`) and OpenAI's computer tool (`scroll_x`, `keypress`). The result says how each was read, and the
  tool schema is unchanged. A point with no `captureId` is on the latest screenshot of the page in view, as in those tools.
  What names no single thing is refused with the call to send. Test: guessed-shapes.
- `click` and `click_at` take any `button`, `clickCount` and held `modifiers`; `drag` also goes along points of a
  screenshot (`captureId`, `path`); `close_page` closes a tab the session opened. Test: pointer-actions.
- A read and a form record say what each field holds, cut to a line, so checking a prefilled form takes no picture.
  Password, one-time-code, card and WebAuthn fields never do, nor any field once a person or a saved sign-in typed in the
  session. Test: field-values, host-live-control.
- `adapter update` brings an installed add-on from the permissions it asked for until 0.8.3 to the present ones, under the
  same identity, and makes no other change to what it asks for. Test: adapter-update-transaction.
- The command line takes a tool by its shown name and arguments as flags (`newton-browser call browser_observe --session-id
  s1`), lists them with `tools`, and shows the usage of a refused command. Test: guessed-shapes.
- A server that is already running takes up a newly installed version when its client next starts a session with none open.
  Clients keep a server for days: of 2,211 calls in the day after 0.8.3, 1,545 still ran 0.8.1. Test: installed-version.

- `newton-browser shots`, which the server tells workers how to start on their computer, saves pictures of pages and local HTML
  files to disk: several pages, several widths, whole pages,
  places or elements, screens, and one contact sheet. It takes the words of Playwright's and Chrome's own commands, needs no
  session, bridge or setup, runs four pages side by side in a browser signed in nowhere, and prints each file, what went
  wrong on its page (a missing file, a script error, sideways scrolling) and any page that failed. It also saves PDFs
  (`--pdf`, at the page's own `@page` size or `--paper`), shows a page as a phone does (`--mobile`: touch, no hover, the
  page's own viewport) and leaves out the white behind it (`--transparent`). A local file's folder is
  served on a loopback address, to this browser only, while the command runs. Test: page-pictures.

### Changed

- The documents answer each question in one place: `README.md`, `docs/SETUP.md`, `docs/ARCHITECTURE.md` and, for building from
  source, `CONTRIBUTING.md`. The agent guide covers settled waits, `keepWaiting`, `afterPrevious`, site notes, downloads and
  reopened pages.
- The stdio server and the bridge answer shorter: no page stamps beyond the page's ID, nothing the picture already shows,
  and only the steps of a completed command that have something to say. A command that failed, stopped or is uncertain
  keeps every step. 1,567 real receipts are 52% shorter. An embedding host gets them whole, as before. Test:
  compact-results.
- A pause of over five seconds ends once the page has stood still for five, and the step says how long of how much it
  waited (`endedEarly`). It is whole when the page loads, fetches, turns a spinner or changes, when another step
  follows it, and with `keepWaiting: true`, which a pause now takes. Test: page-waits.
- The pause after a click that loads nothing ends once the page drew a frame, not after a fixed 60 ms. Test: own-pauses.
- A picture is taken at once and checked, not after 300 ms without a frame changing, and its checks go out side by side.
  Tests: changing-frames, native-sensitive-regions.
- A key looks for the focus no further than where it is, and a point over an embedded frame asks which frame is there, not
  every frame in turn. Test: focus-read.

### Fixed

- A password manager's menu in a page of the operator's own browser no longer ends the session. Chrome lets go of a tab
  as soon as another extension adds a frame to it; the add-on now takes that frame out and holds the tab again within
  milliseconds, and a step that had sent no input starts over. The add-on asks for `scripting` on web pages for this and
  has to be updated (`adapter update`). Test: tab-held-again, read-lost-before-input; `scripts/qa/existing-leftover-sessions.mjs`.
- A page that asks whether to leave ("Leave site?") says so at once, in every read and picture. Reads said only that it was
  loading, for good; in the operator's own browser a `navigate` took its whole budget and then said completed. Test: leave-prompt.
- A `ref` lasts for the last 64 reads, not 8. Each step's own feedback is a read, so a long form filled field by field from
  one read lost its later refs. Test: engine-foundation.
- Several servers starting at once on a new computer no longer fail on the identity store. Test: profile-store-first-start.
- A click or move on something without a name tells the words in it or beside it (`near`), never a field's value, and an
  embedded frame that starts loading tells its address, without the query. Test: told-clicks.
- A read that was under way when the browser's connection broke is made again on the page as it came back; it answered a bare
  "cancelled". After an action, the answer says the connection broke. Test: session-comes-back.
- Every read or call that gives nothing says why and what to do next, and a person's browser that is not connected is told
  apart from one whose connections are all in use. Test: session-comes-back.
- A sensitive zone that names something in an embedded frame is covered; the picture was refused. Test: frame-zones.
- `waitFor: { kind: "text", text }`, `clean: true` for a session of its own, and a scroll `at` a point without its picture run
  as meant; the refusal of such a scroll mixed up how far and where. Test: guessed-shapes.
- A picture of a tab that is zoomed in or out shows the page, at the size it says. At 80% it was 56% larger than the page
  with a third of it blank, above 100% the right and bottom edges were missing, and in both a password's mask was drawn
  beside the password. Test: zoomed-tab.
- `set_files` on a page that takes the files and then replaces their field reports them given (`filesGiven`); it failed though
  the upload went through. An emptied field is not a success: the page may have refused them. Test: worker-misses.
- A pointer `move` goes to its point when the control there was replaced; a hidden checkbox or radio is pressed through what
  the page draws for it; of several matches the exact name, the only one shown or the innermost is taken, and ones really
  alike are listed with a ref and a place each. Test: worker-misses.
- A `clip` outside the view shows what is there without `fullPage`; it came out blank. Test: zoomed-tab.
- When another extension's frame makes Chrome let go of a tab, the answer says so and what to do.
- `{ kind: "key", text: "cmd+a" }` presses the chord; it typed "cmd+a" into the field. `duration` and `time` are seconds, as
  every other tool has them; `duration: 2` waited 2 ms.
- `ms` with `keepWaiting` is that pause; it was refused. A pause as long as its command's timeout no longer ends as timed out.
- `["Meta+a"]` is a chord; it failed halfway through a sequence. Key names are read in any case ("CTRL", "Page_Down").
- A console or network `pattern` with `a|b` or `.*` finds what it says; it matched nothing.
- `fill` on a native list chooses the option; it typed into the list.
- An unknown command says so; it started the MCP server, which waited in silence.
- An embedded frame out of view no longer costs every named action 2.5 seconds or more, and a wait for a named element
  4.5: Chrome does not answer a role query in a frame it is not drawing, so the frame's tree is read beside a slow query.
  Frames of one site searched together no longer undo each other's search. Test: idle-frames.
- A picture on a page with a frame that loads only when scrolled to took up to ten seconds, and a settled wait ran its
  whole time. Such a frame is not waited for, and a slow one holds up a picture or an action for 1.5 seconds from when it
  appeared. Test: idle-frames.
- `state: "settled"` answers half a second after the page's last change, and a clock or slideshow no longer keeps a page
  from being settled. Tests: idle-frames, page-waits.
- A password in a frame that came and went while a picture was taken was seen by neither of the two searches for it, and
  the picture showed it. Such a picture is now taken again. Test: changing-frames.
- A page whose frames keep changing gets its picture right after a change; the wait for a quiet moment took the whole
  time allowed. A frame that leaves during the search costs another try, not the picture. Test: changing-frames.
- A picture asked for with an action follows a document the page starts loading meanwhile; it was `stale_target`. Test:
  own-pauses.
- The text of a long page is read in time with its length; 1,500 parts took over a second. An observe of a flat page whose
  tree does not fit one reply names its controls; it came back without any after four tries. Test: long-pages.
- A page with more than sixteen frames can be settled, and a wait on one ends early like any other; every such wait ran to
  its limit. Test: page-waits.

## [0.8.3] - 2026-12-23

### Fixed

- A new tab in the operator's own browser opens when that browser has no window: it gets one behind the operator's work,
  and the window closes with the session. It was refused at once with `connection_failed`. The add-on changed: run
  `adapter update`. Tests: session-window, scripts/qa/existing-leftover-sessions.mjs.
- A page at a phone's width is that wide where the system draws classic scrollbars (Linux, Windows): 390 was laid out at
  375. A phone draws its scrollbar over the page. Test: call-cost.

## [0.8.2] - 2026-12-23

### Changed

- A session's identifier is ten characters instead of 43. The model writes it out in every call, which cost it about 35
  tokens and a quarter of a second each time. Test: call-cost.

### Fixed

- Our own browser goes to a phone's width. No Chrome window on macOS gets below 500, so a resize to 390 ran its whole
  time, left the page at 500, and a session started at 390 opened at 500. Test: call-cost.
- Keys sent to whatever has the focus, and the focus read, give an embedded frame that is still joining a moment instead
  of refusing at once, as clicks do. Test: focus-read.
- An address wait takes a class of characters, as in `**/products/[0-9]*`; it could never match. Test: call-cost.

### Removed

- The September rebuild's plans, handoffs and superseded audits, its connection prototypes, and check scripts that neither
  tests nor releases ran. Code in the product that nothing called.

## [0.8.1] - 2026-12-22

### Fixed

- A click read from a screenshot was refused on many real pages after a scroll. It now presses the control when the page
  takes its tooltip off, opens its menu or highlights it because the pointer came; when a closed menu lies over it or it
  floats over something that can be pressed too; when several read the same and the one shown is still there; when it ends
  up under a bar at the window's edge; and when it slides for up to a second. On eight public sites 91 of 96 such clicks
  land, 51 on 0.8.0, and none on another control. Test: followed-points.
- A wait on a page with a decoration that moves for good ran its whole time. One that has run for 15 seconds no longer
  counts as loading. Test: page-waits.

## [0.8.0] - 2026-12-22

### Added

- A click read from a screenshot follows its control. Each screenshot remembers the controls it showed, so a `click_at`
  presses the same control after the page scrolled, moved, resized or rebuilt it, and the step says `followed`. One that
  is gone or no longer unique is refused, with a fresh picture in the same answer. Test: followed-points.
- `wait_for` takes `state: "settled"`: until the page stops changing. `wait_for_load_state` and `networkidle` mean the
  same. Test: page-waits.
- A session whose link to the browser broke goes on: it takes its own tab back by itself, or opens its page again.
  Standalone server and bridge only. Test: session-comes-back; live: scripts/qa/existing-leftover-sessions.mjs.
- Site notes: a Markdown file per host in the folder `sites` of Newton Browser's own folder is given to a session once,
  when it first lands there (`siteNote`). None are shipped. Test: site-notes.
- A local call log, off by default: one line of facts per call and nothing from the page. Test: call-log.

### Changed

- Waits wake on the page's own changes instead of reading it four times a second. One whose page has stood still for
  five seconds with nothing loading ends early and says what the page shows (`seen`); `keepWaiting: true` waits the full
  time. Test: page-waits.
- A session unused for 30 minutes gives its browser or tab back, and opens its page again at its next call: signed in as
  before in its own browser, and later when a field holds something typed. An action is refused once with
  `page_reopened`, so nothing is pressed on a page not looked at. Test: session-comes-back.
- A tab opened for a session closes 20 seconds after its client is gone, unless a person has it in front. Needs the
  updated tab add-on. Test: session-tab-leaving.
- A scroll returns a picture to a caller that has been looking at pictures, and a screenshot taken right after an action
  says once that `observe: "screenshot"` would have brought it. Test: pictures-with-actions.

### Fixed

- Reading a heavy page could close the link to the operator's browser and end the session: many large answers at once
  mixed on the way. Test: native-parallel-messages.
- `back` and `forward` within a page answer when the page has moved. On a busy page they answered early, and the next one
  could be lost. Test: history-commits.
- A scroll on a busy page no longer answers `unknown` before the page had drawn it. Test: history-commits.

## [0.7.50] - 2026-12-22

### Added

- A target can be a control by its text alone (`{ text: "Details" }`, role `control`): any button, link, field or option,
  the one that reads exactly so before those that contain it, refused when several match. A role alone, or an empty name,
  finds the only element with that role. Test: plain-commands.
- `click_at` takes `clickCount`, so a double or triple click works on a point. A repeat lands only in the document that
  took the first click. Test: plain-commands.
- `scroll` with a target and no distance brings it into view (`scroll_into_view` means the same). Test: plain-commands.
- `wait_for` takes `ms` alone: a pause of that length, for a page that shows nothing to wait on. Test: plain-commands.

### Changed

- Commands that agents sent and had refused now run as the one thing they mean: text with state `visible`, a wait given
  as `condition`, `ms`, `seconds` or only a timeout, an action sent as JSON text, `steps` on the command, `type` with no
  target (the focused field), a point in `at` or in the target, `values` with one option, a timeout past the maximum.
  Of 108 refused commands in past sessions 0.7.49 ran 22 and this runs 78; of 20,269 commands none that ran before is
  refused or changed. A point still has to name its screenshot. Test: argument-normalization.
- Opening a `file:`, `about:` or `javascript:` address says that only http and https pages open.

## [0.7.49] - 2026-12-22

### Added

- `browser.act` takes `observe: "screenshot"`: the receipt comes back with a picture of the page the action led to, once
  it loaded (or 2 s on) and its finite transitions finished, so looking after an action needs no second call. Its
  `captureId` works with `click_at`. `maxBytes` bounds the receipt's text; the picture has its own bound. Test: fast-lane.
- `afterPrevious: true` on a command runs it only if the command before it succeeded, and otherwise refuses it with
  `previous_failed` and no input. A client that starts each call while the model writes the next one can send several in
  one turn, and a failure stops the rest. Test: fast-lane.
- `check` and `uncheck` put a checkbox, radio or switch (native or `aria-checked`) in that state and read it back; one
  already in it is not clicked. Test: fast-lane.
- Names and shapes from other browser tools run as the exact command they mean: `goto`, `open`, `tap`, `double_click`,
  `right_click`, `press_key`, `select_option`, `upload_file`, `wait`, a target written flat on the action, `"#id"` as a
  target, a scroll `direction`, `submit: true` on a fill, a list of actions. The result still lists each rewrite. Test:
  agent-call-shapes.

### Changed

- Reading a long page's controls takes one pass over its DOM instead of 15 accessibility searches that each walk the whole
  page (a long encyclopedia article: about 0.8 s to 0.05 s). A page the DOM cannot speak for (a closed shadow root, an
  open modal, browser-drawn media or date controls) is still read through the searches. Test: fast-lane.
- A screenshot with nothing to mask goes out as Chromium encoded it instead of being decoded and compressed again, and the
  tiles `click_at` compares are computed only when a point is used.
- Per-control reads of an observation run together instead of one after another.

### Fixed

- An action on an element named by role or selector was refused at once (`search_incomplete` or `evidence_unavailable`)
  whenever an embedded frame was loading or being replaced, which on a page with a reloading ad or app widget was always.
  It now waits up to 1.5 s for the frames to settle, then searches the frames that are ready. Test: fast-lane.
- A wait gave up with `evidence_unavailable` when a frame was replaced during one of its checks, long before its own limit,
  and one check that never answered used up the whole wait. It keeps checking until its limit. Test: navigation-probe.
- A request to an embedded frame that then left was never answered, so in a browser Newton Browser started the command
  sat until its limit, and enough of them (256) would have refused every later request of the session. They now fail the
  moment the frame leaves. A click whose frame left while the button was held no longer ends the session. Tests: cdp-pipe,
  existing-page-family-route-capacity, fast-lane.
- A button the page moved between measuring it and pointing at it was reported covered or moved. It is measured again
  before anything is pressed; one that stayed put and is covered is still refused at once. Test: fast-lane.
- Filling a search box failed whenever the page swapped it for its scripted one on focus (`stale_target`, or `not_found`
  because the new one has another role): 3 of 6 tries on a large encyclopedia. A field named by role or selector is found
  again, under the same name when its text role changed. Enter goes to the field that took the focus, also when the swap
  falls inside the keystroke. `type` and keys are never sent twice. Test: fast-lane.
- A sequence whose `maxBytes` could not hold its receipt was refused with `output_budget`, which did not say that nothing
  had run. It gets the least that holds it, and the result lists the change. Test: argument-normalization.
- A name not on the page yet is looked for again for up to 1.5 s while its document is still loading.
- The page read after an action came back empty when the page rebuilt or replaced the element during it. Test: fast-lane.
- A wait for text ignores case, so text a stylesheet capitalizes is found as it reads. Test: fast-lane.
- The list of rewritten arguments was dropped from a result that carried a picture. Test: fast-lane.

## [0.7.48] - 2026-12-15

### Fixed

- The tab add-on stayed unreachable (`adapter_unavailable`) while Chrome and its native host were running. The host
  holds 16 connections, and connections its clients kept open (on the Mac where it was seen, four MCP hosts of one
  Codex app, running for hours) filled them; every later connection was dropped before it was read, so discovery and
  new sessions failed with nothing saying why. A full host now retires the connection idle longest (no request pending, none
  for a minute) to make room, which releases that connection's tabs; when every connection is in use it answers
  `native_connection_capacity`, and `adapter status` reports that instead of `adapter_unavailable`. Test:
  native-broker-capacity.
- When its native host exits (killed, crashed or replaced), the tab add-on starts a new one at once, with up to six
  tries a second apart and doubling, and releases the tabs the old host's connections held. It used to connect only when
  Chrome started its worker, so the add-on stayed unreachable until the worker restarted. Test: tab-adapter-response.

## [0.7.47] - 2026-12-15

### Added

- A `click_at` or `move` step names the element under the point (`hit`: role, name, its ref when it has one, and the
  embedded frame's origin), read before the input; on a clipped screenshot it also gives the `clip`. Page coordinates
  sent against a clipped capture used to click something else with nothing in the receipt to show it. Test:
  agent-receipts.
- `browser.screenshot` takes `scale` (0.1 to 1): `0.5` returns half the width and height, about a quarter of the image
  tokens. `click_at` takes points of the returned image and maps them back. Test: agent-receipts.
- A screenshot taken while the page or one of its frames is still loading says `loading: true`, and a `click` or
  `click_at` without `waitFor` that started loading a page or frame says `navigation: { state: "started" }`. A capture
  right after a click used to show a half-rendered embedded app as if it were finished. Test: agent-receipts.
- `browser.command` carrying an action (a call written as `browser.act`) runs it as `browser.act` and lists the rewrite
  under `normalized`, in the stdio server and the socket bridge. An embedding host keeps its own tool policy and
  reroutes with `normalizeToolArguments`, which now returns the tool to run. Test: agent-call-shapes.

### Fixed

- `browser.session.start` in mode existing takes `timeoutMs`. The published schema, which merges the modes for clients
  that cannot show them apart, now marks each field "Mode owned only." or "Mode existing only.", and a field of the
  other mode is refused with a detail that names its mode and what to do instead. Test: agent-call-shapes.

## [0.7.46] - 2026-12-03

### Fixed

- In existing-browser mode, a page holding more than 128 cross-site frames (time.is holds about 178 ad frames) no
  longer quarantines its tab. The tab add-on leaves a frame past its bound out of the session, as the engine leaves it
  out of reads, and runs it if it started paused. Before, the next stop failed `cleanup_uncertain`, the session stayed
  listed as quarantined and the tab it opened stayed open in the person's Chrome. Needs the add-on from this release.
  Test: tab-route-retirement.

## [0.7.45] - 2026-12-03

### Fixed

- `set_files` takes SVG files, such as an app's navigation icon or a logo, checked like HTML by their first bytes.
  Before, an `.svg` upload was refused `file_type_not_allowed`. Test: upload-files.

## [0.7.44] - 2026-12-03

### Fixed

- A page whose ad frames reload inside frames left out of the directory no longer fails every read until they
  leave. Such a frame, whose parent the directory never knew, shows nothing a read can place: reads, selector
  targets and role searches skip it, and a whole-page read says incomplete. Before, reads failed
  `search_incomplete` for about 15 s at a time, so a watch on a public clock page reported each change about 20 s
  late. A child frame replaced mid-read is likewise left out of the read instead of failing it. Test: frame-bound.

## [0.7.43] - 2026-12-03

### Fixed

- `browser.watch` start reads its scope again when the first read comes back `stale_target`, half-read or failed
  while the page redraws it (a ticking clock, a chat drawing a reply), instead of refusing the watch. A scope that is
  not there is still refused at once. Test: page-watch.

## [0.7.42] - 2026-12-03

### Fixed

- A page holding more than 128 frames at once (an ad-heavy page held 178 cross-site frames) no longer ends its
  session. The frames past the bound are left out of reads, which say incomplete; before, every later call failed
  `evidence_unavailable` and a watch on the page ended as `page_closed`. Test: frame-bound.

## [0.7.41] - 2026-12-03

### Added

- `browser.watch` watches part of a page and returns its change as soon as it shows, instead of an agent sleeping and
  reading again (a support chat's reply, a job's status). `start` takes the scope's text (a ref, selector or semantic
  target, or the whole page; shadow roots, closed ones included, and frames inside it) and returns a `watchId`;
  `wait` returns the added and removed lines once they settle, `unchanged` after its timeout (a change in between is
  still reported by the next wait) or `ended` (navigation, page closed, scope gone, `endAfterMs`, stop, session stop).
  `until` narrows a change to text appearing, text disappearing or lines added. Reads run in the session's lane
  between other commands, on the page's DOM and frame events and at least every second, so a tab in the background
  of a person's browser is watched too; nothing is added to the page. With `notify: "file"` the stdio server and the
  bridge also write each change as a JSON line to a private file a harness can follow (Claude Code's Monitor on
  `tail -F`). Test: page-watch.

## [0.7.40] - 2026-12-02

### Fixed

- A scoped read expands only its scope. It comes back with the scope's ancestors and siblings, and the bounded
  expansion spent itself on those, so a read scoped to an app's iframe in a large admin page said `rendered_subset`
  though the scope was read in full. Test: app-frame-controls.

## [0.7.39] - 2026-12-02

### Fixed

- A read scoped to an embedded frame includes the frames inside it. A frame nested in an included frame was checked
  against that frame's document node, which the check never reaches, so it was always left out: the chat launcher an
  app embeds was missing from a read scoped to the app, and the read still said it was whole. Only a frame directly
  under the scoped element is checked now. Test: app-frame-controls.

## [0.7.38] - 2026-12-02

### Fixed

- An embedded frame is read whole (up to 20,000 accessibility nodes) without role queries, for page and scoped reads
  alike. In 0.7.37 a read scoped inside an app frame (its rules table) still used the bounded expansion and missed the
  row icons; a frame Chromium throttles no longer costs the 2.5 s role-query wait first. A read whose expansion reaches
  every node is whole, not `rendered_subset`. Test: app-frame-controls.

## [0.7.37] - 2026-12-02

### Fixed

- Controls inside an embedded cross-site app frame come back from observe with refs when Chromium withholds role
  queries into that frame (an app throttled out of view or in a background tab of the person's own Chrome). Observe
  now reads such a frame's accessibility tree whole, as role targets have since 0.7.32, instead of a bounded expansion
  that stopped before the app's controls and left the frame empty with `rendered_subset`. An embedded frame whose
  bounded read stops short is read whole too, so a read scoped to an app frame is no longer partial for that reason.
- A read scoped to an iframe element is no longer marked `rendered_subset` merely because it holds a frame: observe
  reads that frame's document itself.
- An icon-only control in a table row (a pause, analytics or edit icon whose tooltip names it only on hover) carries
  its row, named by the row's first other cell, in `context`, so it can be chosen by ref without a screenshot.
  Test: app-frame-controls.

## [0.7.36] - 2026-11-29

### Fixed

- A page Chrome took away by detaching its debugger now says so. When Chrome ended the debugger session on a tab
  (`target_closed`, `canceled_by_user`), the next act on that page failed as a bare `unknown_page` and Chrome's reason
  was lost; it now fails `connection_lost` with "Chrome detached the debugger from this tab (reason)." A tab the person
  closed is still `unknown_page`.
- Stopping a session closes the new tabs it opened even after Chrome detached the debugger from them, instead of
  leaving them open in the person's browser. An operator's own tab is never closed. The tab add-on keeps that record,
  so existing mode needs its worker updated. Test: tab-detached-created.

## [0.7.35] - 2026-11-25

### Fixed

- `set_files` uploads through a button that opens the browser's file chooser. A media library's Upload button makes
  its file input only when clicked, so there was no input to fill and images could not be uploaded at all. When the
  target is an upload button or label with no file input of its own, it is clicked as a person would, with the file
  chooser held for that one action, and the files go to the input the chooser opened for; the page's own change
  handling runs. A chooser that takes one file refuses several, and a button that opens no chooser is refused saying
  so. Any other element is still refused without a click. The tab add-on allows the chooser hold, so existing mode
  needs its worker updated. Test: file-chooser-upload.

## [0.7.34] - 2026-11-25

### Fixed

- Screenshots of photo-heavy pages. A lossless capture of a 1728x878 email builder full of product photos is larger
  than the 4 MiB a reply may carry, or than the default `maxBytes` once masked, so every screenshot was refused
  (`output_budget`, or `evidence_unavailable` when the reply itself was too large). When the PNG does not fit and nothing
  in the capture needs a mask, the screenshot is now a JPEG (`mimeType` says which), and `click_at` still checks its
  points against what was captured, read in bands when one capture is too large. A capture with a password or payment
  field in view stays a masked PNG or is refused, saying why. Test: photo-capture-budget.
- `type`, `fill` and `clear` on a combobox built as a wrapper (chips, a toggle and a filter input inside
  `role=combobox`) reach the one text field it holds, as a person's typing does; they were refused as
  `target_not_editable`. A combobox with several text fields, or none, is still refused. Test: combobox-typing.

## [0.7.33] - 2026-11-25

### Fixed

- A role target on a page with several cross-site frames out of view no longer runs out of time. 0.7.32 searched
  frames one after another, so each frame that withheld its role query added its own 2.5 s bound: on a docs page with
  four embedded examples below the fold a click took more than the default 10 s and timed out. Every frame is now
  searched at once and the bound is paid once. Test: offscreen-frame-targets (seven frames, five below the fold).

## [0.7.32] - 2026-11-25

### Fixed

- Role targets work on pages that embed cross-site frames out of view. Chromium answers a role query only after the
  frame renders, and it throttles a cross-site frame scrolled out of view or hidden, so every action by role on such a
  page (an email builder with its assistant panel and previews) was refused as `search_incomplete` ("An embedded frame
  did not answer the accessibility search within 2.5 s"). A frame that withholds the query is now searched through its
  accessibility tree, which Chromium still answers: the action finds its target, a second match in that frame is still
  `ambiguous`, and a frame whose owner is hidden holds no target, since a click would reach content nobody can see.
  Test: offscreen-frame-targets.

## [0.7.31] - 2026-11-17

### Fixed

- A tab the tab add-on cannot attach to now says why. The `attach_failed` error of `browser.session.start` on an
  existing tab carries Chrome's own reason in `detail` (for example another extension's frame in the page, or another
  debugger already attached), with page paths and queries removed. It was swallowed, so the cause of a lasting
  `attach_failed` on every open tab could not be seen.
- When Chrome ends the debugger session on a held tab, the add-on passes Chrome's detach reason
  (`target_closed`, `canceled_by_user`) with `Newton.pageClosed`, and the next command on that tab fails
  `connection_lost` with that reason in its detail.

## [0.7.30] - 2026-11-16

### Fixed

- `adapter update` with the `worker.js` already installed answers `no_update` without connecting to or reloading the
  browser. The reload replaced the browser's connection and instance, and a failed smoke check then left the adapter
  needing recovery for no change at all.
- `adapter recover` finds the browser's current connection itself: with no `--connection`/`--instance`, or with IDs a
  reload has replaced, it uses the only connected browser and reads its instance, instead of failing
  `browser_connection_missing` and needing IDs rediscovered by hand. Several connected browsers answer
  `browser_connection_ambiguous`; pass the IDs `adapter status` lists.
  Tests: adapter-update-transaction, adapter-cli-update.

## [0.7.29] - 2026-11-16

### Fixed

- `press` and `type` reach a code editor's focused input. VS Code web (Cloudflare's Worker editor), Monaco and
  CodeMirror take keys through a textarea they keep at zero size, so both were refused as `target_not_editable`
  ("hidden or has no size") even on the focused textbox. An element holding the page's keyboard focus now takes keys
  and text without a visible box, as a person's keyboard types into it; a hidden field without focus is still refused,
  and pointer actions still need a box. A focused element with the textbox role (an EditContext editor) takes typed text.
  Test: focused-hidden-editor.

## [0.7.28] - 2026-11-14

### Added

- `readSignIn` and `restoreSignIn`, host-only: a host that restarts its browsers keeps a running session's sign-in
  itself. A closed browser drops session cookies and session storage, and a worker session's changes never reach its
  login source, so a refreshed or session-only sign-in was lost on every restart. `readSignIn` gives the session's
  cookies (session ones included), and for each origin its pages and frames hold, local storage, IndexedDB and the
  selected page's session storage; with `site`, only that site's and its subdomains'. `restoreSignIn` checks a kept
  state's shape and writes it into a running session as `adoptSignIn` does.

## [0.7.27] - 2026-11-13

### Added

- `fillSignIn` takes a one-time sign-in code: a field with `code: true` (4 to 12 letters or digits, never `secret`)
  goes into one code field, a field marked `autocomplete="one-time-code"` included, which model fills still never
  reach, or, given the first box, one character per box of a split code input, each box focused in turn while the page
  moves focus on its own. When typing leaves the boxes short (an input that takes a code only from a paste), the code is
  offered once as a paste event on the first box. A password, payment or passkey field, or a split input of another
  length, is refused as `not_code_field`. Only outcomes come back, never the code.
- `forgetSite`, host-only: forgets one site's sign-in (a sign-in consent taken back). Its cookies, on the site and every
  subdomain, are removed and its stored data (local storage, IndexedDB, caches, service workers) cleared for the given
  origins and each host it held cookies for, in a running session (`sessionId`) or in a login source's saved state
  (`sourceId`, published as its next generation). Counts only; `cleanup_uncertain` when a cookie of the site is left.

## [0.7.26] - 2026-11-10

### Fixed

- Screenshots of store checkouts are no longer refused as `evidence_unavailable`. A checkout keeps a hidden
  (display: none) cross-site wallet frame with card fields; Chrome has no box model for its owner, and mask discovery
  refused the whole capture. A frame whose owner element proves to have an empty box, or a zero-area content box,
  paints nothing and is passed over; an owner with a box but no box model still refuses. Shown card frames are
  masked as before.
- A document read scoped to a container that matches several elements reads the first one that renders. A checkout
  keeps a hidden phone copy of its order summary (`aside`) before the desktop one, so the scoped read returned
  nothing and `work_limit`: the hidden scope reported no visited nodes, which counted as the node budget spent.
- `adoptSignIn` carries a sign-in made on a separate origin. Storage was written only to origins the running
  session's page already held, so when that page sat on the sign-in form (another origin) none of the app's local or
  session storage came across, the counts said nothing was skipped, and the page reloaded the sign-in form. Origins
  the page does not hold are now opened in its tab first (the page the person ended on, or the origin's root), with
  page scripts off until their storage is written so a signed-out app cannot send the tab away; that document is
  then replaced. Afterwards the page opens where the person ended (`opened`) instead of reloading: an app's sign-in
  route shows its form even when signed in. `originsLeftOut` lists origins whose storage still could not be written.
- A semantic click on a FAQ heading is no longer refused before dispatch as `search_incomplete` ("an embedded
  frame did not answer the accessibility search"). Storefronts load tracking sandbox frames styled 0x0 and hidden;
  they keep their default 2 px border, so the frame counted as rendered by its 4x4 border box, and Chromium never
  answers an accessibility query for it. A frame now counts as rendered only when its owner's content box has area.
  Shown frames are still searched, so an action still rules out a second match.
- A selector that is not CSS (such as `h3:has-text("...")`) fails as `invalid_arguments` saying so, instead of
  `evidence_unavailable`.

### Added

- `browser.observe` mode `geometry` (optional `scope`): a bounded, read-only layout read for responsive checks. It
  returns the layout viewport, scroll position, document `scrollWidth`/`scrollHeight` and `horizontalOverflow`; the
  outermost shown elements extending past the viewport edge and not clipped by an ancestor (`wider`; 1 px
  screen-reader helpers and off-canvas fixed drawers left out); elements whose own text runs past their box
  (`clippedText`, with `ellipsis` when the page truncates on purpose); shown images and those not loaded; and pairs
  of unrelated text boxes or form fields that intersect (`overlaps`; fixed and sticky layers left out). Each entry
  has a ref, a short label and its box in document CSS pixels; lists keep 12 entries, counts are exact, at most 6000
  elements are examined (`work_limit` past that), and a tight `maxBytes` drops entries (`output_limit`). It reads
  boxes and computed styles in the read-only world only; it never scrolls, focuses or loads anything.
- A document read whose scope is hidden or collapsed (a closed accordion panel) returns `scopeHidden: true` with
  its empty text, so it reads as "expand it first" rather than as a page with nothing in it.

## [0.7.25] - 2026-11-01

### Fixed

- A semantic target finds a control whose label carries invisible characters. A cookie banner's
  "Reject all" button whose label starts with a zero-width space and a space was refused as `not_found`:
  the name had to be sent byte for byte, and observe printed it raw, so a name copied from the observation
  did not match. Observations now show names as they read (zero-width and other invisible format
  characters dropped, whitespace collapsed), and a semantic name is compared the same way after an
  exact try as written. `exact: false` matches any part of the name, ignoring case.
- A dialog scope finds an `alertdialog`: a semantic role also finds its ARIA subclass roles (`dialog`:
  `alertdialog`; `textbox`: `searchbox`; `menuitem`: `menuitemcheckbox`, `menuitemradio`), in targets and
  in `observe.query.role`. `role: "dialog"` with part of a name that runs on into the description found
  nothing (`not_found`, or `search_incomplete` while a frame was loading).
- A read scope no longer fails as `search_incomplete` while a frame is still loading: it takes the
  first match among the frames that are ready (an action still needs every frame, to rule out a second
  match), and a frame that never committed stops counting after ten seconds, as it does for observe.
- Every rejected or failed receipt carries `detail` (top level and on the failing step): why, and what
  to do next. A semantic or selector miss lists what has the role and whether part of a name matches
  (`exact: false`); an ambiguous target names its matches; `search_incomplete` says which frames were
  loading or did not answer; `target_not_editable` says whether the element is disabled, hidden,
  read-only or out of view; `target_covered` keeps `coveredBy`. A scope that finds nothing says the same
  in the observation's `detail`, and a command refused before it ran (a commandId gap or conflict, a full
  queue) says why in the tool error's `detail`.

- The installation-lock crash test no longer passes or fails by timing: its lock-owner fixture exited
  right after reporting the lock, and dropped the macOS lock handle, so the lock could be released before
  the check.

### Added

- A ref target accepts the `snapshotId` of the observation it came from (`{ kind: "ref", ref, snapshotId }`).
  A ref that is gone then fails with the new `stale_ref` and says why: the snapshot expired, the page
  navigated, the ref is on another page or was never issued. A live ref acts as before; without
  `snapshotId` a gone ref is still `stale_target`, now with the same detail.
- `newton-browser bridge` serves the MCP tools for an agent whose MCP connection dropped (macOS and
  Linux): HTTP on the Unix socket `bridge.sock` (0600) in the app data directory (0700), no TCP port,
  one JSON-RPC message per `POST /mcp`, one engine so sessions persist across requests, one bridge per
  data directory (a socket left by a killed bridge is cleared). Each request also needs a random bearer
  token written to a user-only `bridge.json` beside the socket, and requests with a browser `Origin` are
  refused; both files are removed on exit. `newton-browser call <tool> '<json>' [--out DIRECTORY]`
  reads that file, makes one call over the socket and prints the result, with images written to files
  and listed by path.

## [0.7.24] - 2026-10-31

### Added

- Embedding API `fillSignIn(sessionId, { commandId, site, fields: [{ target, value, secret }] })`, host-only (not a
  model tool): fills a saved sign-in into the selected page as typed input. Every field is checked before any is
  typed: its frame, as the browser reports it, must be on `site` or a subdomain over https (http only on loopback;
  an address must match exactly), so look-alike hosts and cross-site frames are refused (`frame_off_site`); a
  password field takes only a secret value (`sensitive_target`) and a secret value goes only into a password field
  (`not_password_field`). The values stay beside the command, never in it, its retained receipt, an observation or
  an error, and are cleared once it ran; the result is the receipt plus each field's outcome. Model fills of
  password fields are refused as before.
- `adoptSignIn` carries a person's sign-in beyond cookies: for each origin the sign-in session's pages and
  frames hold, its local storage, the selected page's session storage and IndexedDB (schema and JSON-safe
  records, best effort), into the origins the running session's page holds, before the reload. It resolves to
  `{ cookies, localStorageItems, sessionStorageItems, indexedDb: "copied" | "partial" | "unsupported" }`; a site that
  keeps its sign-in in storage reloaded signed out.

### Fixed

- Screenshots of pages with many sensitive inputs (checkouts) are no longer refused with `work_limit`: only
  visible fields inside the clip count toward the mask limit, frames outside the clip are not read, and an
  embedded cross-site frame past a budget is masked whole instead of refusing the capture. The page's own
  document past a budget still refuses; nothing shows that was masked before.
- Clicks on custom-element buttons whose label is slotted through shadow roots (design-system buttons)
  land instead of being refused as `target_covered` by the button's own element or its slotted label. A
  real overlay, including an ancestor's own, is still reported.
- Upgrading the installed package in place no longer leaves Codex and Claude Code with a closed
  connection. Registrations pinned the package version (`NEWTON_BROWSER_EXPECTED_VERSION`) and the
  server exited before the handshake when it differed; installs no longer write the pin, and a stale
  pin from an older registration is noted on stderr (`newton_browser_registration_stale`) while the
  server starts.
- Releasing a session's tab on a page with unsaved changes no longer leaves it open and claimed behind
  "Leave site?". The tab adapter closes a tab opened for the session while still attached and accepts
  that dialog (a tab that does not close in 4 s is released open); releasing a kept tab, or a client
  disconnecting, dismisses a pending "Leave site?" the session raised and stays on the page. A claim
  quarantined after a slow or failed detach now ends once the detach is proven instead of holding the
  tab until the adapter restarts. Requires the updated tab adapter.
- Raw CDP clients of the tab adapter get input that lands where they sent it. Input sent while a
  screenshot is in flight waits for it (Chrome scaled it by the display's scale factor over an emulated
  one, so clicks under `Emulation.setDeviceMetricsOverride` landed elsewhere); a held tab renders as
  shown from the moment it is claimed, so top-level input reaches cross-site frames of a background tab
  (it landed in the top document); `Emulation.clearDeviceMetricsOverride` is forwarded.

## [0.7.23] - 2026-10-26

### Fixed

- The tab adapter forwards the other commands the engine sends on a borrowed tab: `Runtime.getProperties`
  and `Runtime.releaseObjectGroup` (covering-layer and script-clickable discovery returned nothing),
  `Runtime.enable` and `Log.enable` (console reads were always empty) and `Input.setInterceptDrags` and
  `Input.dispatchDragEvent` (every `drag` failed).
- `browser.network` works for a tab of the operator's browser: the tab adapter refused `Network.enable`
  on every route, so existing-mode network reads were always empty (`collecting: started`, no entries).
- Network records include requests made by embedded cross-site frames, each with `frame` (the frame's
  origin). While network is recorded, a new frame starts paused until its own recording is on, so its
  first requests (an embedded app's boot calls) are kept; frames were attached without waiting and those
  were lost. Existing mode pauses frames only with an adapter that can resume them (`resume_targets`).
- A borrowed tab of the operator's browser renders as shown while a session holds it (CDP focus
  emulation; nothing is activated or brought to the front). A background tab ran no animation frames:
  a cross-site embedded app frame stayed white in screenshots for as long as it was observed, its CSS
  animations and frame-driven reveals never advanced, and pointer input aimed at it had no painted frame
  to land on, and upload dialogs whose queues advance on frames failed every file. Requires the updated
  tab adapter; with an older one the previous hidden-tab fallbacks apply.
- `click_at` and `move` over a cross-site embedded frame are dispatched in that frame's own session at its
  own coordinates. Chrome routed the root-level press by the frame's painted hit-test data, which a
  background tab's frame did not have, so the press was acknowledged and landed nowhere.
- `target_covered` names an open modal dialog when its backdrop (beside the dialog, not around the target)
  covers the target; it reported only `div`.

### Added

- `scroll` reaches embedded frames: a frame element as `target` (for example
  `iframe[title="Preview"]`) scrolls the document inside it, and `at: {captureId, x, y}` scrolls at a
  screenshot point in whatever frame is under it. Both wheel in the frame's own renderer, and the receipt
  is `met` when the window or any scroller around the element under the point moved (an editor preview
  scrolls an inner wrapper, not its document).
- `browser.observe` mode `focus` reads the focused element for keyboard checks: its control view and ref
  (across same- and cross-site frames and open or closed shadow roots), whether `:focus-visible` matches,
  and its computed outline (style, width, colour, offset) and box shadow. `focus.found` is false when
  nothing in the page has focus. It is a fixed read-only query, not page script evaluation.

## [0.7.22] - 2026-10-22

### Fixed

- `set_files` on an upload button or label uses the file input it stands for: the label's control, or
  the only file input in the nearest enclosing element that has any. Pages with one hidden input per
  picker made every page-wide selector `ambiguous`, and the visible button returned
  `target_not_editable`. Two inputs at the same level still return `ambiguous`.

## [0.7.21] - 2026-10-20

### Fixed

- `resize` in an owned browser reports `met` when the page is the requested size less a classic
  scrollbar. On Linux and Windows a 390 px window reads as 380 px wide, so the receipt waited until
  `timed_out` although the viewport had changed.
- Screenshots of pages with many cross-site frames no longer fail with `work_limit`: masking searches
  up to 64 separate renderer roots (a product page with widget and tracking frames had 31-33).

### Added

- `set_files` uploads HTML, ZIP, CSV, PDF and JSON files as well as images and video, for import
  dialogs such as an email template with its images zipped beside it. Each type is still checked by
  its first bytes, and the per-file and total size limits are unchanged.

## [0.7.20] - 2026-10-08

### Added

- Downloads in owned sessions. Headless Chromium refused every download unless a client allowed it,
  so a click on a download link was acknowledged and nothing was saved. Owned sessions now save
  downloads into the session's own folder (removed with the session), and `browser.downloads` lists
  them oldest first with `downloadId`, the site's file name, source URL, state (`in_progress`,
  `completed`, `canceled`) and bytes. A host reads a completed file with `downloadFile(sessionId,
  downloadId)` from the embedding API; the model never sees a host path. Sign-in sessions, whose
  profile becomes the shared login, do not save downloads.

## [0.7.19] - 2026-10-07

### Fixed

- `browser.session.start` in owned mode refuses a `sourceId` that is an existing-browser `connectionId`
  or `instanceId` (`invalid_arguments`, phase `source_is_existing_browser`). It used to be taken as a
  new login source name and opened an empty, signed-out profile instead of the operator's browser.
  The published `sourceId` says it is a saved login source name and that those IDs go with mode
  `existing`.

## [0.7.18] - 2026-10-07

### Fixed

- `browser.existing.discover` no longer reports `incomplete: true` because a native host that
  crashed left its connection file behind. Connection files whose process is gone are removed when
  the connections are listed, so discovery returns the live browser's tabs without a failed probe,
  and `session.start` in existing mode no longer needs a `connectionId` to choose between the live
  browser and a dead one. A directory full of such files also stops counting toward the 32-file limit.

## [0.7.17] - 2026-10-07

### Fixed

- `browser.session.start` is published as one object instead of a root `oneOf`. Clients that cannot
  show a root `oneOf` merged its shapes and kept only `mode: "owned"` and the tab target, so models
  could not find `mode: "existing"` with a `new_tab` target and fell back to the signed-out owned
  browser. `mode` is now an enum and `target` lists both the `tab` and `new_tab` shapes; the
  description says which keys each needs and that they come from `browser.existing.discover`.
- An invalid `session.start` call with `mode: "existing"` is explained against the target kind it
  names: a `new_tab` target missing `instanceId` now reports `arguments.target.instanceId` required,
  not `target.url` "not allowed" from the tab shape.

## [0.7.16] - 2026-10-07

### Fixed

- In a background tab of the operator's browser, Chromium answers a role query only when another
  accessibility read follows it. Every semantic target (`{kind:"semantic",role,name}`) therefore
  failed there with `search_incomplete` after 2.5 s, and `observe` waited out its last role query on
  every call. Each batch of role queries is now followed by a one-node read that releases them:
  semantic targets resolve in milliseconds and `observe` no longer waits.
- `observe` queries open menu items and listbox options directly, so a menu that renders at the
  end of a large page is listed (it was cut off as `rendered_subset`, also with a text query).
- A background tab runs no frames, so content a page renders on a frame (virtualized grids,
  deferred commits) stayed out of the DOM: `wait_for` text timed out on rows a screenshot showed,
  and `observe` and document reads missed them. Reads and wait checks in a hidden borrowed tab now
  render one frame first.
- A full-page screenshot of a page that already fits its viewport no longer captures beyond the
  viewport. That resized the page, app shells relaid out their toolbars for it, and `click_at`
  points from the capture were refused with `stale_target` (or would have missed). A `click_at` on
  a capture taken in a hidden tab also checks the page under the same painted surface.

### Added

- `wait_for` with `text` and `state: "hidden"` (or `"detached"`) and no target waits for that text
  to go away, such as a "Publishing" progress message.
- A failed step's receipt carries `detail` when the engine knows why and what to do, for example
  `click_at`: "the page around this point changed since the screenshot; take a new one".

## [0.7.15] - 2026-10-06

### Fixed

- `click`, `hover` and the other pointer actions reach a control whose box has no size but whose
  children draw it, such as an icon button with an overflowing SVG: the children's drawn area
  stands in for the box, and the pointer aims at the part of it that shows. These were refused with
  `target_not_editable`.
- A fixed or absolutely positioned control inside a clipped ancestor that does not contain it (a
  fixed popup in a zero-height wrapper) counts as in view; only containing ancestors clip.
- The hit check before a click tests the point the pointer actually presses.

## [0.7.14] - 2026-10-05

### Changed

- A `maxBytes` below the 2048 minimum is raised to 2048 and listed under `normalized`, instead of
  refusing the call: a smaller budget only asks for less room than every result needs.

## [0.7.13] - 2026-10-05

### Added

- `drag`: `{ kind: "drag", target, to }` presses on `target`, moves to `to` and drops there. It
  completes native HTML5 drag and drop (Chrome intercepts the drag and the drop is delivered at
  the destination) as well as mouse-driven drags, and takes `waitFor` like `click`. Both ends must
  be in the same document. Agents had no way to drag before.

### Changed

- `dialog_accept` and `dialog_dismiss` without `dialogId` answer the page's one open dialog; with
  none open they return `stale_target` as before.
- A command without its own `timeoutMs` gets the default 10000 plus the `timeoutMs` of the waits it
  contains, so `{ kind: "wait_for", text, timeoutMs: 60000 }` is no longer cut off after 10 s. An
  explicit command `timeoutMs` still wins.
- Near-miss shapes: `press` with `key` (or `keys` as a string such as `"Control+a"`) becomes the
  `keys` chord; `drag` written with `source`/`from`, `destination`/`dropTarget`, or the kinds
  `drag_and_drop`/`dragAndDrop`, becomes the exact `drag`. Each rewrite is listed under `normalized`.
- The skill says what `search_incomplete` means: the page is still loading, so name the element with
  a CSS selector or retry.

## [0.7.12] - 2026-10-05

### Fixed

- `observe` in records mode applies `query`: `recordShape: "links"` with `query.text` returns the links whose text, description, href or context mention it, before the output budget is spent on the others; the default controls shape filters as the controls mode does. Before, records ignored the query and long pages came back cut at `output_limit`.

## [0.7.11] - 2026-10-05

### Changed

- A `waitFor` on an action that has no after-wait of its own (`navigate`, `fill`, …), or
  written on the command instead of the action, becomes a following `wait_for` step in a
  sequence, reported under `normalized`. `click`, `hover` and `click_at` keep their own.

## [0.7.10] - 2026-10-05

### Fixed

- Clients that open with the classic MCP `initialize` handshake connect. Claude Code
  2.1.228 does so (depending on its release and settings) and could not reach the server at
  all. That connection gets the same tools without per-request protocol metadata.
  `2026-07-28` clients are unchanged.
- `fill` and `type` accept `text` for `value`, reported under `normalized`.
- A `wait_for` without its own `timeoutMs` may use the whole command budget, so a longer
  command `timeoutMs` lets a wait outlast a slow page instead of stopping at ten seconds.

## [0.7.9] - 2026-10-05

### Changed

- **Near-miss arguments work.** `browser.act` and the read tools rewrite shapes agents
  commonly write into the exact command before checking it, and list each rewrite in the
  result under `normalized`:
  - a wait's condition nested in `waitFor`;
  - `waitFor.kind` used as the state;
  - flat `ref`/`selector`/`role`+`name`;
  - `select` with `label` (or `value: { label }`);
  - `type` naming the action kind;
  - a ref written as `"e3"`;
  - a target or scope without its `kind`;
  - command fields beside `command` (or the command unwrapped);
  - numbers as strings.

  Conflicting or ambiguous input is still refused. Embedding hosts that check arguments
  themselves use the exported `normalizeToolArguments` first.
- **`wait_for` carries its condition itself**, like every other action:
  `{ kind: "wait_for", target, state }`, or `url`, `title` or `text`. `waitFor` remains
  the wait after `click`, `hover` and `click_at`.
- A wait reports `postcondition: { kind: "condition", condition }` naming what held
  (`hidden`, `enabled`, `url`, …), instead of `visible` for every wait.

### Fixed

- A URL wait with `*` (`**/done**`) matches as a wildcard pattern.
- A read scope (`observe`, `document.read`) that matches several elements reads the first
  and reports `scopeMatches`. An action target stays exact.
- A wait keeps waiting while a page still loading cannot finish a search, instead of
  failing at once with `search_incomplete`.

## [0.7.8] - 2026-10-05

### Changed

- **Breaking:** `waitFor` names an element with the same `target` as every action
  (`{ target: { kind: "ref", ref: "e3" }, state: "visible" }`), instead of its own flat
  `ref`, `selector` or `role` with `name`. Agents reused the action form and were refused.
  The flat fields are gone, not aliased.

### Added

- `waitFor` states `enabled` and `disabled`: wait until a control becomes usable. A custom
  control counts as disabled while it or an ancestor has `aria-disabled="true"`.

## [0.7.7] - 2026-10-05

### Fixed

- A page that commits but stays parsing (a script that never loads) returns as loading
  after ten seconds, instead of after nearly the whole budget. A start with the default
  30 second budget used to end so close to its deadline that a client's own limit could
  time it out. Observe no longer waits a second time for a document that already spent
  its parse wait.

### Changed

- `newton-browser install` says what it checked (the server starts and lists its tools)
  and what it did not (an agent using them), and names the client's own remedy when
  first use fails: update Codex, or `claude auth login` for an expired Claude Code sign-in.

## [0.7.6] - 2026-10-03

### Fixed

- Owned browsers present a fine pointer with hover. On a host with no pointing device
  (a Linux container, such as an embedding's runner) Chrome reported `pointer: none` and
  `hover: none`, and sites switched hover menus to click-only, so `hover` acknowledged
  but opened nothing.

## [0.7.5] - 2026-10-03

### Fixed

- A frame that attached and was removed at once (storefront apps do this while loading)
  left its setup waiting forever: every selector or role target returned
  `search_incomplete` and screenshots waited on it. Its detach now settles the setup.
- Screenshots wait for frames to stop attaching and changing, then retry within the
  budget instead of failing right after a navigate or scroll. An unavailable screenshot
  carries `detail` saying which condition failed and whether retrying helps.
- `click_at` and `move` stay valid while animation runs elsewhere on the page: only the
  captured surroundings of the point must still match.
- Role targets skip child frames with no rendered box, whose accessibility queries
  Chromium may never answer, and report `search_incomplete` instead of waiting out the
  command when a frame does not answer.
- `<summary>` disclosures appear in observe as buttons with their `expanded` state and
  resolve as `button` role targets.
- Document reads and text waits include closed shadow roots. A native count of all
  shadow-root children against the open ones page script reaches proves whether any
  exist, so pages without them pay one search.

### Added

- `target_covered`: a target that another element covers names it in the step's
  `coveredBy` (for example a signup popup), instead of returning `target_moved`.

### Changed

- The default screenshot budget is 4 MiB, which fits a 1440x900 photographic viewport.

## [0.7.4] - 2026-10-03

### Fixed

- macOS key input no longer stalls the browser. Key events carried a native key code,
  which sent each one through the system menu's shortcut search: seconds per key, with the
  whole browser unresponsive meanwhile (select, typing and live-view keys alike).
- A select on a control that is already focused starts a fresh type-ahead search, so a
  second select within a second no longer misses.
- Start, navigate and observe return a page that committed but is still parsing (for
  example behind a script that never loads) with `loading: true`, instead of timing out
  and closing the session.
- An observe `query` with text reaches matching links and controls beyond the per-role
  bounds; matching names take the bounded slots first.
- Release certification fails when a required test was skipped, not only when one failed.

### Changed

- The select `value` and press `keys`/`text` fields are described in the tool schema, and
  `docs/MCP_CLIENTS.md` shows the current start, observe, act and stop path.

## [0.7.3] - 2026-10-02

### Added

- `newton-browser install claude-code` verifies the exact candidate over stateless MCP
  `2026-07-28`, then registers a user-scope server through `claude mcp add-json`
  (`--force` replaces an existing entry).

### Fixed

- The existing-browser add-on starts with Chrome and on any tab switch or page load, so its
  native connection comes back on its own instead of reporting `adapter_unavailable` until a
  tab opened or closed. Its manifest is unchanged, so `adapter update` applies it.

## [0.7.2] - 2026-09-28

### Added

- Embedding `adoptSignIn`: a running session takes a person's new sign-in and reloads its
  page, so a worker continues signed in without restarting.

### Fixed

- Browsers starting at the same moment no longer fail with `browser_launch_failed`
  (`identity_lease`): the profile store lock waits briefly for another process instead of
  failing at once.

## [0.7.1] - 2026-09-28

### Fixed

- A passkey request no longer hangs in a headless session. Headless Chrome has no prompt a
  person could cancel, so a session without passkeys (a person's sign-in) refuses passkey
  requests at once, as cancelling would, and a session with passkeys refuses a sign-in for a
  site it holds none for. Sites no longer sit with their other sign-in options disabled.

## [0.7.0] - 2026-09-28

### Changed

- One shared session engine serves owned browsers, the operator's own Chrome (through the
  tab adapter) and the embedding API; the legacy direct runtime is retired.
- The published tool catalog is compact (about 16 KB instead of 24 KB); argument errors
  still name the field and what it expected.
- Runs on macOS in owned and existing-browser modes, with Claude Code and Codex as MCP
  clients over stateless MCP `2026-07-28`.

### Added

- `browser.session.start` lists `loginSites`, the sites the login source holds cookies for.
- Observations report `loading: true` while a page is still loading.
- `resize` works in the operator's own tabs through device metrics, without resizing
  their window.
- Opt-in console and network reads; covering overlays and custom clickable elements in
  observations; a page that stops responding is reopened on the same identity.
- Embedding API: live frames, operator takeover, passkeys and shared sign-in.

### Fixed

- Stopping a session in the operator's Chrome closes the tabs it opened and releases theirs.
- Full reads of large pages are bounded per query instead of timing out.
- `press` without a target sends keys to the page.
- Screenshots are captured at page (CSS) pixels, matching `click_at` coordinates.
- The shared profile store survives macOS volume device renumbering.

## [0.6.3] - 2026-08-20

### Fixed

- Replaced browser-session page auto-attach with exact target discovery for owned popups
  and new tabs. Newton leaves provisional blank targets untouched, attaches only after an
  owned target commits to HTTP(S), routes subsequent page commands through that target,
  and restores a freshly rebuilt opener context when the secondary page closes.
- Added bounded post-input target reconciliation so a popup whose target event crosses the
  action-signal boundary is available through the next same-session observation without a
  browser-chrome click or a second MCP session.
- Added the Windows Edge compatibility-layer bypass used to preserve inherited private
  CDP pipe handles; it is never added to Chrome or non-Windows Edge.
- Added deterministic provisional-target and routing regressions plus real Chrome and Edge
  secondary-page/opener-restoration coverage to the complete release gate.

## [0.6.2] - 2026-08-19

### Fixed

- Bound interactive refs to the latest observation cycle instead of retaining every ref
  ever seen during a same-document SPA lifetime. A fresh interactive observation now
  recovers its own bounded ref budget without navigation, reload, or session replacement.
- Stop invisible, filtered, duplicate, and otherwise non-emitted observation candidates
  from consuming ref capacity. Text observations remain ref-free and do not invalidate the
  current interactive snapshot.

## [0.6.1] - 2026-08-19

### Fixed

- Removed every post-action blocking path. Normal POST, GraphQL, telemetry, navigation,
  dialog, popup, and download activity can no longer retroactively turn dispatched input
  into `outcome: prevented` or a retry-safe result.
- Hardened the direct host so a driver-level blocked result after command admission is
  classified as `outcome_unknown` and never retry-safe.
- Made operator closure of the visible identity-login browser a normal completion path;
  the command still reports success only after exact runtime and identity-lease cleanup.
- Updated agent recovery guidance to retain and re-observe the same session after an
  uncertain or unverified dispatch instead of restarting authentication.

## [0.6.0] - Unreleased

### Changed

- Removed the exact-origin policy proxy, origin-grant configuration, CDP Fetch
  interception, request denial, and blocked-origin result fields. Owned Chrome and Edge
  now use ordinary Chromium networking for redirects, subresources, frames, workers,
  popups, and browser background dependencies.
- Removed network-altering launch flags that disabled extensions, sync, component
  updates, default apps, and background networking. Newton still launches a dedicated
  isolated process and profile over a private CDP pipe.
- Removed page-altering focus emulation, persistent mutation observers, and screenshot
  script/animation freezing. Observation uses non-mutating reads and sensitive pixels are
  masked after capture in trusted Node code.
- Simplified session start to one initial HTTP(S) URL. `allowedOrigins`, `originGrants`,
  origin-grant CLI commands, containment receipts, and their compatibility paths no
  longer exist.
- Reworked real-site QA to require usable rendered pages across video, community,
  commerce, advertising, reference, and standards sites, and to reject browser-generated
  blocked/error pages or leaked icon ligatures.
- Corrected `wait_for` so attached, visible, hidden, detached, checked, unchecked, and
  value states retain distinct semantics instead of treating every selector as visible.
- Made selector targeting tolerate hidden responsive duplicates while retaining
  fail-closed visible ambiguity, and added bounded fresh-target recovery before a
  selector/semantic fill has dispatched any input.
- Agent MCP sessions remain headless for deterministic trusted input; the separate
  operator `identity login` browser is visible. Both now use the same unrestricted normal
  Chromium network behavior.

> The 0.5.1 and 0.5.2 entries below describe the historical implementation shipped in
> those versions. Their origin-grant behavior is not part of the current contract.

## [0.5.2] - 2026-08-18

### Changed

- Add durable operator-approved exact-origin grant policies that are merged
  automatically into matching MCP sessions and visible identity-login runs.
- Allow `identity login --origin <primary>` to resolve the operator-bound identity,
  removing the need for agents to remember opaque identity IDs or repeat reviewed
  redirect grants.
- Return the exact canonical `blockedOrigin` for an authoritatively denied main-frame
  navigation while continuing to reject automatic page-authored authorization.

## [0.5.1] - 2026-08-18

### Fixed

- Classify denied main-frame navigation before an action settles so agents receive a
  typed `prevented` result instead of a misleading successful but inert control.
- Add bounded request-class diagnostics for denied origins without exposing URL paths,
  queries, or unrelated page content.
- Add durable exact-origin bindings for operator-owned identities, while preserving
  per-session lease exclusivity and ephemeral identities for unrelated origins.
- Clarify the headless MCP session boundary versus the separate visible operator login
  workflow, and synchronize the installed Newton Browser skill contract.

## [0.5.0] - 2026-08-12

### Fixed

- Added a crash-surviving browser guardian with exact process-tree and identity/lease
  cleanup ownership, plus explicit stale-lease inspection/recovery.
- Removed temporal proxy-to-command attribution; prevented outcomes now require causal
  driver evidence while the proxy remains an aggregate fail-closed boundary.
- Added direct queued/running command deadline semantics, a ten-minute 256-entry
  idempotency window, and privacy-safe direct full status.
- Removed MCP source maps from the tarball and made the complete release gate include
  Chrome/Edge direct-live and read-only production-site QA.
- Added real-site and forced-host-crash live stages. Final integrated results remain to
  be recorded; this entry is not a release claim.
- Collapsed safety decisions to one class, one commit boundary, and one bounded reason;
  removed duplicate blocked/evidence/reason-array fields and the console clear mutation.
- Made cancellation phase truthful: queued cancellation is retry-safe and not started,
  while running cancellation remains FIFO-fenced and returns outcome unknown.
- Made screenshot publication fail closed on missing mask disposition, malformed or
  noncanonical image data, signature mismatch, oversized data, or unredactable metadata.
- Tightened modern MCP request shapes, cursor handling, unknown-method/tool errors, and
  client-supplied fields without adding initialization or framing compatibility.
- Modern parse and invalid-request errors now omit an unavailable request ID exactly as
  required by the 2026-07-28 MCP response schema; they never emit a legacy `id:null`.
- Unsupported-version errors now expose only the specification-defined `supported` and
  `requested` data fields instead of adding a product compatibility label.
- Bounded stdio output queues, made fragmented input assembly linear, and made output
  failure terminate admission instead of accumulating unwritable responses.
- Removed private frame-routing test fields, nested response-shape fallbacks, and the
  duplicate session attachment/live-origin mirrors.
- Enabled workspace-wide unused-local and unused-parameter errors so compatibility debris
  cannot remain hidden after contract removal.
- Narrowed redacted bounding-box tuples and wait states explicitly under the workspace's
  exact optional and unchecked-index compiler contract.
- Removed the last two inert cursor-paint compatibility calls/methods and corrected the
  constructor's stale typed-error helper name.
- Made host/runtime option construction exact, exported the observation input contract,
  narrowed redacted result access, and deleted the impossible driver-level `fill_form`
  compatibility guard surfaced by the final workspace typecheck.
- Removed the standalone eval-only `browser.wait_for` and nested-target compatibility
  shapes; the checked-in corpus and replay engine now use the exact public action grammar.
- Resumed an exact paused related target when its authoritative URL becomes granted,
  instead of advancing Newton's ticket while leaving Chromium permanently paused.
- Removed untrusted page titles from screenshot metadata alongside the encoded image.
- Made browser-page auto-attach rollback stateful so a failed enable retains its precise
  setup error while an acknowledged enable is still disabled before debugger teardown.
- Marked unsuccessful `browser.act` tool results as MCP errors while preserving their
  canonical prevented/not-started/unknown action envelope for agent inspection.
- Omitted absent console/network options at the exact optional-property boundary instead
  of constructing invalid explicit `undefined` fields.
- Migrated every connected frame/input/containment harness to the strict public target,
  observation-cap, provenance, and result contracts; removed test-only legacy assumptions.
- Made containment QA distinguish causal driver prevention from independent proxy
  enforcement and stopped claiming that intentionally commit-floored popup actions were
  allowed successes.
- Replaced unreliable consent/challenge-dependent YouTube and Reddit pages in public QA
  with their public text endpoints while retaining AX/action/screenshot coverage on the
  five interactive reference and commerce sites.
- Made the clean-tree three-pass verifier launch pnpm through Node on Windows instead of
  directly spawning a command shim, which Node 25 rejects with `EINVAL`.
- Kept mandatory public real-site QA as one evidence matrix per browser/platform while
  removing volatile third-party availability from the three artifact-reproducibility
  repetitions.
- Canonicalized secure profile-store and hermetic-eval roots beneath a linked/junction
  temporary ancestor while continuing to reject a linked store leaf.
- Extended junction-safe canonicalization to executable validation, opaque profile
  sources, and guardian-owned identity cleanup without permitting linked leaves or hard
  links.
- Made Linux validation wait for peer socket-close events and use platform-native
  absolute-path fixtures; absolute workspace-path scanning now requires a path boundary
  instead of misclassifying ordinary `/worker` text under a short `/work` checkout.
- Prevented custom driver parity builds from deleting and rebuilding the shared core
  output while concurrent tests import it; the normal package build remains the sole
  owner of core compilation.
- Made release verification run the Linux container as the exact runner UID/GID for its
  owned evidence mount, and made Windows resolve pnpm from the active setup action when
  setup-node leaves a stale non-existent `npm_execpath`.
- Standardized the direct-runtime live harness on native canonical temp paths so Windows
  8.3 runner paths cannot make successful authoritative cleanup look refused.
- Removed arbitrary Chromium argument injection from the runtime composition. Browser
  launch switches are now a fixed product policy rather than a caller-controlled blacklist.
- Removed the empty/active-session-derived browser-family list from public status; browser
  selection remains an explicit bounded session-start argument.
- Removed the host's active-session-derived identity count. Concurrency QA now inventories
  the owned identity store directly after cleanup instead of treating missing sessions as
  proof that ephemeral identities were removed.
- Removed fixed-success config and zero-buffer placeholders from doctor output; the next
  action now points directly to `doctor --live` when static configuration is usable.
- Made session provisioning abortable so stop or request cancellation cannot publish a
  browser that completed startup after cleanup began; malformed driver deltas now return
  non-retryable outcome uncertainty instead of being treated as verified.
- Removed the stale browser-store website path and old Node compatibility matrix; active
  CI, release, docs, and install surfaces are direct-runtime and Node 24 only.
- Removed the orphan GitHub Pages deployment and marketing site. The private MCP package
  no longer has an automatic public-deployment side channel.
- Bound the complete release gate to the exact source candidate, including explicit
  records for intentionally deleted tracked files, before and after every verification run.
- Unified MCP and identity utilities on one strict profile-store resolver, rejected
  relative/root config overrides, and made first-use identity creation initialize its
  owned config directory without requiring setup first.
- Keyed full queue/lifecycle diagnostics by the already-public session ID so concurrent
  sessions can be diagnosed without exposing process, target, profile, or lease identity.
- Removed duplicate eval/quick-test executions and the duplicate core build from the
  deterministic pipeline; focused commands remain available, while each release fact is
  proved once per pass. The publication workflow now enforces three consecutive passes.
- Removed transition-era AIP test filenames and the obsolete add-on discovery plan, and
  documented the strict operator-only host-policy configuration that remained intentional.
- Made direct-runtime, setup, crash, and seven-site QA emit their final receipt only after
  authoritative host and owned-temp cleanup; cleanup uncertainty now supersedes a
  green-looking workflow result instead of being swallowed.
- Made the seven-site QA remove its identity-bound temporary root when host construction
  fails before a host exists, instead of retaining a pre-host setup artifact.
- Aligned the exact allowed-origin caps across MCP admission and direct-runtime startup,
  and bounded every canonical HTTP(S) origin.
- Reversed owned-runtime startup rollback correctly: proxy closure is confirmed before
  releasing the identity lease.
- Reconciled lost stop acknowledgements against authoritative session inventory without
  hiding retained cleanup uncertainty.
- Enforced the canonical composite-ref grammar for every sensitive screenshot zone and
  rejected blank stdio lines as invalid JSON instead of accepting a compatibility no-op.
- Made packed installs offline/no-audit/no-fund, removed the unused native `sharp`
  dependency, and migrated the packed utility gate off the deleted `config print` alias.
- Removed the live-QA browser-family environment fallback; QA has one canonical
  `NEWTON_BROWSER_QA_BROWSER` selector, while production configuration remains separate.
- Removed precursor release receipts and extension-era program matrices that could be
  mistaken for evidence about the modern frozen tree. The retained defect and provenance
  ledgers are historical records; fresh final receipts are generated only after freeze.
- Bound host policy to one immutable snapshot loaded from the exact host config directory;
  action evaluation no longer consults process-global configuration after construction.
- Made public `allowedOrigins` unambiguously additional-only: zero to 31 exact grants,
  with primary-origin repetition and duplicate grants rejected before session creation.
- Extended the Linux Chrome matrix from package-shape checking to an exact-tarball
  install and packed owned-browser run with its own bounded gate status.
- Removed the external tokenizer override and UTF-8 heuristic fallback from the token
  gate; release cost measurement now always uses the pinned `o200k_base` implementation.
- Removed empty vendor-default host-policy merge scaffolding and reject overlapping
  operator manifests instead of making file order an authorization decision.
- Centralized runtime and packed-smoke version identity on the shipped MCP package
  manifest, and marked the core/driver workspace packages private.
- Made publication depend on three-pass Windows and Linux verification, Windows
  Chrome/Edge, the pinned Linux CFT matrix, and matching cross-platform tarball hashes.
- Made default config resolution honor the supplied isolated home on every platform,
  preventing macOS/Windows fallback into the operator's real profile during clean runs.
- Removed raw-TypeScript guardian execution from production browser launch; source and
  packed workflows now require the exact compiled guardian artifact.
- Read browser selection and host policy from one validated immutable configuration
  snapshot; setup refuses to preserve malformed policy state.
- Made core compilation replace its output directory before emit and made the boundary
  gate reject retired compiled modules, eliminating stale compatibility artifacts.
- Bound publication's three passes to one clean tagged candidate: per-platform receipts
  now require identical pass digests and artifacts, record commit/tree identity, and must
  match across Windows and Linux before publication.
- Removed setup's duplicate config-directory validator; every MCP, setup, identity, and
  doctor path now uses the same strict owned config resolver.
- Aligned identity-login origin admission with the single 512-character grant bound used
  by MCP, host, driver, proxy, registry, and documentation.
- Derived CLI version and doctor Node requirements from one validated shipped package
  manifest, removing both duplicated literals and an unresolved doctor constant.
- Extended exact optional-property, checked index-access, and override enforcement from
  the driver to the entire core/MCP TypeScript workspace.

### Added

- Version `0.5.0` is the first direct-only/stateless candidate; the minor-version break
  distinguishes it from the incompatible published extension-era `0.4.5` package.
- Direct owned-browser runtime: one isolated Chrome/Edge process, private CDP pipe,
  exact-origin launch-time proxy, identity lease, and FIFO command pump per session.
- Opaque Newton identities with operator login and fail-closed narrow import from a closed
  stable local profile.
- Source and exact-packed direct live gates for Windows Chrome/Edge and Linux Chrome,
  including concurrency, nested OOPIF routing, containment, input, dialogs, lifecycle,
  and cleanup.
- Stateless MCP `2026-07-28` newline-delimited stdio with per-request metadata,
  discovery, cancellation, concurrent bounded request handling, and complete results.

### Changed

- Removed the MV3 application, loopback relay, pairing/version-skew control plane,
  current-tab/tab-group/incognito compatibility contracts, browser-store packaging, and
  all extension build and release paths. Stateless stdio is the sole runtime.
- Removed initialization-era MCP, legacy framing, socket continuity, session finalize,
  screenshot file/inline delivery, nested action targets, result aliases, synthetic tab
  IDs, page-effects, and owned/unowned driver compatibility branches.
- Removed redundant `eval:live`, `release:complete-local`, and `config print` aliases.
  Direct live QA, release QA, and client installation now each have one canonical command.
- Removed implicit configured identities. Setup records only a browser preference;
  persistent identities are created separately and used only by explicit opaque ID.
- Promoted the owned-browser workflow to stable `setup` and `doctor --live` commands;
  removed the migration-era `preview` command namespace and its aliases.
- Documentation and every shipped/cached Newton Browser skill now describe only direct
  configured-idle status, isolated owned processes, opaque identities, stop-only cleanup,
  modern request metadata, image-only screenshots, and typed cleanup failures.

### Security

- The exact-origin proxy is ready before browser launch and prevents denied application
  requests independently of CDP interception.
- Sensitive-zone screenshots pause the controlled targets, measure exact bounded zones,
  capture lossless PNG, and apply opaque masks in Newton's trusted Node raster pipeline.
  Missing targets, malformed images, geometry churn, or pause/resume uncertainty fail
  closed; no unmasked fallback is returned.

## [0.4.5] - 2026-08-04

### Fixed

- Focus an observed session without mutating its tab when that tab is already
  active. If Chrome rejects an activation during a concurrent focus change, accept
  it only when a fresh tab read proves that the exact target became active.

## [0.4.4] - 2026-08-04

### Fixed

- Allow explicit persistent-MCP idle windows up to 30 days so approval-gated worker
  runs retain the same authenticated Browser host across human decision pauses.
  Explicit daemon shutdown still owns cleanup.

## [0.4.3] - 2026-08-04

### Fixed

- Resolve a global executable's symlink before deciding whether the compiled entrypoint
  is the main module. Global installs now run utility commands and persistent Unix-socket
  daemon mode instead of exiting successfully without starting.

## [0.4.2] - 2026-08-03

### Added

- Optional local observer registry with authenticated session-status and exact-tab
  focus endpoints for private embedded viewers. The registry exposes only bounded
  session metadata and remains disabled unless both its directory and token are set.
- A deployment-supplied instance label can bind every session from one MCP host to
  its originating worker run without changing the public MCP tool contract.
- Explicit Unix-socket daemon/client modes let an orchestrator preserve one local
  browser host and its owned sessions across sequential MCP client reconnects.
  The socket is private, single-client, and refuses unsafe stale paths.
- An authenticated observer can apply one already-resolved secret to one exact
  fresh field reference without exposing the value through the public MCP tool
  catalog or weakening ordinary credential/OTP blocking.

### Security

- Observer endpoints stay loopback-only, require a separate high-entropy bearer
  token, never expose page content or grants, and do not transfer session ownership.

## [0.4.1] - 2026-07-11

### Fixed

- Match the official MCP Registry namespace to GitHub's canonical organization casing
  (`io.github.Koala-Studios/newton-browser`) so GitHub ownership and npm package
  verification agree during publication.

## [0.4.0] - 2026-07-11

### Added

- MIT licensing and package metadata.
- Extension visual identity, generated PNG master icon, toolbar connection state, and deterministic icon packaging.
- CI and release workflows; `newton-browser` npm packaging via `npx`, a Node 20 runtime floor, and a `--install <client>` config helper.
- First-run onboarding page and a minimal session-visibility popup with a stop-all control.
- Host/extension version-skew reporting on `browser.status`.
- `browser.observe` text mode (`mode:"text"`) returning bounded, redacted page text.
- JavaScript dialog handling: `dialog_accept` (with `promptText`) and `dialog_dismiss` act kinds, plus `pendingDialog` on observations.
- Owned-tab viewport `resize` act kind, persisted across debugger re-attach.
- Batch `fill_form` act kind with per-field floor and stop-on-first-failure.
- Read-only `browser.console` and `browser.network` tools (headers never exposed; network bodies origin-gated).
- Screenshot `region` capture and `format:"jpeg"`/`quality` encoding.
- Privacy-preserving owned sessions with `browser.session.start({ incognito: true })`,
  including typed `incognito_not_allowed` guidance when extension access is disabled.

### Fixed

- Host-side observation redaction is now wired into the live result path, so accessible values and `mode:"text"` page text reach the client secret-redacted (BB-035).

### Security

- Renamed from Browser Bridge to Newton Browser; retired the old env-var prefix, auth protocol id, and config directory.

## [0.3.0] - 2026-07-10

### Added

- Standalone local MCP host and MV3 extension with bounded loopback discovery.
- Exact-origin sessions, owned-tab lifecycle controls, screenshots, file selection, host-policy manifests, and simultaneous Chrome/Edge arbitration.
- Deterministic packed-artifact, clean-user, chaos, and real-browser release evidence.

## [0.2.0] - 2026-07-10

### Added

- Early local browser-control preview and foundational transport contracts.

## [0.1.0] - 2026-07-10

### Added

- Initial project bootstrap and safety-floor design.
