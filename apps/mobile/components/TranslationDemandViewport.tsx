import {TranslationDemandScope as DemandEnabled} from '@/hooks/translation-demand-scope';
import React,{createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,forwardRef} from 'react';
import {ScrollView,type ScrollViewProps,type View,type LayoutChangeEvent,type NativeSyntheticEvent,type NativeScrollEvent} from 'react-native';
import type {KeyboardAwareScrollViewRef} from 'react-native-keyboard-controller';
import {KeyboardAwareScrollView,type KeyboardAwareScrollViewProps} from '@/components/ui/keyboard-aware-scroll-view';
import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import {visibleTranslationRows,type Rect} from '@/lib/translation-row-demand';

type MeasureNode={measureInWindow:(cb:(x:number,y:number,width:number,height:number)=>void)=>void};
type Viewport={measure:(cb:(rect:Rect)=>void)=>void;listen:(fn:()=>void)=>()=>void;invalidate:()=>void};
const ViewportContext=createContext<Viewport|null>(null);
export const TranslationDemandEnabled=DemandEnabled.Provider;
/** Event-driven viewport, with no background polling. Use this only on
 * scrollers that contain translation-demand rows. */
export function useTranslationViewport(){
  const node=useRef<MeasureNode|null>(null);
  const listeners=useRef(new Set<()=>void>());
  const viewport=useMemo<Viewport>(()=>({
    measure:cb=>{const target=node.current;if(target?.measureInWindow)target.measureInWindow((x,y,width,height)=>cb({x,y,width,height}));},
    listen:fn=>{listeners.current.add(fn);return()=>{listeners.current.delete(fn);};},
    invalidate:()=>listeners.current.forEach(fn=>fn()),
  }),[]);
  const ref=useCallback((value:MeasureNode|null)=>{if(node.current===value)return;node.current=value;viewport.invalidate();},[viewport]);
  return {viewport,ref,invalidate:viewport.invalidate};
}

function assignRef<T>(ref:React.ForwardedRef<T>,value:T|null){
  if(typeof ref==='function')ref(value);
  else if(ref)ref.current=value;
}
type DemandProps={demandEnabled?:boolean};
export const DemandKeyboardScrollView=forwardRef<KeyboardAwareScrollViewRef,KeyboardAwareScrollViewProps&DemandProps>(function DemandKeyboardScrollView(
  {children,onScroll,onLayout,demandEnabled=true,scrollEventThrottle,...props}, forwarded){
  const vp=useTranslationViewport();
  const parentEnabled=useContext(DemandEnabled);
  const ref=useCallback((value:KeyboardAwareScrollViewRef|null)=>{vp.ref(value?.getNativeScrollRef()??null);assignRef(forwarded,value);},[forwarded,vp.ref]);
  return <KeyboardAwareScrollView {...props} ref={ref} scrollEventThrottle={scrollEventThrottle??80}
    onLayout={(e:LayoutChangeEvent)=>{onLayout?.(e);vp.invalidate();}}
    onScroll={(e:NativeSyntheticEvent<NativeScrollEvent>)=>{onScroll?.(e);vp.invalidate();}}>
    <ViewportContext.Provider value={vp.viewport}><DemandEnabled.Provider value={parentEnabled&&demandEnabled}>{children}</DemandEnabled.Provider></ViewportContext.Provider>
  </KeyboardAwareScrollView>;
});
export const DemandScrollView=forwardRef<ScrollView,ScrollViewProps&DemandProps>(function DemandScrollView(
  {children,onScroll,onLayout,demandEnabled=true,scrollEventThrottle,...props}, forwarded){
  const vp=useTranslationViewport();
  const parentEnabled=useContext(DemandEnabled);
  const ref=useCallback((value:ScrollView|null)=>{vp.ref(value?.getNativeScrollRef()??null);assignRef(forwarded,value);},[forwarded,vp.ref]);
  return <ScrollView {...props} ref={ref} scrollEventThrottle={scrollEventThrottle??80}
    onLayout={e=>{onLayout?.(e);vp.invalidate();}}
    onScroll={e=>{onScroll?.(e);vp.invalidate();}}>
    <ViewportContext.Provider value={vp.viewport}><DemandEnabled.Provider value={parentEnabled&&demandEnabled}>{children}</DemandEnabled.Provider></ViewportContext.Provider>
  </ScrollView>;
});

/** Hook for actual measured rows in a scoped ScrollView. Explicit viewport is
 * useful when the owning component also renders that ScrollView. */
export function useMeasuredTranslationRows(enabled:boolean,explicit?:Viewport,margin=80,cap=10){
  const inherited=useContext(ViewportContext), scope=useContext(DemandEnabled);
  const viewport=explicit??inherited;
  const focused=useTranslationDemandActive();
  const active=enabled&&scope&&focused&&!!viewport;
  const nodes=useRef(new Map<string,View>());
  const callbacks=useRef(new Map<string,(node:View|null)=>void>());
  const [visible,setVisible]=useState<string[]>([]);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null),seq=useRef(0);
  const activeRef=useRef(active);activeRef.current=active;
  const schedule=useCallback(()=>{
    if(!activeRef.current||!viewport||timer.current)return;
    timer.current=setTimeout(()=>{
      timer.current=null;const generation=++seq.current;
      viewport.measure(rect=>{
        if(!activeRef.current||seq.current!==generation)return;
        const current=Array.from(nodes.current.entries());
        if(!current.length){setVisible(prev=>prev.length?[]:prev);return;}
        const collected:{key:string;rect:Rect}[]=[];
        let pending=current.length;
        for(const [key,node] of current){
          node.measureInWindow((x,y,width,height)=>{
            if(!activeRef.current||generation!==seq.current)return;
            if(nodes.current.get(key)===node)collected.push({key,rect:{x,y,width,height}});
            if(--pending===0){
              const next=visibleTranslationRows(collected.sort((a,b)=>a.rect.y-b.rect.y||a.rect.x-b.rect.x),rect,margin,cap);
              setVisible(prev=>prev.join('\u0000')===next.join('\u0000')?prev:next);
            }
          });
        }
      });
    },60);
  },[viewport,margin,cap]);
  const scheduleRef=useRef(schedule);scheduleRef.current=schedule;
  const rowProps=useCallback((key:string)=>{
    if(!callbacks.current.has(key))callbacks.current.set(key,node=>{
      if(node)nodes.current.set(key,node);else{nodes.current.delete(key);callbacks.current.delete(key);}
      scheduleRef.current();
    });
    return {ref:callbacks.current.get(key)!,collapsable:false,onLayout:()=>scheduleRef.current()};
  },[]);
  useLayoutEffect(()=>{
    if(!active){seq.current++;if(timer.current)clearTimeout(timer.current);timer.current=null;setVisible([]);}
  },[active]);
  useEffect(()=>{
    if(!active||!viewport)return;
    const unsubscribe=viewport.listen(schedule);schedule();
    return()=>{unsubscribe();seq.current++;if(timer.current)clearTimeout(timer.current);timer.current=null;};
  },[active,viewport,schedule]);
  return {visible:active?visible:[],rowProps};
}
