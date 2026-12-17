'use client';

import { useEffect, useRef, useState } from 'react';
import { readerSwipe } from '@langplayer/shared';

type Point = { x: number; y: number };
const center = { x: 0, y: 0 };
function distance([a, b]: Point[]) {
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function ZoomableImage({ src, alt, onSwipe }: {
  src: string;
  alt: string;
  onSwipe?: (direction: number) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<{ start: Point; offset: Point } | null>(null);
  const pinch = useRef(0);
  const moved = useRef(false);
  const [view, setView] = useState({ scale: 1, offset: center });

  function bounded(scale: number, offset: Point) {
    const box = frame.current;
    const image = img.current;
    if (!box || !image) return { scale, offset };
    const x = Math.max(0, (image.clientWidth * scale - box.clientWidth) / 2);
    const y = Math.max(0, (image.clientHeight * scale - box.clientHeight) / 2);
    return { scale, offset: {
      x: Math.max(-x, Math.min(x, offset.x)),
      y: Math.max(-y, Math.min(y, offset.y)),
    } };
  }

  useEffect(() => {
    const box = frame.current!;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setView(v => bounded(Math.max(1, Math.min(4, v.scale - event.deltaY * 0.01)), v.offset));
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, []);

  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = { x: event.clientX, y: event.clientY };
    const active = pointers.current;
    active.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    moved.current = active.size > 1;
    drag.current = active.size === 1 ? { start: point, offset: view.offset } : null;
    if (active.size === 2) pinch.current = distance([...active.values()]) / view.scale;
  };

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = pointers.current;
    if (!active.has(event.pointerId)) return;
    active.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const d = drag.current;
    if (active.size === 2 && pinch.current > 0) {
      const scale = distance([...active.values()]) / pinch.current;
      setView(bounded(Math.min(4, Math.max(1, scale)), view.offset));
    } else if (d) {
      const dx = event.clientX - d.start.x;
      const dy = event.clientY - d.start.y;
      if (Math.hypot(dx, dy) > 6) moved.current = true;
      if (view.scale > 1) setView(bounded(view.scale, { x: d.offset.x + dx, y: d.offset.y + dy }));
    }
  };

  const up = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const d = drag.current;
    drag.current = null;
    if (!d || event.type === 'pointercancel') return;
    const step = readerSwipe(event.clientX - d.start.x, event.clientY - d.start.y, view.scale);
    if (step && onSwipe) {
      moved.current = true;
      onSwipe(step);
    }
  };

  return (
    <div
      ref={frame}
      className="flex h-full w-full touch-none items-center justify-center overflow-hidden"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={event => {
        if (moved.current) { event.stopPropagation(); return; }
        if (onSwipe && event.detail < 2) return;
        if (!onSwipe) event.stopPropagation();
        setView({ scale: view.scale > 1 ? 1 : 2, offset: center });
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={img}
        src={src}
        alt={alt}
        draggable={false}
        className={`max-h-full max-w-full select-none ${view.scale > 1 ? 'cursor-move' : 'cursor-zoom-in'}`}
        style={{ transform: `translate(${view.offset.x}px, ${view.offset.y}px) scale(${view.scale})` }}
      />
    </div>
  );
}
