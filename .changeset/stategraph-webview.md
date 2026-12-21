---
"@zenwave360/vistas-stategraph-webview": minor
---

New package: the state graph panel of the flow explorer (spec:dsl-kotlin/flow-explorer#fx-r18) as a static webview page. It shows the graph by member tuple (F), the timeline of a trace (A), manual simulation, the state detail, the findings with their story, and the EventFlow diagram with the current step lit (E), kept in step in the page. The host sends `renderStateGraph` (the `zenwave/flowStateGraph` and `zenwave/flowExploration` results and the EventFlow view) and `selectTrace`, and receives `webviewReady` and `openSourceLine`. Protocol `zenwave.stategraph.webview` version 1.
