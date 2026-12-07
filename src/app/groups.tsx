import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { GroupRow, openGroup } from '@/components/GroupList';
import { Button, Chips, Header, Input, Mono, Screen, Spinner } from '@/components/ui';
import { useAccount } from '@/nostr/account';
import { useGroupAuth } from '@/nostr/group-auth';
import { groupKey, parseGroupCode, relayHost, SUGGESTED_GROUP_RELAYS, useRelayGroups } from '@/nostr/groups';
import { normalizeRelay } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

/** Browse the groups of one relay, channels indented under their group. */
export default function DiscoverGroups() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { groups: mine } = useAccount();
  const onauth = useGroupAuth();
  // Relays of my groups first, then the suggestions.
  const relays = [...new Set([...mine.map((g) => g.relay), ...SUGGESTED_GROUP_RELAYS])];
  const [relay, setRelay] = useState(relays[0]);
  const [input, setInput] = useState('');
  const { groups, loading, refused, failed } = useRelayGroups(relay, onauth);

  const go = () => {
    const code = parseGroupCode(input);
    if (code) return openGroup(code);
    const url = normalizeRelay(/^wss?:\/\//.test(input.trim()) ? input : `wss://${input.trim()}`);
    if (url) {
      setRelay(url);
      setInput('');
    }
  };

  const options = [...new Set([...relays, relay])].map((r) => ({ value: r, label: relayHost(r) }));
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={t('groups.discover')} busy={loading} />
        <Chips options={options} value={relay} onChange={setRelay} />
        <View style={styles.inputRow}>
          <View style={styles.fill}>
            <Input value={input} onChangeText={setInput} placeholder={t('groups.relayPlaceholder')} autoCapitalize="none" autoCorrect={false} onSubmitEditing={go} />
          </View>
          <Button label={t('groups.open')} variant="secondary" onPress={go} disabled={!input.trim()} />
        </View>
      </View>
      <FlatList
        style={styles.fill}
        data={groups}
        keyExtractor={(g) => groupKey(g.meta)}
        renderItem={({ item }) => <GroupRow group={item.meta} meta={item.meta} depth={item.depth} />}
        ListEmptyComponent={
          loading ? <Spinner size={56} style={styles.loading} /> : <Mono style={styles.help}>{refused ? t('groups.refused') : failed ? t('groups.relayFailed') : t('groups.noneOnRelay')}</Mono>
        }
        ListFooterComponent={<Mono style={styles.note}>{t('groups.authNote')}</Mono>}
      />
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md, gap: space.sm, paddingBottom: space.sm },
    fill: { flex: 1 },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    loading: { paddingTop: 80 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18, padding: space.md },
    note: { color: colors.textFaint, fontSize: 11, lineHeight: 16, padding: space.md },
  }),
);
