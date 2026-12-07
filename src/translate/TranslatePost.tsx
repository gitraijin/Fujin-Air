import type { NostrEvent } from 'nostr-tools';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { languageName } from '@/i18n';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { knownLanguage, skipTranslation, translateNote } from './translate';
import type { TranslationSettings } from './types';

export type TranslatedPost = { title: string; body: string; source: string };
type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'same' } | { kind: 'done'; result: TranslatedPost };

/**
 * Title and body of a post (a RaijinNews item): the title goes as a small
 * text of its own (a copy of the event with another id, so the translation
 * cache keeps them apart), the body as the event itself.
 */
async function translatePost(event: NostrEvent, title: string, target: string, settings: TranslationSettings): Promise<TranslatedPost | null> {
  const head = { ...event, id: `${event.id}:title`, kind: 1, content: title };
  const [body, top] = await Promise.all([translateNote(event, target, settings), title ? translateNote(head, target, settings) : null]);
  if (body.status !== 'translated') return null;
  return { title: top?.status === 'translated' ? top.text : title, body: body.text, source: body.source };
}

/**
 * Translation of a post, like under a note: by tap, or by itself in auto
 * mode. `translated` is null while the original is shown.
 */
export function usePostTranslation(event: NostrEvent | undefined, title: string) {
  const { lang, translation, translateTarget, updateTranslation } = usePreferences();
  const key = event ? `${event.id}:${translateTarget}:${translation.provider}` : '';
  const [stored, setStored] = useState<{ key: string; state: State }>({ key: '', state: { kind: 'idle' } });
  const [original, setOriginal] = useState(false);
  const skip = !event || translation.mode === 'off' || skipTranslation(event, translateTarget, translation.neverFrom);
  const auto = !skip && translation.mode === 'auto';
  const state: State = stored.key === key ? stored.state : { kind: auto ? 'loading' : 'idle' };
  const start = () => {
    if (!event) return;
    translatePost(event, title, translateTarget, translation)
      .then((result) => setStored({ key, state: result ? { kind: 'done', result } : { kind: 'same' } }))
      .catch(() => setStored({ key, state: { kind: 'error' } }));
  };
  const run = () => {
    setStored({ key, state: { kind: 'loading' } });
    setOriginal(false);
    start();
  };
  useEffect(() => {
    if (auto && stored.key !== key) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per post and target
  }, [key, auto]);
  const source = state.kind === 'done' ? state.result.source : event ? knownLanguage(event) : null;
  return {
    state,
    skip,
    translated: state.kind === 'done' && !original ? state.result : null,
    original,
    toggleOriginal: () => setOriginal((o) => !o),
    run,
    source,
    sourceName: source ? languageName(source, lang) : '?',
    neverFrom: () => source && updateTranslation({ neverFrom: [...new Set([...translation.neverFrom, source])] }),
  };
}

/** The line under a post: Translate / translating… / translated from X · show original · never translate X. */
export function TranslateRow({ tr }: { tr: ReturnType<typeof usePostTranslation> }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const { state } = tr;
  if (tr.skip && state.kind !== 'done') return null;
  return (
    <View style={styles.row}>
      {state.kind === 'idle' ? (
        <Text style={styles.link} onPress={tr.run}>
          {t('note.translate')}
        </Text>
      ) : null}
      {state.kind === 'loading' ? <Text style={styles.meta}>{t('note.translating')}</Text> : null}
      {state.kind === 'error' ? (
        <Text style={styles.link} onPress={tr.run}>
          {t('note.translateFailed')} ↻
        </Text>
      ) : null}
      {state.kind === 'done' ? (
        <>
          <Text style={styles.meta}>{t('note.translatedFrom', { lang: tr.sourceName })}</Text>
          <Text style={styles.link} onPress={tr.toggleOriginal}>
            {tr.original ? t('note.showTranslation') : t('note.showOriginal')}
          </Text>
          {tr.source ? (
            <Text style={styles.link} onPress={tr.neverFrom}>
              {t('note.neverTranslate', { lang: tr.sourceName })}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2, marginTop: -space.xs },
    link: { color: colors.primary, fontSize: 13, fontFamily: fonts.medium },
    meta: { color: colors.textDim, fontSize: 13, fontFamily: fonts.regular },
  }),
);
