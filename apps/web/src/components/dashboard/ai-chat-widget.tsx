'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { MessagesSquare } from 'lucide-react';
import type { AiChatConversation } from '@langplayer/shared';
import {
  conversationSubtitle,
  fallbackConversationTitle,
} from '@langplayer/utils';
import { useLanguage } from '@/providers/language-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { useT } from '@/hooks/use-t';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { AiChatProvider, useAiChatContext } from '@/components/ai-chat/ai-chat-provider';
import { DashboardOfflineEmpty, DashboardRemoteLink, DashboardSavedPreview, useDashboardOnline } from './offline-preview';
import type { DashboardWidgetProps } from './widget-types';
import { ChatAvatar } from '@/components/ai-chat/chat-avatar';

/**
 * A 2×1 body fits two compact title+subtitle rows at every dashboard
 * breakpoint (the fitted page size is height-bound), so each carousel page
 * holds two conversations; the controls appear only when there is more.
 */
/**
 * AI Chat — recent conversations, most recently updated first, with a short
 * subtitle (SPEC-146). Signed-out learners get sign-in, signed-in non-Pro
 * learners get the upgrade path, and only Pro loads conversation data.
 */
export function AiChatWidget({ refreshToken = 0, size }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const online = useDashboardOnline();
  const { data: session, status: sessionStatus } = useSession();
  const { isPro, loaded: subscriptionLoaded } = useSubscriptionContext();

  const sessionLoading = sessionStatus === 'loading';
  const userId = session?.user?.id ?? null;
  const signedIn = !sessionLoading && Boolean(userId);
  // No conversations are requested unless the learner is signed in, the plan
  // check has settled and they are Pro.
  const canLoadConversations = signedIn && subscriptionLoaded && isPro;
  const chatHref = `/${l1.code}/${l2.code}/ai-chat`;
  const signInCallback = pathname ?? `/${l1.code}/${l2.code}/dashboard`;

  return (
    <DashboardWidgetShell
      id="ai-chat"
      title={t('title.ai_chat')}
      titleHref={online ? chatHref : undefined}
      icon={MessagesSquare}
    >
      {sessionLoading ? (
        <WidgetSkeleton variant="lines" />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          message={t('msg.sign_in_to_ai_chat')}
          onSignIn={() =>
            router.push(`/login?callbackUrl=${encodeURIComponent(signInCallback)}`)
          }
        />
      ) : !subscriptionLoaded ? (
        <WidgetSkeleton variant="lines" />
      ) : !isPro ? (
        <WidgetMessage
          compact
          tone="gate"
          message={t('msg.ai_chat_pro_banner')}
          action={{
            label: t('action.upgrade_to_pro'),
            href: `/${l1.code}/${l2.code}/go-pro`,
          }}
        />
      ) : canLoadConversations ? (
        <AiChatProvider refreshToken={refreshToken}>
          <AiChatWidgetContent size={size} scope={JSON.stringify([userId, l2.code])} />
        </AiChatProvider>
      ) : null}
    </DashboardWidgetShell>
  );
}

function AiChatWidgetContent({ size, scope }: Pick<DashboardWidgetProps, 'size'> & { scope: string }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { conversations, loading, error, offline, hasSnapshot, refresh } = useAiChatContext();
  if (loading && !hasSnapshot) return <WidgetSkeleton variant="lines" />;
  if (offline && !hasSnapshot) return <DashboardOfflineEmpty />;
  if (error && !conversations.length) return <WidgetErrorState compact message={t('msg.ai_chat_load_failed')} onRetry={() => void refresh()} />;

  if (!conversations.length) {
    return (
      <WidgetMessage
        compact
        message={t('msg.ai_chat_empty_hint')}
        action={offline ? undefined : { label: t('action.start_chat'), href: `/${l1.code}/${l2.code}/ai-chat/new` }}
      />
    );
  }

  return (
    <>
      <DashboardSavedPreview show={offline || error} />
      {error && !offline ? (
        <button className="self-start px-2 text-xs text-highlight-foreground" onClick={() => void refresh()} type="button">
          {t('action.retry')}
        </button>
      ) : null}
      <WidgetCarousel
        items={conversations}
        stateKey={`ai-chat:${scope}`}
        ariaLabel={t('title.ai_chat')}
        minItemWidth={150}
        maxItemsPerPage={3}
        itemsPerPage={size?.rows === 2 ? 4 : 2}
        renderPage={(pageItems) => (
          <div className="flex min-h-0 flex-1 flex-col divide-y divide-border/60 px-1 py-1">
            {pageItems.map((conversation) => (
              <ConversationRow key={conversation.id} conversation={conversation} l1Code={l1.code} l2Code={l2.code} online={!offline} />
            ))}
          </div>
        )}
      />
    </>
  );
}

function ConversationRow({
  conversation,
  l1Code,
  l2Code,
  online,
}: {
  conversation: AiChatConversation;
  l1Code: string;
  l2Code: string;
  online: boolean;
}) {
  const ownTitle = conversation.title?.trim() ?? '';
  const title =
    ownTitle || fallbackConversationTitle(conversation.aiRole, conversation.situation);
  const subtitle = conversationSubtitle(conversation);
  // The accessible name carries the full (untruncated) title and subtitle. A
  // fallback title is itself derived from the subtitle, so read the subtitle
  // once instead of repeating it.
  const label = ownTitle ? (subtitle ? `${title} — ${subtitle}` : title) : subtitle || title;

  return (
    <DashboardRemoteLink
      enabled={online}
      href={`/${l1Code}/${l2Code}/ai-chat/${conversation.id}`}
      label={label}
      className="flex min-h-0 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-0.5 motion-safe:transition-colors motion-safe:ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
    >
      <ChatAvatar avatar={conversation.avatar} size={28} className="shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span dir="auto" className="truncate text-sm font-semibold leading-snug text-foreground">
          {title}
        </span>
        {subtitle && (
          <span dir="auto" className="truncate text-xs leading-snug text-muted-foreground">
            {subtitle}
          </span>
        )}
      </span>
    </DashboardRemoteLink>
  );
}
