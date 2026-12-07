import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import * as nip19 from 'nostr-tools/nip19';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { EmbeddedNote } from '@/components/EmbeddedNote';
import { NoteCard } from '@/components/NoteCard';
import { Button, ErrorText, Header, Input, Mono, Screen } from '@/components/ui';
import { languageName } from '@/i18n';
import { useAccount } from '@/nostr/account';
import { uploadBlob } from '@/nostr/blossom';
import { replyTarget, useEvent } from '@/nostr/feed';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles } from '@/theme';
import { guessLanguage } from '@/translate/detect';

export default function Compose() {
  const styles = useStyles();
  const { t, lang, mediaServer } = usePreferences();
  const { publish, sign, readRelays } = useAccount();
  const { reply, quote } = useLocalSearchParams<{ reply?: string; quote?: string }>();
  const parent = useEvent(reply, readRelays);
  const quoted = useEvent(quote, readRelays);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [media, setMedia] = useState<{ url: string; mime: string }[]>([]);
  const language = guessLanguage(text) ?? lang;

  const attach = async () => {
    setError('');
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, base64: true });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset?.base64) return;
    setUploading(true);
    try {
      const mime = asset.mimeType ?? 'image/jpeg';
      const url = await uploadBlob(mediaServer, asset.base64, mime, sign);
      setMedia((m) => [...m, { url, mime }]);
      setText((v) => (v.trim() ? `${v.trimEnd()}\n${url}` : url));
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setUploading(false);
    }
  };

  const post = async () => {
    setBusy(true);
    setError('');
    try {
      const tags: string[][] = [];
      if (parent) {
        // NIP-10 marked e tags; p tags for everyone in the thread.
        const root = replyTarget(parent).root;
        if (root) tags.push(['e', root, '', 'root'], ['e', parent.id, '', 'reply']);
        else tags.push(['e', parent.id, '', 'root']);
        const people = new Set([parent.pubkey, ...parent.tags.filter((x) => x[0] === 'p').map((x) => x[1])]);
        people.forEach((p) => tags.push(['p', p]));
      }
      // NIP-18 quote: the note as nostr:nevent at the end, plus q and p tags.
      let content = text.trim();
      if (quoted) {
        content += `\n\nnostr:${nip19.neventEncode({ id: quoted.id, author: quoted.pubkey, relays: readRelays.slice(0, 2) })}`;
        tags.push(['q', quoted.id, readRelays[0] ?? '', quoted.pubkey], ['p', quoted.pubkey]);
      }
      // NIP-92: describe attached images that are still in the text.
      media.filter((m) => text.includes(m.url)).forEach((m) => tags.push(['imeta', `url ${m.url}`, `m ${m.mime}`]));
      // NIP-32: tell other clients which language this is.
      tags.push(['L', 'ISO-639-1'], ['l', language, 'ISO-639-1']);
      await publish({ kind: 1, created_at: Math.floor(Date.now() / 1000), content, tags });
      router.back();
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Header title={reply ? t('compose.reply') : quote ? t('compose.quote') : t('compose.title')} />
      {parent ? <NoteCard event={parent} /> : null}
      <Input
        value={text}
        onChangeText={setText}
        placeholder={t('compose.placeholder')}
        multiline
        autoFocus
        autoCapitalize="sentences"
        autoCorrect
        style={styles.input}
      />
      {quote ? <EmbeddedNote id={quote} /> : null}
      <Mono style={styles.lang}>{t('compose.language', { lang: languageName(language, lang) })}</Mono>
      <ErrorText>{error}</ErrorText>
      <Button label={uploading ? t('profileEdit.uploading') : t('compose.image')} variant="ghost" onPress={attach} loading={uploading} />
      <Button label={t('compose.post')} onPress={post} loading={busy} disabled={!text.trim() || uploading || (!!reply && !parent) || (!!quote && !quoted)} />
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    input: { fontFamily: undefined, fontSize: 16, minHeight: 160 },
    lang: { color: colors.textDim, fontSize: 11, fontFamily: fonts.regular },
  }),
);
