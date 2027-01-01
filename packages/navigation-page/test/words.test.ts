import assert from 'node:assert/strict';
import test from 'node:test';
import type { Action } from '../src/types.ts';
import { groupsOf, inJourneys, journeysOn, lookOf, noticeOf, resultName, resultsOf, targetOf, whenOf } from '../src/words.ts';
import { graph, PLACE } from './fixtures.ts';

const library = graph('library');
const action = (more: Partial<Action>) => ({ ...library.actions[0]!, ...more });

test('when a command can be used, and the groups that it makes', () => {
  assert.deepEqual([['ACTIVE'], ['DRAFT', 'ACTIVE'], ['A', 'B', 'C'], []].map((states) => whenOf({ states, aggregate: 'Loan' })), ['the Loan is ACTIVE', 'the Loan is DRAFT or ACTIVE', 'the Loan is A, B or C', undefined]);
  assert.equal(whenOf({ states: ['ACTIVE'], aggregate: undefined }), 'it is ACTIVE');
  const all = [action({ id: 'a', states: ['LATE'] }), action({ id: 'b', states: ['ACTIVE'] }), action({ id: 'c', states: [] }), action({ id: 'd', states: ['LATE'] })];
  assert.deepEqual(groupsOf(all).map(({ when, actions }) => [when, actions.map(({ id }) => id).join()]), [[undefined, 'c'], ['the Loan is LATE', 'a,d'], ['the Loan is ACTIVE', 'b']]);
});

test('a result is good or bad only when a ZDL says it, and the good ones go first', () => {
  const [inZdl, out] = [{ isInZdl: true }, { isInZdl: false }];
  assert.deepEqual([['event', false], ['view', false], ['event', true], ['error', false], ['timeout', false]].map(([kind, isFailure]) => [lookOf({ kind: kind as string, isFailure: isFailure as boolean }, inZdl).mark, lookOf({ kind: kind as string, isFailure: isFailure as boolean }, out).mark]), [['✓', '•'], ['✓', '•'], ['✕', '•'], ['✕', '•'], [undefined, '•']]);
  const [good] = library.actions[0]!.results;
  assert.deepEqual(resultsOf({ results: [{ ...good!, name: 'x', isFailure: true }, good!] }).map(({ name }) => name), [good!.name, 'x']);
});

test('a result is called as the event of its command, and as its query when nothing is published', () => {
  const [borrow] = library.actions;
  assert.deepEqual(borrow!.results.map((result) => [result.name, resultName(library, borrow!, result)]), [['listMyLoans', 'BookBorrowed'], ['BookUnavailable', 'BookUnavailable']]);
  const [without] = graph('library-em').actions;
  assert.deepEqual(without!.results.map((result) => resultName(graph('library-em'), without!, result)), ['BookUnavailable', 'BookBorrowed'], 'without a ZDL too');
  assert.equal(resultName({ ...library, flows: [] }, borrow!, borrow!.results[0]!), 'listMyLoans');
  const twice = { ...borrow!, results: [borrow!.results[0]!, { ...borrow!.results[0]!, name: 'Loan' }] };
  assert.equal(resultName(library, twice, twice.results[0]!), 'listMyLoans');
});

test('what no ZDL says is said once, and names the commands when there is a ZDL', () => {
  const out = library.actions.find(({ isInZdl }) => !isInZdl)!;
  assert.equal(noticeOf(library, library.actions), 'Suggestions.suggestBook is in no ZDL: its errors and states are not known.');
  assert.equal(noticeOf(library, [out, { ...out, title: 'Book.orderBook' }]), 'Suggestions.suggestBook and Book.orderBook are in no ZDL: their errors and states are not known.');
  assert.equal(noticeOf(library, library.actions.filter(({ isInZdl }) => isInZdl)), undefined);
  const without = graph('library-em');
  assert.equal(noticeOf(without, without.actions), 'Without a ZDL, errors and states are not known.');
});

test('a journey is said only on a screen of several', () => {
  const next = library.edges.find(({ kind }) => kind === 'next')!;
  assert.deepEqual(journeysOn(library, next), ['See the opening hours']);
  assert.equal(inJourneys({ journeys: ['A', 'B', 'C'] }, ['A', 'B']), 'in A and B');
  assert.equal(inJourneys({ journeys: ['A'] }, ['A']), undefined);
  // The detail of a list has the journeys of its screen: nothing is known of its own.
  const shop = graph('shop');
  assert.deepEqual(journeysOn(shop, shop.edges.find(({ kind }) => kind === 'open')!), []);
});

test('what a host opens of a command, a query and an event, and nothing of what has no diagram', () => {
  const file = 'file:///library/docs/models/library.zdl';
  assert.deepEqual(targetOf(library.commands[0], 'Command'), { file, kind: 'Command', name: 'LoanService.borrowBook' });
  assert.deepEqual(targetOf(library.views[0], 'Command'), { file, kind: 'Command', name: 'CatalogueService.listBooks' });
  assert.deepEqual(targetOf({ ...library.views[0]!, service: undefined }, 'Command')?.name, 'CatalogueService.listBooks', 'as a server of before');
  assert.deepEqual(targetOf(library.events[0], 'Event'), { file, kind: 'Event', name: library.events[0]!.name });
  assert.equal(targetOf(library.commands.find(({ id }) => id === 'Suggestions.suggestBook'), 'Command'), undefined);
  assert.equal(targetOf(graph('shop').commands.find(({ id }) => id === PLACE), 'Command'), undefined);
});
