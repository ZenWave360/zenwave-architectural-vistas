# Fixtures

Real output of the explorer, not written by hand. Each flow has three files, one per request of
`flows/lsp-visualization-requests.md`:

- `<flow>.flowStateGraph.json`: `zenwave/flowStateGraph`, the graph of the flow's start (FX-R11, FX-R17).
- `<flow>.flowExploration.json`: `zenwave/flowExploration`, with the findings and their traces and stories (FX-R7, FX-R19).
- `<flow>.eventFlowView.json`: the flow's EventFlow view model, as `zenwave/eventFlowViews` sends it.

| Flow | What it is |
| --- | --- |
| `arcadia` | dsl-kotlin's test resource `explore/arcadia/today`, `place-order-flow.experimental.zfl` before its repairs, start `StartOrderCheckout`: 1234 states, 2459 steps, 48 bad states at rest, findings E1, E2, E3, E5, E7, E8, and an E6 on a line of a ZDL |
| `arcadia-noop` | dsl-kotlin's test resource `explore/arcadia/noop`, the same flow migrated to `noop` and `call … returns` (FX-AC7): 1183 states, 2946 steps, no bad state, findings E7 and E6 |
| `small` | a flow of two members (Reservation, Payment) with a timer and no `noop`: 5 states, 2 findings (E2, E3) |
| `small-noop` | the same flow where the timer `noop`s while a Payment exists: a dashed noop exit and a `returns` label |
| `small-joins` | a flow with no members, with an `and` join, an `on rules(x)`, an `async call` and a cycle: 46 states with `halfJoins`, `joinCounts`, `rules`, `pendingAsyncCalls` and `retries` |

Made on 2026-12-22 with dsl-kotlin at a298aec, default semantics, by a scratch test in a copy of the repository: it parsed the
flow with `ZflLinter`, ran `ZflFlowExplorer(Semantics())` and wrote `exploration.toJson()`, `start.graphJson(flow)` and
`GenerateFlowViewFromZfl().execute(zfl)`. The Arcadia files are written compact. The `.zfl` files are the sources of the small
flows; the ZDLs of `small` and `small-noop` are `stockZdl` (without `release`) and `payZdl` of dsl-kotlin's `ZflNoopExplorerTest`,
and `small-joins` has none.
