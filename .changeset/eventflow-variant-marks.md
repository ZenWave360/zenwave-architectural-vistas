---
"@zenwave360/vistas-eventflow-webview": minor
---

Failing variants in the dropdown (FV-R8). New host message `setVariantMarks { marks: { [variantId]: string[] } | null }`: a leaf with an entry ends with ✗, a line with children shows how many of its variants fail (`authorized (14, 3 ✗)`), and the option's tooltip lists the findings. The host decides what fails; the page only counts. A host that never sends it sees no change. Protocol version stays 1.
