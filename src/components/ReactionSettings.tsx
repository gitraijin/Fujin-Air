import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DEFAULT_REACTIONS, usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { reactionGlyph } from './ReactionLayer';
import { Button, Input, Label, Mono } from './ui';

/** Splits typed text into single emojis (grapheme clusters), without spaces. */
function splitEmojis(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  const parts = Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((p) => p.segment) : Array.from(text);
  return parts.filter((p) => p.trim() && !/^[\p{L}\p{N}\p{P}]+$/u.test(p));
}

/** Settings → reactions: the long-press emoji set and what a short tap sends. */
export function ReactionSettings() {
  const styles = useStyles();
  const { t, reactions, defaultReaction, updatePrefs } = usePreferences();
  const [text, setText] = useState('');

  const add = () => {
    const extra = splitEmojis(text);
    if (extra.length) updatePrefs({ reactions: [...new Set([...reactions, ...extra])].slice(0, 16) });
    setText('');
  };
  const remove = (emoji: string) => {
    const next = reactions.filter((r) => r !== emoji);
    updatePrefs({ reactions: next.length ? next : DEFAULT_REACTIONS, ...(defaultReaction === emoji ? { defaultReaction: '+' } : {}) });
  };

  return (
    <>
      <Mono style={styles.help}>{t('settings.reactionsHelp')}</Mono>
      <Label>{t('settings.reactionSet')}</Label>
      <View style={styles.row}>
        {reactions.map((r) => (
          <Pressable key={r} style={styles.chip} onPress={() => remove(r)} accessibilityLabel={t('settings.reactionRemove', { emoji: r })}>
            <Text style={styles.emoji}>{r}</Text>
            <Text style={styles.x}>×</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.addRow}>
        <View style={styles.grow}>
          <Input value={text} onChangeText={setText} placeholder="😀 🚀 🧡" onSubmitEditing={add} />
        </View>
        <Button label={t('settings.reactionAdd')} variant="secondary" onPress={add} disabled={!splitEmojis(text).length} />
      </View>
      <Label>{t('settings.reactionTap')}</Label>
      <View style={styles.row}>
        {['+', ...reactions].map((r) => {
          const on = r === defaultReaction;
          return (
            <Pressable key={r} style={[styles.chip, on && styles.chipOn]} onPress={() => updatePrefs({ defaultReaction: r })}>
              <Text style={styles.emoji}>{reactionGlyph(r)}</Text>
              {r === '+' ? <Text style={[styles.label, on && styles.labelOn]}>{t('note.like')}</Text> : null}
            </Pressable>
          );
        })}
      </View>
      <Button label={t('settings.reactionReset')} variant="ghost" onPress={() => updatePrefs({ reactions: DEFAULT_REACTIONS, defaultReaction: '+' })} />
    </>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    grow: { flex: 1 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    chipOn: { borderColor: colors.primary, backgroundColor: colors.surface },
    emoji: { fontSize: 20, lineHeight: 26 },
    x: { color: colors.textFaint, fontSize: 14, fontFamily: fonts.medium },
    label: { color: colors.textDim, fontSize: 13, fontFamily: fonts.medium },
    labelOn: { color: colors.primary },
  }),
);
