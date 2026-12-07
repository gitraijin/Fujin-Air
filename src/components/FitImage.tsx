import { type ImageStyle } from 'expo-image';
import { NetImage as Image } from '@/components/NetImage';
import { useState } from 'react';
import type { StyleProp } from 'react-native';

/** Known width/height ratios by URL, so recycled list rows do not jump. */
const ratios = new Map<string, number>();

/** Taller than this (a phone screenshot is about 0.46) is shown whole, with bars at the sides. */
const MIN_RATIO = 0.6;
/** Wider panoramas are shown whole, with bars above and below. */
const MAX_RATIO = 2.6;

/**
 * An image in its own shape instead of a fixed crop: screenshots and tall
 * pictures are no longer cut off. Until it has loaded, `fallback` holds the space.
 */
export function FitImage({
  uri,
  fallback = 4 / 3,
  style,
  onError,
}: {
  uri: string;
  fallback?: number;
  style?: StyleProp<ImageStyle>;
  onError?: () => void;
}) {
  const [ratio, setRatio] = useState(() => ratios.get(uri) ?? null);
  const known = ratio ?? ratios.get(uri) ?? null;
  const shown = known ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, known)) : fallback;
  const fits = !known || (known >= MIN_RATIO && known <= MAX_RATIO);
  return (
    <Image
      cachePolicy="memory-disk"
      source={{ uri }}
      style={[style, { width: '100%', aspectRatio: shown }]}
      contentFit={fits ? 'cover' : 'contain'}
      transition={150}
      onLoad={(e) => {
        const { width, height } = e.source;
        if (!width || !height) return;
        const r = width / height;
        ratios.set(uri, r);
        if (r !== known) setRatio(r);
      }}
      onError={onError}
    />
  );
}
