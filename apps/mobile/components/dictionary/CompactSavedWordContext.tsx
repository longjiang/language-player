import React, { useState } from 'react';
import { Text, View, type NativeSyntheticEvent, type TextLayoutEventData } from 'react-native';
import { splitSavedContextEmphasis, type SavedWordContext } from '@langplayer/shared';
import { Pressable } from '@/components/ui/pressable';
import { useT } from '@/hooks/use-t';
import { SavedWordSource } from './SavedWordSource';

const sentenceStyle = 'text-sm leading-snug font-normal italic text-foreground';

function CompactContextSentence({text,form,l2Code}:{text:string;form:string;l2Code:string}){
  const t=useT();
  const [expanded,setExpanded]=useState(false);
  const [overflow,setOverflow]=useState(false);
  const spans=splitSavedContextEmphasis(text,form).map((part,index)=>
    part.emphasis?<Text key={index} className="font-bold">{part.text}</Text>:part.text);
  const measure=({nativeEvent}:NativeSyntheticEvent<TextLayoutEventData>)=>{
    const clipped=nativeEvent.lines.length>2;
    setOverflow(clipped);
    if(!clipped)setExpanded(false);
  };
  return <View className="gap-2.5">
    <View className="h-px w-6 self-start bg-muted-foreground/40" accessibilityElementsHidden importantForAccessibility="no" testID="compact-context-rule"/>
    <View className="relative">
      {/* Measure the actual unclamped, styled spans at precisely the same width.
          Clamped native Text may report only its two visible lines. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        className="absolute inset-x-0 top-0 opacity-0">
        <Text lang={l2Code} className={sentenceStyle} onTextLayout={measure}
          testID="compact-saved-context-probe">{spans}</Text>
      </View>
      <Text lang={l2Code} className={sentenceStyle}
        numberOfLines={expanded?undefined:2} ellipsizeMode="tail" accessibilityLabel={text}
        testID="compact-saved-context-sentence">{spans}</Text>
    </View>
    {overflow&&<Pressable accessibilityRole="button" accessibilityState={{expanded}}
      className="self-start min-h-9 justify-center"
      onPress={event=>{event.stopPropagation();setExpanded(value=>!value);}}
      testID="compact-saved-context-toggle">
      <Text className="text-sm font-medium text-highlight-foreground">{t(expanded?'action.show_less':'action.show_more')}</Text>
    </Pressable>}
  </View>;
}

/** Compact Saved Words/dictionary cards show a plain saved occurrence.
 * Expanding the text does not tokenize it or open a lookup; the separate
 * source row/chevron remains the linked resource action. */
export function CompactSavedWordContext({context,l2Code,date,form}:{
  context:SavedWordContext;l2Code:string;date?:number;form?:string;
}){
  const target=context.form || form || '';
  return <SavedWordSource context={context} date={date}
    compactSentence={<CompactContextSentence key={JSON.stringify([context.text,target,l2Code])}
      text={context.text} form={target} l2Code={l2Code}/>}/>;
}
