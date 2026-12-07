import { NetImage as Image } from '@/components/NetImage';
import { Text, View } from 'react-native';

import { fonts, useTheme } from '@/theme';

/** Rounded-square group picture; the first letter on a color from the id until one loads. */
export function GroupAvatar({ id, name, picture, size = 46 }: { id: string; name?: string; picture?: string; size?: number }) {
  const { colors } = useTheme();
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  const style = { width: size, height: size, borderRadius: size * 0.3 };
  const letter = (name || id).trim().charAt(0).toUpperCase() || '#';
  return (
    <View
      style={[
        style,
        { backgroundColor: `hsl(${hash}, 40%, 32%)`, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
      ]}>
      {picture ? (
        <Image cachePolicy="memory-disk" source={{ uri: picture }} style={[style, { position: 'absolute' }]} contentFit="cover" recyclingKey={id} transition={150} />
      ) : (
        <Text style={{ color: '#fff', fontFamily: fonts.bold, fontSize: size * 0.42 }}>{letter}</Text>
      )}
    </View>
  );
}
