'use client';
import { useSyncExternalStore } from 'react';

export type HostedReviewSession = {
  id: string;
  ownerId: string;
  l1: string;
  l2: string;
  connected: boolean;
  allowWrites: boolean;
};
let session: HostedReviewSession | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => session;
export function publishHostedReviewSession(next: HostedReviewSession | null) {
  session = next;
  listeners.forEach(listener => listener());
}
export function clearHostedReviewSession(id: string) {
  if (session?.id === id) publishHostedReviewSession(null);
}
export function useHostedReviewSession() {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
export function hostedReviewHeaders(): Record<string, string> {
  return session?.connected ? { 'X-LP-Review-Session': session.id } : {};
}
