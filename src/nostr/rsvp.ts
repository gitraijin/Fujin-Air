import type { EventTemplate, NostrEvent } from 'nostr-tools';
import { useEffect, useState } from 'react';

import { type Address, addressKey } from './address';
import { pool, uniq } from './pool';
import { BOOTSTRAP_RELAYS } from './relays';

/**
 * Who comes to a calendar event (NIP-52 RSVP, kind 31925). An RSVP is
 * addressable: its `d` tag makes it one per person and event, a new answer
 * replaces the old one.
 */
export type RsvpStatus = 'accepted' | 'tentative' | 'declined';

const STATUSES: RsvpStatus[] = ['accepted', 'tentative', 'declined'];

/** The answer in an RSVP: the `status` tag, or the older `l` tag with the "status" label. */
function statusOf(e: NostrEvent): RsvpStatus | null {
  const value = e.tags.find((t) => t[0] === 'status')?.[1] ?? e.tags.find((t) => t[0] === 'l' && t[2] === 'status')?.[1];
  return STATUSES.includes(value as RsvpStatus) ? (value as RsvpStatus) : null;
}

/** Each person's latest answer to the event, live. */
export function useRsvps(address: Address | null, relays: string[]): Map<string, RsvpStatus> {
  const key = address ? addressKey(address) : null;
  const [state, setState] = useState<{ key: string; latest: Map<string, NostrEvent> } | null>(null);

  useEffect(() => {
    if (!address || !key) return;
    const targets = uniq([...(address.relays ?? []), ...relays, ...BOOTSTRAP_RELAYS]);
    const sub = pool.subscribeMany(targets, { kinds: [31925], '#a': [key], limit: 500 }, {
      onevent(e) {
        setState((old) => {
          const latest = new Map(old?.key === key ? old.latest : []);
          const before = latest.get(e.pubkey);
          if (before && before.created_at >= e.created_at) return old;
          latest.set(e.pubkey, e);
          return { key, latest };
        });
      },
    });
    return () => sub.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the address
  }, [key]);

  const answers = new Map<string, RsvpStatus>();
  if (key && state?.key === key) {
    for (const [pubkey, e] of state.latest) {
      const status = statusOf(e);
      if (status) answers.set(pubkey, status);
    }
  }
  return answers;
}

/** My answer to a calendar event. The `d` tag is the event's address: one RSVP per event, replaced on change. */
export function rsvpTemplate(calendarEvent: NostrEvent, address: Address, status: RsvpStatus): EventTemplate {
  const key = addressKey(address);
  const relay = address.relays?.[0] ?? '';
  return {
    kind: 31925,
    created_at: Math.floor(Date.now() / 1000),
    content: '',
    tags: [
      ['d', key],
      ['a', key, relay],
      ['e', calendarEvent.id, relay],
      ['status', status],
      ['p', calendarEvent.pubkey, relay],
    ],
  };
}
