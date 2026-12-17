import * as Clipboard from 'expo-clipboard';
import { NetImage as Image } from '@/components/NetImage';
import { router } from 'expo-router';
import { openLink } from '@/lib/open-link';
import * as nip19 from 'nostr-tools/nip19';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { relativeTime } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { npubOf, shortNpub } from '@/nostr/keys';
import { pool, uniq } from '@/nostr/pool';
import { NETWORK_MAX, useFollowedByNetwork, useFollowerCount, useLastSeen, useNip05Verified } from '@/nostr/profile-extras';
import { compact } from '@/nostr/stats';
import { displayName, refreshProfile, useProfile } from '@/nostr/profiles';
import { BOOTSTRAP_RELAYS, INDEXER_RELAYS } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { useStatusBarStyle } from '@/status-bar';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { taprootAddress } from '@/wallet/onchain';
import { canZap } from '@/zap/zap';

import { Avatar } from './Avatar';
import { Feed } from './Feed';
import { NoteContent } from './NoteContent';
import { OnchainPaySheet } from './OnchainWallet';
import { QrCode } from './QrCode';
import { Sheet } from './Sheet';
import { Button, Mono, Screen } from './ui';
import { ZapSheet } from './ZapSheet';

/** How many accounts this pubkey follows (its newest kind 3). */
function useFollowingCount(pubkey: string | undefined) {
  const [count, setCount] = useState<{ pubkey: string; n: number } | null>(null);
  useEffect(() => {
    if (!pubkey) return;
    let alive = true;
    pool.get(uniq([...INDEXER_RELAYS, ...BOOTSTRAP_RELAYS]), { kinds: [3], authors: [pubkey] }, { maxWait: 5000 }).then((e) => {
      if (alive && e) setCount({ pubkey, n: e.tags.filter((t) => t[0] === 'p').length });
    });
    return () => {
      alive = false;
    };
  }, [pubkey]);
  return count && count.pubkey === pubkey ? count.n : null;
}

type Tab = 'notes' | 'replies' | 'gallery';

/** Small line icons in a 24 box. */
const GLYPHS = {
  back: 'M15 5 L8 12 L15 19',
  more: 'M12 5.5 v0.01 M12 12 v0.01 M12 18.5 v0.01',
  mail: 'M3.5 6.5 H20.5 V18 H3.5 Z M4 7 L12 13 L20 7',
  list: 'M8 7 H20 M8 12 H20 M8 17 H20 M4 7 v0.01 M4 12 v0.01 M4 17 v0.01',
  copy: 'M8 8 H19 V19 H8 Z M5 15 V5 H15',
  qr: 'M4 4 H10 V10 H4 Z M14 4 H20 V10 H14 Z M4 14 H10 V20 H4 Z M14 14 H16 M20 14 V16 M14 18 V20 H20 V18',
  gear: 'M12 9 A3 3 0 1 0 12.01 9 M12 3 V5 M12 19 V21 M3 12 H5 M19 12 H21 M5.6 5.6 L7 7 M17 17 L18.4 18.4 M5.6 18.4 L7 17 M17 7 L18.4 5.6',
  shield: 'M12 3 L19 6 V11 C19 15.5 16 19 12 21 C8 19 5 15.5 5 11 V6 Z',
  check: 'M12 3 A9 9 0 1 0 12.01 3 M8 12 L11 15 L16 9',
  bolt: 'M13 3 L5 13 H11 L10 21 L19 10 H13 Z',
  link: 'M10 14 L14 10 M8.5 11.5 L6.5 13.5 A3 3 0 0 0 10.5 17.5 L12.5 15.5 M15.5 12.5 L17.5 10.5 A3 3 0 0 0 13.5 6.5 L11.5 8.5',
} as const;

function Glyph({ name, color, size = 20, fill }: { name: keyof typeof GLYPHS; color: string; size?: number; fill?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={fill ?? 'none'} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={GLYPHS[name]} />
    </Svg>
  );
}

