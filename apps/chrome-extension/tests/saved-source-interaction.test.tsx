// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { SavedWordContext } from '@langplayer/shared';
import { SavedContextCard } from '../src/components/SavedContextCard';
import { Markdown } from '../src/components/Markdown';
import { captureExtensionContext } from '../src/saved-source';

beforeEach(() => {
  vi.stubGlobal('chrome', {
    runtime: { getURL: (path: string) => 'chrome-extension://example/' + path, sendMessage: vi.fn(async () => ({opened:true})) },
    i18n: { getMessage: (key: string) => key },
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('extension context click boundary', () => {
  it('compact saved sentence is passive text with bold target only; navigation is separate', () => {
    const context: SavedWordContext = {form:'Hola', text:'Hola amigo.', source:{version:1,title:'Article',capturedVia:'extension',resource:{kind:'web',url:'https://example.org/article'}}};
    const {getByRole,container,queryByRole} = render(<SavedContextCard context={context} wordId="example" timestamp={123456} l1Code="en" l2Code="es" glyphLang="es"/>);
    const sentence=container.querySelector('.lpv-saved-context-text')!;
    expect(sentence.textContent).toBe(context.text);
    expect(sentence.children.length).toBe(1);
    expect(sentence.querySelector('strong')?.textContent).toBe('Hola');
    expect(sentence.querySelector('a,button')).toBeNull();
    expect(sentence.getAttribute('title')).toBe(context.text);
    expect(queryByRole('button')).toBeNull();
    const link = getByRole('link');
    expect(link.getAttribute('href')).toBe('https://example.org/article');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(link.contains(sentence)).toBe(false);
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
    // AI-nested lookup carries no third inherited-source argument. Even if
    // the initial popup came from a video, the generated save has no URL/cue.
    expect(args.length).toBe(2);
    const nested=captureExtensionContext({form:args[0],text:args[1],generatedContext:true,videoTitle:'Original film',pageUrl:'https://www.netflix.com/watch/123',videoContext:true,cueStartTime:42});
    expect(nested).toMatchObject({form:'amigo',text:'Hola amigo.',source:{resource:{kind:'other',category:'generated'}}});
    expect(nested.source?.location).toBeUndefined();
    expect(nested.videoTitle).toBeUndefined();
    expect(nested.starttime).toBeUndefined();
    expect(nested.youtube_id).toBeUndefined();
  });
  it('provider cue dispatch preserves a new tab and supplies only verified URL/ID/cue, no saved text', () => {
    const context: SavedWordContext = {form:'Hola',text:'Sensitive sentence',source:{version:1,title:'Episode',capturedVia:'extension',resource:{kind:'external-video',provider:'disney-plus',url:'https://www.disneyplus.com/play/video123',mediaId:'video123'},location:{kind:'cue',startMs:12345}}};
    const {getByRole} = render(<SavedContextCard context={context} wordId="example" timestamp={123456} l1Code="en" l2Code="es" glyphLang="es"/>);
    fireEvent.click(getByRole('link'));
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({action:'openSavedSourceVideo',url:'https://www.disneyplus.com/play/video123',provider:'disney-plus',mediaId:'video123',cueMs:12345});
  });
});
