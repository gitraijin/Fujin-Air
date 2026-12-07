import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { languageName } from '@/i18n';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { FujinTranslate } from '../../modules/fujin-translate';
import { Label } from './ui';

/** ML Kit ships English inside the app; its model cannot be removed. */
const BUILT_IN = 'en';

/**
 * The language models on the phone (on-device translation), each with a
 * button to remove it. A removed language is downloaded again the next time
 * a note in it is translated.
 */
export function LanguageModels() {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const [models, setModels] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!FujinTranslate) return;
    let alive = true;
    FujinTranslate.downloadedLanguages()
      .then((list) => alive && setModels([...list].sort()))
      .catch(() => alive && setModels([]));
    return () => {
      alive = false;
    };
  }, []);

  if (!FujinTranslate || models === null) return null;

  const remove = async (code: string) => {
    setBusy(code);
    setError('');
    try {
      await FujinTranslate?.deleteLanguage(code);
      setModels((list) => (list ?? []).filter((c) => c !== code));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      <Label>{t('settings.models')}</Label>
      {models.length ? null : <Text style={styles.dim}>{t('settings.modelsNone')}</Text>}
      {models.map((code) => (
        <View key={code} style={styles.row}>
          <Text style={styles.name}>{languageName(code, lang)}</Text>
          {code === BUILT_IN ? (
            <Text style={styles.dim}>{t('settings.modelBuiltIn')}</Text>
          ) : (
            <Text style={[styles.remove, busy === code && styles.dim]} onPress={busy ? undefined : () => remove(code)}>
              {t('settings.modelRemove')}
            </Text>
          )}
        </View>
      ))}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.xs },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
    name: { color: colors.text, fontFamily: fonts.medium, fontSize: 14 },
    remove: { color: colors.danger, fontFamily: fonts.medium, fontSize: 13 },
    dim: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    error: { color: colors.danger, fontFamily: fonts.regular, fontSize: 12 },
  }),
);