/** A profile: banner, picture, actions, keys, addresses, bio, then notes / replies / pictures. `tab` = your own ("me"). */
export function ProfileView({ pubkey, tab = false }: { pubkey: string; tab?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const insets = useSafeAreaInsets();
  const profile = useProfile(pubkey);
  // The banner runs under the status bar: light icons plus a scrim keep them
  // readable whatever the banner shows.
  useStatusBarStyle(profile?.banner && insets.top > 0 ? 'light' : null);
  const { account, canSign, hasKey, follows, followsLoaded, setFollowing, muted, setMuted, readRelays } = useAccount();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'zap' | 'qr' | 'menu' | 'onchain' | 'pay' | null>(null);
  const [section, setSection] = useState<Tab>('notes');
  const relays = useMemo(() => uniq([...readRelays, ...BOOTSTRAP_RELAYS]), [readRelays]);
  const filter = useMemo(() => (pubkey ? { kinds: section === 'notes' ? [1, 6] : [1], authors: [pubkey] } : null), [pubkey, section]);
  const following = follows.includes(pubkey);
  const isMuted = muted.includes(pubkey);
  const me = pubkey === account?.pubkey;
  const followingCount = useFollowingCount(pubkey);
  const followerCount = useFollowerCount(pubkey);
  const network = useFollowedByNetwork(pubkey, me ? [] : follows, readRelays);
  const lastSeen = useLastSeen(pubkey, readRelays);
  const verified = useNip05Verified(profile?.nip05, pubkey);
  const npub = npubOf(pubkey);
  const nprofile = useMemo(() => nip19.nprofileEncode({ pubkey, relays: readRelays.slice(0, 2) }), [pubkey, readRelays]);
  const onchainAddress = useMemo(() => taprootAddress(pubkey), [pubkey]);
  // The site of the profile, shown short: "lebenaufbitcoin.space".
  const website = profile?.website?.trim();

  useEffect(() => {
    if (pubkey) refreshProfile(pubkey);
  }, [pubkey]);

  const copy = async (what: string, value: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(what);
    setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500);
  };

  const toggleFollow = async () => {
    setBusy(true);
    try {
      await setFollowing(pubkey, !following);
    } finally {
      setBusy(false);
    }
  };

  const shortKey = (k: string) => `${k.slice(0, 14)}…${k.slice(-8)}`;

  // Who follows who: the lists behind the numbers.
  const openFollows = (kind: 'following' | 'followers') => {
    router.push({ pathname: '/follows/[pubkey]', params: { pubkey, list: kind } });
  };

  const header = (
    <View>
      <View style={styles.bannerWrap}>
        {profile?.banner ? (
          <Image cachePolicy="memory-disk" source={{ uri: profile.banner }} style={styles.banner} contentFit="cover" />
        ) : (
          <View style={[styles.banner, { backgroundColor: colors.surface }]} />
        )}
        {profile?.banner && insets.top > 0 ? (
          <View style={styles.scrim} pointerEvents="none">
            <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.45 }]} />
            <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.3 }]} />
            <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.18 }]} />
          </View>
        ) : null}
      </View>
      <View style={styles.info}>
        <View style={styles.avatarRow}>
          <View style={styles.avatarRing}>
            <Avatar pubkey={pubkey} size={104} />
            {network && network.length > 0 ? (
              <View style={[styles.trust, { backgroundColor: colors.primary }]}>
                <Glyph name="shield" color={colors.onPrimary} size={16} />
              </View>
            ) : null}
          </View>
          <View style={styles.actions}>
            {me ? (
              canSign ? (
                <Pressable style={[styles.pill, styles.pillWide]} onPress={() => router.push('/profile-edit')}>
                  <Text style={styles.pillText}>{t('profile.edit')}</Text>
                </Pressable>
              ) : null
            ) : (
              <>
                {canSign ? (
                  <Pressable
                    style={styles.pill}
                    onPress={() => router.push({ pathname: '/chat/[pubkey]', params: { pubkey } })}
                    accessibilityLabel={t('dm.message')}>
                    <Glyph name="mail" color={colors.text} size={22} />
                  </Pressable>
                ) : null}
                {canSign ? (
                  <Pressable
                    style={[styles.pill, styles.pillWide, !following && { backgroundColor: colors.primary }]}
                    onPress={toggleFollow}
                    disabled={!followsLoaded || busy}>
                    <Text style={[styles.pillText, !following && { color: colors.onPrimary }]}>
                      {busy ? '…' : following ? t('profile.unfollow') : t('profile.follow')}
                    </Text>
                  </Pressable>
                ) : null}
              </>
            )}
            <Pressable style={styles.pill} onPress={() => setSheet('menu')} accessibilityLabel={t('profile.more')}>
              <Glyph name="list" color={colors.text} size={22} />
            </Pressable>
          </View>
        </View>

        <Text style={styles.name} selectable>
          {displayName(profile, shortNpub(pubkey))}
        </Text>

        {network && network.length > 0 ? (
          <View style={styles.trustChip}>
            <Glyph name="shield" color={colors.primary} size={15} fill={colors.primary} />
            <Text style={[styles.trustText, { color: colors.primary }]}>{t('profile.inNetwork')}</Text>
            <Text style={styles.trustCount}>· {t('profile.networkCount', { count: network.length >= NETWORK_MAX ? `${NETWORK_MAX}+` : network.length })}</Text>
          </View>
        ) : null}

        <View style={styles.keyRow}>
          <Text style={styles.key} numberOfLines={1}>
            {copied === 'npub' ? t('common.copied') : shortKey(npub)}
          </Text>
          <Pressable hitSlop={8} onPress={() => copy('npub', npub)} accessibilityLabel={t('profile.copyNpub')}>
            <Glyph name="copy" color={colors.textDim} size={17} />
          </Pressable>
        </View>
        <View style={styles.keyRow}>
          <Text style={styles.key} numberOfLines={1}>
            {copied === 'nprofile' ? t('common.copied') : shortKey(nprofile)}
          </Text>
          <Pressable hitSlop={8} onPress={() => copy('nprofile', nprofile)} accessibilityLabel={t('profile.copyNprofile')}>
            <Glyph name="copy" color={colors.textDim} size={17} />
          </Pressable>
          <Pressable hitSlop={8} onPress={() => setSheet('qr')} accessibilityLabel={t('profile.qr')}>
            <Glyph name="qr" color={colors.textDim} size={18} />
          </Pressable>
        </View>
        {lastSeen ? <Text style={styles.meta}>{t('profile.lastSeen', { when: relativeTime(lastSeen, lang) })}</Text> : null}
        {profile?.nip05 ? (
          <View style={styles.keyRow}>
            {verified ? <Glyph name="check" color={colors.primary} size={18} /> : null}
            <Text style={[styles.nip05, { color: verified ? colors.primary : colors.textDim }]} numberOfLines={1}>
              {profile.nip05.replace(/^_@/, '')}
            </Text>
          </View>
        ) : null}

        <View style={styles.chips}>
          {canZap(profile) ? (
            <Pressable
              style={styles.chip}
              onPress={() => (canSign && !me ? setSheet('zap') : copy('ln', profile?.lud16 || profile?.lud06 || ''))}
              accessibilityLabel={t('zap.button')}>
              <Glyph name="bolt" color="#F7931A" size={16} />
              <Text style={styles.chipStrong}>Lightning</Text>
              {profile?.lud16 ? (
                <Text style={styles.chipText} numberOfLines={1}>
                  {copied === 'ln' ? t('common.copied') : profile.lud16}
                </Text>
              ) : null}
            </Pressable>
          ) : null}
          <Pressable style={styles.chip} onPress={() => setSheet('onchain')}>
            <Text style={styles.btc}>₿</Text>
            <Text style={styles.chipStrong}>On-Chain</Text>
          </Pressable>
        </View>

        {profile?.about ? <NoteContent content={profile.about} /> : null}
        {website ? (
          <Pressable
            style={styles.keyRow}
            onPress={() => openLink(/^https?:\/\//.test(website) ? website : `https://${website}`)}>
            <Glyph name="link" color={colors.textDim} size={16} />
            <Text style={styles.website} numberOfLines={1}>
              {website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
            </Text>
          </Pressable>
        ) : null}
        {followingCount !== null || followerCount != null ? (
          <View style={styles.counts}>
            {followingCount !== null ? (
              <Pressable
                style={styles.count}
                onPress={() => openFollows('following')}
                hitSlop={8}
                accessibilityRole="link"
                accessibilityLabel={`${t('profile.following')} ${displayName(profile, shortNpub(pubkey))}`}>
                <Text style={styles.countText}>
                  <Text style={styles.countNumber}>{compact(followingCount)}</Text> {t('profile.following')}
                </Text>
              </Pressable>
            ) : null}
            {followerCount != null ? (
              <Pressable
                style={styles.count}
                onPress={() => openFollows('followers')}
                hitSlop={8}
                accessibilityRole="link"
                accessibilityLabel={`${t('profile.followers')} ${displayName(profile, shortNpub(pubkey))}`}>
                <Text style={styles.countText}>
                  <Text style={styles.countNumber}>{compact(followerCount)}</Text> {t('profile.followers')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {isMuted ? <Mono style={styles.muted}>{t('profile.mutedNote')}</Mono> : null}
      </View>

      <View style={styles.tabs}>
        {(['notes', 'replies', 'gallery'] as Tab[]).map((s) => (
          <Pressable key={s} style={styles.tab} onPress={() => setSection(s)} accessibilityRole="tab" accessibilityState={{ selected: section === s }}>
            <Text style={[styles.tabText, section === s && { color: colors.text }]}>{t(TAB_LABEL[s])}</Text>
            <View style={[styles.tabLine, section === s && { backgroundColor: colors.primary }]} />
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <Screen padded={false} edgeToEdge>
      {/* A muted profile still shows its notes here, on purpose: you opened it. */}
      <Feed
        filter={filter}
        relays={relays}
        header={header}
        showMuted
        tab={tab ? 'me' : undefined}
        hideReplies={section === 'notes'}
        onlyReplies={section === 'replies'}
        gallery={section === 'gallery'}
        emptyText={t(section === 'gallery' ? 'profile.emptyGallery' : section === 'replies' ? 'profile.emptyReplies' : 'profile.emptyNotes')}
      />
      <View style={[styles.floating, { top: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable style={styles.round} onPress={() => router.back()} hitSlop={6} accessibilityLabel={t('common.back')}>
          <Glyph name="back" color="#FFFFFF" size={22} />
        </Pressable>
        <View style={styles.grow} />
        {me ? (
          <Pressable style={styles.round} onPress={() => router.push('/settings')} accessibilityLabel={t('settings.title')}>
            <Glyph name="gear" color="#FFFFFF" size={22} />
          </Pressable>
        ) : null}
        <Pressable style={styles.round} onPress={() => setSheet('menu')} accessibilityLabel={t('profile.more')}>
          <Glyph name="more" color="#FFFFFF" size={24} />
        </Pressable>
      </View>

      {sheet === 'zap' ? <ZapSheet recipient={pubkey} onClose={() => setSheet(null)} /> : null}
      {sheet === 'qr' ? (
        <Sheet title={displayName(profile, shortNpub(pubkey))} onClose={() => setSheet(null)}>
          <View style={styles.qr}>
            <QrCode value={`nostr:${npub}`} size={240} />
          </View>
          <Mono style={styles.center} selectable>
            {npub}
          </Mono>
          <Button label={copied === 'npub' ? t('common.copied') : t('profile.copyNpub')} variant="secondary" onPress={() => copy('npub', npub)} />
        </Sheet>
      ) : null}
      {sheet === 'onchain' ? (
        <Sheet title={t('profile.onchainTitle', { name: displayName(profile, shortNpub(pubkey)) })} onClose={() => setSheet(null)}>
          <View style={styles.qr}>
            <QrCode value={onchainAddress} size={220} />
          </View>
          <Mono style={styles.center} selectable>
            {onchainAddress}
          </Mono>
          <Mono style={styles.meta}>{t('profile.onchainHelp')}</Mono>
          <Button
            label={copied === 'btc' ? t('common.copied') : t('wallet.copyAddress')}
            variant="secondary"
            onPress={() => copy('btc', onchainAddress)}
          />
          {hasKey && !me ? <Button label={t('wallet.sendOnchain')} onPress={() => setSheet('pay')} /> : null}
        </Sheet>
      ) : null}
      {sheet === 'pay' ? <OnchainPaySheet to={onchainAddress} onClose={() => setSheet(null)} /> : null}
      {sheet === 'menu' ? (
        <Sheet title={displayName(profile, shortNpub(pubkey))} onClose={() => setSheet(null)}>
          <Button label={t('profile.share')} variant="secondary" onPress={() => Share.share({ message: `https://njump.me/${npub}` })} />
          <Button label={t('profile.copyNpub')} variant="ghost" onPress={() => copy('npub', npub)} />
          <Button label={t('profile.copyNprofile')} variant="ghost" onPress={() => copy('nprofile', nprofile)} />
          {me && canSign ? <Button label={t('profile.edit')} variant="ghost" onPress={() => router.push('/profile-edit')} /> : null}
          {me ? <Button label={t('accounts.title')} variant="ghost" onPress={() => router.push('/accounts')} /> : null}
          {!me && canSign ? (
            <Button
              label={isMuted ? t('profile.unmute') : t('profile.mute')}
              variant="danger"
              onPress={async () => {
                await setMuted(pubkey, !isMuted);
                setSheet(null);
              }}
            />
          ) : null}
          <Button label={t('common.cancel')} variant="ghost" onPress={() => setSheet(null)} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

const TAB_LABEL = { notes: 'profile.tabNotes', replies: 'profile.tabReplies', gallery: 'profile.tabGallery' } as const;

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    bannerWrap: { width: '100%', height: 190, overflow: 'hidden' },
    banner: { width: '100%', height: '100%' },
    scrim: { position: 'absolute', top: 0, left: 0, right: 0 },
    scrimBand: { backgroundColor: '#000' },
    info: { paddingHorizontal: space.md, gap: 6, paddingBottom: space.sm },
    avatarRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: -56, gap: space.sm },
    avatarRing: { borderRadius: 58, borderWidth: 4, borderColor: colors.bg, backgroundColor: colors.bg },
    trust: {
      position: 'absolute',
      top: 0,
      right: -2,
      width: 30,
      height: 30,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: colors.bg,
    },
    actions: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, paddingBottom: 6 },
    pill: {
      height: 42,
      minWidth: 52,
      paddingHorizontal: 14,
      borderRadius: 21,
      backgroundColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pillWide: { paddingHorizontal: 20 },
    pillText: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
    name: { color: colors.text, fontFamily: fonts.bold, fontSize: 24, marginTop: 4 },
    trustChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      backgroundColor: colors.surface,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    trustText: { fontFamily: fonts.bold, fontSize: 13 },
    trustCount: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
    keyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    key: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 14, flexShrink: 1 },
    meta: { color: colors.textDim, fontSize: 13, fontFamily: fonts.regular },
    counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 2, marginTop: 2 },
    count: { paddingHorizontal: 2, paddingVertical: 2 },
    countText: { color: colors.textDim, fontSize: 14, fontFamily: fonts.regular },
    countNumber: { color: colors.text, fontFamily: fonts.bold },
    nip05: { fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginVertical: 4 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: '#F7931A88',
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
      maxWidth: '100%',
    },
    chipStrong: { color: '#F7931A', fontFamily: fonts.bold, fontSize: 13 },
    chipText: { color: colors.text, fontFamily: fonts.regular, fontSize: 12, flexShrink: 1 },
    btc: { color: '#F7931A', fontFamily: fonts.bold, fontSize: 15 },
    website: { color: colors.text, fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
    muted: { color: colors.danger, fontSize: 12 },
    tabs: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong, marginTop: space.sm },
    tab: { flex: 1, alignItems: 'center', paddingTop: 12 },
    tabText: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 14, paddingBottom: 10 },
    tabLine: { height: 3, alignSelf: 'stretch', marginHorizontal: space.md, borderRadius: 2, backgroundColor: 'transparent' },
    floating: { position: 'absolute', left: space.md, right: space.md, flexDirection: 'row', gap: space.sm },
    round: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    grow: { flex: 1 },
    qr: { alignSelf: 'center', padding: 10, backgroundColor: '#FFFFFF', borderRadius: 16 },
    center: { textAlign: 'center', fontSize: 12 },
  }),
);
