/*
 * What kind of screen a card is (spec:flows/navigation-map#nav-r10). It is a drawing and not a fact of the graph: the page chooses it, and
 * only from what the graph has. Pure.
 */
import type { Action, View } from './types.ts';

export type Block = 'list' | 'detail' | 'unknown';
export type Archetype = Block | 'several' | 'form' | 'confirmation' | 'service';

/** The word that is on the card too: a drawing alone is not read by everyone. */
export const WORDS: Record<Archetype, string> = {
  list: 'List', detail: 'Detail', several: 'Several views', form: 'Form', confirmation: 'Confirmation', service: 'Service', unknown: 'Not known',
};

/** A list is one by its kind, also when nobody writes its data. Of another view, something has to say what it shows. */
export function blockOf({ kind, output, fieldsFrom }: Pick<View, 'kind' | 'output' | 'fieldsFrom'>): Block {
  if (kind === 'list') return 'list';
  if (output.length > 0) return 'detail';
  return kind === undefined || fieldsFrom === null || fieldsFrom === 'model' ? 'unknown' : 'detail';
}

export function screenArchetype(views: Pick<View, 'kind' | 'output' | 'fieldsFrom'>[]): Archetype {
  return views.length > 1 ? 'several' : views.length === 1 ? blockOf(views[0]!) : 'unknown';
}

/** Whether something says what an action asks for. That it asks for nothing is only known from a ZDL. */
export const isAsked = ({ input, fieldsFrom, isInZdl }: Pick<Action, 'input' | 'fieldsFrom' | 'isInZdl'>): boolean =>
  input.length > 0 || fieldsFrom === 'zdl' || (fieldsFrom === undefined && isInZdl);

export function actionArchetype(action: Pick<Action, 'input' | 'fieldsFrom' | 'isInZdl'>): Archetype {
  if (!isAsked(action)) return 'unknown';
  const { input } = action;
  return input.length === 0 || (input.length === 1 && input[0]!.origin === 'shown') ? 'confirmation' : 'form';
}
