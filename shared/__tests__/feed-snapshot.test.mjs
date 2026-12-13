import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { snapshotProblem } from '../feed-snapshot.mjs';

describe('snapshotProblem', () => {
  test('accepts a real feed', () => {
    assert.equal(snapshotProblem({ videos: [{ id: 'dQw4w9WgXcQ', title: 'x' }] }), null);
  });

  test('rejects malformed and empty feeds', () => {
    for (const value of [null, 'x', {}, { videos: null }]) assert.equal(snapshotProblem(value), 'is not a feed');
    assert.equal(snapshotProblem({ videos: [] }), 'has no videos');
  });

  test('rejects the e2e fixture by marker or by its IDs', () => {
    assert.equal(snapshotProblem({ fixture: true, videos: [{ id: 'abc' }] }), 'contains e2e fixture data');
    assert.equal(snapshotProblem({ videos: [{ id: 'fixture001' }] }), 'contains e2e fixture data');
  });

  test('requires at least one entry the browser can display', () => {
    const invalid = [null, {}, { id: 1, title: 'Boss' }, { id: ' ', title: 'Boss' }, { id: 'abc', title: '  ' }];
    assert.equal(snapshotProblem({ videos: invalid }), 'has no usable videos');
    assert.equal(snapshotProblem({ videos: [...invalid, { id: 'abc', title: 'Boss' }] }), null);
  });
});
