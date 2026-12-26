import {useDemandTranslations} from '@/hooks/use-demand-translations';
export function useCorpusTranslations(texts:string[],l1:string,l2:string,forms:(string[]|string|null|undefined)[],keys:string[],visibleKeys:string[]){
 return useDemandTranslations(texts,l1,l2,forms,keys,visibleKeys,'corpus');
}
