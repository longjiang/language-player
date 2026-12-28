import { describe, expect, it, vi } from 'vitest';
import { parsePdfCleanText } from './pdf-clean-text-state';
import { readerSpeechEmbeddedNextPage, readerSpeechSentences } from '@langplayer/utils';

describe('embedded illustrated EPUB next-page natural reading', () => {
  const text='Primera frase. Segunda frase.\n\nTercera frase. Cuarta frase.';
  const pages=[{embeddedText:'Página inicial.'},{embeddedText:text},{},{embeddedText:'Nunca saltar aquí.'}];
  it('uses exactly the next physical page Clean Text parser and foreground speech segmentation', () => {
    const parse=vi.fn((value:string)=>parsePdfCleanText('fixture',2,value).blocks);
    const hint=readerSpeechEmbeddedNextPage(pages,1,parse);
    const foreground=parsePdfCleanText('fixture',2,text).blocks.flatMap((block,index)=>block.kind==='text'
      ? readerSpeechSentences(String(index),block.text) : []).map(sentence=>sentence.text);
    expect(hint).toEqual(foreground.slice(0,3));
    expect(hint).toEqual(['Primera frase.','Segunda frase.','Tercera frase.']);
    expect(parse).toHaveBeenCalledOnce();
    parse.mockClear();
    expect(readerSpeechEmbeddedNextPage(pages,2,parse)).toBeUndefined();
    expect(readerSpeechEmbeddedNextPage(pages,4,parse)).toBeUndefined();
    expect(parse).not.toHaveBeenCalled();
  });
});
