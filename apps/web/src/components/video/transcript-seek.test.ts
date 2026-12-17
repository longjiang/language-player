// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { canSeekTranscriptRow } from './transcript-seek';

it('ignores a phrase drag but lets an independent row or a collapsed selection seek', () => {
  const row = document.createElement('div');
  const other = document.createElement('div');
  row.textContent = 'Que no le haga caso a lo que le digan';
  document.body.append(row, other);
  const selection = document.getSelection()!;
  try {
    selection.setBaseAndExtent(row.firstChild!, 10, row.firstChild!, 19);
    expect(selection.toString()).toBe('haga caso');
    expect(canSeekTranscriptRow(row)).toBe(false);
    expect(canSeekTranscriptRow(other)).toBe(true);
    selection.collapseToEnd();
    expect(canSeekTranscriptRow(row)).toBe(true);
  } finally {
    selection.removeAllRanges();
    row.remove();
    other.remove();
  }
});
