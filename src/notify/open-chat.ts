/** The chat on screen right now: its messages need no notification. */
let openPeer: string | null = null;

export function setOpenChat(peer: string | null) {
  openPeer = peer;
}

export function isChatOpen(peer: string): boolean {
  return openPeer === peer;
}
