import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { paginateItems, formatShortDate, formatShortTime } from './pagination';

describe('paginateItems', () => {
  it('slices large lists cleanly without mutating the source array', () => {
    const items = Array.from({ length: 5000 }, (_, i) => i + 1);
    const page1 = paginateItems(items, 60, 60);

    assert.equal(page1.totalCount, 5000);
    assert.equal(page1.shownCount, 60);
    assert.equal(page1.visibleItems.length, 60);
    assert.equal(page1.remainingCount, 4940);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextBatchCount, 60);
    assert.equal(page1.visibleItems[0], 1);
    assert.equal(page1.visibleItems[59], 60);
  });

  it('caps shownCount and nextBatchCount on the final partial page', () => {
    const items = Array.from({ length: 85 }, (_, i) => `item_${i}`);
    const page2 = paginateItems(items, 120, 60);

    assert.equal(page2.totalCount, 85);
    assert.equal(page2.shownCount, 85);
    assert.equal(page2.remainingCount, 0);
    assert.equal(page2.hasMore, false);
    assert.equal(page2.nextBatchCount, 0);

    const partial = paginateItems(items, 60, 60);
    assert.equal(partial.remainingCount, 25);
    assert.equal(partial.nextBatchCount, 25);
    assert.equal(partial.hasMore, true);
  });

  it('handles empty arrays and invalid limits safely', () => {
    const empty = paginateItems([], 60, 60);
    assert.equal(empty.totalCount, 0);
    assert.equal(empty.shownCount, 0);
    assert.equal(empty.hasMore, false);

    const invalidLimit = paginateItems([10, 20, 30], 0, 2);
    assert.equal(invalidLimit.shownCount, 2);
    assert.equal(invalidLimit.remainingCount, 1);
  });
});

describe('cached date/time formatters', () => {
  it('formats valid timestamps cleanly and guards invalid ones', () => {
    assert.notEqual(formatShortDate(Date.now()), '—');
    assert.notEqual(formatShortTime(Date.now()), '—');
    assert.equal(formatShortDate(0), '—');
    assert.equal(formatShortDate(Number.NaN), '—');
    assert.equal(formatShortTime(-1), '—');
  });
});
