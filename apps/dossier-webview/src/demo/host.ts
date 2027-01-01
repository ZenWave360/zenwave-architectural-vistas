/* A host with no server, for the demo: every document is one the server wrote. */

/** One of test/fixtures: the payload of a state without its revision. */
export interface Fixture { title: string; document: { content: string }; [field: string]: unknown }

export interface Dossier { plain: Fixture; design: Fixture; since?: Fixture }

type Message = { type: string; payload?: Record<string, unknown> };

export class DemoHost {
  private revision = 0;
  private comparing = false;
  delay = 150;

  constructor(private readonly send: (message: Message) => void, private readonly dossier: Dossier, private readonly log: (text: string, content?: string, format?: string) => void) {}

  private state(): Message {
    const { plain, since } = this.dossier;
    return { type: 'state', payload: { ...(this.comparing ? since : plain), revision: this.revision, since: this.comparing ? { label: 'baseline/01-1' } : null, canCompare: since !== undefined } };
  }

  receive({ type, payload = {} }: Message): void {
    this.log(`${type} ${JSON.stringify(payload).slice(0, 120)}`, type === 'export' ? String(payload.content) : undefined, String(payload.format ?? ''));
    if (type === 'ready') this.send(this.state());
    if (type === 'exportMenu') this.send({ type: 'exportOptions', payload: { github: true, refs: [{ name: 'main', kind: 'branch' }, { name: 'v1.0', kind: 'tag' }] } });
    if (type === 'designDocument') setTimeout(() => this.send({ type, payload: { request: payload.request, content: this.dossier.design.document.content } }), this.delay);
    if (type === 'compare' || type === 'stopComparing') {
      this.comparing = type === 'compare';
      this.send({ type: 'state', payload: { revision: this.revision, busy: true } });
      this.revision += 1;
      setTimeout(() => this.send(this.state()), this.delay);
    }
  }
}
