import React from 'react';
import type { SavedWordContext } from '@langplayer/shared';
import { TokenizedText } from '@/components/TokenizedText';
import { SavedWordSource } from './SavedWordSource';

/** Same compact source anatomy in Saved Words and dictionary cards. The
 * original sentence stays independently token-interactive; only the metadata
 * line and chevron open the source. No extra context label or translation. */
export function CompactSavedWordContext({context,l2Code,date}:{
  context:SavedWordContext;l2Code:string;date?:number;
}){
  return <SavedWordSource context={context} date={date}
    compactSentence={<TokenizedText text={context.text} l2Code={l2Code} bold textScale={0.75}
      quickGloss={false} showDefinition={false} phonetics={false}
      highlightTerms={context.form?[context.form]:[]} ctx={context}/>}/>;
}
