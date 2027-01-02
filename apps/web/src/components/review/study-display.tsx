'use client';

import { useStudyExamplePlayer, type ExampleEvent } from './study-example-player';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { apiClient } from '@langplayer/api-client';
import { supportsScrabbleKeyboard } from '@langplayer/utils';
import { Button } from '@/components/ui/button';
import { TokenizedText } from '@/components/tokenized-text';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useStudySurface } from '@/lib/study-time';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ScrabbleCharInput } from './scrabble-char-input';

const endpoint = '/mcp/study/display';
const tabKey = 'lp:study:display';
type Join = { l1: string; l2: string; token: string };
type Frame = {
  media?: ExampleEvent;
  l1: string;
  l2: string;
  phase: 'waiting' | 'complete' | 'front' | 'test' | 'revealed';
  mode?: string;
  revision?: string;
  target?: string;
  context?: string;
  maskedContext?: string;
  task?: string;
  question?: string;
  choices?: string[];
  tiles?: string[];
  learnerAnswer?: string;
  submitted?: string;
  correct?: boolean;
  definitions?: string[];
};

export function JoinStudyDisplay() {
  const t = useT(),
    router = useRouter();
  const [code, setCode] = useState('');
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  async function join() {
    if (state === 'busy' || window.top !== window.self || !code) return;
    setState('busy');
    try {
      const joined = await apiClient.post<Join>(endpoint, { kind: 'join', code });
      if (
        ![joined.l1, joined.l2].every((v) => /^[a-z]{2,3}(?:-[a-zA-Z]{2,8})?$/.test(v)) ||
        !/^[A-Za-z0-9_-]{43}$/.test(joined.token)
      )
        throw Error();
      sessionStorage.setItem(tabKey, joined.token);
      setCode('');
      router.push('/' + joined.l1 + '/' + joined.l2 + '/review?study=display');
    } catch {
      setState('failed');
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void join();
      }}
      className="space-y-2 rounded-lg border p-3"
    >
      <label className="block font-semibold" htmlFor="study-join">
        {t('setting.mcp_connection_code')}
      </label>
      <p id="study-join-help">{t('setting.mcp_display_help')}</p>
      <div className="flex flex-wrap gap-2">
        <input
          id="study-join"
          aria-describedby="study-join-help"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border bg-background px-3 font-mono text-lg tracking-wider"
          value={code}
          onChange={(e) => {
            setState('ready');
            setCode(e.target.value.toUpperCase().replace(/[\s-]/g, '').slice(0, 10));
          }}
        />
        <Button type="submit" disabled={state === 'busy' || code.length !== 10}>
          {t('setting.mcp_join_display')}
        </Button>
      </div>
      {state === 'failed' && (
        <p role="alert">
          {t('label.unavailable')} · {t('action.retry')}
        </p>
      )}
    </form>
  );
}

export function StudyDisplay() {
  const { data, status } = useSession();
  const t = useT();
  const { l1, l2 } = useLanguage();
  if (!data?.user?.id)
    return <p>{t(status === 'loading' ? 'msg.loading' : 'msg.sign_in_to_review')}</p>;
  return (
    <AttachedReview
      key={JSON.stringify([data.user.id, l1.code, l2.code])}
      l1={l1.code}
      l2={l2.code}
    />
  );
}

