import { NetImage as Image } from '@/components/NetImage';
import { router } from 'expo-router';
import * as nip19 from 'nostr-tools/nip19';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { relativeTime } from '@/lib/time';
import { formatTime, useAudio } from '@/media/audio';
import { useAccount } from '@/nostr/account';
import { type Episode, type LiveStream, parseEpisode, parseLive, parseWorkout, useQuery, type Workout } from '@/nostr/discover';
import { shortNpub } from '@/nostr/keys';
import { uniq } from '@/nostr/pool';
import { displayName, useProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS, LIVE_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { Avatar } from './Avatar';
import { Feed } from './Feed';
import { rememberLive } from './live-cache';
import { PullToRefresh, systemRefresh } from './PullToRefresh';
import { Chips, Mono } from './ui';

const nowSeconds = () => Math.floor(Date.now() / 1000);

/* ------------------------------------------------------------------ */
/* Live                                                                */
/* ------------------------------------------------------------------ */

export function LiveSection() {
  const styles = useStyles();
  const { t } = usePreferences();
  // Live events are refreshed by their services all the time: a day back is plenty.
  const [since] = useState(() => nowSeconds() - 86400);
  const filters = useMemo(() => [{ kinds: [30311], since, limit: 80 }], [since]);
  const { events, loading, reload } = useQuery(filters, LIVE_RELAYS);
  const { live, planned } = useMemo(() => {
    const now = nowSeconds();
    const all = events.map(parseLive).filter((x): x is LiveStream => !!x);
    // "live" events that were not updated for hours are leftovers of ended streams.
    const live = all.filter((s) => s.status === 'live' && s.stream && now - s.event.created_at < 4 * 3600).sort((a, b) => (b.viewers ?? 0) - (a.viewers ?? 0));
    const planned = all.filter((s) => s.status === 'planned' && (s.starts ?? 0) > now).sort((a, b) => (a.starts ?? 0) - (b.starts ?? 0));
    return { live, planned };
  }, [events]);

  const data = [...live, ...planned];
  return (
    <PullToRefresh onRefresh={reload} busy={loading}>
      <FlatList
        data={data}
        keyExtractor={(s) => s.address}
        contentContainerStyle={styles.list}
        refreshControl={systemRefresh(reload)}
        ListHeaderComponent={<Mono style={styles.help}>{t('discover.liveHelp')}</Mono>}
        ListEmptyComponent={<Text style={styles.empty}>{loading ? '…' : t('discover.liveEmpty')}</Text>}
        renderItem={({ item }) => <LiveCard stream={item} />}
      />
    </PullToRefresh>
  );
}

function LiveCard({ stream }: { stream: LiveStream }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const host = useProfile(stream.host);
  const open = () => {
    rememberLive(stream);
    const [, pubkey, identifier] = stream.address.split(':');
    router.push({ pathname: '/live/[naddr]', params: { naddr: nip19.naddrEncode({ kind: 30311, pubkey, identifier, relays: LIVE_RELAYS.slice(0, 2) }) } });
  };
  return (
    <Pressable style={styles.liveCard} onPress={open}>
      <View style={styles.liveImageWrap}>
        {stream.image ? <Image source={{ uri: stream.image }} style={styles.fill} contentFit="cover" cachePolicy="memory-disk" /> : null}
        <View style={[styles.badge, stream.status === 'live' ? styles.badgeLive : styles.badgePlanned]}>
          <Text style={styles.badgeText}>{stream.status === 'live' ? `● ${t('discover.live')}` : t('discover.planned')}</Text>
        </View>
        {stream.status === 'live' && stream.viewers !== null ? (
          <View style={styles.viewers}>
            <Text style={styles.badgeText}>{`👁 ${stream.viewers}`}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.liveInfo}>
        <Avatar pubkey={stream.host} size={36} />
        <View style={styles.grow}>
          <Text style={styles.title} numberOfLines={2}>
            {stream.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {displayName(host, shortNpub(stream.host))}
            {stream.status === 'planned' && stream.starts ? ` · ${relativeTime(stream.starts, lang)}` : ''}
            {stream.hashtags.length ? ` · ${stream.hashtags.slice(0, 3).map((h) => `#${h}`).join(' ')}` : ''}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Podcasts                                                            */
/* ------------------------------------------------------------------ */

type PodKind = 'episodes' | 'music' | 'notes';
const PODCAST_TAGS = ['podcast', 'podcasts', 'podcasting', 'podcasting20', 'pc20', 'fountain', 'podcaststr'];

export function PodcastSection() {
  const styles = useStyles();
  const { t } = usePreferences();
  const { readRelays } = useAccount();
  const [kind, setKind] = useState<PodKind>('episodes');
  // Podcast episodes are mostly on these; more relays only means more events to check.
  const relays = useMemo(() => uniq(['wss://relay.primal.net', ...BOOTSTRAP_RELAYS.slice(0, 2), ...readRelays.slice(0, 1)]), [readRelays]);
  const filters = useMemo(
    () => (kind === 'notes' ? null : kind === 'music' ? [{ kinds: [31337], limit: 50 }] : [{ kinds: [54, 30054, 30055], limit: 80 }]),
    [kind],
  );
  const { events, loading, reload } = useQuery(filters, relays);
  const episodes = useMemo(
    () =>
      events
        .map(parseEpisode)
        .filter((x): x is Episode => !!x)
        .sort((a, b) => b.published - a.published)
        // A daily show would fill the whole list: the newest few per show.
        .filter(((perShow: Map<string, number>) => (e: Episode) => {
          const n = (perShow.get(e.event.pubkey) ?? 0) + 1;
          perShow.set(e.event.pubkey, n);
          return n <= 4;
        })(new Map())),
    [events],
  );
  const noteFilter = useMemo(() => ({ kinds: [1], '#t': PODCAST_TAGS }), []);

  const chips = (
    <View style={styles.chipsRow}>
      <Chips<PodKind>
        options={[
          { value: 'episodes', label: t('discover.episodes') },
          { value: 'music', label: t('discover.music') },
          { value: 'notes', label: '#podcast' },
        ]}
        value={kind}
        onChange={setKind}
      />
    </View>
  );

  if (kind === 'notes') {
    return (
      <View style={styles.fill}>
        {chips}
        <Feed filter={noteFilter} relays={relays} />
      </View>
    );
  }
  return (
    <View style={styles.fill}>
      {chips}
      <PullToRefresh onRefresh={reload} busy={loading}>
        <FlatList
          data={episodes}
          keyExtractor={(e) => e.event.id}
          contentContainerStyle={styles.list}
          refreshControl={systemRefresh(reload)}
          ListEmptyComponent={<Text style={styles.empty}>{loading ? '…' : t('discover.podcastEmpty')}</Text>}
          renderItem={({ item }) => <EpisodeRow episode={item} />}
        />
      </PullToRefresh>
    </View>
  );
}

function EpisodeRow({ episode }: { episode: Episode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { lang } = usePreferences();
  const author = useProfile(episode.event.pubkey);
  const { track, status, play, toggle } = useAudio();
  const [open, setOpen] = useState(false);
  const current = track?.url === episode.audio;
  const show = episode.artist || displayName(author, shortNpub(episode.event.pubkey));
  const artwork = episode.image || author?.picture;
  return (
    <View style={[styles.episode, current && { borderColor: colors.primary }]}>
      <Pressable style={styles.episodeHead} onPress={() => setOpen(!open)}>
        {artwork ? <Image source={{ uri: artwork }} style={styles.art} cachePolicy="memory-disk" /> : <View style={[styles.art, { backgroundColor: colors.border }]} />}
        <View style={styles.grow}>
          <Text style={styles.title} numberOfLines={open ? undefined : 2}>
            {episode.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {show}
            {episode.duration ? ` · ${formatTime(episode.duration)}` : ''}
            {` · ${relativeTime(episode.published, lang)}`}
          </Text>
        </View>
        <Pressable
          style={[styles.playBtn, { backgroundColor: colors.primary }]}
          onPress={() => (current ? toggle() : play({ url: episode.audio, title: episode.title, artist: show, artwork: artwork || undefined }))}
          accessibilityLabel={current && status.playing ? 'Pause' : 'Play'}>
          <Text style={[styles.playText, { color: colors.onPrimary }]}>{current && status.playing ? '❚❚' : '▶'}</Text>
        </Pressable>
      </Pressable>
      {open && episode.description ? (
        <Text style={styles.description} selectable>
          {episode.description}
        </Text>
      ) : null}
      {open ? (
        <Pressable onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: episode.event.pubkey } })}>
          <Text style={[styles.meta, { color: colors.primary }]}>{show} →</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Running and other workouts                                          */
/* ------------------------------------------------------------------ */

type RunFilter = 'all' | 'running' | 'walking' | 'cycling' | 'circle';
const RUN_RELAYS = ['wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.nostr.net', 'wss://offchain.pub'];
const SPORT_ICON: Record<string, string> = {
  running: '🏃',
  run: '🏃',
  walking: '🚶',
  walk: '🚶',
  hiking: '🥾',
  cycling: '🚴',
  cycle: '🚴',
  biking: '🚴',
  swimming: '🏊',
  strength: '🏋️',
  yoga: '🧘',
  meditation: '🧘',
  rowing: '🚣',
};

export function RunSection() {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const { follows } = useAccount();
  const [filter, setFilter] = useState<RunFilter>('all');
  // Every event is signature-checked on the phone: ask for what the list shows.
  const filters = useMemo(() => [{ kinds: [1301], limit: 120 }], []);
  const { events, loading, reload } = useQuery(filters, RUN_RELAYS.slice(0, 3));
  const workouts = useMemo(() => {
    const all = events
      .map(parseWorkout)
      .filter((x): x is Workout => !!x)
      // Leave out empty records (0 km and no time).
      .filter((w) => w.distance || w.seconds)
      .sort((a, b) => b.started - a.started);
    const set = new Set(follows);
    return all.filter((w) => {
      if (filter === 'circle') return set.has(w.event.pubkey);
      if (filter === 'running') return /run/.test(w.exercise);
      if (filter === 'walking') return /walk|hik/.test(w.exercise);
      if (filter === 'cycling') return /cycl|bik/.test(w.exercise);
      return true;
    });
  }, [events, filter, follows]);

  // This week's kilometres of the shown workouts.
  const weekKm = useMemo(() => {
    const from = nowSeconds() - 7 * 86400;
    return workouts
      .filter((w) => w.started >= from && w.distance)
      .reduce((s, w) => s + (w.distance!.unit.startsWith('mi') ? w.distance!.value * 1.609 : w.distance!.unit === 'm' ? w.distance!.value / 1000 : w.distance!.value), 0);
  }, [workouts]);

  return (
    <View style={styles.fill}>
      <View style={styles.chipsRow}>
        <Chips<RunFilter>
          options={[
            { value: 'all', label: t('discover.runAll') },
            { value: 'running', label: `🏃 ${t('discover.running')}` },
            { value: 'walking', label: `🚶 ${t('discover.walking')}` },
            { value: 'cycling', label: `🚴 ${t('discover.cycling')}` },
            { value: 'circle', label: t('home.following') },
          ]}
          value={filter}
          onChange={setFilter}
        />
      </View>
      <PullToRefresh onRefresh={reload} busy={loading}>
        <FlatList
          data={workouts}
          keyExtractor={(w) => w.event.id}
          contentContainerStyle={styles.list}
          refreshControl={systemRefresh(reload)}
          ListHeaderComponent={
            weekKm > 0 ? (
              <Mono style={styles.help}>{t('discover.weekKm', { km: weekKm.toLocaleString(lang, { maximumFractionDigits: 1 }), count: workouts.length })}</Mono>
            ) : undefined
          }
          ListEmptyComponent={<Text style={styles.empty}>{loading ? '…' : t('discover.runEmpty')}</Text>}
          renderItem={({ item }) => <WorkoutCard workout={item} />}
        />
      </PullToRefresh>
    </View>
  );
}

function pace(w: Workout): string | null {
  if (!w.distance || !w.seconds) return null;
  const km = w.distance.unit.startsWith('mi') ? w.distance.value * 1.609 : w.distance.unit === 'm' ? w.distance.value / 1000 : w.distance.value;
  if (km < 0.1) return null;
  const perKm = w.seconds / km;
  return `${Math.floor(perKm / 60)}:${Math.round(perKm % 60)
    .toString()
    .padStart(2, '0')} /km`;
}

function WorkoutCard({ workout: w }: { workout: Workout }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const author = useProfile(w.event.pubkey);
  const p = /run|walk|hik/.test(w.exercise) ? pace(w) : null;
  const stats = [
    w.distance ? { k: t('discover.distance'), v: `${w.distance.value.toLocaleString(lang, { maximumFractionDigits: 2 })} ${w.distance.unit}` } : null,
    w.duration ? { k: t('discover.time'), v: w.duration.replace(/^00:/, '') } : null,
    p ? { k: t('discover.pace'), v: p } : null,
    w.calories ? { k: 'kcal', v: String(w.calories) } : null,
    w.elevation ? { k: '↗', v: `${w.elevation.value} ${w.elevation.unit}` } : null,
  ].filter((x): x is { k: string; v: string } => !!x);
  return (
    <View style={styles.workout}>
      <Pressable style={styles.workoutHead} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: w.event.pubkey } })}>
        <Avatar pubkey={w.event.pubkey} size={36} />
        <View style={styles.grow}>
          <Text style={styles.title} numberOfLines={1}>
            {displayName(author, shortNpub(w.event.pubkey))}
          </Text>
          <Text style={styles.meta}>{relativeTime(w.started, lang)}</Text>
        </View>
        <Text style={styles.sport}>{SPORT_ICON[w.exercise] ?? '💪'}</Text>
      </Pressable>
      <Text style={[styles.workoutTitle, { color: colors.text }]}>{w.title}</Text>
      <View style={styles.stats}>
        {stats.map((s) => (
          <View key={s.k} style={styles.stat}>
            <Text style={[styles.statValue, { color: colors.primary }]}>{s.v}</Text>
            <Text style={styles.statKey}>{s.k}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    grow: { flex: 1 },
    list: { padding: space.md, gap: space.md, paddingBottom: space.xl * 2 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    empty: { color: colors.textDim, textAlign: 'center', padding: space.xl },
    chipsRow: { paddingHorizontal: space.md, paddingTop: space.sm },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
    meta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, marginTop: 2 },
    liveCard: { borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    liveImageWrap: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000000' },
    badge: { position: 'absolute', top: 10, left: 10, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
    badgeLive: { backgroundColor: '#E5243B' },
    badgePlanned: { backgroundColor: 'rgba(0,0,0,0.65)' },
    viewers: { position: 'absolute', top: 10, right: 10, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(0,0,0,0.65)' },
    badgeText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 12 },
    liveInfo: { flexDirection: 'row', gap: space.sm + 2, padding: space.sm + 4, alignItems: 'center' },
    episode: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: space.sm + 2, gap: space.sm, backgroundColor: colors.surface },
    episodeHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2 },
    art: { width: 56, height: 56, borderRadius: 10 },
    playBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    playText: { fontSize: 15, fontFamily: fonts.bold },
    description: { color: colors.text, fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
    workout: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: space.md, gap: space.sm, backgroundColor: colors.surface },
    workoutHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 2 },
    sport: { fontSize: 28 },
    workoutTitle: { fontFamily: fonts.bold, fontSize: 17 },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    stat: { minWidth: 70 },
    statValue: { fontFamily: fonts.bold, fontSize: 18 },
    statKey: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 11 },
  }),
);
