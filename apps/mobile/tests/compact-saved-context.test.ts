import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { readFileSync } from 'node:fs';
vi.mock('react-native',()=>({Text:'Text',View:'View'}));
vi.mock('@/components/dictionary/SavedWordSource',()=>({SavedWordSource:'SavedWordSource'}));
import { CompactSavedWordContext } from '../components/dictionary/CompactSavedWordContext';

describe('shared compact saved-word context',()=>{
  it('contains a plain foreground italic two-line sentence, only saved surface bold with no token lookup and full accessible text',()=>{
    const context={form:'hola',text:'Hola amiga',textTitle:'Book',readerKind:'epub' as const,translation:'Hi friend'};
    const date=Date.parse('2026-12-25T12:00:00');
    const component=CompactSavedWordContext({context,l2Code:'es',date}) as ReactElement<Record<string,any>>;
    expect(component.props.context).toBe(context);
    expect(component.props.date).toBe(date);
    expect(component.props.review).toBeUndefined();
    const [rule,sentence]=component.props.compactSentence.props.children;
    expect(component.props.compactSentence.props.className).toBe('gap-2.5');
    expect(rule.props.testID).toBe('compact-context-rule');
    expect(rule.props.className).toContain('h-px w-6 self-start');
    expect(rule.props.accessibilityElementsHidden).toBe(true);
    expect(sentence.type).toBe('Text');
    const children=sentence.props.children;
    expect(children.map((child:any)=>typeof child==='string'?child:child.props.children).join('')).toBe(context.text);
    expect(children[0].type).toBe('Text');
    expect(children[0].props.className).toBe('font-bold');
    expect(children[0].props.children).toBe('Hola');
    expect(children[1]).toBe(' amiga');
    expect(children[0].props.onPress).toBeUndefined();
    expect(sentence.props.accessibilityLabel).toBe(context.text);
    expect(sentence.props.numberOfLines).toBe(2);
    expect(sentence.props.ellipsizeMode).toBe('tail');
    expect(sentence.props.className).toBe('text-sm leading-snug font-normal italic text-foreground');
    expect(sentence.props.onPress).toBeUndefined();
    expect(sentence.props.highlightTerms).toBeUndefined();

  });
  it('uses the saved occurrence fallback form when a legacy context lacks a surface',()=>{
    const context={form:'',text:'Una casa grande'};
    const component=CompactSavedWordContext({context,l2Code:'es',form:'casa grande'}) as ReactElement<Record<string,any>>;
    const spans=component.props.compactSentence.props.children[1].props.children;
    expect(spans.map((child:any)=>typeof child==='string'?child:child.props.children).join('')).toBe(context.text);
    const emphasized=spans.filter((child:any)=>typeof child!=='string');
    expect(emphasized).toHaveLength(1);
    expect(emphasized[0].props.children).toBe('casa grande');
    expect(emphasized[0].props.className).toBe('font-bold');
  });
});

it('places the passive sentence above the separate actionable source flex row',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  const layout=source.slice(source.indexOf('testID="compact-saved-source"'),source.indexOf('const Action=pending'));
  expect(layout.indexOf('{compactSentence}')).toBeGreaterThan(-1);
  expect(layout.indexOf('{compactSentence}')).toBeLessThan(layout.indexOf('testID="compact-saved-source-details"'));
  expect(layout.indexOf('{sourceDetails}')).toBeGreaterThan(layout.indexOf('testID="compact-saved-source-details"'));
  expect(layout.indexOf('<Pressable')).toBeGreaterThan(layout.indexOf('{compactSentence}'));
});

it('uses a one-line title above a separate one-line locator and ISO date, with unchanged compact color and cover/chevron layout',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  const title=source.indexOf('testID="saved-source-title"');
  const meta=source.indexOf('testID="saved-source-location-date"');
  expect(title).toBeGreaterThan(-1);
  expect(meta).toBeGreaterThan(title);
  expect(source.slice(source.indexOf('const flow=<View'),title)).toContain('{flowIcons}');
  expect(source.slice(source.indexOf('const flow=<View'),title)).toContain('numberOfLines={1}');
  expect(source.slice(title,meta)).toContain('numberOfLines={1}');
  expect(source).toContain("review?'flex-1 text-foreground':'shrink text-muted-foreground'");
  expect(source).toContain("const meta=formatSavedSourceMetadataLine(visiblePosition,dateLabel)");
  expect(source.slice(title,meta)).toContain('compact&&canOpen&&');
  expect(source.slice(title,meta)).toContain('ChevronRight');
  expect(source.slice(title,meta)).toContain('shrink-0');
  expect(source).not.toContain("end:0,top:0,bottom:0,width:20");
});

it('centers the Review action against the whole cover/metadata row without moving the compact inline chevron',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  const review=source.slice(source.indexOf('const content=review?'),source.indexOf('return (\n    <View className="mt-2">'));
  expect(review).toContain('flex-row items-center gap-2');
  expect(review).toContain('testID="review-saved-source-content"');
  expect(review.indexOf('{thumbnail}')).toBeLessThan(review.indexOf('{flow}'));
  expect(review.indexOf('{flow}')).toBeLessThan(review.indexOf('testID="review-saved-source-action"'));
  expect(review).toContain('shrink-0 self-center');
  expect(review).toContain('canOpen?reviewColors.foreground:reviewColors.mutedForeground');
  expect(source).toContain('compact&&canOpen&&');
});

