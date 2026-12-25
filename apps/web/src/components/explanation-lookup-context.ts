'use client';
import { createContext } from 'react';
import type { LemmatizedToken } from '@langplayer/shared';
/** A popup's Explain links resolve in that popup rather than stacking another dialog. */
export const ExplanationLookupContext = createContext<((token: LemmatizedToken, snippet: string) => void) | undefined>(undefined);
