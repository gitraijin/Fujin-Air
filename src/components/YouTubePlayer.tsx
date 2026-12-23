import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { openLink } from '@/lib/open-link';
import { embedUrl } from '@/media/youtube';

/** YouTube's embedded player refuses to play (error 153) unless the app names itself as referrer. */
const REFERRER = 'https://com.raijin.fujin';

/**
 * YouTube's own player for one video. Private: no cookies or storage are kept.
 * Only the player page loads in here; every other link opens in the browser.
 */
export function YouTubePlayer({ url, onGone }: { url: string; onGone: () => void }) {
  const uri = embedUrl(url);
  return (
    <WebView
      source={{ uri, headers: { Referer: REFERRER } }}
      style={styles.web}
      incognito
      thirdPartyCookiesEnabled={false}
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      allowFileAccess={false}
      geolocationEnabled={false}
      setSupportMultipleWindows={false}
      scrollEnabled={false}
      overScrollMode="never"
      onShouldStartLoadWithRequest={(req) => {
        if (req.url === uri || req.url === 'about:blank' || req.isTopFrame === false) return true;
        if (/^https:\/\//i.test(req.url)) openLink(req.url);
        return false;
      }}
      // The system may end the page's process when memory is short: back to the picture.
      onRenderProcessGone={onGone}
      onContentProcessDidTerminate={onGone}
    />
  );
}

const styles = StyleSheet.create({ web: { flex: 1, backgroundColor: '#000000' } });
