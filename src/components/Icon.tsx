import Svg, { Circle, Path, Rect } from 'react-native-svg';

/** Line icons in a 24 box, same style as the tab bar (round 2.2 stroke). */
const ICONS = {
  account: (c: string) => (
    <>
      <Circle cx="12" cy="8.5" r="3.8" stroke={c} />
      <Path d="M4.5 20 C5.5 15.5 8.5 13.5 12 13.5 C15.5 13.5 18.5 15.5 19.5 20" stroke={c} />
    </>
  ),
  wallet: (c: string) => (
    <>
      <Rect x="3" y="6" width="18" height="13" rx="3" stroke={c} />
      <Path d="M13 9.5 L10.5 13 H13.5 L11 16.5" stroke={c} />
      <Path d="M17 12.5 H21" stroke={c} />
    </>
  ),
  translate: (c: string) => (
    <>
      <Path d="M3 6 H12 M7.5 4 V6 M5 6 C5.5 9 8 12 11 13 M10 6 C9.5 9 7 12 4 13.5" stroke={c} />
      <Path d="M12.5 20 L16.5 10.5 L20.5 20 M13.8 17 H19.2" stroke={c} />
    </>
  ),
  language: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={c} />
      <Path d="M3.5 12 H20.5 M12 3.5 C9.5 6 8.5 9 8.5 12 C8.5 15 9.5 18 12 20.5 C14.5 18 15.5 15 15.5 12 C15.5 9 14.5 6 12 3.5" stroke={c} />
    </>
  ),
  media: (c: string) => (
    <>
      <Rect x="3.5" y="5" width="17" height="14" rx="3" stroke={c} />
      <Circle cx="9" cy="10" r="1.8" stroke={c} />
      <Path d="M4.5 17.5 L10 13 L13.5 16 L16 14 L20 17" stroke={c} />
    </>
  ),
  muted: (c: string) => (
    <>
      <Path d="M4 9.5 H7.5 L12 5.5 V18.5 L7.5 14.5 H4 Z" stroke={c} />
      <Path d="M16 9.5 L21 14.5 M21 9.5 L16 14.5" stroke={c} />
    </>
  ),
  expand: (c: string) => <Path d="M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" stroke={c} />,
  download: (c: string) => <Path d="M12 3.5 V15 M7.5 10.5 L12 15 L16.5 10.5 M5 12.5 V20 H19 V12.5" stroke={c} />,
  share: (c: string) => <Path d="M12 15 V3.5 M7.5 8 L12 3.5 L16.5 8 M5 12.5 V20 H19 V12.5" stroke={c} />,
  sound: (c: string) => (
    <>
      <Path d="M4 9.5 H7.5 L12 5.5 V18.5 L7.5 14.5 H4 Z" stroke={c} />
      <Path d="M15.5 9 C16.8 10.6 16.8 13.4 15.5 15 M18.3 6.5 C21 9.6 21 14.4 18.3 17.5" stroke={c} />
    </>
  ),
  design: (c: string) => (
    <>
      <Path d="M12 3.5 C7 3.5 3.5 7 3.5 11.5 C3.5 16 7 19.5 11 19.5 C12.5 19.5 13 18.5 12.5 17.3 C12 16 13 15 14.3 15 H16.5 C18.8 15 20.5 13.3 20.5 11 C20.5 6.8 16.8 3.5 12 3.5 Z" stroke={c} />
      <Circle cx="8" cy="11" r="1.2" stroke={c} />
      <Circle cx="11" cy="7.5" r="1.2" stroke={c} />
      <Circle cx="15.5" cy="8.5" r="1.2" stroke={c} />
    </>
  ),
  relays: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="2.2" stroke={c} />
      <Path d="M7.5 7.5 C5 10 5 14 7.5 16.5 M16.5 7.5 C19 10 19 14 16.5 16.5 M4.5 4.5 C0.5 8.5 0.5 15.5 4.5 19.5 M19.5 4.5 C23.5 8.5 23.5 15.5 19.5 19.5" stroke={c} />
    </>
  ),
  notes: (c: string) => (
    <>
      <Path d="M6 3.5 H14.5 L19 8 V20.5 H6 Z" stroke={c} />
      <Path d="M14 3.5 V8.5 H19 M9 12 H16 M9 15.5 H16 M9 19 H13" stroke={c} />
    </>
  ),
  replies: (c: string) => (
    <>
      <Path d="M4 5.5 H20 V15.5 H11 L6.5 19.5 V15.5 H4 Z" stroke={c} />
      <Path d="M8 9.5 H16 M8 12.5 H13" stroke={c} />
    </>
  ),
  people: (c: string) => (
    <>
      <Circle cx="9" cy="8.5" r="3.2" stroke={c} />
      <Path d="M3 19.5 C3.8 15.5 6.2 13.5 9 13.5 C11.8 13.5 14.2 15.5 15 19.5" stroke={c} />
      <Circle cx="16.5" cy="7.5" r="2.6" stroke={c} />
      <Path d="M16 12.2 C18.6 12.2 20.4 14 21 17" stroke={c} />
    </>
  ),
  reactions: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={c} />
      <Path d="M8.5 14 C9.5 15.6 10.6 16.2 12 16.2 C13.4 16.2 14.5 15.6 15.5 14" stroke={c} />
      <Path d="M9.2 9.5 V10 M14.8 9.5 V10" stroke={c} />
    </>
  ),
  bookmark: (c: string) => <Path d="M6.5 3.5 H17.5 V20.5 L12 16 L6.5 20.5 Z" stroke={c} />,
  settings: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="3.2" stroke={c} />
      <Path
        d="M12 2.8 L13.6 5.3 L16.5 4.6 L17.2 7.5 L20 8.6 L19.1 11.4 L21 13.6 L18.7 15.4 L19.2 18.3 L16.3 18.6 L14.8 21.2 L12 20 L9.2 21.2 L7.7 18.6 L4.8 18.3 L5.3 15.4 L3 13.6 L4.9 11.4 L4 8.6 L6.8 7.5 L7.5 4.6 L10.4 5.3 Z"
        stroke={c}
      />
    </>
  ),
  // Two people, one in front: switching between accounts.
  accounts: (c: string) => (
    <>
      <Circle cx="14.5" cy="7.5" r="3" stroke={c} />
      <Path d="M17 13.2 C19.2 13.8 20.6 15.6 21 18" stroke={c} />
      <Circle cx="9" cy="10" r="3.4" stroke={c} />
      <Path d="M3 20.5 C3.8 16.6 6.1 14.8 9 14.8 C11.9 14.8 14.2 16.6 15 20.5" stroke={c} />
      <Path d="M18.5 3 L21 5.5 L18.5 8" stroke={c} />
    </>
  ),
  // Broadcast waves: live streams.
  live: (c: string) => (
    <>
      <Circle cx="12" cy="12" r="2.2" stroke={c} />
      <Path d="M8 8 C6 10.2 6 13.8 8 16 M16 8 C18 10.2 18 13.8 16 16 M5 5 C1.5 8.8 1.5 15.2 5 19 M19 5 C22.5 8.8 22.5 15.2 19 19" stroke={c} />
    </>
  ),
  // Headphones: podcasts and music.
  podcast: (c: string) => (
    <>
      <Path d="M4.5 15 V12.5 C4.5 8.3 7.8 5 12 5 C16.2 5 19.5 8.3 19.5 12.5 V15" stroke={c} />
      <Path d="M4.5 14.5 H7.5 V20 H4.5 Z M16.5 14.5 H19.5 V20 H16.5 Z" stroke={c} />
    </>
  ),
  // A runner: workouts.
  run: (c: string) => (
    <>
      <Circle cx="14.5" cy="4.8" r="1.9" stroke={c} />
      <Path d="M7 10 L11 8 L14.5 9.5 L13 14 L16.5 16.5 L15.5 21 M13 14 L9.5 16 L5.5 15.5 M14.5 9.5 L17 12.5 L20 12" stroke={c} />
    </>
  ),
  qr: (c: string) => (
    <>
      <Path d="M3.5 3.5 H9.5 V9.5 H3.5 Z M14.5 3.5 H20.5 V9.5 H14.5 Z M3.5 14.5 H9.5 V20.5 H3.5 Z" stroke={c} />
      <Path d="M14.5 14.5 H16.5 M20.5 14.5 V16.5 M14.5 18.5 V20.5 M18.5 18.5 H20.5 V20.5 M17 17 H18" stroke={c} />
    </>
  ),
  // An onion: Tor.
  tor: (c: string) => (
    <>
      <Path d="M12 7.5 C16.5 9.5 19 12.5 19 15.5 C19 18.8 16 21 12 21 C8 21 5 18.8 5 15.5 C5 12.5 7.5 9.5 12 7.5 Z" stroke={c} />
      <Path d="M12 10.5 C14.3 12 15.5 13.8 15.5 15.8 C15.5 17.6 14 18.6 12 18.6 C10 18.6 8.5 17.6 8.5 15.8 C8.5 13.8 9.7 12 12 10.5 Z" stroke={c} />
      <Path d="M12 7.5 C11.5 5.5 12.5 3.8 14.5 3 M12 7.5 C12 6 10.8 4.8 9.5 4.5" stroke={c} />
    </>
  ),
  home: (c: string) => <Path d="M3.5 11 L12 4 L20.5 11 M6 9.5 V20 H18 V9.5" stroke={c} />,
  storm: (c: string) => <Path d="M13.5 2.5 L6 13.5 H11.5 L10 21.5 L18 10 H12.5 Z" stroke={c} />,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[name](color)}
    </Svg>
  );
}
