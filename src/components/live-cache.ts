import type { LiveStream } from '@/nostr/discover';

/** Streams seen in the list, so the live screen opens at once without asking the relays first. */
const streams = new Map<string, LiveStream>();

export function rememberLive(stream: LiveStream) {
  streams.set(stream.address, stream);
}

export function cachedLive(address: string): LiveStream | undefined {
  return streams.get(address);
}
