import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText, Header, Input, Mono, Screen } from '@/components/ui';
import { type RelayEntry, useAccount } from '@/nostr/account';
import { pool } from '@/nostr/pool';
import { getRelayInfo, NIP_NAMES, type RelayInfo } from '@/nostr/relay-info';
import { normalizeRelay, SUGGESTED_RELAYS } from '@/nostr/relays';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

/** Name, ping and NIP-11 details of one relay, under its row. */
function RelayDetails({ url }: { url: string }) {
  const styles = useStyles();
  const t = useT();
  const [info, setInfo] = useState<{ url: string; data: RelayInfo | null } | null>(null);
  useEffect(() => {
    let alive = true;
    getRelayInfo(url).then((data) => alive && setInfo({ url, data }));
    return () => {
      alive = false;
    };
  }, [url]);
  if (!info || info.url !== url) return <Mono style={styles.detail}>…</Mono>;
  const d = info.data;
  if (!d) return <Mono style={styles.detail}>{t('relays.noInfo')}</Mono>;
  const nips = (d.supported_nips ?? []).filter((n) => NIP_NAMES[n]).map((n) => `${NIP_NAMES[n]} (${n})`);
  const flags = [
    d.limitation?.payment_required ? t('relays.paid') : null,
    d.limitation?.auth_required ? t('relays.auth') : null,
    d.limitation?.restricted_writes ? t('relays.restricted') : null,
  ].filter(Boolean);
  return (
    <View style={styles.details}>
      <Text style={styles.detailName}>
        {d.name || url.replace('wss://', '')}
        <Text style={styles.ping}>{`  ${d.ms} ms`}</Text>
      </Text>
      {d.description ? (
        <Text style={styles.detail} numberOfLines={4}>
          {d.description}
        </Text>
      ) : null}
      {flags.length ? <Text style={styles.flagsText}>{flags.join(' · ')}</Text> : null}
      {d.software ? (
        <Mono style={styles.detail} numberOfLines={1}>
          {`${d.software.replace(/^https?:\/\/(github\.com\/)?/, '')}${d.version ? ` ${d.version}` : ''}`}
        </Mono>
      ) : null}
      {nips.length ? <Mono style={styles.detail}>{nips.join(', ')}</Mono> : null}
      {d.contact ? <Mono style={styles.detail}>{d.contact}</Mono> : null}
    </View>
  );
}

export default function Relays() {
  const styles = useStyles();
  const t = useT();
  const { relayList, saveRelays, canSign, followsLoaded, readRelays } = useAccount();
  const [draft, setDraft] = useState<RelayEntry[] | null>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Until the user edits, show the published list (or the defaults in use).
  const list = draft ?? (relayList.length ? relayList : readRelays.map((url) => ({ url, read: true, write: true })));
  const status = pool.listConnectionStatus();

  const change = (next: RelayEntry[]) => {
    setDraft(next);
    setSaved(false);
  };
  const toggle = (url: string, key: 'read' | 'write') =>
    change(list.map((r) => (r.url === url ? { ...r, [key]: !r[key] } : r)));
  const add = () => {
    const url = normalizeRelay(input.startsWith('ws') ? input : `wss://${input}`);
    if (!url) return setError(t('relays.invalid'));
    setError('');
    setInput('');
    if (!list.some((r) => r.url === url)) change([...list, { url, read: true, write: true }]);
  };
  const save = async () => {
    setBusy(true);
    try {
      await saveRelays(list);
      setDraft(null);
      setSaved(true);
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll>
      <Header title={t('relays.title')} />
      <Mono style={styles.help}>{t('relays.help')}</Mono>
      {!relayList.length ? <Mono style={styles.help}>{t('relays.fallback')}</Mono> : null}
      {list.map((r) => (
        <View key={r.url}>
        <View style={styles.row}>
          <Text style={[styles.dot, status.get(r.url + '/') || status.get(r.url) ? styles.on : null]}>●</Text>
          <Pressable style={styles.url} onPress={() => setOpen(open === r.url ? null : r.url)} accessibilityHint={t('relays.detailsHint')}>
            <Mono style={styles.urlText} numberOfLines={1}>
              {`${open === r.url ? '▾' : '▸'} ${r.url.replace('wss://', '')}`}
            </Mono>
          </Pressable>
          {(['read', 'write'] as const).map((key) => (
            <Pressable key={key} onPress={() => toggle(r.url, key)} hitSlop={6}>
              <Mono style={[styles.flag, r[key] && styles.flagOn]}>{t(key === 'read' ? 'relays.read' : 'relays.write')}</Mono>
            </Pressable>
          ))}
          <Pressable onPress={() => change(list.filter((x) => x.url !== r.url))} hitSlop={8}>
            <Text style={styles.remove}>✕</Text>
          </Pressable>
        </View>
        {open === r.url ? <RelayDetails url={r.url} /> : null}
        </View>
      ))}
      <View style={styles.addRow}>
        <View style={styles.fill}>
          <Input value={input} onChangeText={setInput} placeholder="wss://relay.example.com" keyboardType="url" onSubmitEditing={add} />
        </View>
        <Button label={t('relays.add')} variant="ghost" onPress={add} disabled={!input.trim()} />
      </View>
      <ErrorText>{error}</ErrorText>
      {SUGGESTED_RELAYS.some((u) => !list.some((r) => r.url === u)) ? (
        <>
          <Mono style={styles.help}>{t('relays.suggested')}</Mono>
          <View style={styles.suggestions}>
            {SUGGESTED_RELAYS.filter((u) => !list.some((r) => r.url === u)).map((u) => (
              <Pressable key={u} style={styles.suggestion} onPress={() => change([...list, { url: u, read: true, write: true }])}>
                <Mono style={styles.suggestionText}>{`+ ${u.replace('wss://', '')}`}</Mono>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {canSign ? (
        <Button
          label={saved ? t('relays.saved') : t('relays.save')}
          onPress={save}
          loading={busy}
          disabled={!draft || !followsLoaded || !list.some((r) => r.write)}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    dot: { color: colors.textFaint, fontSize: 10 },
    on: { color: colors.success },
    url: { flex: 1 },
    urlText: { fontSize: 13 },
    details: { paddingLeft: 18, paddingVertical: 6, gap: 3, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    detailName: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    ping: { color: colors.success, fontFamily: fonts.medium, fontSize: 12 },
    detail: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
    flagsText: { color: colors.accent, fontFamily: fonts.medium, fontSize: 12 },
    suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    suggestion: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
    suggestionText: { fontSize: 12, color: colors.text },
    flag: { fontSize: 11, color: colors.textFaint, fontFamily: fonts.medium, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 6, paddingVertical: 3 },
    flagOn: { color: colors.accent, borderColor: colors.accent },
    remove: { color: colors.textDim, fontSize: 14, paddingHorizontal: 4 },
    addRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
    fill: { flex: 1 },
  }),
);
