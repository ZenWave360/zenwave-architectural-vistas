# @zenwave360/vistas-dossier-webview

The page of a dossier (spec:flows/dossier#dos-r16) as a static web page, for IDE hosts: VS Code webviews, or any page that embeds it in an iframe. The
page has no runtime dependencies. It is built from `packages/dossier-page` (the page) and `apps/dossier-webview` (the entry).

- **Outline**, on the left: one tree with checks in the order of the document. A dash is an element that is in the document without all it has inside. What is
  inside an unchecked element is dimmed: it is not shown, and keeps its check. New elements are marked `new`, and the ones the models no longer have
  `missing`. With a comparison the elements that changed since are marked `added` or `changed`, and a button leaves only them. An element of a kind the page does not know has a neutral badge. Choosing a use case marks what it uses. A row is dragged by its handle, among its siblings only. The filter finds elements by name.
- **Preview**, on the right: the Markdown of the dossier with its diagrams, which are drawn as they come near the screen. Choosing an element goes to it. A new
  version changes only the sections that differ, so the reader stays at the same line.
- Under 600 px wide, one of the two at a time, with two buttons to choose.
- **Under the outline**: what can be done with the chosen element, the problems, and the files.

| Key in the outline | Does |
| --- | --- |
| Up, Down, Home, End, letters | Move |
| Right, Left, `*` | Open, close, open all the siblings |
| Space | Check or uncheck |
| Enter | Choose: the preview goes to it |
| Alt+Up, Alt+Down | Reorder |

`pnpm demo:dossier` in the repository makes `apps/dossier-webview/dist-demo/dossier-demo.html`, the page with a host inside, which opens without a server.

## Contents

```text
webview/
  index.html                     page entry; references ./assets/* only, with relative URLs
  assets/index-*.js              the page script, including the host bridge
  assets/index-*.css             all styles; system fonts only, no url()
  assets/mermaid-12.2.0.min.js   the bundle that Mermaid publishes, unchanged; loaded by the first diagram
  protocol.json                  {"protocol":"zenwave.dossier.webview","protocolVersion":1}
index.js                         protocol constants (no Node API)
index.d.ts                       the message types
```

Asset file names change between versions. Read them from `index.html`. Mermaid is named there in `<link rel="zenwave-lazy" data-asset="mermaid" href="…">`, which a
browser ignores: the page reads its `href` when it needs it. A host that already ships the same `mermaid.min.js` can point that `href` to its own copy and leave this
file out.

## Loading the page

Serve the whole `webview/` directory from one location (in VS Code, add it to `localResourceRoots`), rewrite the relative `src` and `href` of `index.html` with
`webview.asWebviewUri`, and apply this policy:

```text
default-src 'none'; script-src ${cspSource}; style-src ${cspSource} 'unsafe-inline'; img-src ${cspSource} data:; font-src ${cspSource}
```

`script-src` can be a nonce instead: put it on the scripts of `index.html`, and the page gives it to Mermaid. `'unsafe-inline'` is for styles only: Mermaid measures text
with styles it inserts itself and has no nonce for them. There is no `eval`. **Always apply a policy**: the document is made of files someone else may have written. The
page takes out what runs or loads, and the policy is the second barrier.

The page follows the theme of the host: VS Code's `--vscode-*` variables, and the classes `vscode-dark`, `vscode-light`, `vscode-high-contrast` and
`vscode-high-contrast-light` of `body`, or the system preference without them. It fills the webview and scrolls inside.

## Messages

All messages are `{ type, payload }`. A message the page does not know is ignored. The types are in `index.d.ts`.

The page sends on the first channel that exists: `window.__zenwaveHost.postMessage`, then the VS Code API (`acquireVsCodeApi()`, called once by the page and kept on
`window.__zenwaveVsCodeApi`), then `window.parent.postMessage(message, "*")` when it is in a frame.

### Host to page

| Message | Payload |
| --- | --- |
| `state` | `{ revision, title, selection, outline, document, sources, since?, canCompare?, busy? }` |
| `error` | `{ message }` |
| `exportOptions` | `{ github, refs: [{ name, kind }] }` |

`selection`, `outline`, `document` and `sources` are the result of `zenwave/dossier` (spec:flows/dossier#dos-r24), passed through unchanged. A field that is left out keeps
what the page has, so `{ revision, busy: true }` only says that the host is working.

- `revision` grows with every new state. The page drops a state with a smaller one than it has.
- What the user checks is shown at once. While `busy`, it stays on top of the state. A state without `busy` is the answer to everything the user did, and it wins: send
  one when there is nothing left to do.
- `error` shows the message and undoes what the user did since the last state. The message stays while the states that follow have the same `revision` as the last one, so
  sending that state again does not hide it. A greater `revision`, or the next thing the user does, takes it away.
- `canCompare: true` says that the host can compare with another version: only then the page has the button. `since: { label }` is the version it is compared with, and
  `since: null` that it is not any more. What changed is in `change` of each node, `NEW` or `CHANGED`, as dsl-docs writes it.
- Until a state has an `outline` the page says that it is reading the dossier, also after `{ revision, busy: true }`.
- The exports wait while there is something without an answer, because the document is not yet the one of the checks on the screen.

### Page to host

| Message | Payload | The host |
| --- | --- | --- |
| `ready` | `{ protocol, protocolVersion }` | Sends the first `state`. Sent once, when the page has loaded |
| `check` | `{ id, checked }` | Asks `zenwave/dossier` with `action: { check: { id, checked } }` |
| `full` | `{ id, full }` | The same, with `action.full` |
| `preset` | `{ preset }` | The same, with `action.preset` |
| `order` | `{ items, ordered? }` | Puts the `items` of the selection it has in this order, by `id`, and asks. **It never changes a check**: take nothing else from them. With `ordered: true` the parts were moved, so it sets `ordered` in the selection |
| `addFiles` | none | Asks the user for files and adds them to `selection.files` |
| `removeFile` | `{ path }` | Takes it out of `selection.files` |
| `openSource` | `{ path, fragment? }` | Opens the file of `sources` with that `path`, and no other: a link of the document may have been written by someone else. `fragment` is a line, `L12`, or the anchor of a heading (spec:flows/dossier#dos-r28) |
| `openLink` | `{ href }` | Opens an `http`, `https` or `mailto` link of the document, asking as it does for any other link |
| `compare` | none | Asks the user with which version, and sends a state with `since`. If the user leaves it, nothing |
| `stopComparing` | none | Sends a state with `since: null` |
| `exportMenu` | none | Sends `exportOptions`: whether the files are in a repository of GitHub, and its branches and tags, the one to offer first at the start |
| `export` | `{ format, content, links }` | Saves `content`: the Markdown as it was received, or one HTML file. It asks only where. Its links to the files of the spec go where `links` says: `{ kind: "relative" }`, `{ kind: "none" }` or `{ kind: "github", ref }`, whose `ref` may have been typed |

`order` is sent when everything the user did before has its answer, and it is made from that answer with the moves of the user, by `id`. Several moves meanwhile are one
`order`. The `items` are the whole tree, with the marks of dsl-docs (`new`, `byHand`, `stale`) and the fields the page does not know.

## The HTML export

One file with its style and its diagrams as SVG, always light, with no script and no request; it carries a policy that forbids them. Every collapsed block prints open, with
`::details-content` in the print style, tried in Brave (Chromium 158) and Firefox 162. In a browser without it, open the blocks before printing. Drawing the diagrams takes some
seconds, shows its progress and can be cancelled. A diagram that cannot be drawn is there as text, and the file says how many are. So is one over 500,000 characters
or 2,000 edges, and one that asks for something outside the document, such as a picture: Mermaid would ask for it while it measures.

## Tests

`pnpm test` runs the static checks of the package (`test/package.test.mjs`) and the browser tests (`test/browser.test.mjs`), which load the page under the policy above with the
real dossiers of Arcadia (`test/fixtures`). They need a Chromium-based browser: set `ZENWAVE_TEST_BROWSER` (CI requires one). Set `ZENWAVE_SCREENSHOT_DIR` to also save
screenshots. The tree, the state, the Markdown and the places have unit tests in `packages/dossier-page/test`.
