import { router, useLocalSearchParams } from 'expo-router';
import * as nip05 from 'nostr-tools/nip05';
import * as nip19 from 'nostr-tools/nip19';
import type { NostrEvent } from 'nostr-tools/pure';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { NoteCard } from '@/components/NoteCard';
import { LiveSection, PodcastSection, RunSection } from '@/components/DiscoverSections';
import { NewsSection } from '@/components/NewsSection';
import { ErrorText, Header, Input, Mono, Screen, SectionLabel, Segmented } from '@/components/ui';
import { pool } from '@/nostr/pool';
import { displayName, rememberProfile, useProfile } from '@/nostr/profiles';
import { SEARCH_RELAYS } from '@/nostr/relays';
import { shortNpub } from '@/nostr/keys';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

function Person({ pubkey }: { pubkey: string }) {
  const styles = useStyles();
  const profile = useProfile(pubkey);
  return (
    <Pressable style={styles.person} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}>
      <Avatar pubkey={pubkey} size={40} />
      <View style={styles.personText}>
        <Text style={styles.name} numberOfLines={1}>
          {displayName(profile, shortNpub(pubkey))}
        </Text>
        {profile?.nip05 ? <Text style={styles.nip05}>{profile.nip05}</Text> : null}
      </View>
    </Pressable>
  );
}

function SearchSection() {
  const styles = useStyles();
  const t = useT();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [people, setPeople] = useState<string[] | null>(null);
  const [notes, setNotes] = useState<NostrEvent[]>([]);

  const run = async () => {
    const q = query.trim().replace(/^nostr:/, '');
    if (!q) return;
    setError('');
    // Direct jumps: bech32 ids, hex keys, NIP-05 addresses, hashtags.
    try {
      if (/^(npub|nprofile|note|nevent)1/.test(q)) {
        const d = nip19.decode(q);
        if (d.type === 'npub') return router.push({ pathname: '/profile/[pubkey]', params: { pubkey: d.data } });
        if (d.type === 'nprofile') return router.push({ pathname: '/profile/[pubkey]', params: { pubkey: d.data.pubkey } });
        if (d.type === 'note') return router.push({ pathname: '/note/[id]', params: { id: d.data } });
        if (d.type === 'nevent') return router.push({ pathname: '/note/[id]', params: { id: d.data.id } });
      }
    } catch {
      return setError(t('search.nothing'));
    }
    if (/^[0-9a-f]{64}$/i.test(q)) return router.push({ pathname: '/profile/[pubkey]', params: { pubkey: q.toLowerCase() } });
    if (/^#\S+$/.test(q)) return router.push({ pathname: '/tag/[tag]', params: { tag: q.slice(1).toLowerCase() } });
    setBusy(true);
    setPeople(null);
    setNotes([]);
    try {
      if (/^[^\s@]*@[^\s@]+\.[^\s@]+$/.test(q)) {
        const p = await nip05.queryProfile(q.startsWith('@') ? q.slice(1) : q);
        if (p) return router.push({ pathname: '/profile/[pubkey]', params: { pubkey: p.pubkey } });
        return setError(t('search.nothing'));
      }
      // Full-text search on search relays (NIP-50).
      const [profiles, found] = await Promise.all([
        pool.querySync(SEARCH_RELAYS, { kinds: [0], search: q, limit: 10 }, { maxWait: 6000 }),
        pool.querySync(SEARCH_RELAYS, { kinds: [1], search: q, limit: 30 }, { maxWait: 6000 }),
      ]);
      profiles.forEach((p) => rememberProfile(p));
      setPeople([...new Set(profiles.map((p) => p.pubkey))]);
      const seen = new Set<string>();
      setNotes(found.filter((n) => !seen.has(n.id) && seen.add(n.id)).sort((a, b) => b.created_at - a.created_at));
    } catch (e) {
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.fill}>
      <View style={styles.top}>
        <Input value={query} onChangeText={setQuery} placeholder={t('search.placeholder')} onSubmitEditing={run} returnKeyType="search" />
        <ErrorText>{error}</ErrorText>
      </View>
      <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled">
        {busy ? <Mono style={styles.help}>{t('search.searching')}</Mono> : null}
        {people === null && !busy ? <Mono style={styles.help}>{t('search.help')}</Mono> : null}
        {people && people.length ? (
          <>
            <SectionLabel icon="people" style={styles.section}>{t('search.people')}</SectionLabel>
            {people.map((pk) => (
              <Person key={pk} pubkey={pk} />
            ))}
          </>
        ) : null}
        {notes.length ? (
          <>
            <SectionLabel icon="notes" style={styles.section}>{t('search.notes')}</SectionLabel>
            {notes.map((n) => (
              <NoteCard key={n.id} event={n} />
            ))}
          </>
        ) : null}
        {people && !people.length && !notes.length && !busy ? <Mono style={styles.help}>{t('search.nothing')}</Mono> : null}
      </ScrollView>
    </View>
  );
}

type Section = 'search' | 'news' | 'live' | 'podcasts' | 'running';
const SECTIONS: Section[] = ['search', 'news', 'live', 'podcasts', 'running'];

/** Discover tab: search plus live streams, podcasts and workouts. */
export default function Discover() {
  const styles = useStyles();
  const t = useT();
  const [section, setSection] = useState<Section>('search');
  // The side menu opens a section directly (?section=live&at=…); `at` makes a repeat tap count again.
  const params = useLocalSearchParams<{ section?: string; at?: string }>();
  const wanted = SECTIONS.includes(params.section as Section) ? (params.section as Section) : null;
  const [handled, setHandled] = useState('');
  const request = wanted ? `${wanted}:${params.at ?? ''}` : '';
  if (request && request !== handled) {
    setHandled(request);
    setSection(wanted!);
  }
  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header title={t('tab.discover')} back={false} />
        <Segmented<Section>
          options={[
            { value: 'search', label: t('tab.search') },
            { value: 'news', label: t('news.tab') },
            { value: 'live', label: t('discover.live') },
            { value: 'podcasts', label: t('discover.podcasts') },
            { value: 'running', label: t('discover.running') },
          ]}
          value={section}
          onChange={setSection}
        />
      </View>
      {section === 'search' ? <SearchSection /> : null}
      {section === 'news' ? <NewsSection /> : null}
      {section === 'live' ? <LiveSection /> : null}
      {section === 'podcasts' ? <PodcastSection /> : null}
      {section === 'running' ? <RunSection /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md, gap: space.sm },
    fill: { flex: 1 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18, padding: space.md },
    section: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.xs },
    person: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10 },
    personText: { flex: 1 },
    name: { color: colors.text, fontSize: 15, fontWeight: '700' },
    nip05: { color: colors.accent, fontSize: 12 },
  }),
);
