import {describe,it,expect} from 'vitest';
import {readerSpeechRequestError,parseReaderSpeechUsage,readerSpeechLimitMessage} from './reader-speech-request-error';
const usage={used:19_999,limit:20_000,remaining:1,next_release_at:'2026-12-29T12:00:00Z',next_release_credits:25};
describe('reader speech credit status',()=>{
  it('validates usage and strips any unintended fields',()=>{
    expect(parseReaderSpeechUsage({...usage,owner:'not-for-display'})).toEqual(usage);
    expect(parseReaderSpeechUsage({...usage,remaining:42})).toBeNull();
    expect(parseReaderSpeechUsage({...usage,next_release_at:'nonsense'})).toBeNull();
  });
  it('preserves specific quota reason with personal counts',async()=>{
    const error=await readerSpeechRequestError(new Response(JSON.stringify({code:'reader_usage_limit',limit_reason:'account_24h',usage}),{status:429}));
    expect(error.usageLimited).toBe(true);
    expect(error.throttle).toBe(true);
    expect(error.usage).toEqual(usage);
    expect(readerSpeechLimitMessage(error.limitReason)).toBe('reader_voice.quota_account_24h');
  });
  it('retains queue and older server behaviors',async()=>{
    const queue=await readerSpeechRequestError(new Response(JSON.stringify({code:'reader_queue_busy',limit_reason:'service_busy'}),{status:429}));
    expect(queue.queueBusy).toBe(true);expect(queue.usageLimited).toBe(false);
    const generic=await readerSpeechRequestError(new Response('{}',{status:429}));
    expect(readerSpeechLimitMessage(generic.limitReason)).toBe('reader_voice.usage_limit');
    const provider=await readerSpeechRequestError(new Response(JSON.stringify({code:'reader_provider_limit'}),{status:402}));
    expect(readerSpeechLimitMessage(provider.limitReason)).toBe('reader_voice.quota_provider_limit');
  });
});
