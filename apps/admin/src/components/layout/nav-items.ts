import {
  Activity,
  Clapperboard,
  Compass,
  Film,
  Inbox,
  Receipt,
  TicketPercent,
  UsersRound,
  Search,
  TrendingUp,
  Tv,
  Upload,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

/**
 * The admin console's menu. Three groups: insights (signup analytics +
 * transactions, SPEC-100/101) first because analytics is the console's home,
 * then user management, then content management (SPEC-099). Labels are
 * `translations.csv` keys resolved with `useT()` so the menu follows the
 * project i18n convention.
 */
export interface NavItem {
  href: string;
  labelKey: string;
  icon: LucideIcon;
}

export interface NavGroup {
  labelKey: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    labelKey: 'title.insights',
    items: [
      { href: '/analytics', labelKey: 'title.analytics', icon: TrendingUp },
      { href: '/transactions', labelKey: 'title.transactions', icon: Receipt },
    ],
  },
  {
    labelKey: 'label.users',
    items: [
      { href: '/users', labelKey: 'title.user_management', icon: Search },
      { href: '/support-feedback', labelKey: 'title.support_feedback', icon: Inbox },
      { href: '/affiliates', labelKey: 'label.affiliates', icon: UsersRound },
      { href: '/coupons', labelKey: 'label.coupons', icon: TicketPercent },
    ],
  },
  {
    labelKey: 'title.content_management',
    items: [
      { href: '/content/videos', labelKey: 'label.videos', icon: Film },
      { href: '/content/video-feedback', labelKey: 'title.video_feedback', icon: Inbox },
      { href: '/content/import', labelKey: 'action.import', icon: Upload },
      { href: '/content/discover', labelKey: 'title.discover', icon: Compass },
      { href: '/content/shows', labelKey: 'title.shows_and_talks', icon: Clapperboard },
      { href: '/content/channels', labelKey: 'title.channels', icon: Tv },
      { href: '/content/sweep', labelKey: 'title.unavailable_videos', icon: TriangleAlert },
      { href: '/content/health', labelKey: 'title.content_health', icon: Activity },
    ],
  },
];

/** True when `href` is the active nav item for `pathname`. */
export function isActiveHref(pathname: string, href: string): boolean {
  if (href === '/users') return pathname === '/users' || pathname.startsWith('/users/');
  return pathname === href || pathname.startsWith(`${href}/`);
}
