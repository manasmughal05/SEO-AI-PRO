import { NavSection } from '../types/seo';

export interface AuditSyncEvent {
  type: 'AUDIT_SYNCED';
  eventId: string;
  senderTabId: string;
  websiteId: number;
  auditId?: number | null;
  url?: string | null;
  timestamp: number;
}

const CHANNEL_NAME = 'seo-ai-pro-sync';
const STORAGE_KEY = 'seo_ai_pro_last_sync';
const TAB_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;
const seenEventIds = new Set<string>();

const VALID_SECTIONS: NavSection[] = [
  'dashboard',
  'websites',
  'audits',
  'urls',
  'keywords',
  'issues',
  'seo',
  'aeo',
  'aio',
  'geo',
  'eeat',
  'connectors',
  'reports',
  'notifications',
  'settings',
  'profile',
];

export function buildSectionUrl(
  section: NavSection,
  opts?: { url?: string | null; websiteId?: number | null }
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const path = section === 'dashboard' ? '/' : `/${section}`;
  const params = new URLSearchParams();
  if (opts?.url && opts.url.trim()) {
    params.set('url', opts.url.trim());
  }
  if (opts?.websiteId) {
    params.set('websiteId', String(opts.websiteId));
  }
  const qs = params.toString();
  return `${origin}${path}${qs ? `?${qs}` : ''}`;
}

export function parseInitialRoute(): {
  section: NavSection;
  urlParam: string | null;
  websiteIdParam: number | null;
} {
  if (typeof window === 'undefined') {
    return { section: 'dashboard', urlParam: null, websiteIdParam: null };
  }

  const pathname = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const querySection = (params.get('section') || params.get('pillar') || '').toLowerCase();
  const rawCandidate = querySection || pathname;

  const section = (VALID_SECTIONS as string[]).includes(rawCandidate)
    ? (rawCandidate as NavSection)
    : 'dashboard';

  const urlParam = params.get('url')?.trim() || null;
  const rawId = params.get('websiteId');
  const parsedId = rawId ? Number(rawId) : null;
  const websiteIdParam = parsedId && Number.isFinite(parsedId) ? parsedId : null;

  return { section, urlParam, websiteIdParam };
}

export function broadcastAuditSync(
  payload: Omit<AuditSyncEvent, 'type' | 'timestamp' | 'eventId' | 'senderTabId'>
) {
  const eventId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const event: AuditSyncEvent = {
    type: 'AUDIT_SYNCED',
    eventId,
    senderTabId: TAB_ID,
    ...payload,
    timestamp: Date.now(),
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(event);
      ch.close();
    }
  } catch {
    // ignore BroadcastChannel error in restricted environments
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(event));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeAuditSync(onEvent: (event: AuditSyncEvent) => void): () => void {
  let channel: BroadcastChannel | null = null;

  const dispatchOnce = (evt: AuditSyncEvent | null | undefined) => {
    if (!evt || evt.type !== 'AUDIT_SYNCED') return;
    if (evt.senderTabId === TAB_ID) return;
    if (evt.eventId) {
      if (seenEventIds.has(evt.eventId)) return;
      seenEventIds.add(evt.eventId);
      if (seenEventIds.size > 100) {
        seenEventIds.clear();
        seenEventIds.add(evt.eventId);
      }
    }
    onEvent(evt);
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (msg: MessageEvent<AuditSyncEvent>) => {
        dispatchOnce(msg.data);
      };
    }
  } catch {
    channel = null;
  }

  const handleStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue) as AuditSyncEvent;
      dispatchOnce(parsed);
    } catch {
      // ignore malformed sync storage event
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore close error
      }
    }
  };
}
