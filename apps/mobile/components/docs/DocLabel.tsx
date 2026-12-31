import React from 'react';
import { docControl } from '@langplayer/shared';
import {
  type LucideIcon, CircleHelp, PanelTopOpen,
  AlignLeft, ArrowLeft, ArrowUpDown, Binary, Blocks, BookOpen, Bookmark,
  Brain, Camera, ChartNoAxesColumn, Check, ChevronDown, ChevronLeft, ChevronRight,
  ChevronUp, Clipboard, Clock, Cloud, CloudDownload, Copy, CreditCard,
  Crown, Download, Ellipsis, File, FilePenLine, FileText, Film,
  FolderOpen, Globe, Heart, ImageIcon, Images, Info, Keyboard,
  Languages, LayoutDashboard, Library, List, ListChecks, ListVideo, Mail,
  Menu, MessageCircle, Monitor, Moon, MoreVertical, NotebookPen, Pause,
  PenLine, Pencil, Play, Plus, RefreshCw, RotateCcw, Search,
  Send, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Sparkles, Speech,
  Sun, Tag, Trash2, Trophy, Tv, Upload, User,
  Volume2, WifiOff, X,
} from 'lucide-react-native';
import { Platform, View } from 'react-native';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { usePalette } from '@/hooks/use-palette';
import { SF_SYMBOLS } from '@/components/layout/nav-symbols';

const menu: Record<string, SFSymbol> = {
  ...SF_SYMBOLS,
  profile: 'person.crop.circle',
  // The account menu requests an unavailable login symbol. Keep its visible label.
  logout: 'arrow.right.square',
  settings: 'gearshape',
  support: 'lifepreserver',
  saved: 'bookmark',
  liked: 'heart',
  'my-channels': 'tv',
  history: 'clock',
  playlists: 'list.bullet',
  subscribe: 'bell',
  unsubscribe: 'bell.slash',
  hide: 'eye.slash',
  unhide: 'eye',
  playlist: 'music.note.list',
  keep: 'icloud.and.arrow.down',
  online: 'cloud',
  'remove-book': 'trash',
  restart: 'plus',
  'delete-chat': 'trash',
  'delete-time': 'trash',
  mixed: 'shuffle',
  choose: 'checklist',
  tiles: 'square.grid.2x2',
  spell: 'keyboard',
  recall: 'brain',
};

const controls: Record<string, LucideIcon> = {
  help: CircleHelp,
  'show-header': PanelTopOpen,
  down: ChevronDown,
  menu: Menu,
  up: ChevronUp,
  left: ChevronLeft,
  right: ChevronRight,
  back: ArrowLeft,
  close: X,
  more: Ellipsis,
  vertical: MoreVertical,
  search: Search,
  list: List,
  sparkles: Sparkles,
  mail: Mail,
  message: MessageCircle,
  send: Send,
  trash: Trash2,
  crown: Crown,
  clock: Clock,
  reset: RotateCcw,
  refresh: RefreshCw,
  card: CreditCard,
  filters: SlidersHorizontal,
  book: BookOpen,
  notes: NotebookPen,
  play: Play,
  'dashboard-settings': LayoutDashboard,
  plus: Plus,
  pencil: Pencil,
  tag: Tag,
  queue: ListVideo,
  info: Info,
  tv: Tv,
  film: Film,
  paste: Clipboard,
  folder: FolderOpen,
  'file-text': FileText,
  translation: Languages,
  feedback: FilePenLine,
  pen: PenLine,
  camera: Camera,
  images: Images,
  text: AlignLeft,
  file: File,
  image: ImageIcon,
  'cloud-download': CloudDownload,
  milestone: Trophy,
  binary: Binary,
  library: Library,
  globe: Globe,
  swap: ArrowUpDown,
  check: Check,
  bookmark: Bookmark,
  heart: Heart,
  speaker: Volume2,
  copy: Copy,
  voice: Speech,
  pause: Pause,
  transcript: FileText,
  upload: Upload,
  result: ChevronRight,
  user: User,
  download: Download,
  sync: Cloud,
  offline: WifiOff,
  analytics: ChartNoAxesColumn,
  monitor: Monitor,
  sun: Sun,
  moon: Moon,
  mixed: Shuffle,
  choose: ListChecks,
  tiles: Blocks,
  spell: Keyboard,
  recall: Brain,
  display: Monitor,
  speech: Volume2,
  'review-settings': RotateCcw,
  edit: PenLine,
  advanced: SlidersHorizontal,
  'line-back': SkipBack,
  'line-next': SkipForward,
};

export function DocLabel({ text }: { text: string }) {
  const { foreground } = usePalette();
  const control = docControl(text);
  if (!control) return text;
  const { icon, label } = control;
  const symbol = Platform.OS === 'ios' && Object.hasOwn(menu, icon) ? menu[icon] : undefined;
  const Icon = Object.hasOwn(controls, icon) ? controls[icon] : undefined;
  // Android popup menus without a drawable display only their title.
  if (!symbol && !Icon) return label;
  return <>
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: 19, height: 16 }}>
      {symbol ? <SymbolView name={symbol} size={16} tintColor={foreground} />
        : Icon && <Icon size={16} color={foreground} />}
    </View>
    {label}
  </>;
}
