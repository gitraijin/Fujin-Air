import { ActivityIndicator, Pressable, type StyleProp, StyleSheet, Text, ToastAndroid, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Icon';
import { cancelSaving, canSaveVideo, saveVideo, useVideoSaving } from '@/media/save-video';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts } from '@/theme';

/** Saves a video to the gallery; shows how far it is, a tap then stops it. Nothing where saving does not work. */
export function SaveVideoButton({
  url,
  file,
  color,
  style,
  onPress,
}: {
  /** What is saved (for a file from a private message: a name for it, see `file`). */
  url: string;
  /** Fetches the file first (private messages: download and decrypt). */
  file?: () => Promise<string | null>;
  color: string;
  style: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  const { t } = usePreferences();
  const progress = useVideoSaving(url);
  if (!canSaveVideo(url)) return null;
  const saving = progress !== undefined;

  // System toasts: the note may be scrolled away when a film is done.
  const save = async () => {
    onPress?.();
    if (saving) return cancelSaving(url);
    try {
      const source = file ? await file() : url;
      if (!source) return;
      if (!file) ToastAndroid.show(t('video.saving'), ToastAndroid.SHORT);
      const result = await saveVideo(source);
      ToastAndroid.show(t(result === 'saved' ? 'video.saved' : 'video.cancelled'), ToastAndroid.SHORT);
    } catch {
      ToastAndroid.show(t('viewer.saveFailed'), ToastAndroid.LONG);
    }
  };

  return (
    <Pressable style={style} hitSlop={6} onPress={save} accessibilityRole="button" accessibilityLabel={saving ? t('common.cancel') : t('video.save')}>
      {progress === undefined ? (
        <Icon name="download" color={color} size={18} />
      ) : progress === null ? (
        <ActivityIndicator color={color} size="small" />
      ) : (
        <Text style={[styles.percent, { color }]}>{`${progress}% ✕`}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({ percent: { fontFamily: fonts.bold, fontSize: 12 } });
