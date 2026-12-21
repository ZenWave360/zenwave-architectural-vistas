# @zenwave360/vistas-stategraph-webview

The state graph panel of the flow explorer (spec:dsl-kotlin/flow-explorer#fx-r18) as a static web page, for IDE hosts:
VS Code webviews, or any page that embeds it in an iframe. The page has no runtime dependencies. It is built from
`packages/stategraph-page` (the panel) and `apps/stategraph-webview` (the entry), beside the EventFlow pages.

One page, six areas, one trace and one cursor, so they stay in step with no message between them:

| Area | What it shows |
| --- | --- |
| **F**, graph by member tuple | One node per distinct tuple of the view members' states, in layers from the start; steps that change no member are a count (`⟳n`); a green-blue border is a good state at rest and an orange one a bad state at rest; the tuples of the loaded trace and the one of the current step are filled. A click loads the shortest trace to the first state of the tuple. Under the graph, the concrete states of the current tuple; a click on one loads its shortest trace. |
| **A**, timeline | One row per step of the trace and one column per view member. A cell shows the member's state, marked with the previous one when the step changed it. Each row gives the command or timer, its trigger, its line, the events it emits, the `noop` reason and the assumptions. First, previous, play and pause, next and last; a click on a row moves there. |
| **Manual simulation** | The steps enabled at the current state (its outgoing edges) with the members each changes and the events it emits. Choosing one cuts the trace at the cursor and follows it. |
| **State detail** | The current state's pending deliveries, async calls in flight, armed, spent and cancelled timers, continuations, ends and verdict. |
| **Findings** | The findings of the start, each with what happens (`story.what`); the loaded one also shows how it gets there and what was expected. A click loads its trace, at its last state. Findings of the flow as a whole have no trace. |
| **E**, EventFlow | The flow's EventFlow diagram with the nodes and edges of the current step lit and the rest dimmed, as the replay of FX-R13 does. A `noop` exit is drawn dashed. |

The page groups the tuples and computes the shortest traces itself, by breadth-first search over the graph's edges from
the start state (the first node). The host passes the whole graph of one start and draws nothing.

## Contents

```text
webview/
  index.html          page entry; references ./assets/* only, with relative URLs
  assets/index-*.js   the page script, including the host bridge
  assets/index-*.css  all styles; system fonts only, no @font-face, no url() except data:
  protocol.json       {"protocol":"zenwave.stategraph.webview","protocolVersion":1}
index.js              protocol constants (no Node API)
index.d.ts            the message types
```

Asset file names contain a content hash and change between versions. Read them from `index.html`.

## Loading the page

The same as the EventFlow pages (`packages/eventflow-webview/README.md`, "Loading the page"): serve the whole `webview/`
directory from one location (in VS Code, add it to `localResourceRoots`), read `index.html` and rewrite its relative
`src` and `href` to `webview.asWebviewUri` if you serve it from elsewhere, and apply a content security policy that
allows only scripts and styles from where the assets are served: `default-src 'none'; script-src ${cspSource};
style-src ${cspSource}; img-src ${cspSource} data:; font-src ${cspSource}`. No `'unsafe-inline'` and no nonce are needed.
The page script and stylesheet carry `crossorigin`; assets from another origin must answer with CORS (VS Code webview
resources do).

The page follows the host theme: it reads VS Code's `--vscode-*` variables, and takes the dark or light EventFlow theme
from the `vscode-dark`, `vscode-light` and `vscode-high-contrast` classes of `body` (the system preference when none is
there). It scrolls as a page: give it the whole webview.

## Messages

All messages are `{ type, payload }`. A message the page does not know is ignored. The types are in `index.d.ts`.

### Page to host: `webviewReady`

Sent once, when the page has loaded:

```json
{ "type": "webviewReady", "payload": { "protocol": "zenwave.stategraph.webview", "protocolVersion": 1 } }
```

Sent on the first channel that exists: `window.__zenwaveHost.postMessage`, then the VS Code API (`acquireVsCodeApi()`,
called once by the page and kept on `window.__zenwaveVsCodeApi`), then `window.parent.postMessage(message, "*")` when the
page is in a frame. Wait for it before sending data; a message sent earlier is queued by the page's bridge and applied
once the panel is ready, so sending at load is safe too.

### Host to page: `renderStateGraph`

The data. Every field is optional; one that is left out keeps what the page has.

```json
{
  "type": "renderStateGraph",
  "payload": {
    "stateGraph": { "flow": "PlaceOrderFlow", "start": "StartOrderCheckout", "complete": true, "cut": false, "members": [], "nodes": [], "edges": [] },
    "exploration": { "flow": "PlaceOrderFlow", "starts": [{ "start": "StartOrderCheckout", "findings": [] }], "findings": [] },
    "flowGraph": { "nodes": [], "edges": [] },
    "diagramId": "file:///flows/place-order-flow.zfl#PlaceOrderFlow#StartOrderCheckout",
    "select": { "finding": { "check": "E3", "line": 362 } }
  }
}
```

- `stateGraph`: the result of `zenwave/flowStateGraph` for one start, passed through unchanged. The page reads
  `members` (the columns: `{ name, many, states }`), `nodes` and `edges` (as FX-R11 and FX-R17 define them), `flow`,
  `start`, and `complete` and `cut`, which it shows as a notice. The first node is the start state. A new graph clears the
  trace: the panel shows the start state, or what `select` says. `null` clears the graph and the page waits again.
- `exploration`: the result of `zenwave/flowExploration` for the same flow and semantics. The page takes the findings
  from it: those of the start named by the graph's `start`, then those of the flow. `null` clears them.
- `flowGraph`: the flow's full EventFlow view model, as `zenwave/eventFlowViews` sends it (the diagram, not a variant),
  for E. `null` shows a note instead of the diagram.
- `diagramId`: something stable for one diagram, such as the document URI, the flow and the start. The EventFlow canvas
  frames on it.
- `select`: what to load once the bundle is in. See `selectTrace`.

Send the same semantics to `zenwave/flowStateGraph` and `zenwave/flowExploration`: a finding's trace is placed on the graph
by state ids, which are stable only for the same input (FX-R11). A trace step the graph has no edge for stops the load at
the last step that agrees.

### Host to page: `selectTrace`

Loads a trace in the panel that is open, such as when the user chooses another finding in the editor.

```json
{ "type": "selectTrace", "payload": { "finding": { "check": "E3", "line": 362, "subject": "orderCancelled" }, "step": 4 } }
{ "type": "selectTrace", "payload": { "stateId": "s677" } }
```

Exactly one of `finding` and `stateId`, as `zenwave/flowTrace` takes them; a finding wins when both are given. A finding is
found by `check` and, when given, `line` and `subject`; its trace loads and the cursor stands on its last step, or on
`step` (0 is the start state). A `stateId` loads the shortest trace to that state. A selection the page has no finding or
state for changes nothing.

### Page to host: `openSourceLine`

Sent when the user clicks a line number: the line of a step in the timeline, or of a finding. It is not sent for a host
message or for moving between steps.

```json
{ "type": "openSourceLine", "payload": { "line": 299, "timer": "expireReservation", "stateId": "s6" } }
{ "type": "openSourceLine", "payload": { "line": 362, "check": "E3" } }
```

`line` is 1-based, a line of the flow's ZFL document, which the host knows. A step adds its `command` or `timer` and the
`stateId` it reaches; a finding adds its `check`. The start row sends the line of the start. Opening it is the host's.

## What the host does

For the VS Code host (FX/22):

1. Ask the server for `zenwave/flowStateGraph` (one start; `start` is required when the flow has several), `zenwave/flowExploration`
   with the same semantics, and the flow's EventFlow view (`zenwave/eventFlowViews`, the full diagram).
2. Open a webview with this directory in its `localResourceRoots`, the CSP above, and the page's `index.html` with
   its asset URLs rewritten. Keep the panel's state when it is hidden (`retainContextWhenHidden`), or send `renderStateGraph` again
   with the `select` that restores it.
3. On `webviewReady`, send one `renderStateGraph` with the three results, a `diagramId`, and `select` for the finding
   the panel was opened from (the code action), or none for a command on a flow and start.
4. On `openSourceLine`, open the flow's document at `line`.
5. On a later finding chosen in the editor, send `selectTrace`.

The panel needs nothing else from the host: F, A, E, the simulation and the detail run in the page, and it works on the
desktop and on the web.

## Fixtures and tests

`test/fixtures` holds real output of the explorer (see its README): Arcadia's place-order flow (1140 states, 2428 steps, 6
findings), and a small flow with and without a `noop`. `pnpm test` runs the static checks of the package
(`test/package.test.mjs`) and the browser tests (`test/browser.test.mjs`) that load the page under the CSP above, render
Arcadia, step through a finding's trace and check that F, A and E agree on every step, and cover the tuple click, the
simulation, the state detail, play and pause, and the messages. The browser tests need a Chromium-based browser: set
`ZENWAVE_TEST_BROWSER` (CI sets `CI` and requires one). Set `ZENWAVE_SCREENSHOT_DIR` to also save screenshots. The logic
(grouping, shortest traces, placing a trace, the simulation) has unit tests in `packages/stategraph-page/test`.
