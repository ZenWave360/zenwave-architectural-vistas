/* The graph as dsl-kotlin writes it (spec:flows/navigation-map#nav-r9), read by read.ts: a list is always there. */

/** Lines and columns are 1-based. */
export interface Place {
  file: string;
  line: number;
  column: number;
}

/** Who says the fields. Null when nobody writes them, and undefined when the server does not say it. */
export type FieldsFrom = 'zdl' | 'model' | null | undefined;

export interface Field {
  name: string;
  title: string;
  type?: string;
  isList: boolean;
  required: boolean;
  values: string[];
  /** The ones of its type, when it is a list and they are known. One level deep. */
  fields: Field[];
  description?: string;
  /** Only in the input of an action. */
  origin?: 'shown' | 'typed' | 'missing';
}

export interface Screen {
  id: string;
  actor?: string;
  actorTitle?: string;
  title: string;
  /** `model`, `unnamed`, `zdl`. */
  origin: string;
  isEntry: boolean;
  views: string[];
  actions: string[];
  journeys: string[];
  sources: Place[];
}

export interface Result {
  /** `event`, `error`, or `view` for what comes back without an event. Another one is drawn as neither. */
  kind: string;
  name: string;
  title: string;
  description?: string;
  to?: string;
  staysOnForm: boolean;
  page?: string;
  /** `response` when the command returns what the screen shows, `redirect` when a query loads it. */
  arrival?: string;
}

export interface Action {
  id: string;
  screen: string;
  module?: string;
  service?: string;
  /** The one that the command changes. */
  aggregate?: string;
  name: string;
  title: string;
  description?: string;
  isInZdl: boolean;
  fieldsFrom: FieldsFrom;
  states: string[];
  input: Field[];
  results: Result[];
  journeys: string[];
  sources: Place[];
  zdl?: Place;
}

export interface View {
  id: string;
  name: string;
  title: string;
  description?: string;
  /** `list`, `detail`; none when it is in no ZDL. */
  kind?: string;
  type?: string;
  fieldsFrom: FieldsFrom;
  input: Field[];
  output: Field[];
  sources: Place[];
  zdl?: Place;
}

export const EDGE_KINDS = ['action', 'success', 'failure', 'open', 'next'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export interface Edge {
  from: string;
  to: string;
  kind: EdgeKind;
  names: string[];
}

export interface Operation {
  name: string;
  title: string;
  description?: string;
  isQuery: boolean;
}

/** What no event model uses of a service. */
export interface Unused {
  id: string;
  module: string;
  service: string;
  description?: string;
  operations: Operation[];
  zdl?: Place;
}

/** What would correct a finding. The page only shows its text. */
export interface Fix {
  title: string;
  /** The new text of each edit that writes something. */
  texts: string[];
}

export interface Finding {
  ruleId: string;
  /** `error`, `warning`, `info`. */
  severity: string;
  message: string;
  screen?: string;
  action?: string;
  /** The id of an unused service. */
  unused?: string;
  place?: Place;
  /** Where the ZDL says another thing. */
  zdl?: Place;
  fix?: Fix;
}

export interface GraphFile {
  file: string;
  /** `read`, `sketch`, `failed`. */
  state: string;
}

export interface Graph {
  screens: Screen[];
  actions: Action[];
  views: View[];
  edges: Edge[];
  unused: Unused[];
  findings: Finding[];
  files: GraphFile[];
}

export interface StatePayload {
  revision: number;
  title?: string;
  graph?: Graph;
  /** The card to go to: a screen, an action or an unused service. Undefined when the state says nothing of it. */
  focus?: string | null;
}
