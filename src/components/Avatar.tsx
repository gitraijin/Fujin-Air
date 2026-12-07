import { NetImage as Image } from '@/components/NetImage';
import { StyleSheet, View } from 'react-native';

import { useProfile } from '@/nostr/profiles';
import { useTheme } from '@/theme';

/** Round profile picture; a colored disc derived from the pubkey until one loads. */
export function Avatar({ pubkey, size = 42 }: { pubkey: string; size?: number }) {
  const profile = useProfile(pubkey);
  const { colors } = useTheme();
  const hue = parseInt(pubkey.slice(0, 6), 16) % 360;
  const style = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[style, { backgroundColor: `hsl(${hue}, 45%, 35%)`, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }]}>
      {profile?.picture ? (
        // Fills the inside of the ring: sized like the outer box it would sit 1 px off-centre (the border).
        <Image cachePolicy="memory-disk" source={{ uri: profile.picture }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={pubkey} transition={150} />
      ) : null}
    </View>
  );
}
