import { describe, expect, it } from 'vitest';
import { createRecordingCapture } from './recording-capture';

describe('speaking capture lifecycle', () => {
  it('finalizes an active take once if background, timer, and manual Stop race', () => {
    const take = createRecordingCapture();
    expect(take.begin()).toBe(true);
    take.started();
    expect(take.requestStop()).toBe(true);
    expect(take.requestStop()).toBe(false);
    expect(take.begin()).toBe(false);
    expect(take.complete()).toBe(true);
    expect(take.complete()).toBe(false);
    expect(take.requestStop()).toBe(false);
    expect(take.begin()).toBe(true);
  });

  it('does not stop or save a take during microphone preparation', () => {
    const take = createRecordingCapture();
    expect(take.begin()).toBe(true);
    expect(take.begin()).toBe(false);
    expect(take.requestStop()).toBe(false);
    expect(take.complete()).toBe(false);
    take.reset();
    expect(take.begin()).toBe(true);
  });

  it('accepts a recorder-driven finish once without an explicit Stop', () => {
    const take = createRecordingCapture();
    take.begin();
    take.started();
    expect(take.complete()).toBe(true);
    expect(take.requestStop()).toBe(false);
    expect(take.complete()).toBe(false);
  });
});
