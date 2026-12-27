import React, { useState } from 'react';
import { Text, View, useWindowDimensions, type NativeSyntheticEvent, type TextLayoutEventData } from 'react-native';
import { clipSavedContextEmphasis, savedContextDisplayForm, splitSavedContextEmphasis, type SavedWordContext } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { SavedWordSource } from './SavedWordSource';

const sentenceStyle = 'text-sm leading-snug font-normal italic text-foreground';
const actionStyle = 'text-sm leading-snug not-italic font-medium text-highlight-foreground';
type Fit = {mode:'full'} | {mode:'probe';low:number;high:number;best:number|null} | {mode:'done';preview:number|null;fallback:boolean};

function CompactContextSentence({text,form,l2Code}:{text:string;form:string;l2Code:string}){
  const t=useT();
  const [width,setWidth]=useState(0);
  const {fontScale}=useWindowDimensions();
  const more=t('action.show_more'),less=t('action.show_less');
  return <View className="gap-2.5">
    <View className="h-px w-6 self-start bg-muted-foreground/40" accessibilityElementsHidden importantForAccessibility="no" testID="compact-context-rule"/>
    <View className="relative" onLayout={event=>setWidth(event.nativeEvent.layout.width)}>
      <FitContextSentence key={JSON.stringify([text,form,l2Code,width,fontScale,more])}
        text={text} form={form} l2Code={l2Code} width={width} more={more} less={less}/>
    </View>
  </View>;
}

function FitContextSentence({text,form,l2Code,width,more,less}:{text:string;form:string;l2Code:string;width:number;more:string;less:string}){
  const [fit,setFit]=useState<Fit>({mode:'full'});
  const [expanded,setExpanded]=useState(false);
  const runs=splitSavedContextEmphasis(text,form);
  const characters=Array.from(text);
  const probeIndex=fit.mode==='probe'?Math.floor((fit.low+fit.high)/2):0;
  const probeLength=characters.slice(0,probeIndex).join('').trimEnd().length;
  const measure=({nativeEvent}:NativeSyntheticEvent<TextLayoutEventData>)=>{
    const lines=nativeEvent.lines;
    if(fit.mode==='full'){
      const next:Fit=lines.length<=2
        ? {mode:'done',preview:null,fallback:false}
        : {mode:'probe',low:0,high:Math.min(characters.length-1,Array.from(lines.slice(0,2).map(line=>line.text??'').join('')).length||characters.length-1),best:null};
      setFit(previous=>previous===fit?next:previous);
    }else if(fit.mode==='probe'){
      const fits=lines.length<=2;
      const low=fits?probeIndex+1:fit.low,high=fits?fit.high:probeIndex-1;
      const best=fits?probeLength:fit.best;
      setFit(previous=>previous!==fit?previous:low<=high
        ? {mode:'probe',low,high,best}: {mode:'done',preview:best??0,fallback:best===null});
    }
  };
  const preview=fit.mode==='done'?fit.preview:null;
  const collapsed=!expanded&&preview!==null;
  const visible=collapsed?clipSavedContextEmphasis(runs,preview):runs;
  const renderRuns=(segments:typeof runs)=>segments.map((part,index)=>
    part.emphasis?<Text key={index} className="font-bold">{part.text}</Text>:part.text);
  const toggle=()=>setExpanded(value=>!value);
  const label=expanded?less:more;
  return <>
    <Text lang={l2Code} className={sentenceStyle}
      numberOfLines={!expanded&&!(fit.mode==='done'&&fit.fallback)?2:undefined} ellipsizeMode="tail" accessibilityLabel={text}
      accessibilityActions={preview!==null?[{name:'activate',label}]:undefined}
      onAccessibilityAction={event=>{if(event.nativeEvent.actionName==='activate'&&preview!==null)toggle();}}
      testID="compact-saved-context-sentence">
      {renderRuns(visible)}{collapsed&&'…'}
      {preview!==null&&<Text accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded}}
        className={actionStyle} onPress={event=>{event.stopPropagation();toggle();}}
        testID="compact-saved-context-toggle">{'  '}{label}</Text>}
    </Text>
    {/* Unclamped same-width ruler includes the actual ellipsis, bold runs and
        localized inline action, never slices the action out of the visible text. */}
    {width>0&&fit.mode!=='done'&&<View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{position:'absolute',top:0,width,opacity:0}}>
      <Text key={fit.mode+':'+probeIndex} lang={l2Code} className={sentenceStyle} onTextLayout={measure}
        testID="compact-saved-context-probe">
        {renderRuns(fit.mode==='probe'?clipSavedContextEmphasis(runs,probeLength):runs)}
        {fit.mode==='probe'&&'…'}
        {fit.mode==='probe'&&<Text className={actionStyle}>{'  '}{more}</Text>}
      </Text>
    </View>}
  </>;
}

/** Compact cards show the historical saved form, never the live lookup head. */
export function CompactSavedWordContext({context,l2Code,date,form,storedForms}:{
  context:SavedWordContext;l2Code:string;date?:number;form?:string;storedForms?:readonly string[];
}){
  const target=savedContextDisplayForm(context.text,form,context.form,storedForms);
  return <SavedWordSource context={context} date={date}
    compactSentence={<CompactContextSentence key={JSON.stringify([context.text,target,l2Code])}
      text={context.text} form={target} l2Code={l2Code}/>}/>;
}
