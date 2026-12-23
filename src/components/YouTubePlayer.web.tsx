import { embedUrl } from '@/media/youtube';

/** On the web: YouTube's player in an iframe (react-native-webview has no web version). */
export function YouTubePlayer({ url }: { url: string; onGone: () => void }) {
  return (
    <iframe
      src={embedUrl(url)}
      title="YouTube"
      style={{ border: 0, width: '100%', height: '100%' }}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
