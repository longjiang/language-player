import { expect, it } from 'vitest';
import { reviewAttention } from './review-attention';
import {
  StudySurfaceRuntime,
  StudyTracker,
  type StudyTimeCoordinator,
  type StudyInterval,
  type StudyObservation,
} from './study-time';

it('uses one foreground lease for both inputs, excluding polling, retries, pauses and stale surfaces', () => {
  let t = 0;
  const clock = () => ({ wallMs: 1800000000000 + t, monoMs: t });
  const rows: StudyInterval[] = [];
  const tracker = new StudyTracker(
    (r) => {
      if (r.closed) rows.push(r);
    },
    () => String(rows.length),
  );
  const coordinator = {
    isReady: true,
    stopActivity: () => tracker.stop(),
    observe: (event: StudyObservation) => tracker.observe(clock(), event),
  };
  const runtime = new StudySurfaceRuntime(coordinator as unknown as StudyTimeCoordinator, clock);
  const key = {};
  runtime.enter(key, { activity: 'review', source: 'web', l2: 'es' }, false);
  const receive = reviewAttention((pause) => runtime.reviewInteraction(key, pause));
  const reveal = { request: 'first', intent: { kind: 'reveal' } } as const;
  const tick = () => {
    t += 1000;
    runtime.tick();
  };
  receive(reveal, false);
  tick();
  receive(reveal, true);
  runtime.direct();
  tick();
  tick();
  receive({ request: 'pause', intent: { kind: 'media', action: 'pause' } }, true);
  receive(reveal, true);
  tick();
  receive({ request: 'read', intent: { kind: 'state' } }, true);
  tick();
  receive({ request: 'resolve', intent: { kind: 'resolve' } }, true);
  tick();
  runtime.setVisible(false);
  receive({ request: 'hidden', intent: { kind: 'answer', text: 'x' } }, true);
  tick();
  runtime.setVisible(true);
  tick();
  const reconnected = reviewAttention((pause) => runtime.reviewInteraction(key, pause));
  reconnected({ request: 'next', intent: { kind: 'next' } }, true);
  tick();
  runtime.enter({}, { activity: 'reading', source: 'web', l2: 'es' }, false);
  reconnected({ request: 'late', intent: { kind: 'start' } }, true);
  tick();
  runtime.stop();
  expect(rows.map((r) => [r.activity, r.endMs - r.startMs])).toEqual([
    ['review', 2000],
    ['review', 1000],
  ]);
});
