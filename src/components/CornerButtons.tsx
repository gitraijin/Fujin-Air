import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useT } from '@/preferences/PreferencesContext';
import { makeStyles, space, useTheme } from '@/theme';

import { ReaderButton } from './ReaderOptions';

/** Scrolled this far (px), the arrow back to the top shows up (as in the feeds). */
export const UP_ARROW_AFTER = 1500;

/**
 * Bottom right on screens that are no feed (RaijinNews list and item): the
 * reading settings, and above them, once far down, an arrow back to the top.
 */
export function CornerButtons({ showTop, onTop }: { showTop: boolean; onTop: () => void }) {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  return (
    <View style={styles.corner} pointerEvents="box-none">
      {showTop ? (
        <Pressable style={styles.up} onPress={onTop} accessibilityLabel={t('feed.toTop')} hitSlop={6}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.primary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M12 19 V5 M5.5 11.5 L12 5 L18.5 11.5" />
          </Svg>
        </Pressable>
      ) : null}
      <ReaderButton inline />
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    corner: { position: 'absolute', right: space.lg, bottom: space.lg, alignItems: 'center', gap: space.md },
    up: {
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 4,
    },
  }),
);
