import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import { RaijinMark } from '@/components/RaijinMark';
import { Button, Chips, ErrorText, Header, Input, Label, Mono, Screen, Segmented } from '@/components/ui';
import { NewsLimit, TeamOnly, publishToNews, useTerritories } from '@/news/news';
import { useAccount } from '@/nostr/account';
import { STORM_RELAY } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles } from '@/theme';

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Submit to RaijinNews: a link or a discussion, in a territory. */
export default function NewsPost() {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const params = useLocalSearchParams<{ t?: string }>();
  const { canSign, sign, account } = useAccount();
  const terr = useTerritories();
  const [type, setType] = useState<'link' | 'discussion'>('link');
  const [territory, setTerritory] = useState(params.t || 'bitcoin');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The free allowance is used up: supporters post without one.
  const [limited, setLimited] = useState(false);
  const owner = terr.data?.owner;
  const list = (terr.data?.territories ?? []).filter((x) => !x.modsOnly || account?.pubkey === owner);
  const urlOk = /^https?:\/\/\S+\.\S+/.test(url.trim());
  const ready = title.trim().length > 0 && (type === 'link' ? urlOk : text.trim().length > 0);

  const submit = async () => {
    setBusy(true);
    setError('');
    setLimited(false);
    try {
      const tags = [
        ['title', title.trim()],
        ['t', territory],
        ['a', `34550:${owner ?? ''}:${territory}`, STORM_RELAY],
        ['alt', `RaijinNews: ${title.trim()}`],
      ];
      if (type === 'link') tags.push(['r', url.trim()]);
      const event = await publishToNews(sign, { kind: 11, created_at: nowSeconds(), content: text.trim(), tags });
      router.replace({ pathname: '/news/[id]', params: { id: event.id } });
    } catch (e) {
      if (e instanceof NewsLimit) {
        setError(t(e.what === 'posts' ? 'news.limitPosts' : 'news.limitComments'));
        setLimited(true);
      } else if (e instanceof TeamOnly) setError(t('news.notSupporter'));
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Header title={t('news.post')} />
      <Segmented<'link' | 'discussion'>
        options={[
          { value: 'link', label: t('news.link') },
          { value: 'discussion', label: t('news.discussion') },
        ]}
        value={type}
        onChange={setType}
      />
      <Label>{t('news.territory')}</Label>
      <Chips options={list.map((x) => ({ value: x.slug, label: `${x.emoji} ${x.name[lang] ?? x.name.en}` }))} value={territory} onChange={setTerritory} />
      <Label>{t('news.titleField')}</Label>
      <Input value={title} onChangeText={setTitle} maxLength={200} />
      {type === 'link' ? (
        <>
          <Label>URL</Label>
          <Input value={url} onChangeText={setUrl} placeholder="https://" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        </>
      ) : null}
      <Label>{type === 'link' ? t('news.textOptional') : t('news.text')}</Label>
      <Input value={text} onChangeText={setText} multiline maxLength={40000} style={styles.text} />
      <ErrorText>{error}</ErrorText>
      {limited ? <Button label={t('news.supportNoLimit')} icon={<RaijinMark size={22} />} variant="ghost" onPress={() => router.push('/storm')} /> : null}
      {canSign ? <Button label={t('news.publish')} onPress={submit} loading={busy} disabled={!ready} /> : <Mono style={styles.help}>{t('storm.readOnly')}</Mono>}
      <Mono style={styles.help}>{t('news.postHelp')}</Mono>
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    text: { minHeight: 120, textAlignVertical: 'top' },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
