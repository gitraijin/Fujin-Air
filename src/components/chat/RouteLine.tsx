import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import type { TKey, TParams } from '@/i18n';
import { type Hop, relayHost, type Route, ticksOf, type Ticks, useRoute } from '@/nostr/dm-route';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

/**
 * The way a message took, above its bubble: sender ›› relay ›› recipient,
 * with arrows that run along the path (fast while the relays have not yet
 * answered). A tap opens the details: every relay with its answer and time,
 * the other person's inbox, our own copy, and a check whether the envelope is
 * still there.
 */

// One clock for all arrows on screen: a single native-driven loop.
const flow = new Animated.Value(0);
const fast = new Animated.Value(0);
let started = false;
function startFlow() {
  if (started) return;
  started = true;
  Animated.loop(Animated.timing(flow, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: true })).start();
  Animated.loop(Animated.timing(fast, { toValue: 1, duration: 650, easing: Easing.linear, useNativeDriver: true })).start();
}

/** Three chevrons; a light runs through them from left to right. */
export function FlowArrows({ color, busy }: { color: string; busy?: boolean }) {
  useEffect(startFlow, []);
  const clock = busy ? fast : flow;
  return (
    <View style={styles.arrows}>
      {[0, 1, 2].map((i) => {
        const at = i / 3;
        const opacity = clock.interpolate({
          inputRange: [0, Math.max(0.001, at), at + 0.2, at + 0.4, 1],
          outputRange: [0.25, 0.25, 1, 0.25, 0.25],
          extrapolate: 'clamp',
        });
        const translateX = clock.interpolate({ inputRange: [0, at + 0.2, 1], outputRange: [0, 1.5, 0], extrapolate: 'clamp' });
        return (
          <Animated.Text key={i} style={[styles.chevron, { color, opacity, transform: [{ translateX }] }]}>
            ›
          </Animated.Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  arrows: { flexDirection: 'row', marginHorizontal: 2 },
  chevron: { fontSize: 13, lineHeight: 15, fontWeight: '700', marginHorizontal: -0.5 },
});

/** Little tick marks like other messengers. */
export function TickMark({ ticks, color, okColor, failColor }: { ticks: Ticks | null; color: string; okColor: string; failColor: string }) {
  if (!ticks) return null;
  if (ticks === 'sending') return <Text style={{ color, fontSize: 11 }}>◷</Text>;
  if (ticks === 'failed') return <Text style={{ color: failColor, fontSize: 11, fontWeight: '700' }}>!</Text>;
  return <Text style={{ color: ticks === 'delivered' ? okColor : color, fontSize: 11, fontWeight: '700', letterSpacing: -3 }}>{ticks === 'delivered' ? '✓✓' : '✓'}</Text>;
}

function hopsOk(hops?: Hop[]) {
  return (hops ?? []).filter((h) => h.ok || h.present).length;
}

/** The short line above a bubble. */
export function RouteLine({
  id,
  fromMe,
  legacy,
  open,
  onToggle,
}: {
  id: string;
  fromMe: boolean;
  legacy: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const route = useRoute(id);
  const ticks = ticksOf(route);
  const busy = ticks === 'sending';
  const color = ticks === 'failed' ? colors.danger : ticks === 'delivered' ? colors.success : fromMe ? colors.primary : colors.textDim;
  const relays = fromMe ? (route?.toPeer ?? []).filter((h) => h.ok || h.present).map((h) => h.relay) : route?.seenOn ?? [];
  const pending = fromMe ? (route?.toPeer ?? []).map((h) => h.relay) : [];
  const shown = relays.length ? relays : pending;
  const middle = shown.length ? relayHost(shown[0]) + (shown.length > 1 ? ` +${shown.length - 1}` : '') : t(legacy ? 'route.nip04' : 'route.unknown');
  return (
    <Pressable onPress={onToggle} hitSlop={6} style={[s.line, fromMe ? s.right : s.left]} accessibilityLabel={t('route.title')}>
      <Text style={s.end}>{fromMe ? t('route.you') : '🔒'}</Text>
      <FlowArrows color={color} busy={busy} />
      <Text style={[s.relay, { color }]} numberOfLines={1}>
        {middle}
      </Text>
      <FlowArrows color={color} busy={busy} />
      <Text style={s.end}>{fromMe ? '🔒' : t('route.you')}</Text>
      <Text style={[s.caret, { color }]}>{open ? '▴' : '▾'}</Text>
    </Pressable>
  );
}

function hopLabel(h: Hop, tt: (k: TKey, p?: TParams) => string): { mark: string; text: string; tone: 'ok' | 'bad' | 'wait' | 'dim' } {
  if (h.present === true) return { mark: '✓✓', text: tt('route.present'), tone: 'ok' };
  if (h.ok === true) return { mark: '✓', text: h.ms !== undefined ? tt('route.acceptedMs', { ms: h.ms }) : tt('route.accepted'), tone: 'ok' };
  if (h.ok === false) return { mark: '✗', text: h.error || tt('route.refused'), tone: 'bad' };
  if (h.present === false) return { mark: '?', text: tt('route.missing'), tone: 'bad' };
  if (h.error) return { mark: '·', text: h.error, tone: 'dim' };
  return { mark: '…', text: tt('route.waiting'), tone: 'wait' };
}

/** The opened details of a route. */
export function RouteDetails({
  id,
  fromMe,
  legacy,
  peerName,
  onCheck,
  onResend,
}: {
  id: string;
  fromMe: boolean;
  legacy: boolean;
  peerName: string;
  onCheck: () => Promise<void>;
  onResend?: () => Promise<void>;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const route = useRoute(id);
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [fade]);
  const time = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
  const tone = { ok: colors.success, bad: colors.danger, wait: colors.accent, dim: colors.textFaint };
  const inbox = new Set(route?.inboxFrom10050 ? route.peerInbox ?? [] : []);
  const ticks = ticksOf(route);

  const hopRows = (hops: Hop[] | undefined, markInbox: boolean) =>
    (hops ?? []).map((h) => {
      const l = hopLabel(h, t);
      return (
        <View key={h.relay} style={s.hop}>
          <Text style={[s.hopMark, { color: tone[l.tone] }]}>{l.mark}</Text>
          <View style={s.fill}>
            <Text style={s.hopRelay} numberOfLines={1}>
              {relayHost(h.relay)}
              {markInbox && inbox.has(h.relay) ? <Text style={s.badge}>{`  ${t('route.inboxBadge')}`}</Text> : null}
            </Text>
            <Text style={[s.hopText, { color: tone[l.tone] }]} numberOfLines={2}>
              {l.text}
            </Text>
          </View>
        </View>
      );
    });

  return (
    <Animated.View style={[s.details, fromMe ? s.right : s.left, { opacity: fade, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }] }]}>
      <Text style={s.h}>{t('route.title')}</Text>
      <Text style={s.p}>{legacy ? t('route.schemeNip04') : t('route.schemeNip17')}</Text>
      {!route ? (
        <Text style={s.p}>{t('route.none')}</Text>
      ) : fromMe ? (
        <>
          <Text style={s.sub}>{route.inboxFrom10050 ? t('route.toInbox', { name: peerName }) : t('route.noInbox', { name: peerName })}</Text>
          {hopRows(route.toPeer, true)}
          {route.toMe?.length ? (
            <>
              <Text style={s.sub}>{t('route.ownCopy', { n: hopsOk(route.toMe), total: route.toMe.length })}</Text>
              {hopRows(route.toMe, false)}
            </>
          ) : null}
          {route.at ? <Text style={s.small}>{t('route.sentAt', { time: time(route.at) })}</Text> : null}
          {route.checkedAt ? <Text style={s.small}>{t('route.checkedAt', { time: time(route.checkedAt) })}</Text> : null}
          <View style={s.actions}>
            {route.wrapId ? (
              <Pressable
                style={s.action}
                disabled={checking}
                onPress={async () => {
                  setChecking(true);
                  await onCheck().catch(() => {});
                  setChecking(false);
                }}>
                {checking ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                <Text style={s.actionText}>{t('route.check')}</Text>
              </Pressable>
            ) : null}
            {ticks === 'failed' && onResend ? (
              <Pressable
                style={[s.action, { borderColor: colors.danger }]}
                disabled={resending}
                onPress={async () => {
                  setResending(true);
                  await onResend().catch(() => {});
                  setResending(false);
                }}>
                {resending ? <ActivityIndicator size="small" color={colors.danger} /> : null}
                <Text style={[s.actionText, { color: colors.danger }]}>{t('route.resend')}</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={s.note}>{t('route.noReadReceipts', { name: peerName })}</Text>
        </>
      ) : (
        <>
          <Text style={s.sub}>{t('route.cameVia', { n: route.seenOn?.length ?? 0 })}</Text>
          {(route.seenOn ?? []).map((r) => (
            <View key={r} style={s.hop}>
              <Text style={[s.hopMark, { color: colors.success }]}>↓</Text>
              <Text style={[s.hopRelay, s.fill]} numberOfLines={1}>
                {relayHost(r)}
              </Text>
            </View>
          ))}
          {route.at ? <Text style={s.small}>{t('route.firstSeen', { time: time(route.at) })}</Text> : null}
        </>
      )}
      {route?.wrapId ? <Text style={s.small}>{t('route.envelope', { id: route.wrapId.slice(0, 16) })}</Text> : null}
    </Animated.View>
  );
}

export type { Route };

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    line: { flexDirection: 'row', alignItems: 'center', maxWidth: '85%', paddingHorizontal: 2, marginBottom: 2, opacity: 0.9 },
    left: { alignSelf: 'flex-start' },
    right: { alignSelf: 'flex-end' },
    end: { color: colors.textFaint, fontSize: 10, fontFamily: fonts.regular },
    relay: { fontSize: 10, fontFamily: 'monospace', flexShrink: 1 },
    caret: { fontSize: 10, marginLeft: 4 },
    details: {
      maxWidth: '92%',
      minWidth: '70%',
      backgroundColor: colors.bg,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 10,
      padding: 10,
      gap: 4,
      marginBottom: 4,
    },
    h: { color: colors.text, fontSize: 12, fontWeight: '700' },
    sub: { color: colors.textDim, fontSize: 11, fontWeight: '600', marginTop: 6 },
    p: { color: colors.textDim, fontSize: 11 },
    small: { color: colors.textFaint, fontSize: 10, fontFamily: 'monospace' },
    note: { color: colors.textFaint, fontSize: 10, marginTop: 6, fontStyle: 'italic' },
    hop: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    hopMark: { width: 18, fontSize: 12, fontWeight: '700', textAlign: 'center', letterSpacing: -2 },
    hopRelay: { color: colors.text, fontSize: 11, fontFamily: 'monospace' },
    hopText: { fontSize: 10 },
    badge: { color: colors.primary, fontSize: 9, fontFamily: fonts.regular },
    fill: { flex: 1 },
    actions: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap' },
    action: { flexDirection: 'row', gap: 6, alignItems: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
    actionText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  }),
);
