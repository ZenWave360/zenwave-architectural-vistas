# Fixtures

Real output of `dsl-docs` for the models of Arcadia Editions, not written by hand. `slugs.json` has headings with the anchor `Anchors.kt` gives them.
The others are the payload of a `state` without its `revision`:

| File | Selection |
| --- | --- |
| `arcadia-architects.json` | The architects' preset. Its document is the snapshot `arcadia-architects.md` of dsl-docs. |
| `arcadia-stakeholders.json` | The stakeholders' preset, the same way. |
| `arcadia-everything.json` | Every element checked. The demo puts its documents together from this one. |
| `arcadia-changed.json` | The architects' selection, saved before the models changed: a use case and a model are gone, and a command, an event and a model are new. |

They were made from dsl-kotlin `e5f6c51` with a scratch JVM test in `dsl-docs` that calls `dossierOutline` and `dossier` over
`src/commonTest/resources/arcadia-dossier` and writes the JSON of the result, without default values as the server does. To make them again, do the
same with a newer version: the tests read ids and texts of Arcadia, but no line numbers.
