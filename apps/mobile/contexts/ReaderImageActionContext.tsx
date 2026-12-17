import { createContext, useContext } from 'react';

export interface ReaderImageTarget {
  uri: string;
  alt?: string;
  link?: string;
}

/** Lets a reader supply the image-action dialog for standalone image blocks. */
export const ReaderImageActionContext = createContext<
  ((image: ReaderImageTarget) => void) | undefined
>(undefined);

export function useReaderImageAction() {
  return useContext(ReaderImageActionContext);
}
