import { router } from 'expo-router';

/**
 * Opens a note. While a thread screen is in front, the note is loaded in that
 * same screen (it keeps its own history, so back steps through the notes read)
 * instead of stacking one thread screen on another.
 */
let inPlace: ((id: string) => void) | null = null;

export function openNote(id: string) {
  if (inPlace) inPlace(id);
  else router.push({ pathname: '/note/[id]', params: { id } });
}

/** The thread screen in front takes over opening notes; returns the release. */
export function takeNoteOpening(handler: (id: string) => void): () => void {
  inPlace = handler;
  return () => {
    if (inPlace === handler) inPlace = null;
  };
}
