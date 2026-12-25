/** The popup follows the per-language Display > Translation setting.
 * Existing reader translations may be reused offline; a closed/disabled
 * translation never starts its own network request. */
export function popupContextTranslationState({
  enabled,settingsLoaded,l1Code,l2Code,offline,readerTranslation,translation,
}:{
  enabled:boolean;settingsLoaded:boolean;l1Code:string;l2Code:string;offline:boolean;
  readerTranslation?:string|null;translation?:string|null;
}):{show:boolean;fetch:boolean}{
  const show=settingsLoaded&&enabled&&l1Code!==l2Code&&(!offline||readerTranslation!==undefined);
  return {show,fetch:show&&!offline&&readerTranslation===undefined&&translation===undefined};
}
