import { NetImage as Image } from '@/components/NetImage';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button, ErrorText, Header, Input, Label, Mono, Screen } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { uploadBlob } from '@/nostr/blossom';
import { pool, uniq } from '@/nostr/pool';
import { rememberProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

const FIELDS = ['name', 'display_name', 'about', 'picture', 'banner', 'website', 'nip05', 'lud16'] as const;
type Field = (typeof FIELDS)[number];

export default function ProfileEdit() {
  const styles = useStyles();
  const { t, mediaServer } = usePreferences();
  const { account, sign, publish, writeRelays } = useAccount();
  // The full kind-0 JSON: fields Fujin does not show are kept as they are.
  const [base, setBase] = useState<Record<string, unknown> | null>(null);
  const [form, setForm] = useState<Record<Field, string>>(() => Object.fromEntries(FIELDS.map((f) => [f, ''])) as Record<Field, string>);
  const [busy, setBusy] = useState<Field | 'save' | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const me = account?.pubkey;

  useEffect(() => {
    if (!me) return;
    let alive = true;
    pool.querySync(uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]), { kinds: [0], authors: [me] }, { maxWait: 5000 }).then((events) => {
      if (!alive) return;
      const newest = events.sort((a, b) => b.created_at - a.created_at)[0];
      let json: Record<string, unknown> = {};
      try {
        json = newest ? (JSON.parse(newest.content) as Record<string, unknown>) : {};
      } catch {
        /* broken profile: start fresh */
      }
      setBase(json);
      setForm(Object.fromEntries(FIELDS.map((f) => [f, typeof json[f] === 'string' ? (json[f] as string) : ''])) as Record<Field, string>);
    });
    return () => {
      alive = false;
    };
  }, [me]);

  const set = (field: Field) => (value: string) => {
    setSaved(false);
    setForm((f) => ({ ...f, [field]: value }));
  };

  const pick = (field: 'picture' | 'banner') => async () => {
    setError('');
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: field === 'picture' ? [1, 1] : [3, 1],
      quality: 0.8,
      base64: true,
    });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset?.base64) return;
    setBusy(field);
    try {
      const url = await uploadBlob(mediaServer, asset.base64, asset.mimeType ?? 'image/jpeg', sign);
      set(field)(url);
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    setError('');
    try {
      const json: Record<string, unknown> = { ...(base ?? {}) };
      for (const f of FIELDS) {
        const v = form[f].trim();
        if (v) json[f] = v;
        else delete json[f];
      }
      if (json.display_name) json.displayName = json.display_name;
      const event = await publish({ kind: 0, created_at: Math.floor(Date.now() / 1000), tags: [], content: JSON.stringify(json) }, INDEXER_RELAYS);
      rememberProfile(event);
      setSaved(true);
      router.back();
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  if (!me) return null;
  const field = (f: Field, label: string, multiline = false) => (
    <View style={styles.field} key={f}>
      <Label>{label}</Label>
      <Input value={form[f]} onChangeText={set(f)} multiline={multiline} autoCapitalize={multiline ? 'sentences' : 'none'} />
    </View>
  );

  return (
    <Screen scroll>
      <Header title={t('profileEdit.title')} />
      <View style={styles.pictures}>
        {form.banner ? <Image source={{ uri: form.banner }} style={styles.banner} contentFit="cover" /> : <View style={styles.bannerEmpty} />}
        <View style={styles.avatar}>
          {form.picture ? <Image source={{ uri: form.picture }} style={styles.avatarImg} contentFit="cover" /> : <Avatar pubkey={me} size={88} />}
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.half}>
          <Button label={busy === 'picture' ? t('profileEdit.uploading') : t('profileEdit.picture')} variant="secondary" onPress={pick('picture')} loading={busy === 'picture'} />
        </View>
        <View style={styles.half}>
          <Button label={busy === 'banner' ? t('profileEdit.uploading') : t('profileEdit.banner')} variant="ghost" onPress={pick('banner')} loading={busy === 'banner'} />
        </View>
      </View>
      <Mono style={styles.help}>{t('profileEdit.uploadHelp', { server: mediaServer.replace('https://', '') })}</Mono>
      {field('display_name', t('profileEdit.displayName'))}
      {field('name', t('profileEdit.name'))}
      {field('about', t('profileEdit.about'), true)}
      {field('picture', t('profileEdit.picture') + ' (URL)')}
      {field('banner', t('profileEdit.banner') + ' (URL)')}
      {field('website', t('profileEdit.website'))}
      {field('nip05', t('profileEdit.nip05'))}
      {field('lud16', t('profileEdit.lud16'))}
      <ErrorText>{error}</ErrorText>
      <Button
        label={saved ? t('profileEdit.saved') : t('profileEdit.save')}
        onPress={save}
        loading={busy === 'save'}
        disabled={base === null || busy !== null || writeRelays.length === 0}
      />
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    pictures: { marginBottom: 44 },
    banner: { width: '100%', height: 110 },
    bannerEmpty: { width: '100%', height: 110, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    avatar: { position: 'absolute', left: space.md, bottom: -44 },
    avatarImg: { width: 88, height: 88, borderRadius: 44, borderWidth: 2, borderColor: colors.bg },
    row: { flexDirection: 'row', gap: space.sm },
    half: { flex: 1 },
    field: { gap: space.xs },
    help: { color: colors.textDim, fontSize: 11 },
  }),
);
