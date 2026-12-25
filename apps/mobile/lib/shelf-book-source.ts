type BookKind='epub'|'pdf';
type BookMetadata={title?:string|null;fileName?:string|null;bookTitle?:string|null};

/** The publisher shelf MIME is authoritative when declared; older generic
 * MIME rows may still have an explicit filename suffix. */
export function shelfEbookKind(mime:string,fileName?:string|null):BookKind {
  const declared=mime.split(';')[0]?.trim().toLowerCase();
  if(declared==='application/pdf')return 'pdf';
  if(declared==='application/epub+zip')return 'epub';
  return /\.pdf$/i.test(fileName?.trim()??'')?'pdf':'epub';
}
/** Preserve actual title and filename metadata. Extension equivalence is
 * resolved by the shared, kind-aware legacy resolver, not synthetic exact
 * aliases, so duplicate-resource ambiguity is checked consistently. */
export function shelfEbookAliases(item:BookMetadata):string[]{
  const labels=[item.title,item.fileName,item.bookTitle].filter((v):v is string=>!!v?.trim());
  return [...new Set(labels)];
}
