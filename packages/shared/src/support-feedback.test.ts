import { describe, expect, it, vi } from 'vitest';
import {
  makeSupportRequestId, canSubmitSupportFeedback, supportExtensionVersion,
  supportBrowser, supportVersion, supportLanguage, supportOsMajor, supportBuild, submitSupportFeedback, supportScreenshotAttempts,
} from './support-feedback';

const draft = { kind: 'bug' as const, summary: ' Review ', description: ' Broken ' };
const context = { platform: 'extension' as const, version: '1.0.110.278' };
const receiptId = 'c65bbb17-0000-4000-8000-c8e90a5b3327';

describe('private support report contract', () => {
  it('does not accept blank or oversized input', () => {
    expect(canSubmitSupportFeedback(draft)).toBe(true);
    expect(canSubmitSupportFeedback({ ...draft, summary: ' ' })).toBe(false);
    expect(canSubmitSupportFeedback({ ...draft, description: 'x'.repeat(4001) })).toBe(false);
    expect(canSubmitSupportFeedback({ ...draft, summary: 'x'.repeat(161) })).toBe(false);
    expect(canSubmitSupportFeedback({ ...draft, summary: 'x\x00' })).toBe(false);
  });
  it('reduces metadata to coarse values and rejects unsafe handoff data', () => {
    expect(supportExtensionVersion('1.0.110.278')).toBe('1.0.110.278');
    expect(supportExtensionVersion('1.2.3?email=x')).toBeUndefined();
    expect(supportExtensionVersion(['1.2.3.4'])).toBeUndefined();
    expect(supportVersion('3.36.0')).toBe('3.36.0');
    expect(supportVersion('https://some.site/')).toBeUndefined();
    expect(supportLanguage('zh-Hans')).toBe('zh-Hans');
    expect(supportLanguage('ja?x=1')).toBeUndefined();
    expect(supportOsMajor('18.1.3')).toBe('18');
    expect(supportBuild('76')).toBe('76');
    expect(supportBrowser('Mozilla UA Chrome/123 Edg/124')).toBe('Edge');
    expect(supportBrowser('Mozilla UA Firefox/123 other private info')).toBe('Firefox');
  });
  it('creates a stable-shaped id per new request (not an auth token)', () => {
    const ids = Array.from({ length: 20 }, makeSupportRequestId);
    expect(new Set(ids).size).toBe(20);
    for (const id of ids) expect(id).toMatch(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  });
  it('sends only bounded report fields, preserves id on caller retry, and verifies receipt', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ receiptId }), { status: 201 }));
    const requestId = makeSupportRequestId();
    expect(await submitSupportFeedback(fetcher, 'https://api.example.invalid', requestId, draft, context))
      .toEqual({ ok:false, reason:'failure' });
    expect(await submitSupportFeedback(fetcher, 'https://api.example.invalid', requestId, draft, context))
      .toEqual({ ok:true, receiptId });
    const body = JSON.parse(fetcher.mock.calls[0]![1].body);
    expect(body).toEqual({ requestId, kind: 'bug', summary: 'Review', description: 'Broken', context });
    expect(fetcher.mock.calls[1]![1].body).toBe(fetcher.mock.calls[0]![1].body);
  });
  it('uses multipart only for explicitly selected bounded JPEGs and never sets its boundary manually', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ receiptId }), { status: 201 }));
    const part = new Blob(['fixture'], { type: 'image/jpeg' });
    const shot = { part, byteSize: part.size, preview: 'blob:private' };
    const requestId = makeSupportRequestId();
    expect(await submitSupportFeedback(fetcher, '', requestId, draft, context, undefined, [shot])).toEqual({ok:true,receiptId});
    const init = fetcher.mock.calls[0]![1];
    expect(init.headers).toEqual({});
    expect(init.body.getAll('file')).toHaveLength(1);
    expect(JSON.parse(init.body.get('report'))).toEqual({requestId,kind:'bug',summary:'Review',description:'Broken',context});
    expect(await submitSupportFeedback(fetcher, '', requestId, draft, context, undefined, [shot,shot,shot,shot])).toEqual({ok:false,reason:'failure'});
    expect(await submitSupportFeedback(fetcher, '', requestId, draft, context, undefined, [{...shot, byteSize:524289}])).toEqual({ok:false,reason:'failure'});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(supportScreenshotAttempts(3200, 1600)[0]).toEqual({ width:1600,height:800,quality:.86 });
    expect(supportScreenshotAttempts(200, 100)[0]).toEqual({width:200,height:100,quality:.86});
    expect(() => supportScreenshotAttempts(50000, 50000)).toThrow();
  });
  it('never treats a malformed ack or conflict as success', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    const id = makeSupportRequestId();
    expect(await submitSupportFeedback(fetcher, '', id, draft, context)).toEqual({ ok:false, reason:'failure' });
    expect(await submitSupportFeedback(fetcher, '', id, draft, context)).toEqual({ ok:false, reason:'conflict' });
    expect(await submitSupportFeedback(fetcher, '', id, draft, context)).toEqual({ ok:false, reason:'limit' });
  });
});
