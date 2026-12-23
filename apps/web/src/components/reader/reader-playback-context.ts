'use client';
import { createContext } from 'react';
export const ReaderPlaybackBlockContext = createContext<{
  text: string; id: string; active: boolean; range?: { start: number; end: number }; start: (offset?: number) => void;
} | null>(null);
