import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { NetImage as Image } from '@/components/NetImage';
import { type Href, router } from 'expo-router';
import * as nip19 from 'nostr-tools/nip19';
import { useEffect, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { Icon, type IconName } from '@/components/Icon';
import type { TKey } from '@/i18n';
import { closeSideMenu, useSideMenuOpen } from '@/lib/side-menu';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { pool } from '@/nostr/pool';
import { useFollowerCount } from '@/nostr/profile-extras';
import { compact } from '@/nostr/stats';
import { displayName, useProfile } from '@/nostr/profiles';
import { useT } from '@/preferences/PreferencesContext';
import { useStatusBarStyle } from '@/status-bar';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { BrandMark } from './BrandMark';
import { useTorLabel } from './TorSettings';
import { QrCode } from './QrCode';
import { RaijinMark } from './RaijinMark';
import { Sheet } from './Sheet';
import { Button } from './ui';

type Item = { icon: IconName; label: TKey; href: Href | (() => Href) };
type Group = { key: string; title: TKey; items: Item[] };

/** A Discover section, opened directly (`at` makes a repeated tap switch again). */
const discover = (section: string) => () => ({ pathname: '/search', params: { section, at: String(Date.now()) } }) as Href;

const GROUPS: Group[] = [
  {
    key: 'you',
    title: 'menu.you',
    items: [
      { icon: 'account', label: 'menu.profile', href: '/me' },
      { icon: 'bookmark', label: 'menu.bookmarks', href: '/bookmarks' },
      { icon: 'people', label: 'menu.groups', href: '/groups' },
      { icon: 'storm', label: 'menu.storm', href: '/storm' },
    ],
  },
  {
    key: 'feeds',
    title: 'menu.feeds',
    items: [
      { icon: 'media', label: 'menu.pictures', href: '/pictures' },
      { icon: 'notes', label: 'news.tab', href: discover('news') },
      { icon: 'live', label: 'discover.live', href: discover('live') },
      { icon: 'podcast', label: 'discover.podcasts', href: discover('podcasts') },
      { icon: 'run', label: 'discover.running', href: discover('running') },
    ],
  },
  {
    key: 'system',
    title: 'menu.system',
    items: [
      { icon: 'relays', label: 'relays.title', href: '/relays' },
      { icon: 'accounts', label: 'accounts.title', href: '/accounts' },
      { icon: 'settings', label: 'settings.title', href: '/settings' },
    ],
  },
];

/** Own status (NIP-38, kind 30315 "general"): what you are up to, shown by other clients. */
function useOwnStatus(open: boolean) {
  const { account, readRelays } = useAccount();
  const [status, setStatus] = useState<{ pubkey: string; text: string; at: number } | null>(null);
  const me = account?.pubkey;
  useEffect(() => {
    if (!open || !me) return;
    const sub = pool.subscribeManyEose(readRelays.slice(0, 6), { kinds: [30315], authors: [me], '#d': ['general'] }, {
      maxWait: 5000,
      onevent(e) {
        setStatus((old) => (old && old.pubkey === me && old.at >= e.created_at ? old : { pubkey: me, text: e.content, at: e.created_at }));
      },
    });
    return () => sub.close();
  }, [open, me, readRelays]);
  return status && status.pubkey === me ? status.text : '';
}

/** Relay connections of the app right now, like "12/15" (connected / known). */
function relayCount(): string {
  const status = [...pool.listConnectionStatus().values()];
  return status.length ? `${status.filter(Boolean).length}/${status.length}` : '';
}

function useRelayCount(open: boolean) {
  const [count, setCount] = useState('');
  useEffect(() => {
    if (!open) return;
    const update = () => setCount(relayCount());
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 3000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [open]);
  return count;
}

/**
 * The side menu of the main screens (like Amethyst's): profile with banner and
 * status, then collapsible sections. Slides in from the left (logo tap, or the
 * back gesture on the home screen instead of closing the app). Back or a tap
 * outside closes it.
 */
export function SideMenu() {
  const styles = useStyles();
  const t = useT();
  const { colors } = useTheme();
  const open = useSideMenuOpen();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(340, width * 0.86);
  const { account, canSign, follows, publish } = useAccount();
  const profile = useProfile(account?.pubkey);
  // While the drawer shows its banner over the status bar, light icons.
  useStatusBarStyle(open && profile?.banner && insets.top > 0 ? 'light' : null);
  const [progress] = useState(() => new Animated.Value(0));
  const [mounted, setMounted] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [qr, setQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const savedStatus = useOwnStatus(open);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const relayCount = useRelayCount(open);
  const tor = useTorLabel();

  useEffect(() => {
    if (open) setTimeout(() => setMounted(true), 0);
    Animated.timing(progress, { toValue: open ? 1 : 0, duration: open ? 220 : 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(
      ({ finished }) => finished && !open && setMounted(false),
    );
  }, [open, progress]);

  // While open, back closes the menu.
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSideMenu();
      return true;
    });
    return () => sub.remove();
  }, [open]);

  // Asked only once the menu is open (several relays are asked for it).
  const followers = useFollowerCount(open ? account?.pubkey : undefined);
  if (!mounted && !open) return null;
  const go = (href: Item['href']) => {
    closeSideMenu();
    router.navigate(typeof href === 'function' ? href() : href);
  };
  const saveStatus = async () => {
    if (draft === null || draft.trim() === savedStatus) return setDraft(null);
    setSaving(true);
    try {
      await publish({ kind: 30315, created_at: Math.floor(Date.now() / 1000), tags: [['d', 'general']], content: draft.trim() });
      setDraft(null);
    } catch {
      // keep the draft, so nothing typed is lost
    } finally {
      setSaving(false);
    }
  };
  const npub = account ? nip19.npubEncode(account.pubkey) : '';
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelWidth, 0] });
  const following = Math.max(0, follows.length - 1);

  return (
    // Its own layer above the tab bar (absolutely placed since auto-hide; on Android
    // it would draw over the panel's footer and the backdrop otherwise).
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[styles.backdrop, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSideMenu} accessibilityLabel={t('common.back')} />
      </Animated.View>
      <Animated.View style={[styles.panel, { width: panelWidth, paddingBottom: insets.bottom, transform: [{ translateX }] }]}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {account ? (
            <View>
              {/* Banner behind the top, then the profile picture overlapping it */}
              <View style={[styles.banner, { height: 96 + insets.top }]}>
                {profile?.banner ? <Image source={{ uri: profile.banner }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : null}
                {open && profile?.banner && insets.top > 0 ? (
                  <View style={styles.scrim} pointerEvents="none">
                    <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.45 }]} />
                    <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.3 }]} />
                    <View style={[styles.scrimBand, { height: insets.top / 3, opacity: 0.18 }]} />
                  </View>
                ) : null}
              </View>
              <View style={styles.me}>
                <Pressable onPress={() => go('/me')} style={styles.avatarRing}>
                  <Avatar pubkey={account.pubkey} size={64} />
                </Pressable>
                <Text style={styles.name} numberOfLines={1} onPress={() => go('/me')}>
                  {displayName(profile, shortNpub(account.pubkey))}
                </Text>
                {profile?.nip05 ? (
                  <Text style={styles.sub} numberOfLines={1}>
                    {profile.nip05}
                  </Text>
                ) : null}
                <View style={styles.subRow}>
                  <Pressable
                    onPress={() =>
                      go(() => ({ pathname: '/follows/[pubkey]', params: { pubkey: account.pubkey, list: 'following' } }) as Href)
                    }
                    hitSlop={6}
                    accessibilityLabel={t('menu.following')}>
                    <Text style={styles.sub}>
                      <Text style={styles.strong}>{following}</Text> {t('menu.following')}
                    </Text>
                  </Pressable>
                  {followers != null ? (
                    <Pressable
                      onPress={() =>
                        go(() => ({ pathname: '/follows/[pubkey]', params: { pubkey: account.pubkey, list: 'followers' } }) as Href)
                      }
                      hitSlop={6}
                      accessibilityLabel={t('menu.followers')}>
                      <Text style={styles.sub}>
                        <Text style={styles.strong}>{compact(followers)}</Text> {t('menu.followers')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                {canSign ? (
                  <TextInput
                    style={styles.status}
                    value={draft ?? savedStatus}
                    onChangeText={setDraft}
                    onSubmitEditing={saveStatus}
                    onBlur={saveStatus}
                    placeholder={t('menu.status')}
                    placeholderTextColor={colors.textFaint}
                    returnKeyType="done"
                    editable={!saving}
                    maxLength={140}
                  />
                ) : null}
              </View>
            </View>
          ) : (
            <View style={{ height: insets.top + space.md }} />
          )}

          {GROUPS.map((group) => (
            <View key={group.key} style={styles.group}>
              <Pressable style={styles.groupHead} onPress={() => setClosed((c) => ({ ...c, [group.key]: !c[group.key] }))}>
                <Text style={styles.groupTitle}>{t(group.title)}</Text>
                <Text style={styles.chevron}>{closed[group.key] ? '⌄' : '⌃'}</Text>
              </Pressable>
              {closed[group.key]
                ? null
                : group.items.map((item) => (
                    <Pressable key={item.label} style={({ pressed }) => [styles.item, pressed && styles.pressed]} onPress={() => go(item.href)}>
                      {item.href === '/storm' ? <RaijinMark size={22} /> : <Icon name={item.icon} color={colors.primary} size={22} />}
                      <Text style={styles.label} numberOfLines={1}>
                        {t(item.label)}
                      </Text>
                      {item.label === 'relays.title' && relayCount ? <Text style={styles.count}>{relayCount}</Text> : null}
                    </Pressable>
                  ))}
            </View>
          ))}
        </ScrollView>
        <View style={styles.foot}>
          <BrandMark size={20} />
          <Text style={styles.version}>Fujin Air {Constants.expoConfig?.version ?? ''}</Text>
          {/* Onion: Tor state at a glance, tap for the Tor settings */}
          <Pressable onPress={() => go('/settings')} hitSlop={8} accessibilityLabel={`Tor: ${tor.text}`} style={styles.qrButton}>
            <Icon name="tor" color={{ off: colors.textFaint, busy: colors.accent, on: colors.success, error: colors.danger }[tor.tone]} size={24} />
          </Pressable>
          {account ? (
            <Pressable onPress={() => setQr(true)} hitSlop={10} accessibilityLabel={t('menu.qr')} style={styles.qrButton}>
              <Icon name="qr" color={colors.primary} size={26} />
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
      {qr && account ? (
        <Sheet
          title={displayName(profile, shortNpub(account.pubkey))}
          onClose={() => {
            setQr(false);
            setCopied(false);
          }}>
          <View style={styles.qr}>
            <QrCode value={`nostr:${npub}`} size={240} />
          </View>
          <Text style={styles.npub} selectable>
            {npub}
          </Text>
          <Button
            label={copied ? t('common.copied') : t('common.copy')}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(npub);
              setCopied(true);
            }}
          />
        </Sheet>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    layer: { zIndex: 50, elevation: 50 },
    backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
    panel: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.surface,
      borderRightWidth: 1,
      borderRightColor: colors.borderStrong,
    },
    scroll: { paddingBottom: space.md },
    banner: { backgroundColor: colors.primary, opacity: 0.9, overflow: 'hidden' },
    scrim: { position: 'absolute', top: 0, left: 0, right: 0 },
    scrimBand: { backgroundColor: '#000' },
    me: { paddingHorizontal: space.md, marginTop: -34, gap: 3 },
    avatarRing: { alignSelf: 'flex-start', borderRadius: 40, borderWidth: 3, borderColor: colors.surface },
    name: { color: colors.text, fontFamily: fonts.bold, fontSize: 19, marginTop: space.xs },
    sub: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    subRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 },
    strong: { color: colors.text, fontFamily: fonts.bold },
    status: {
      marginTop: space.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: space.sm + 2,
      paddingVertical: 8,
      color: colors.text,
      fontFamily: fonts.regular,
      fontSize: 14,
    },
    group: { paddingHorizontal: space.sm, paddingTop: space.md },
    groupHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingVertical: 6 },
    groupTitle: { flex: 1, color: colors.textDim, fontFamily: fonts.bold, fontSize: 13 },
    chevron: { color: colors.textDim, fontSize: 16 },
    item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 11, paddingHorizontal: space.sm, borderRadius: 12 },
    pressed: { backgroundColor: colors.bg },
    label: { flex: 1, color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
    count: { color: colors.textFaint, fontFamily: fonts.regular, fontSize: 14 },
    foot: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    version: { flex: 1, color: colors.textDim, fontFamily: fonts.bold, fontSize: 13 },
    qrButton: { padding: 4 },
    qr: { alignItems: 'center', paddingVertical: space.sm },
    npub: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12, textAlign: 'center' },
  }),
);
