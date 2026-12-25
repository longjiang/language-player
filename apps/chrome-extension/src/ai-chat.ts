/**
 * AI chat transport for the extension popup (SPEC-135 EXT-22 / SPEC-035).
 *
 * Uses the same multi-turn endpoint as web/mobile (`POST /chatgpt/stream`:
 * `{ prompt, messages, regenerate }` → SSE `data: {"t": token}` … `[DONE]`).
 * The background relay returns the whole response body, so the tokens are
 * parsed after completion; the transcript is filled when the reply finishes.
 * An incremental relay is a separate, optional improvement (SPEC-135 Open
 * Question 6).
 */

import { apiFetch } from './api-fetch';
import { API_BASE } from './api-config';
import { log } from './i18n';
import { contextualLemmaDisplayText } from '@langplayer/utils';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Presentation only. Raw assistant turns remain untouched for history. */
export function assistantReplyDisplayText(role:'user'|'assistant',text:string,streaming=false):string{
  return role==='assistant'?contextualLemmaDisplayText(text,streaming):text;
}

/**
 * Run one chat turn: `prompt` is the new user message, `messages` the prior
 * conversation (may be empty for the single-turn initial explanation).
 * Returns the assembled reply text.
 */
export async function chatOnce(
  prompt: string,
  messages: ChatTurn[] = [],
  regenerate = false,
): Promise<string> {
  const res = await apiFetch(`${API_BASE}/chatgpt/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, messages, regenerate }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const body = await res.text();
  let reply = '';
  let streamError: string | null = null;
  let sawDone = false;

  for (const line of body.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6).trim();
    if (payload === '[DONE]') {
      sawDone = true;
      break;
    }
    try {
      const event = JSON.parse(payload) as { t?: string; e?: string };
      if (typeof event.e === 'string') streamError = event.e;
      else if (typeof event.t === 'string') reply += event.t;
    } catch {
      // Ignore keep-alives / malformed frames.
    }
  }

  log('[LP Extension] AI chat turn', {
    promptChars: prompt.length,
    priorTurns: messages.length,
    replyChars: reply.length,
    sawDone,
    error: streamError,
  });

  if (streamError) throw new Error(streamError);
  if (!reply.trim()) throw new Error('empty AI reply');
  return reply;
}
