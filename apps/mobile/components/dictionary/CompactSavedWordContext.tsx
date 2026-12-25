import React from 'react';
import { Text, View } from 'react-native';
import { splitSavedContextEmphasis, type SavedWordContext } from '@langplayer/shared';
import { SavedWordSource } from './SavedWordSource';

/** Compact Saved Words/dictionary cards show a readable plain excerpt. This
 * intentional passive snapshot neither tokenizes nor opens another lookup.
 * Only the separate source row/chevron opens the linked resource. */
export function CompactSavedWordContext({context,l2Code,date,form}:{
  context:SavedWordContext;l2Code:string;date?:number;form?:string;
}){
  return <SavedWordSource context={context} date={date}
    compactSentence={<View className="gap-2.5">
      <View className="h-px w-6 self-start bg-muted-foreground/40" accessibilityElementsHidden importantForAccessibility="no" testID="compact-context-rule"/>
      <Text lang={l2Code} className="text-sm leading-snug font-normal italic text-foreground"
      numberOfLines={2} ellipsizeMode="tail" accessibilityLabel={context.text} testID="compact-saved-context-sentence">
      {splitSavedContextEmphasis(context.text,context.form || form || '').map((part,index)=>
        part.emphasis?<Text key={index} className="font-bold">{part.text}</Text>:part.text)}
      </Text>
    </View>}/>;
}
