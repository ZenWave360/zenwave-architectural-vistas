# Fixtures

Real output of `dsl-docs`, for the models of Arcadia Editions but for one, not written by hand. `slugs.json` has headings with the anchor `Anchors.kt` gives them.
The others are the payload of a `state` without its `revision`:

| File | Selection |
| --- | --- |
| `arcadia-architects.json` | The architects' preset. Its document is the snapshot `arcadia-architects.md` of dsl-docs. |
| `arcadia-stakeholders.json` | The stakeholders' preset, the same way. |
| `arcadia-everything.json` | Every element checked. The demo puts its documents together from this one. |
| `shop.json` | Not of Arcadia: two flows in one file, entities that no aggregate has, and names that end like others. Everything checked. |
| `shop-since.json` | The same shop compared with an older version of it, `v1.0`. |
| `bookings.json` | Not of Arcadia: two use cases with event models, one of them shared. The architects' preset, from dsl-kotlin `bc7a923`: the only one here with the links to the sources. |
| `iteration.json` | Not of Arcadia: a dossier made from an iteration, with a contract of one guarantee. The architects' preset, from dsl-kotlin `f0b929e`. |
| `arcadia-changed.json` | The architects' selection, saved before the models changed: a use case and a model are gone, and a command, an event and a model are new. |

They were made from dsl-kotlin `acdb5ed`, and the two presets of Arcadia again from `ec9ad1d`, with a scratch JVM test in `dsl-docs` that calls `dossierOutline` and `dossier` over
`src/commonTest/resources/arcadia-dossier` and writes the JSON of the result, without default values as the server does. To make them again, do the
same with a newer version: the tests read ids and texts of Arcadia, but no line numbers.
