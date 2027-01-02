/* The graph as dsl-kotlin writes it (spec:flows/navigation-map#nav-r9), read by read.ts: a list is always there. */

import type { Tour, TourSettings } from './tour.ts';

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

/** What a person does in a journey, step by step (spec:flows/navigation-map#nav-r21). */
export interface Sequence {
  name: string;
  file?: string;
  actor?: string;
  /** Ids of screens and actions. One may be there again later. */
  steps: string[];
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
  /** It did not end well: an error, or an event that the ZDL publishes then. */
  isFailure: boolean;
}

export interface Action {
  id: string;
  screen: string;
  /** The id of its command, which another screen may ask for too. */
  command?: string;
  module?: string;
  service?: string;
  /** The one that the command changes. */
  aggregate?: string;
  name: string;
  /** The command as the event model writes it, `Booking.bookSlot`: it is what one looks for in the model and in the code. */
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
  service?: string;
  name: string;
  /** As the event model writes it: `Booking.listMyBookings`. */
  label: string;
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
  /** In Mermaid. None for what is in no ZDL, nor for the answer of a command. */
  diagram?: string;
}

/** What is behind the screens (spec:flows/navigation-map#nav-r20). A person asks for it in its actions, or nobody when there are none. */
export interface Command {
  id: string;
  module?: string;
  service?: string;
  aggregate?: string;
  name: string;
  title: string;
  description?: string;
  fieldsFrom: FieldsFrom;
  input: Field[];
  actions: string[];
  sources: Place[];
  zdl?: Place;
  diagram?: string;
}

/** What happens by an event. */
export interface Reaction {
  /** `start`, `when` and `timer` of a flow, `listener` of a ZDL. */
  kind: string;
  flow?: string;
  module?: string;
  service?: string;
  command?: string;
  place: Place;
}

export interface DomainEvent {
  /** Published only when a command does not end well, by the ZDL (spec:flows/navigation-map#nav-r25). */
  isFailure: boolean;
  id: string;
  module?: string;
  name: string;
  title: string;
  description?: string;
  fieldsFrom: FieldsFrom;
  fields: Field[];
  reactions: Reaction[];
  sources: Place[];
  zdl?: Place;
  diagram?: string;
}

/** From a command to an event or a view, from an event to a view or to a command that nobody asks for. */
export const FLOW_KINDS = ['publishes', 'shows', 'updates', 'triggers'] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

export interface Flow {
  from: string;
  to: string;
  kind: FlowKind;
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
  /** None from a server that does not say them. */
  sequences: Sequence[];
  actions: Action[];
  views: View[];
  commands: Command[];
  events: DomainEvent[];
  flows: Flow[];
  edges: Edge[];
  unused: Unused[];
  findings: Finding[];
  files: GraphFile[];
}

/** Something of a ZDL whose diagram a host can open (spec:flows/navigation-map#nav-r12). `Command` is also a query. */
export interface DiagramTarget {
  /** The ZDL. */
  file: string;
  kind: 'Command' | 'Event';
  /** Its exact name there: `OrderService.placeOrder`, or the event. */
  name: string;
}

export interface StatePayload {
  revision: number;
  title?: string;
  graph?: Graph;
  /** The card to go to: a screen, an action or an unused service. Undefined when the state says nothing of it. */
  focus?: string | null;
  /** The tour over the map, null to close it. Undefined when the state says nothing of it. */
  tour?: Tour | null;
  /** What the person chose in the tours of before. Undefined when the state says nothing of it. */
  tourSettings?: TourSettings;
  /** Whether the host opens diagrams. Undefined when the state says nothing of it. */
  canOpenDiagrams?: boolean;
}
