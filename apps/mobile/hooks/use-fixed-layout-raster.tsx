import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { FixedLayoutArchive } from '@langplayer/utils';
import type { PdfRenderOptions, PdfRenderResult } from '../modules/pdf-render/src';
import { fixedPageHtml, fixedPagePayload } from '@/lib/fixed-layout-epub';
import { log } from '@/lib/logger';
import { compareFixedRasterDemand, obsoleteFixedRasterDemand, obsoleteFixedThumbnailDemand, fixedThumbnailResize, type FixedRasterPurpose } from '@/lib/fixed-raster-priority';

const trace = (...args: unknown[]) => { if (__DEV__) log('[fixed-raster-diag]', ...args); };

type Job = { purpose: FixedRasterPurpose; queuedAt: number; startedAt?: number; payloadAt?: number; key: string; page: number; options: PdfRenderOptions; resolve: (r: PdfRenderResult) => void; reject: (e: Error) => void };
/** One bounded, isolated canvas job at a time. Full-size pages outrank thumbnails. */
export function useFixedLayoutRaster(archive?: FixedLayoutArchive) {
  const [active, setActive] = useState<{ job: Job; html: string } | null>(null);
  const queue = useRef<Job[]>([]);
  const running = useRef<Job | null>(null);
  const cache = useRef(new Map<string, Promise<PdfRenderResult>>());
  const previewFiles = useRef(new Map<number,PdfRenderResult>());
  const files = useRef(new Set<string>());
  const closed = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const session = useRef(Math.random().toString(36).slice(2));
  const pumpRef = useRef<() => void>(() => {});
  const requestPump = useCallback(() => {
    if (pumpTimer.current) return;
    // Let the native view commit and foreground work enter the queue first.
    pumpTimer.current = setTimeout(() => { pumpTimer.current = null; pumpRef.current(); }, 16);
  }, []);
  const finish = useCallback((job: Job, result?: PdfRenderResult, error?: Error) => {
    if (running.current !== job) return;
    trace('finish', {page:job.page, edge:job.options.maxDimension, ok:!!result, elapsed:Date.now()-(job.startedAt??job.queuedAt), remaining:queue.current.length});
    if (timer.current) clearTimeout(timer.current);
    timer.current = null; running.current = null;
    setActive(null);
    if (result && !closed.current) {
      if (job.purpose==='preview') previewFiles.current.set(job.page,result);
      job.resolve(result);
    }
    else { cache.current.delete(job.key); job.reject(error ?? new Error('Illustrated reader closed')); }
    requestPump();
  }, [requestPump]);
  pumpRef.current = () => {
    if (!archive || closed.current || running.current || !queue.current.length) return;
    queue.current.sort(compareFixedRasterDemand);
    const job = queue.current.shift()!; running.current = job; job.startedAt=Date.now();
    trace('start', {page:job.page, edge:job.options.maxDimension, queueMs:job.startedAt-job.queuedAt, remaining:queue.current.length});
    timer.current = setTimeout(() => finish(job, undefined, new Error('Illustrated page rendering timed out')), 30000);
    const renderCanvas = () => {
      if (closed.current || running.current!==job) return;
      void fixedPagePayload(archive, job.page, job.options).then(payload => {
        if (!closed.current && running.current === job) {
          const html=fixedPageHtml(payload); job.payloadAt=Date.now();
          trace('payload', {page:job.page, edge:job.options.maxDimension, chars:html.length, ms:job.payloadAt-(job.startedAt??job.queuedAt)});
          setActive({job, html});
        }
      }).catch(() => finish(job, undefined, new Error('Could not read illustrated page assets')));
    };
    const preview = job.purpose==='thumbnail' ? previewFiles.current.get(job.page) : undefined;
    if (!preview || job.options.format!=='jpeg' || !job.options.maxDimension) { renderCanvas(); return; }
    const dimensions=fixedThumbnailResize(preview.width,preview.height,job.options.maxDimension);
    if (dimensions.width===preview.width && dimensions.height===preview.height) { finish(job,preview); return; }
    // The native image manipulator operates on the cached local file rather
    // than decompressing the EPUB or copying large base64 strings to JS.
    void manipulateAsync(preview.uri,[{resize:dimensions}],{format:SaveFormat.JPEG,compress:(job.options.quality??70)/100}).then(result=>{
      if (closed.current || running.current!==job) {
        if (result.uri!==preview.uri) void FileSystem.deleteAsync(result.uri,{idempotent:true}).catch(()=>undefined);
        return;
      }
      files.current.add(result.uri);
      trace('resize cached preview', {page:job.page,edge:job.options.maxDimension,ms:Date.now()-(job.startedAt??job.queuedAt)});
      finish(job,{uri:result.uri,width:result.width,height:result.height});
    }).catch(renderCanvas);
  };
  useEffect(() => {
    closed.current = false;
    const entries = cache.current; const pending = queue.current; const paths = files.current;
    return () => {
      closed.current = true;
      if (timer.current) clearTimeout(timer.current);
      if (pumpTimer.current) clearTimeout(pumpTimer.current);
      timer.current = null; pumpTimer.current = null;
      const error = new Error('Illustrated reader closed');
      running.current?.reject(error); running.current = null;
      for (const job of pending.splice(0)) job.reject(error);
      entries.clear(); previewFiles.current.clear();
      for (const uri of paths) void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
      paths.clear();
    };
  }, [archive]);
  const cancelQueued = useCallback((isObsolete: (job:Job)=>boolean) => {
    const stale = queue.current.filter(isObsolete);
    queue.current.splice(0, queue.current.length, ...queue.current.filter(job=>!isObsolete(job)));
    for (const job of stale) {
      cache.current.delete(job.key); job.reject(new Error('Illustrated page superseded'));
      trace('cancel queued raster', {page:job.page, purpose:job.purpose, remaining:queue.current.length});
    }
  }, []);
  const cancelObsoleteVisuals = useCallback((page:number|null)=>cancelQueued(job=>obsoleteFixedRasterDemand(job,page)),[cancelQueued]);
  const retainThumbnails = useCallback((pages:readonly number[])=>{
    const retained=new Set(pages);
    cancelQueued(job=>obsoleteFixedThumbnailDemand(job,retained));
  },[cancelQueued]);
  const render = useCallback((page: number, options: PdfRenderOptions, purpose: FixedRasterPurpose = 'recognition'): Promise<PdfRenderResult> => {
    if (!archive || closed.current) return Promise.reject(new Error('Illustrated reader unavailable'));
    const key = `${page}-${options.maxDimension}-${options.format}-${options.quality}-${purpose}`;
    const previous = cache.current.get(key); if (previous) { trace('cache', {page,edge:options.maxDimension}); return previous; }
    const promise = new Promise<PdfRenderResult>((resolve,reject) => queue.current.push({key,page,options,purpose,resolve,reject,queuedAt:Date.now()}));
    cache.current.set(key,promise); trace('queued', {page,edge:options.maxDimension,purpose,depth:queue.current.length}); requestPump(); return promise;
  }, [archive, requestPump]);
  const worker = active && (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ position:'absolute', width:1, height:1, opacity:0 }}>
      <WebView key={active.job.key} source={{html:active.html,baseUrl:'https://langplayer-worker.local/'}}
        originWhitelist={['*']} onShouldStartLoadWithRequest={request => request.url === 'about:blank' || request.url.startsWith('https://langplayer-worker.local/') || request.url.startsWith('data:text/html')}
        javaScriptEnabled domStorageEnabled={false} allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false} mixedContentMode="never"
        onError={() => finish(active.job,undefined,new Error('Illustrated page renderer failed'))}
        onMessage={event => {
          const job=active.job;
          trace('message', {page:job.page, edge:job.options.maxDimension, chars:event.nativeEvent.data.length, ms:Date.now()-(job.payloadAt??job.queuedAt)});
          if(running.current!==job || closed.current)return;
          void (async()=>{
            try {
              const result=JSON.parse(event.nativeEvent.data) as {image?:string;width?:number;height?:number};
              const match=result.image?.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
              if(!match || !result.width || !result.height || !FileSystem.cacheDirectory || match[2]!.length>40*1024*1024)throw new Error('Invalid illustrated page result');
              const uri = `${FileSystem.cacheDirectory}epub-fixed-${session.current}-${job.key}.${match[1]==='jpeg'?'jpg':'png'}`;
              await FileSystem.writeAsStringAsync(uri,match[2]!,{encoding:FileSystem.EncodingType.Base64});
              if(closed.current || running.current!==job){await FileSystem.deleteAsync(uri,{idempotent:true});return;}
              files.current.add(uri);finish(job,{uri,width:result.width,height:result.height});
            } catch {finish(job,undefined,new Error('Could not save illustrated page'));}
          })();
        }}/>
    </View>
  );
  return {render,worker,cancelObsoleteVisuals,retainThumbnails};
}
