import { createContext } from 'react';
/** A popup's Explain links resolve in that popup rather than stacking another dialog. */
export const ExplanationLookupContext = createContext<((word: string, lemmas: string[], pronunciation: string | null, snippet?: string) => void) | undefined>(undefined);
