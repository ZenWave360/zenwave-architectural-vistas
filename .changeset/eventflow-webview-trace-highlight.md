---
"@zenwave360/vistas-eventflow-webview": minor
---

Trace highlight (FX-R13). New host message `setHighlight { highlight: { nodeIds, edgeIds, label? } | null }`: the page emphasises those nodes and edges and dims the rest, with lanes on or off. `null` clears it. The toolbar page shows `label` in its status bar. A host that never sends it sees no change. Protocol version stays 1.
