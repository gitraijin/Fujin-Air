import Svg, { G, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

/**
 * The RaijinHub mark (a kasa hat over a chain of three blocks, the last one
 * still open) for RaijinHub places in Fujin Air: white on dark themes, black
 * on light ones. Same geometry as the website's brand/mark-final-weiss.svg
 * and -schwarz.svg (raijinhub-site, scripts/logo.py).
 */
export function RaijinMark({ size = 24 }: { size?: number }) {
  const { colors, dark } = useTheme();
  const ink = dark ? '#FFFFFF' : '#000000';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="RaijinHub">
      <G transform="translate(0 3)">
        <Path d="M50 9 L95 44 Q50 53 5 44 Z" fill={ink} />
        {/* The hat's ridges, cut out in the background color */}
        <Path d="M50 9 L33 42.5 M50 9 L67 42.5" stroke={colors.bg} strokeWidth={3} strokeLinecap="round" opacity={0.45} fill="none" />
        <Path d="M32 72.5 h8 M61 72.5 h8" stroke={ink} strokeWidth={3.5} />
        <Rect x={11} y={62} width={21} height={21} rx={3} fill={ink} />
        <Rect x={40} y={62} width={21} height={21} rx={3} fill={ink} />
        <Rect x={72.5} y={73.2} width={14} height={6.3} fill={ink} />
        <Rect x={70.75} y={63.75} width={17.5} height={17.5} rx={2.2} fill="none" stroke={ink} strokeWidth={3.5} />
      </G>
    </Svg>
  );
}
