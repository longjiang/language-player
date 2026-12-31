import type { NavRouteId } from '@langplayer/shared';
import { Clock, BookMarked, BookOpen, BookText, Gauge, Grid2X2, Clapperboard, ClipboardCheck, Compass, FileText, Globe, ImageIcon, Languages, LayoutDashboard, Route, MessageCircle, RotateCcw, Tv, Upload, Youtube } from 'lucide-react';

export const NAV_ICONS: Record<NavRouteId, React.ReactNode> = {
  dashboard: <LayoutDashboard className="h-4 w-4" />,
  explore: <Compass className="h-4 w-4" />,
  'live-tv': <Tv className="h-4 w-4" />,
  'tv-shows': <Clapperboard className="h-4 w-4" />,
  channels: <Youtube className="h-4 w-4" />,
  reader: <FileText className="h-4 w-4" />,
  'web-reader': <Globe className="h-4 w-4" />,
  epub: <BookOpen className="h-4 w-4" />,
  'image-reader': <ImageIcon className="h-4 w-4" />,
  dictionary: <BookMarked className="h-4 w-4" />,
  grammar: <Languages className="h-4 w-4" />,
  'word-list': <BookText className="h-4 w-4" />,
  'level-test': <Gauge className="h-4 w-4" />,
  'learning-path': <Route className="h-4 w-4" />,
  'study-time': <Clock className="h-4 w-4" />,
  review: <RotateCcw className="h-4 w-4" />,
  tasks: <ClipboardCheck className="h-4 w-4" />,
  apps: <Grid2X2 className="h-4 w-4" />,
  'ai-chat': <MessageCircle className="h-4 w-4" />,
  'local-media': <Upload className="h-4 w-4" />,
};
