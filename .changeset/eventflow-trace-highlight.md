---
"@zenwave360/vistas-eventflow": minor
---

`EventFlowVisualizer` takes `highlight: { nodeIds, edgeIds, label? } | null` (FX-R13). Those nodes and edges are emphasised and the rest is dimmed. Layout, pan and zoom are kept, and the view moves to the highlighted nodes only when they are off screen. Unknown ids are ignored.
