# Fixtures

Real output of the explorer, not written by hand. Each flow has three files, one per request of
`flows/lsp-visualization-requests.md`:

- `<flow>.flowStateGraph.json`: `zenwave/flowStateGraph`, the graph of the flow's start (FX-R11, FX-R17).
- `<flow>.flowExploration.json`: `zenwave/flowExploration`, with the findings and their traces and stories (FX-R7, FX-R19).
- `<flow>.eventFlowView.json`: the flow's EventFlow view model, as `zenwave/eventFlowViews` sends it.

| Flow | What it is |
| --- | --- |
| `arcadia` | `place-order-flow.experimental.zfl` of arcadia-editions with the ZDLs of arcadia-editions-modulith-api, start `StartOrderCheckout`: 1140 states, 2428 steps, 6 findings (E2, E3, E7) |
| `small` | a flow of two members (Reservation, Payment) with a timer and no `noop`: 5 states, 2 findings (E2, E3) |
| `small-noop` | the same flow where the timer `noop`s while a Payment exists: a dashed noop exit and a `returns` label |

Made on 2026-12-21 with dsl-kotlin at b899419 (default semantics) by a scratch test run in a temporary detached worktree,
which was removed afterwards; nothing was committed in dsl-kotlin or arcadia-editions. The Arcadia files are written
compact. The scratch test parsed the flow with `ZflLinter`, ran `ZflFlowExplorer(Semantics())` and wrote
`exploration.toJson()`, `start.graphJson(flow)` and `GenerateFlowViewFromZfl().execute(zfl)`.