it('balances ten points before/after the compact divider and keeps source-row spacing without altering Review',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  expect(source).toContain('className="mt-2.5 gap-3" testID="compact-saved-source"');
  expect(source).toContain('return compact?<View className="mt-2.5">{compactSentence}</View>:null');
  expect(source).toContain('return (\n    <View className="mt-2">');
});

it('renders unresolved known attribution without a broken-link icon, status warning, or navigation affordance',()=>{
  const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
  expect(source).not.toContain('Link2Off');
  expect(source).not.toContain('msg.saved_source_unavailable');
  expect(source).toContain('pending||resolving?LoaderCircle:!canOpen?null:');
  expect(source).toContain('compact&&canOpen&&');
  expect(source).toContain('failed&&canOpen&&');
  expect(source).toContain('testID="saved-source-title"');
  expect(source).toContain('testID="saved-source-location-date"');
  expect(source).toContain(':<View className="flex-row items-start gap-2" testID="compact-saved-source-details">');
});

it('uses a stable cover-size BookOpen placeholder for unresolved PDF and EPUB, distinct from actual loading',()=>{
 const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
 expect(source).toContain("(review||compact)&&(kind==='epub'||kind==='pdf')&&!canOpen&&!thumb&&!skeleton");
 expect(source).toContain("width:kind==='youtube'?56:24,height:32");
 expect(source).toContain('thumb||skeleton||coverPlaceholder');
 expect(source).toContain('items-center justify-center rounded bg-muted-foreground/15');
 expect(source).toContain('testID="saved-source-book-placeholder"');
 expect(source).toContain('<BookOpen size={15}');
 expect(source).toContain('!thumb&&!skeleton&&!coverPlaceholder');
});

it('shows a muted original legacy document title only when no unique destination resolves, independently of true snippets and known cover placeholders',()=>{
 const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
 const fallback=source.slice(source.indexOf('const legacyLabel=legacySavedSourceLabel(context)'),source.indexOf('if(!context || (!source.showAttribution&&!destination))'));
 expect(fallback).toContain('if(legacyLabel&&!destination)');
 expect(fallback).toContain('testID="legacy-saved-source-label"');
 expect(fallback).toContain('<FileText size={16} color={reviewColors.mutedForeground}');
 expect(fallback).toContain('text-muted-foreground');
 expect(fallback).toContain('numberOfLines={1}');
 expect(fallback).toContain('accessibilityLabel={legacyLabel}>{legacyLabel}');
 expect(fallback).toContain('{compactSentence}{labelRow}');
 expect(fallback).toContain('review?"mt-2 rounded-lg bg-muted/50 p-2":"mt-2"');
 for(const forbidden of ['Pressable','ChevronRight','LoaderCircle','BookOpen','thumbnail','dateLabel','position','resolving','onPress','accessibilityRole'])expect(fallback).not.toContain(forbidden);
 expect(source).toContain('if(!context || (!source.showAttribution&&!destination))return compact?<View className="mt-2.5">{compactSentence}</View>:null');
 expect(source).toContain('const kind=destination?.kind??source.kind');
 expect(source).toContain('testID="saved-source-book-placeholder"');
});

it('uses the same stable portrait cover shell for a note, never an artwork fetch, loading skeleton or duplicate inline glyph',()=>{
 const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
 expect(source).toContain("if(source.kind==='note'||destination?.kind==='note')return;");
 expect(source).toContain("const notePlaceholder=(review||compact)&&kind==='note';");
 expect(source).toContain('thumb||skeleton||coverPlaceholder||notePlaceholder');
 expect(source).toContain("width:kind==='youtube'?56:24,height:32,borderRadius:3");
 expect(source).toContain('className="flex-1 items-center justify-center rounded bg-muted-foreground/15" testID="saved-source-note-placeholder"');
 expect(source).toContain('<NotebookPen size={15} color={reviewColors.mutedForeground}');
 expect(source).toContain('!notePlaceholder&&thumb&&<RasterImage');
 expect(source).toContain('!thumb&&!skeleton&&!coverPlaceholder&&!notePlaceholder');
 expect(source).toContain("['epub','pdf','image','youtube'].includes(kind)");
 expect(source.indexOf('if(legacyLabel&&!destination)')).toBeLessThan(source.indexOf('const notePlaceholder='));
});

it('keeps a stable two-line image slot on preview absence or failure and uses the existing cloud gallery cache by authorized digest',()=>{
 const source=readFileSync(new URL('../components/dictionary/SavedWordSource.tsx',import.meta.url),'utf8');
 expect(source).toContain("destination?.kind==='image'&&destination.cloud&&destination.sha256");
 expect(source).toContain("getGalleryPreview(owner,sha)");
 expect(source).toContain("discardGalleryPreview(owner,currentPreview.cachedImageSha)");
 expect(source).toContain("(review||compact)&&kind==='image'&&!thumb&&!skeleton");
 expect(source).toContain('testID="saved-source-image-placeholder"');
 expect(source).toContain('thumb||skeleton||coverPlaceholder||notePlaceholder||imagePlaceholder');
 expect(source).toContain('!notePlaceholder&&!imagePlaceholder&&!(kind');
 expect(source).toContain("resolved?.key===resolutionKey?resolved.value:null");
 expect(source).toContain('preview?.key===previewKey?preview:null');
 expect(source).toContain('previous?.key===previewKey&&previous.uri===thumb');
});
