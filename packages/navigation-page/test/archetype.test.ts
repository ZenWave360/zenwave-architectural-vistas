import assert from 'node:assert/strict';
import test from 'node:test';
import { actionArchetype, blockOf, screenArchetype } from '../src/archetype.ts';
import type { Action, Field, View } from '../src/types.ts';
import { graph } from './fixtures.ts';

const field = (name: string, origin?: Field['origin']): Field => ({ name, title: name, type: 'String', isList: false, required: true, values: [], fields: [], origin }) as Field;
const view = (kind: View['kind'], output: Field[] = [field('name')], fieldsFrom: View['fieldsFrom'] = 'zdl') => ({ kind, output, fieldsFrom });
const action = (input: Field[], fieldsFrom: Action['fieldsFrom'] = 'zdl', isInZdl = fieldsFrom === 'zdl') => ({ input, fieldsFrom, isInZdl });

test('a screen of one view is a list or a detail, by the kind of the view', () => {
  assert.equal(screenArchetype([view('list')]), 'list');
  assert.equal(screenArchetype([view('detail')]), 'detail');
  assert.equal(screenArchetype([view('list', [], null)]), 'list', 'a list whose data nobody writes is still one');
  // The event model writes its data and there is no ZDL.
  assert.equal(screenArchetype([view(undefined, [field('name')], 'model')]), 'detail');
});

test('a screen of more than one view is several, each one a list or a detail', () => {
  const views = [view('list'), view('detail'), view(undefined, [], null)];
  assert.equal(screenArchetype(views), 'several');
  assert.deepEqual(views.map(blockOf), ['list', 'detail', 'unknown']);
});

test('a screen is not known when nothing says what it shows', () => {
  assert.equal(screenArchetype([]), 'unknown');
  assert.equal(screenArchetype([view(undefined, [], undefined)]), 'unknown', 'in no ZDL');
  assert.equal(screenArchetype([view('detail', [], null)]), 'unknown');
  assert.equal(screenArchetype([view('detail', [], 'model')]), 'unknown');
});

test('an action is a form, or a confirmation when there is nothing to fill in', () => {
  assert.equal(actionArchetype(action([])), 'confirmation', 'the ZDL says that it asks for nothing');
  assert.equal(actionArchetype(action([field('id', 'shown')])), 'confirmation');
  assert.equal(actionArchetype(action([field('id', 'shown')], 'model')), 'confirmation');
  assert.equal(actionArchetype(action([field('id', 'typed')])), 'form');
  assert.equal(actionArchetype(action([field('id', 'missing')])), 'form', 'it has to come from somewhere');
  assert.equal(actionArchetype(action([field('id')])), 'form', 'nobody says where it comes from');
  assert.equal(actionArchetype(action([field('id', 'shown'), field('version', 'shown')])), 'form', 'more than one');
  assert.equal(actionArchetype(action([field('id', 'shown'), field('reason', 'typed')])), 'form');
});

test('an action whose data are not written is not known, and not a confirmation', () => {
  assert.equal(actionArchetype(action([], null)), 'unknown');
  assert.equal(actionArchetype(action([], null, true)), 'unknown');
  assert.equal(actionArchetype(action([], 'model')), 'unknown');
  assert.equal(actionArchetype({ input: [], isInZdl: false }), 'unknown', 'in no ZDL');
  assert.equal(actionArchetype({ input: [], isInZdl: true }), 'confirmation', 'an older graph, which does not say where they are from');
});

test('the archetypes of the fixtures', () => {
  const of = (name: string) => {
    const { screens, views, actions } = graph(name);
    return Object.fromEntries([...screens.map((one) => [one.title, screenArchetype(one.views.map((id) => views.find((each) => each.id === id)!))]), ...actions.map((one) => [one.title, actionArchetype(one)])]);
  };
  assert.deepEqual(of('shop'), { Cart: 'detail', 'My orders': 'list', Order: 'detail', Thanks: 'unknown', Desk: 'unknown', Orders: 'list', 'Place order': 'form', 'Cancel order': 'confirmation', 'Add note': 'unknown' });
  assert.deepEqual(of('clinic'), { Agenda: 'several', Visit: 'detail', 'Book visit': 'form', 'Cancel visit': 'unknown' });
});
