import { NAV_GROUPS } from './nav';

/** Documentation labels follow navigation while article slugs remain stable. */
export function docCategoryTranslationKey(slug: string): string {
  return slug === 'vocab' ? 'nav.study' : `title.${slug}`;
}

export function docNavigationCategory(path: string): string {
  if (path === 'general/dashboard') return 'media';
  return path.includes('/') ? path.split('/')[0]! : '';
}

const groupCategory = (label: string) => label === 'Study' ? 'vocab' : label.toLowerCase();
const categoryOrder = ['general', ...NAV_GROUPS.map(group => groupCategory(group.label)), 'account'];
const routeOrder = new Map<string, number>();
for (const group of NAV_GROUPS) {
  group.links.forEach((link, index) => {
    routeOrder.set(`${groupCategory(group.label)}/${link.route}`, index * 10);
  });
}
routeOrder.set('general/dashboard', routeOrder.get('media/dashboard')!);

// These help topics do not have their own main-menu item.
const relatedTopics: Record<string, string[]> = {
  'media/explore': ['media/search', 'media/video-player', 'media/subs-search', 'media/playlists', 'media/watch-history'],
  'reading/reader': ['reading/read-aloud'],
  'vocab/dictionary': ['vocab/popup-dictionary', 'vocab/subs-search', 'vocab/saved-words'],
};
for (const [route, topics] of Object.entries(relatedTopics)) {
  topics.forEach((topic, index) => routeOrder.set(topic, routeOrder.get(route)! + index + 1));
}
const rootOrder = ['getting-started', 'faq', 'privacy-policy'];
const rank = (order: readonly string[], slug: string) => {
  const i = order.indexOf(slug);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
};
type Link = { title: string } & ({ slug: string } | { path: string });
const linkPath = (link: Link) => 'slug' in link ? link.slug : link.path;

export function compareDocCategories(a: string, b: string): number {
  return rank(categoryOrder, a) - rank(categoryOrder, b) || a.localeCompare(b);
}

export function compareDocArticles(a: Link, b: Link): number {
  const priority = (path: string) => path.includes('/') ? (routeOrder.get(path) ?? Number.MAX_SAFE_INTEGER) : rank(rootOrder, path);
  return priority(linkPath(a)) - priority(linkPath(b)) || a.title.localeCompare(b.title);
}

type TreeNode = { slug: string; title: string; children?: TreeNode[] };
/** Reorder the filesystem-derived tree without changing any article href. */
export function orderDocTree(tree: TreeNode[]): TreeNode[] {
  const roots = tree.filter(node => !node.children).sort(compareDocArticles);
  const groups = tree.filter(node => node.children).map(node => ({ ...node, children: [...node.children!] }));
  const general = groups.find(node => node.slug === 'general');
  const media = groups.find(node => node.slug === 'media');
  if (general && media) {
    const dashboard = general.children.find(node => node.slug === 'general/dashboard');
    if (dashboard) {
      general.children = general.children.filter(node => node !== dashboard);
      media.children.push(dashboard);
    }
  }
  return [...roots, ...groups.sort((a, b) => compareDocCategories(a.slug, b.slug)).map(node => ({ ...node, children: node.children.sort(compareDocArticles) }))];
}
