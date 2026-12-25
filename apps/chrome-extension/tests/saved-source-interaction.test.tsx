// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { SavedWordContext } from '@langplayer/shared';
import { SavedContextCard } from '../src/components/SavedContextCard';
import { Markdown } from '../src/components/Markdown';

beforeEach(() => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => 'chrome-extension://example/' + path, sendMessage: vi.fn(async () => ({opened:true})) },
    i18n: { getMessage: (key: string) => key },
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('extension context click boundary', () => {
  it('tapping a word sends the saved context including source, not navigation', () => {
    const context: SavedWordContext = {form:'Hola', text:'Hola amigo.', source:{version:1,title:'Article',capturedVia:'extension',resource:{kind:'web',url:'https://example.org/article'}}};
    const lookup = vi.fn();
    const {getByRole} = render(<SavedContextCard context={context} wordId="example" timestamp={123456} l1Code="en" l2Code="es" glyphLang="es" onLookupWord={lookup}/>);
    fireEvent.click(getByRole('button',{name:'amigo'}));
    expect(lookup).toHaveBeenCalledWith('amigo','Hola amigo.',context);
    const link = getByRole('link');
    expect(link.getAttribute('href')).toBe('https://example.org/article');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(link.contains(getByRole('button',{name:'amigo'}))).toBe(false);
  });
  it('a clicked AI word carries just the sentence within its ticked span, not an entire response', () => {
    const lookup = vi.fn();
    const {getByText} = render(<Markdown text="Private conversational preface. Example: `Hola amigo. Otra frase.` Additional response." onCodeClick={lookup}/>);
    fireEvent.click(getByText('amigo',{exact:true}));
    expect(lookup).toHaveBeenCalledTimes(1);
    const args = lookup.mock.calls[0]!;
    expect(args[0]).toBe('amigo');
    expect(args[1]).toBe('Hola amigo.');
    expect(args[1]).not.toContain('Private');
    expect(args[1]).not.toContain('Otra');
  });
  it('provider cue dispatch preserves a new tab and supplies only verified URL/ID/cue, no saved text', () => {
    const context: SavedWordContext = {form:'Hola',text:'Sensitive sentence',source:{version:1,title:'Episode',capturedVia:'extension',resource:{kind:'external-video',provider:'disney-plus',url:'https://www.disneyplus.com/play/video123',mediaId:'video123'},location:{kind:'cue',startMs:12345}}};
    const {getByRole} = render(<SavedContextCard context={context} wordId="example" timestamp={123456} l1Code="en" l2Code="es" glyphLang="es"/>);
    fireEvent.click(getByRole('link'));
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({action:'openSavedSourceVideo',url:'https://www.disneyplus.com/play/video123',provider:'disney-plus',mediaId:'video123',cueMs:12345});
  });
});
