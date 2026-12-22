import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { ComponentType } from 'react';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';

export type PullEvent = NativeSyntheticEvent<{ distance: number }>;

export type FujinPullProps = ViewProps & {
  /** Off: touches pass through untouched. */
  active?: boolean;
  /** The list inside is inverted (a chat): it can also be pulled up at its bottom. */
  inverted?: boolean;
  /** The finger pulls the list down at its top; distance in dp since the pull began, negative upwards. */
  onPull?: (e: PullEvent) => void;
  /** The finger let go (distance 0: the pull was cancelled). */
  onRelease?: (e: PullEvent) => void;
};

/**
 * Wraps a scrolling list and reports how far it is pulled down at its top
 * (Android's own refresh control keeps that to itself). Null where the native
 * module is missing (iOS, web, Expo Go).
 */
export const FujinPullView: ComponentType<FujinPullProps> | null = requireOptionalNativeModule('FujinPull') ? requireNativeView<FujinPullProps>('FujinPull') : null;
