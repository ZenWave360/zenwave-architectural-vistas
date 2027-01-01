# Fixtures

Real output of `zenwave/dossier`, not written by hand. `slugs.json` has headings with the anchor `Anchors.kt` gives them. The others are the payload of a `state` without
its `revision`, with `file:///workspace/` in the place of the folder they were made in:

| File | What it is |
| --- | --- |
| `arcadia.json` | The dossier of the project of Arcadia Editions, from `dsl-docs/src/commonTest/resources/arcadia-dossier`. Two use cases, a flow and six lifecycles. |
| `arcadia-design.json` | The same with the whole annex: a long document, with 69 diagrams. |
| `project.json` | The dossier of an invented club: two use cases with event models, a lifecycle, a glossary and an ADR. |
| `iteration.json` | The dossier of its iteration `01-first`, with its guarantee. |
| `iteration-design.json` | The same with *Export design* as it comes: the aggregates and states. |
| `iteration-since.json` | The same compared with `baseline/01-1`: a use case is new and a command changed. |

They were made with zenwave-lsp `487194a`, by asking its Node server (`lsp-js/build/npm-package`) for the dossier of `project.md` and of `iteration.md`. To make them again, do the same
with a newer version: the files of the club can be read from the documents.
