Graphs as dsl-kotlin writes them (spec:flows/navigation-map#nav-r9).

- `arcadia.json`: what dsl-kotlin makes of the event models of Arcadia Editions.
- `shop.json`: a small one written by hand, with one of each: every kind of arrow, result, origin and finding, a service in no journey, a sketch and a file that was not read. As a
  server from before NAV-R15 writes it: without `fieldsFrom`, `fields`, `zdl` and `fix`.
- `clinic.json`: one written by hand of an event model without ZDLs, with lists inside a view and a form, and one without its data.
- `lanes.json`: `shop.json` with what is behind its screens (NAV-R20): a read model after its command and another after an event, a command that nobody asks for, an event from outside, and a
  command and an event in no ZDL.
- `failure.json`: what zenwave-lsp answers for *Place the order* of Arcadia Editions, with the event of a command that does not end well (NAV-R25).
- `library.json`: what zenwave-lsp answers for a library written for it: a screen with commands of two states and ten results, a failure with a screen of its own, and one command in no
  ZDL. `library-em.json`: the same event models without the ZDL.
- `club.json`: what zenwave-lsp answers for a tennis club written for it: two actors, four sequences (NAV-R21), a screen in several of them, and a screen that asks for something to go on (NAV-R23).
