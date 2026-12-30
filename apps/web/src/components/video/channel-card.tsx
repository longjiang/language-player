'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { interactivePanel, focusRing } from '@/components/ui/presentation';
import { ChannelActionsMenu } from './channel-actions-menu';

export interface Channel {
  id?: string | number;
  channel_id: string;
  thumbnail?: string | null;
  title?: string | null;
  subscribers?: number | null;
  video_count?: number | null;
  /** SPEC-140: dominant category id over the channel's stored videos. */
  category?: number | null;
  /** SPEC-140: dominant locale tag over the channel's stored videos. */
  locale?: string | null;
}

function formatCount(value: number | null | undefined): string {
  if (!value) return '';
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export function ChannelCard({ channel }: { channel: Channel }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const [avatarError, setAvatarError] = useState(false);
  const href = `/${l1.code}/${l2.code}/channel/${encodeURIComponent(channel.channel_id)}`;
  // Classic polyfills avatars through /channel-thumbnail (fresh from YouTube,
  // cached server-side) instead of trusting the DB thumbnail, which can go
  // stale/broken (SPEC-072).
  // Fallback is a local asset, not YouTube's favicon: youtube.com is blocked in
  // mainland China, so the fallback used to fail exactly where it was needed
  // (ADR-0046).
  const avatarSrc = avatarError
    ? '/img/channel-placeholder.svg'
    : `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channel.channel_id)}`;

  return (
    <div className={`group relative flex flex-col ${interactivePanel}`}>
      <Link href={href} className={`flex flex-1 flex-col justify-center rounded-2xl p-4 pe-10 ${focusRing}`}>
        <div className="flex items-center gap-3">
          <img
            src={avatarSrc}
            onError={() => setAvatarError(true)}
            alt=""
            className="h-14 w-14 rounded-full object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-base font-semibold [overflow-wrap:anywhere] group-hover:text-highlight-foreground">
              {channel.title ?? '—'}
            </p>
            {(channel.subscribers != null || channel.video_count != null) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {channel.subscribers != null
                  ? `${formatCount(channel.subscribers)} ${t('label.subscribers')}`
                  : ''}
                {channel.subscribers != null && channel.video_count != null
                  ? ' · '
                  : ''}
                {channel.video_count != null
                  ? `${formatCount(channel.video_count)} ${t('label.videos')}`
                  : ''}
              </p>
            )}
          </div>
        </div>
      </Link>
      <div className="absolute end-2 top-2">
        <ChannelActionsMenu channelId={channel.channel_id} />
      </div>
    </div>
  );
}
