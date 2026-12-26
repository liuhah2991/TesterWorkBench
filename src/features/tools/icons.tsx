import {
  Braces, Binary, Clock, Code2, Database, FileCode2, Fingerprint, FlaskConical, GitCompare,
  Globe, Hash, Image, KeyRound, Link2, LockKeyhole, Palette, QrCode, Regex, Search, Shuffle,
  Table2, Type, Wrench, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  Braces, Binary, Clock, Code2, Database, FileCode2, Fingerprint, FlaskConical, GitCompare,
  Globe, Hash, Image, KeyRound, Link2, LockKeyhole, Palette, QrCode, Regex, Search, Shuffle,
  Table2, Type, Wrench,
};

export function ToolIcon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const Icon = ICONS[name] || Wrench;
  return <Icon size={size} className={className} />;
}
