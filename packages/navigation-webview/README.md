# @zenwave360/vistas-navigation-webview

The navigation map of a system (spec:flows/navigation-map#nav-r10) as a static web page, for IDE hosts: VS Code webviews, or any page that embeds it in an iframe. The
page has no runtime dependencies. It is built from `packages/navigation-page` (the page) and `apps/navigation-webview` (the entry).

- **The map**: one band for each actor. A screen is a card, and beside it there is one card for the form of each action. What no journey uses is at the end. All the cards have
  one size: a large title, the drawing and the word of what kind of screen it is (list, detail, several views, form, confirmation, service, or not known), and small buttons
  to where it leads: links to go on without a command, and buttons for the commands. From afar there are no buttons, which could not be read. Nothing is decided here but the drawing: the screens, where each result leads and the findings
  are those of the graph.
- **A screen opens over the map** (spec:flows/navigation-map#nav-r19): a click on a card opens its wireframe, and a button of a card the one it leads to. The buttons of a wireframe
  walk there: an action to its form, a result to its screen, *Cancel* back. *Back* and the breadcrumbs go over what was walked. A result that leads nowhere is disabled, and
  says so. It closes with its X, Escape or a click outside, and the map is as it was with the last card marked. The map moves only when that card is out of sight.
- **What a person can do on a screen** (spec:flows/navigation-map#nav-r11): links to where it goes on without a command, with the query below; and the commands, by the state in which
  they can be used, each with all that it returns. With more than one journey, each says its own. A result goes straight to its screen, and leaves the form in the breadcrumbs.
- **Without a ZDL** nobody says whether a result is a success: its mark is •, and the screen says once that errors and states are not known. It is decided for each command.
- **Diagrams** (spec:flows/navigation-map#nav-r19): a small button, on a screen, a view, a form, a sheet and a note of the map, asks the host to open the one of ZDL Diagrams to the side. A host
  that does not say `canOpenDiagrams` has none. Only the Spec Tour draws diagrams in the page.
- **What comes back**: in a form a result says whether its screen shows the answer of the command or loads its data, and a form says the aggregate that it changes
  (spec:flows/navigation-map#nav-r18). A server that does not say it is not a problem.
- **Where it comes from**: the wireframe has small buttons to the event model and to the ZDL, on its heading, on each view and on a form. With several places they offer
  them in a menu. Without a place there is no button.
- **Data**: a list is a table, and so is a field that is a list, with the fields of its type. The wireframe says when its data are only in the event model, and when nobody writes
  them (spec:flows/navigation-map#nav-r15). A server that does not say it is not a problem.
- **Arrows**: each kind has its dashes and its tip, besides its colour. The ones of errors are drawn on request, and always for the card that is marked. No arrow goes behind a card.
- **Details**, at the right: what there is to look at, by severity. A finding marks its card, and its file is another button. One between the event model and
  the ZDL has both places. The text that would correct it is only shown: applying it is the work of the editor. With a card marked, what it is, where it
  comes from, where it leads and its sources. Under 760 px wide it is over the map, and only when it is asked for.

| Key | Does |
| --- | --- |
| Arrows, Home, End | From one card to another |
| Enter | Opens the card |
| Tab | The buttons of the card |
| `+`, `-`, Shift and the arrows | Zoom, move |
| Backspace, Alt+Left | Back, in the wireframe. From the first one, to the map |
| Esc | Closes the wireframe, or the details when they are over the map. On the map, see all |
| `0` | See all |

## Contents

```text
webview/
  index.html            page entry; references ./assets/* only, with relative URLs
  assets/index-*.js     the page script, including the host bridge
  assets/index-*.css    all styles; system fonts only, no url()
  protocol.json         {"protocol":"zenwave.navigation.webview","protocolVersion":1}
index.js                protocol constants (no Node API)
index.d.ts              the message types
```

Asset file names change between versions. Read them from `index.html`.

## Loading the page

Serve the whole `webview/` directory from one location (in VS Code, add it to `localResourceRoots`), rewrite the relative `src` and `href` of `index.html` with
`webview.asWebviewUri`, and apply this policy. `script-src` can be a nonce instead. There is no `eval`, no inline script and no inline style:

```text
default-src 'none'; script-src ${cspSource}; style-src ${cspSource}
```

`style-src` needs `'unsafe-inline'` for the diagrams of a Spec Tour: Mermaid measures text with styles that it inserts itself. The rest of the page needs none.

The page follows the theme of the host: VS Code's `--vscode-*` variables, and the classes `vscode-dark`, `vscode-light`, `vscode-high-contrast` and
`vscode-high-contrast-light` of `body`, or the system preference without them. It fills the webview. With `prefers-reduced-motion` the map does not fly,
nor on a map of more than 120 cards.

## Messages

All messages are `{ type, payload }`. A message or a field the page does not know is ignored. The types are in `index.d.ts`.

The page sends on the first channel that exists: `window.__zenwaveHost.postMessage`, then the VS Code API (`acquireVsCodeApi()`, called once by the page and kept on
`window.__zenwaveVsCodeApi`), then `window.parent.postMessage(message, "*")` when it is in a frame.

### Host to page

| Message | Payload |
| --- | --- |
| `state` | `{ revision, title, graph, focus?, tour?, tourSettings?, canOpenDiagrams? }` |
| `error` | `{ message }` |

- `graph` is the one of `zenwave/navigationMap` (spec:flows/navigation-map#nav-r13), passed through unchanged. A field that is left out keeps what the page has.
- `revision` grows with every new state. The page drops a state with a smaller one than it has.
- A new state keeps the place and the zoom, the card that is marked, and the wireframe that is open with what was walked. A card that is not in the graph any more drops out of
  what was walked. If it was the one that is open, the page goes to the one before, and closes when none is left.
- `focus` is the id of a screen, an action or an unused service. The page marks its card and brings it into sight, without opening it. With a wireframe open,
  it shows that card there. It acts the first time, and then only when it is another one, so a host can put it in every state. To ask again for the same one, send `focus: null` before. An id that is not in the graph
  yet does nothing until a state has it, and then it acts, unless there is another `focus` by then.
- `tour` is a Spec Tour (spec:flows/spec-walkthrough): the `tour` of `zenwave/specTour` with its `sources` as `files`. It opens in the place of the details, and each slide takes the
  map to its card. `null` closes it. The same tour again, by its `useCase`, stays on its slide. It opens
  paused, and the voice is off until the user asks for it. Only the voices of the machine are used. Without one for the language of the tour, it is read.
- `tourSettings` is what the user chose in another page: the speed, the voice of each language and whether the narration is unfolded. Send it with the first `state`.
- `canOpenDiagrams` says that the host answers `openDiagram`. Without it there are no buttons to the diagrams.
- `error` shows the message over the map, which stays. A state with a greater `revision`, or the user, takes it away. Without a graph yet, it is all there is.
- A graph that the page fails to draw leaves a message, and the next graph is drawn.
- Until a state has a `graph` the page says that it is reading the event models.

### Page to host

| Message | Payload | The host |
| --- | --- | --- |
| `ready` | `{ protocol, protocolVersion }` | Sends the first `state`. Sent once, when the page has loaded |
| `tourSlide` | `{ useCase, mode, slide, title, at? }` or `null` | May keep it, to know what the user looks at. Sent with each slide, and `null` when the tour closes |
| `tourSettings` | `{ rate?, voices?, isRead? }` | Keeps it, and sends it in the first `state` of the next page. Sent each time the user changes one |
| `openSource` | `{ file, line, column }` | Opens the file there. `file` is as in the graph, and the numbers begin at 1. For a file that could not be read they are 1 |
| `openDiagram` | `{ file, kind, name }` | Opens the diagram of that element of the ZDL `file` beside the page, and leaves the focus on it. `kind` is `Command`, also for a query, or `Event`. `name` is its exact name there, `OrderService.placeOrder` or `OrderPlaced`. Sent only with `canOpenDiagrams` |

## Tests

`pnpm test` runs the static checks of the package (`test/package.test.mjs`) and the browser tests (`test/browser.test.mjs`), which load the page under the policy above with
the graphs of `test/fixtures`. They need a Chromium-based browser: set `ZENWAVE_TEST_BROWSER` (CI requires one). Set `ZENWAVE_SCREENSHOT_DIR` to also save screenshots.
Reading the graph, the kinds of screen, what was walked, the layout and the arrows have unit tests in `packages/navigation-page/test`.
