import { it, expect } from 'vitest';
import { popupContextTranslationState } from './popup-context-translation';
const common={enabled:true,settingsLoaded:true,l1Code:'en',l2Code:'es',offline:false};
it('respects the language display translation switch before any request',()=>{
 expect(popupContextTranslationState({...common,enabled:false})).toEqual({show:false,fetch:false});
 expect(popupContextTranslationState({...common,settingsLoaded:false})).toEqual({show:false,fetch:false});
 expect(popupContextTranslationState(common)).toEqual({show:true,fetch:true});
});
it('reuses reader and popup translations rather than requesting twice',()=>{
 expect(popupContextTranslationState({...common,readerTranslation:'Hello'})).toEqual({show:true,fetch:false});
 expect(popupContextTranslationState({...common,readerTranslation:null})).toEqual({show:true,fetch:false});
 expect(popupContextTranslationState({...common,translation:'Hello'})).toEqual({show:true,fetch:false});
});
it('hides translation offline without available reader text and for same language',()=>{
 expect(popupContextTranslationState({...common,offline:true})).toEqual({show:false,fetch:false});
 expect(popupContextTranslationState({...common,offline:true,readerTranslation:'Hello'})).toEqual({show:true,fetch:false});
 expect(popupContextTranslationState({...common,l2Code:'en'})).toEqual({show:false,fetch:false});
});
