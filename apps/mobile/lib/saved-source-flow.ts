/** Compact and Review cards keep the source title separate from the
 * secondary locator/date line. Omit empty fields and unnecessary separators. */
export function formatSavedSourceMetadataLine(location:string|null|undefined,date:string):string {
 return [location,date].filter(Boolean).join(' · ');
}
