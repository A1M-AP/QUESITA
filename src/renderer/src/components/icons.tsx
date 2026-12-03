/**
 * Icone dell'interfaccia (Lucide, incluse nell'app: funzionano offline).
 * Sono sempre decorative: il testo accanto resta l'etichetta per lettori di schermo e tastiera.
 */
import {
  Archive,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Flame,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  TrendingUp,
  Contrast,
  Moon,
  Sun,
  AudioLines,
  Bookmark,
  BookmarkCheck,
  FileImage,
  FileVideo,
  Paperclip,
  Presentation,
  Timer,
  Globe,
  RotateCcwSquare,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CircleX,
  ClipboardCheck,
  Clock,
  Cpu,
  DatabaseBackup,
  Download,
  Eye,
  FileQuestion,
  FileSpreadsheet,
  FileText,
  FileUp,
  Flag,
  FolderOpen,
  Gauge,
  GraduationCap,
  HardDrive,
  History,
  Inbox,
  Info,
  KeyRound,
  Keyboard,
  Layers,
  Library,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  LayoutDashboard,
  NotebookPen,
  Pause,
  Pencil,
  Play,
  Plug,
  Plus,
  Repeat,
  RotateCcw,
  Rocket,
  Route,
  Save,
  ScanText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TriangleAlert,
  Trophy,
  Upload,
  WifiOff,
  X,
  Zap,
  type LucideIcon
} from 'lucide-react'

export const ICONS = {
  archive: Archive,
  exam: CalendarCheck,
  countdown: CalendarClock,
  calendarAdd: CalendarPlus,
  prev: ChevronLeft,
  forward: ChevronRight,
  flame: Flame,
  monitor: Monitor,
  collapse: PanelLeftClose,
  expand: PanelLeftOpen,
  trend: TrendingUp,
  contrast: Contrast,
  moon: Moon,
  sun: Sun,
  audio: AudioLines,
  bookmark: Bookmark,
  bookmarked: BookmarkCheck,
  image: FileImage,
  video: FileVideo,
  paperclip: Paperclip,
  lesson: Presentation,
  timer: Timer,
  globe: Globe,
  reset: RotateCcwSquare,
  back: ArrowLeft,
  next: ArrowRight,
  book: BookOpen,
  bookCheck: BookOpenCheck,
  bot: Bot,
  calendar: CalendarDays,
  check: Check,
  up: ChevronUp,
  down: ChevronDown,
  alert: CircleAlert,
  ok: CircleCheck,
  pending: CircleDashed,
  help: CircleHelp,
  minus: CircleMinus,
  error: CircleX,
  review: ClipboardCheck,
  clock: Clock,
  cpu: Cpu,
  backup: DatabaseBackup,
  download: Download,
  eye: Eye,
  question: FileQuestion,
  csv: FileSpreadsheet,
  file: FileText,
  fileUp: FileUp,
  flag: Flag,
  folder: FolderOpen,
  gauge: Gauge,
  course: GraduationCap,
  disk: HardDrive,
  history: History,
  inbox: Inbox,
  info: Info,
  key: KeyRound,
  keyboard: Keyboard,
  layers: Layers,
  library: Library,
  idea: Lightbulb,
  quiz: ListChecks,
  loading: LoaderCircle,
  dashboard: LayoutDashboard,
  note: NotebookPen,
  pause: Pause,
  edit: Pencil,
  play: Play,
  plug: Plug,
  plus: Plus,
  repeat: Repeat,
  retry: RotateCcw,
  rocket: Rocket,
  route: Route,
  save: Save,
  scan: ScanText,
  search: Search,
  settings: Settings,
  shield: Shield,
  verify: ShieldCheck,
  skip: SkipForward,
  ai: Sparkles,
  target: Target,
  thumbUp: ThumbsUp,
  thumbDown: ThumbsDown,
  trash: Trash2,
  warn: TriangleAlert,
  trophy: Trophy,
  upload: Upload,
  offline: WifiOff,
  close: X,
  zap: Zap
} satisfies Record<string, LucideIcon>

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  const C = ICONS[name]
  return <C size={size} strokeWidth={2} aria-hidden="true" focusable="false" className={`icon${className ? ` ${className}` : ''}`} />
}

/** Riquadro colorato con icona, per statistiche e intestazioni. */
export function IconBadge({ name, tone = 'accent', size = 18 }: { name: IconName; tone?: Tone; size?: number }) {
  return (
    <span className={`icon-badge tone-${tone}`} aria-hidden="true">
      <Icon name={name} size={size} />
    </span>
  )
}

export type Tone = 'accent' | 'success' | 'warn' | 'danger' | 'muted' | 'violet' | 'teal'

/** Marchio QUESITA: una "Q" che diventa un segno di spunta. */
export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="brand-mark">
      <defs>
        <linearGradient id="qm-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-1)" />
          <stop offset="1" stopColor="var(--brand-2)" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#qm-g)" />
      <circle cx="19" cy="19" r="9.5" fill="none" stroke="#fff" strokeWidth="3.4" />
      <path d="M15 19.5l3 3 6.5-7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M25.5 25.5l5 5" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
    </svg>
  )
}
