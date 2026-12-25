/** Saved physical page wins over normal resume only when it is valid. */
export function initialPdfSourcePage(pageCount:number,resume:number|undefined,savedPage:number|undefined):number {
  const valid=(page:number|undefined):page is number=>Number.isSafeInteger(page)&&page!>=1&&page!<=pageCount;
  return valid(savedPage)?savedPage:valid(resume)?resume:1;
}
