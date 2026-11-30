export type PlatformOS = 'mac' | 'windows' | 'linux';

export interface ResolvedShortcuts {
  os: PlatformOS;
  osLabel: string;
  togglePanel: string[] | null;
  summarizePage: string[] | null;
}

export function detectPlatformOS(): PlatformOS {
  if (typeof navigator === 'undefined') return 'linux';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const raw = (nav.userAgentData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  if (raw.includes('mac') || raw.includes('iphone') || raw.includes('ipad')) return 'mac';
  if (raw.includes('win')) return 'windows';
  return 'linux';
}

export function getPlatformLabel(os: PlatformOS): string {
  if (os === 'mac') return 'macOS';
  if (os === 'windows') return 'Windows';
  return 'Linux';
}

const MAC_GLYPH_MAP: Record<string, string> = {
  '⌘': '⌘',
  '⌥': '⌥',
  '⇧': '⇧',
  '⌃': '⌃',
};

const TEXT_TO_MAC: Record<string, string> = {
  command: '⌘',
  cmd: '⌘',
  meta: '⌘',
  option: '⌥',
  opt: '⌥',
  alt: '⌥',
  shift: '⇧',
  control: '⌃',
  ctrl: '⌃',
  macctrl: '⌃',
};

const TEXT_TO_STANDARD: Record<string, string> = {
  command: 'Ctrl',
  cmd: 'Ctrl',
  meta: 'Win',
  option: 'Alt',
  opt: 'Alt',
  alt: 'Alt',
  shift: 'Shift',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  macctrl: 'Ctrl',
  '⌘': 'Ctrl',
  '⌥': 'Alt',
  '⇧': 'Shift',
  '⌃': 'Ctrl',
};

/**
 * Normalize a Chrome shortcut string (e.g. "⌥⇧S", "Alt+Shift+S", "Command+Shift+S")
 * into OS-native keycap tokens.
 */
export function formatShortcutTokens(raw: string, os: PlatformOS): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  let parts: string[];
  if (trimmed.includes('+')) {
    parts = trimmed
      .split('+')
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    // Chrome on macOS often returns compact glyph strings like "⌥S" or "⌥⇧S" or "⌘⇧Space"
    parts = [];
    let rest = trimmed;
    while (rest.length > 0 && MAC_GLYPH_MAP[rest[0]]) {
      parts.push(rest[0]);
      rest = rest.slice(1);
    }
    if (rest.trim()) {
      parts.push(rest.trim());
    }
  }

  return parts.map((part) => {
    if (os === 'mac') {
      if (MAC_GLYPH_MAP[part]) return MAC_GLYPH_MAP[part];
      const mapped = TEXT_TO_MAC[part.toLowerCase()];
      if (mapped) return mapped;
      return part.length === 1 ? part.toUpperCase() : part;
    }
    const mapped = TEXT_TO_STANDARD[part.toLowerCase()] || TEXT_TO_STANDARD[part];
    if (mapped) return mapped;
    return part.length === 1 ? part.toUpperCase() : part;
  });
}

export function getDefaultShortcuts(os: PlatformOS): ResolvedShortcuts {
  return {
    os,
    osLabel: getPlatformLabel(os),
    togglePanel: formatShortcutTokens('Alt+Z', os),
    summarizePage: formatShortcutTokens('Alt+Shift+Z', os),
  };
}

export async function loadResolvedShortcuts(): Promise<ResolvedShortcuts> {
  const os = detectPlatformOS();
  const fallback = getDefaultShortcuts(os);

  try {
    if (!chrome?.commands?.getAll) return fallback;
    const commands = await chrome.commands.getAll();
    if (!Array.isArray(commands) || commands.length === 0) return fallback;

    const toggleCmd = commands.find((c) => c.name === '_execute_action');
    const sumCmd = commands.find((c) => c.name === 'summarize-current-page');

    return {
      os,
      osLabel: getPlatformLabel(os),
      togglePanel: toggleCmd
        ? toggleCmd.shortcut
          ? formatShortcutTokens(toggleCmd.shortcut, os)
          : null
        : fallback.togglePanel,
      summarizePage: sumCmd
        ? sumCmd.shortcut
          ? formatShortcutTokens(sumCmd.shortcut, os)
          : null
        : fallback.summarizePage,
    };
  } catch {
    return fallback;
  }
}
