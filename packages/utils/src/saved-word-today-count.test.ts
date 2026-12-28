// @vitest-environment jsdom
import { act, renderHook, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { countSavedWordsToday, firstSavedDate, localDayWindow, useLocalDayWindow } from './saved-word-today-count';

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('saved-word today count', () => {
  it('counts distinct first saves through local [midnight,next midnight) only', () => {
    const day=localDayWindow(new Date(2026,11,27,12,0));
    expect(countSavedWordsToday([
      {id:'at-start', date:day.start}, {id:'last-ms', date:day.end-1},
      {id:'before',date:day.start-1}, {id:'after',date:day.end},
      {id:'old-resaved',date:day.start+1,instances:[{timestamp:day.start-1},{timestamp:day.start+1}]},
      {id:'missing'}, {id:'invalid',date:NaN}, {id:'legacy',savedAt:new Date(day.start+1).toISOString()},
      {id:'at-start',date:day.start+100}, {id:'dupe',date:day.start+100}, {id:'dupe',date:day.start-1},
    ],day)).toBe(3);
  });
  it('uses earliest verified evidence, not fabricated date or update',()=>{
    expect(firstSavedDate({id:'x',date:3000,savedAt:new Date(2000).toISOString(),instances:[{timestamp:1000}]})).toBe(1000);
    expect(firstSavedDate({id:'x',date:NaN,savedAt:'invalid',instances:[{timestamp:0}]})).toBeNull();
  });
  it('uses calendar midnight rather than a fixed 24-hour lookback',()=>{
    const day=localDayWindow(new Date(2026,2,8,12,0));
    expect(new Date(day.start).getHours()).toBe(0);
    expect(new Date(day.end).getHours()).toBe(0);
    expect(new Date(day.end).getDate()).toBe(9);
    // Run targeted suite with TZ=America/Vancouver to verify the DST boundary.
    if (Intl.DateTimeFormat().resolvedOptions().timeZone==='America/Vancouver') {
      expect(day.end-day.start).toBe(23*3600_000);
      const fall=localDayWindow(new Date(2026,10,1,12));
      expect(fall.end-fall.start).toBe(25*3600_000);
    }
  });
  it('rolls the day over and refreshes on resume without network or polling',()=>{
    vi.useFakeTimers();
    const now = new Date(2026,11,27,23,59,59,900);
    vi.setSystemTime(now);
    let resume:() => void=()=>{};
    const subscribe=(refresh:()=>void)=>{resume=refresh;return ()=>{};};
    const {result}=renderHook(()=>useLocalDayWindow(subscribe));
    expect(result.current.day.start).toBe(new Date(2026,11,27).getTime());
    act(()=>vi.advanceTimersByTime(350));
    expect(result.current.day.start).toBe(new Date(2026,11,28).getTime());
    vi.setSystemTime(new Date(2026,11,29,9));
    act(()=>resume());
    expect(result.current.day.start).toBe(new Date(2026,11,29).getTime());
    expect(vi.getTimerCount()).toBe(1);
  });
});
