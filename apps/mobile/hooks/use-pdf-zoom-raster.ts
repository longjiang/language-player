import { useEffect, useRef, useState } from 'react';
import { PDF_SHARP_SETTLE_MS } from '../lib/pdf-zoom-raster';

export type RenderSharpPdfPage = () => Promise<string>;

export function usePdfZoomRaster(render: RenderSharpPdfPage | undefined, needed: boolean) {
  const pending = useRef<{ render: RenderSharpPdfPage; promise: Promise<string> } | undefined>(undefined);
  const [result, setResult] = useState<{ render: RenderSharpPdfPage; uri: string }>();
  const sharpUri = result?.render === render ? result?.uri : undefined;

  useEffect(() => {
    if (!render || !needed || sharpUri) return;
    let stale = false;
    const timer = setTimeout(() => {
      // Native rendering cannot be interrupted. Reuse any in-flight request
      // for this page, but no completion may update an obsolete view.
      const cached = pending.current;
      const request = cached?.render === render ? cached : { render, promise: Promise.resolve().then(render) };
      pending.current = request;
      void request.promise.then(uri => {
        if (!stale) setResult({ render, uri });
      }, () => {
        if (pending.current === request) pending.current = undefined;
      });
    }, PDF_SHARP_SETTLE_MS);
    return () => { stale = true; clearTimeout(timer); };
  }, [needed, render, sharpUri]);

  return sharpUri;
}