function AttachedReview({ l1, l2 }: { l1: string; l2: string }) {
  const t = useT(),
    router = useRouter();
  const [frame, setFrame] = useState<Frame | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [epoch, retry] = useState(0);
  const player = useStudyExamplePlayer(l2);
  const report = useEffectEvent(() => player.status());
  const receive = useEffectEvent((frame?: Frame) => player.receive(frame?.revision, frame?.media));
  const writing = useRef(false);
  const generation = useRef(0);
  const active =
    !!frame && !!frame.revision && !failed && PYTHON_API_URL !== 'http://127.0.0.1:8798';
  // Existing interval union. Entering and polling are not attention signals.
  useStudySurface('review', l2, active, false);
  useEffect(() => {
    let live = true,
      timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function poll() {
      if (!live) return;
      const version = generation.current;
      if (!document.hidden && !writing.current)
        try {
          const token = sessionStorage.getItem(tabKey);
          if (!token) throw Error();
          const next = await apiClient.post<Frame>(endpoint, {
            kind: 'snapshot',
            token,
            report: report(),
          });
          if (next.l1 !== l1 || next.l2 !== l2) throw Error();
          if (live && version === generation.current) {
            receive(next);
            setFrame(next);
            setFailed(false);
            failures = 0;
          }
        } catch {
          if (live && version === generation.current) {
            receive();
            setFrame(null);
            setFailed(true);
            failures++;
          }
        }
      if (live && failures < 4) timer = setTimeout(poll, failures ? 3000 : 1500);
    }
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [epoch, l1, l2]);
  async function send(answer?: string) {
    if (writing.current) return;
    writing.current = true;
    generation.current++;
    setBusy(true);
    try {
      const token = sessionStorage.getItem(tabKey);
      if (answer !== undefined) {
        const next = await apiClient.post<Frame>(endpoint, {
          kind: 'answer',
          token,
          revision: frame?.revision,
          answer,
        });
        if (next.l1 !== l1 || next.l2 !== l2) throw Error();
        player.receive(next.revision);
        setFrame(next);
      } else {
        if (token) await apiClient.post(endpoint, { kind: 'detach', token });
        if (sessionStorage.getItem(tabKey) === token) sessionStorage.removeItem(tabKey);
        router.replace('/' + l1 + '/' + l2 + '/settings/agents');
      }
    } catch {
      setFailed(true);
      setFrame(null);
      retry((n) => n + 1);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="mx-auto max-w-2xl space-y-5 px-4 py-8" data-study-display>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold">
          {t(frame ? 'setting.mcp_connected' : 'setting.mcp_connection')}
        </h1>
        {frame && (
          <Button variant="outline" disabled={busy} onClick={() => void send()}>
            {t('setting.mcp_detach_display')}
          </Button>
        )}
      </div>
      {!failed && frame && player.modal}
      {failed ? (
        <div role="alert" className="space-x-3">
          {t('label.unavailable')}{' '}
          <Button onClick={() => retry((n) => n + 1)}>{t('action.retry')}</Button>
          <Button
            variant="outline"
            onClick={() => router.replace('/' + l1 + '/' + l2 + '/settings/agents')}
          >
            {t('setting.mcp_join_display')}
          </Button>
        </div>
      ) : !frame ? (
        <p>{t('msg.loading')}</p>
      ) : frame.phase === 'complete' ? (
        <p>{t('msg.all_done_for_now')}</p>
      ) : (
        <Question
          key={frame.revision}
          frame={frame}
          busy={busy}
          answer={(text) => void send(text)}
        />
      )}
    </section>
  );
}

function Question({
  frame: f,
  busy,
  answer,
}: {
  frame: Frame;
  busy: boolean;
  answer: (text: string) => void;
}) {
  const t = useT();
  const [value, setValue] = useState('');
  const revealed = f.phase === 'revealed';
  const submitted = f.submitted ?? f.learnerAnswer;
  return (
    <div className="space-y-5 rounded-xl border bg-card p-5 sm:p-8">
      {f.target && (
        <h2 className="text-3xl font-semibold" lang={f.l2} dir="auto">
          {f.target}
        </h2>
      )}
      {f.context && (
        <div className="text-lg" lang={f.l2} dir="auto">
          {revealed ? (
            <TokenizedText
              text={f.context}
              l2Code={f.l2}
              highlightForm={f.target}
              highlightSaved={false}
              mode="normal"
            />
          ) : (
            f.context
          )}
        </div>
      )}
      {!revealed && f.maskedContext && (
        <p className="text-lg" lang={f.l2} dir="auto">
          {f.maskedContext}
        </p>
      )}
      {f.question && <p className="font-medium">{f.question}</p>}
      {submitted && <p>{t('review.spell_your_answer', { answer: submitted })}</p>}
      {revealed ? (
        <div aria-live="polite" className="space-y-2">
          {typeof f.correct === 'boolean' && (
            <strong>{t(f.correct ? 'review.answer_correct' : 'review.answer_incorrect')}</strong>
          )}
          {f.definitions?.map((d, i) => (
            <p key={i}>{d}</p>
          ))}
        </div>
      ) : submitted ? (
        <p>{t('setting.mcp_wait_tutor')}</p>
      ) : f.choices ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {f.choices.map((choice, i) => (
            <Button
              key={i}
              variant="outline"
              className="h-auto whitespace-normal px-4 py-3"
              disabled={busy}
              onClick={() => answer(choice)}
            >
              {i + 1}. {choice}
            </Button>
          ))}
        </div>
      ) : f.tiles ? (
        <ScrabbleCharInput
          answer={f.tiles.join('')}
          suppliedTiles={f.tiles}
          label={t('review.scrabble_prompt')}
          keyboardEnabled={supportsScrabbleKeyboard(f.l2)}
          disabled={busy}
          onSubmit={answer}
        />
      ) : f.task === 'spell' || f.mode === 'recall' ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) answer(value);
          }}
        >
          <input
            autoComplete="off"
            spellCheck={false}
            maxLength={380}
            aria-label={t(f.task === 'spell' ? 'review.spell_prompt' : 'review.recall_mode')}
            className="min-w-0 flex-1 rounded border bg-background px-3"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button type="submit" disabled={busy || !value.trim()}>
            {t('review.submit')}
          </Button>
        </form>
      ) : (
        <p role="status">{t('setting.mcp_wait_tutor')}</p>
      )}
    </div>
  );
}
