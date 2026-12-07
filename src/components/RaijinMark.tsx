import Svg, { Path } from 'react-native-svg';

/**
 * The Raijin mark (horned oni head with a lightning-bolt face) for RaijinHub
 * places in Fujin Air, in Raijin orange. Same geometry as Raijin Wallet's
 * src/components/brand-mark-paths.ts and the website.
 */
const HORNS = ['M25 46 C17 38 14 26 19 12 C22 22 30 30 40 38 Z', 'M75 46 C83 38 86 26 81 12 C78 22 70 30 60 38 Z'];
const FACE = [
  'M24 44 C20 54 21 68 27 78 C33 88 42 93 50 93 C58 93 67 88 73 78 C79 68 80 54 76 44 C70 36 30 36 24 44 Z',
  'M31 58 L45 62 L43.5 66.5 L32.5 63 Z',
  'M69 58 L55 62 L56.5 66.5 L67.5 63 Z',
  'M53.5 46 L45.5 66 L50.5 66 L46.5 87 L57 60 L52 60 L57 46 Z',
].join(' ');

export const RAIJIN_ORANGE = '#F7931A';

export function RaijinMark({ size = 24, color = RAIJIN_ORANGE }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Raijin">
      {HORNS.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
      <Path d={FACE} fill={color} fillRule="evenodd" />
    </Svg>
  );
}
