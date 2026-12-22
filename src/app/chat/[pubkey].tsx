import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { type ComponentRef, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { AttachSheet, type Picked } from '@/components/chat/AttachSheet';
import { emojiOnly, JumboEmoji } from '@/components/chat/AnimatedEmoji';
import { FileBubble } from '@/components/chat/FileBubble';
import { RouteDetails, RouteLine, TickMark } from '@/components/chat/RouteLine';
import { NoteContent } from '@/components/NoteContent';
import { type Anchor, burst, reactionGlyph } from '@/components/ReactionLayer';
import { PullToRefresh } from '@/components/PullToRefresh';
import { Sheet } from '@/components/Sheet';
import { Button, ErrorText, Header, Input, Mono, Screen } from '@/components/ui';
import { shortAge } from '@/lib/time';
import { DeliveryFailed, type DirectMessage, type DmReaction, previewOf, useMessages } from '@/nostr/dm';
import { fileMetaOf, MAX_FILE_BYTES, humanSize, prepareFile } from '@/nostr/dm-file';
import { ticksOf, useRoute } from '@/nostr/dm-route';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { setOpenChat, useAppActive } from '@/notify/open-chat';
import { addMyGif, hasMyGif } from '@/media/my-gifs';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/** Upload authorization signed by a throwaway key: the media server cannot tell who sent the file. */
const anonymousSign = async (template: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(template, generateSecretKey());

/** New messages pop in: from below with a little spring, ours from the right. */
function Appear({ animate, fromMe, children }: { animate: boolean; fromMe: boolean; children: React.ReactNode }) {
  const [v] = useState(() => new Animated.Value(animate ? 0 : 1));
  useEffect(() => {
    if (animate) Animated.spring(v, { toValue: 1, friction: 6, tension: 90, useNativeDriver: true }).start();
  }, [animate, v]);
  return (
    <Animated.View
      style={{
        opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [fromMe ? 24 : -24, 0] }) },
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
        ],
      }}>
      {children}
    </Animated.View>
  );
}

/** Reaction chips under a bubble; a new one pops. A tap on someone else's adds yours. */
function ReactionChips({ list, fromMe, onReact }: { list: DmReaction[]; fromMe: boolean; onReact: (emoji: string) => void }) {
  const s = useStyles();
  const groups = useMemo(() => {
    const m = new Map<string, { emoji: string; n: number; mine: boolean }>();
    for (const r of list) {
      const g = m.get(r.emoji) ?? { emoji: r.emoji, n: 0, mine: false };
      g.n += 1;
      g.mine ||= r.fromMe;
      m.set(r.emoji, g);
    }
    return [...m.values()];
  }, [list]);
  if (!groups.length) return null;
  return (
    <View style={[s.reactions, fromMe ? s.alignRight : s.alignLeft]}>
      {groups.map((g) => (
        <Chip key={g.emoji} emoji={g.emoji} n={g.n} mine={g.mine} onPress={() => !g.mine && onReact(g.emoji)} />
      ))}
    </View>
  );
}

function Chip({ emoji, n, mine, onPress }: { emoji: string; n: number; mine: boolean; onPress: () => void }) {
  const s = useStyles();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    v.setValue(0);
    Animated.spring(v, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [n, v]);
  return (
    <Pressable onPress={onPress}>
      <Animated.View style={[s.chip, mine && s.chipMine, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
        <Text style={s.chipEmoji}>{reactionGlyph(emoji)}</Text>
        {n > 1 ? <Text style={s.chipCount}>{n}</Text> : null}
      </Animated.View>
    </Pressable>
  );
}

type RowProps = {
  m: DirectMessage;
  reply: DirectMessage | null;
  reactions: DmReaction[];
  animate: boolean;
  routeOpen: boolean;
  peerName: string;
  onToggleRoute: (id: string) => void;
  onMenu: (m: DirectMessage, anchor: Anchor) => void;
  onReact: (m: DirectMessage, emoji: string, anchor?: Anchor) => void;
  onCheck: (id: string) => Promise<void>;
  onResend: (id: string) => Promise<void>;
};

const Row = memo(function Row({ m, reply, reactions, animate, routeOpen, peerName, onToggleRoute, onMenu, onReact, onCheck, onResend }: RowProps) {
  const s = useStyles();
  const { colors } = useTheme();
  const { t, lang } = usePreferences();
  const box = useRef<ComponentRef<typeof View>>(null);
  const route = useRoute(m.id);
  const ticks = m.fromMe ? ticksOf(route) : null;
  const emojis = m.kind === 14 && !reply ? emojiOnly(m.content) : null;
  const file = m.kind === 15 ? fileMetaOf(m.content, m.tags) : null;
  const anchor = (then: (a: Anchor) => void) => box.current?.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
  return (
    <Appear animate={animate} fromMe={m.fromMe}>
      <View style={s.row}>
        <RouteLine id={m.id} fromMe={m.fromMe} legacy={m.legacy} open={routeOpen} onToggle={() => onToggleRoute(m.id)} />
        {routeOpen ? (
          <RouteDetails id={m.id} fromMe={m.fromMe} legacy={m.legacy} peerName={peerName} onCheck={() => onCheck(m.id)} onResend={m.fromMe ? () => onResend(m.id) : undefined} />
        ) : null}
        <Pressable
          ref={box}
          onLongPress={() => anchor((a) => onMenu(m, a))}
          delayLongPress={320}
          style={[emojis ? s.jumbo : s.bubble, !emojis && (m.fromMe ? s.mine : s.theirs), emojis && (m.fromMe ? s.alignRight : s.alignLeft), ticks === 'failed' && s.failed]}>
          {reply ? (
            <View style={s.quote}>
              <Text style={s.quoteWho}>{reply.fromMe ? t('route.you') : peerName}</Text>
              <Text style={s.quoteText} numberOfLines={2}>
                {previewOf(reply)}
              </Text>
            </View>
          ) : null}
          {emojis ? <JumboEmoji emojis={emojis} /> : file ? <FileBubble meta={file} mine={m.fromMe} onLongPress={() => anchor((a) => onMenu(m, a))} /> : <NoteContent content={m.content} onMediaLongPress={() => anchor((a) => onMenu(m, a))} />}
          <View style={s.metaRow}>
            <Text style={s.meta}>
              {shortAge(m.created_at, undefined, lang)}
              {m.legacy ? ` · ${t('dm.legacy')}` : ''}
            </Text>
            <TickMark ticks={ticks} color={colors.textFaint} okColor={colors.success} failColor={colors.danger} />
          </View>
        </Pressable>
        <ReactionChips list={reactions} fromMe={m.fromMe} onReact={(e) => anchor((a) => onReact(m, e, a))} />
      </View>
    </Appear>
  );
});

/** Long press on a message: react, answer, copy, show the route. */
function MessageMenu({
  m,
  onClose,
  onReact,
  onReply,
  onRoute,
}: {
  m: DirectMessage;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onRoute: () => void;
}) {
  const s = useStyles();
  const { t, reactions, defaultReaction } = usePreferences();
  const emojis = [...new Set([defaultReaction, ...reactions, '❤️', '😂', '🔥', '👍', '🎉', '😮'])].slice(0, 8);
  return (
    <Sheet title={t('dm.message')} onClose={onClose}>
      {(close) => (
        <View style={s.menu}>
          <Text style={s.menuPreview} numberOfLines={3}>
            {previewOf(m)}
          </Text>
          <View style={s.emojiRow}>
            {emojis.map((e, i) => (
              <MenuEmoji
                key={e}
                emoji={e}
                index={i}
                onPress={() => {
                  close();
                  onReact(e);
                }}
              />
            ))}
          </View>
          <Button label={t('groups.reply')} variant="secondary" onPress={() => (close(), onReply())} />
          <Button label={t('route.show')} variant="secondary" onPress={() => (close(), onRoute())} />
          {GIF_URL.test(m.content.trim()) ? (
            <Button
              label={hasMyGif(m.content.trim()) ? `✓ ${t('gif.added')}` : `🎞️ ${t('gif.addFromChat')}`}
              variant="secondary"
              disabled={hasMyGif(m.content.trim())}
              onPress={() => {
                addMyGif({ url: m.content.trim() });
                close();
              }}
            />
          ) : null}
          {m.kind !== 15 ? (
            <Button
              label={t('common.copy')}
              variant="secondary"
              onPress={async () => {
                await Clipboard.setStringAsync(m.content);
                close();
              }}
            />
          ) : null}
        </View>
      )}
    </Sheet>
  );
}

/** A message that is just a link to a GIF (sent from the GIF picker or pasted). */
const GIF_URL = /^https:\/\/\S+\.gif(\?\S*)?$/i;

/** The emojis of the menu hop in one after the other. */
function MenuEmoji({ emoji, index, onPress }: { emoji: string; index: number; onPress: () => void }) {
  const s = useStyles();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.sequence([Animated.delay(index * 45), Animated.spring(v, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true })]).start();
  }, [index, v]);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.emoji, pressed && s.emojiPressed]}>
      <Animated.Text style={[s.emojiText, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale: v }] }]}>
        {reactionGlyph(emoji)}
      </Animated.Text>
    </Pressable>
  );
}

type Upload = { name: string; stage: 'reading' | 'encrypting' | 'uploading' | 'sending' };

/** One conversation: messages oldest to newest, input at the bottom. */
export default function Chat() {
  const s = useStyles();
  const { colors } = useTheme();
  const { t, mediaServer } = usePreferences();
  const { pubkey } = useLocalSearchParams<{ pubkey: string }>();
  const profile = useProfile(pubkey);
  const peerName = displayName(profile, shortNpub(pubkey));
  const { activate, available, messagesWith, reactionsWith, send, sendRumor, resend, checkDelivery, markRead, refresh } = useMessages();
  useEffect(activate, [activate]);
  // While the chat is open its messages are read, and need no notification.
  useEffect(() => {
    setOpenChat(pubkey);
    return () => setOpenChat(null);
  }, [pubkey]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [menu, setMenu] = useState<{ m: DirectMessage; anchor: Anchor } | null>(null);
  const [attach, setAttach] = useState(false);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [openRoutes, setOpenRoutes] = useState<Set<string>>(() => new Set());
  const list = useRef<FlatList<DirectMessage>>(null);
  const all = useMemo(() => messagesWith(pubkey), [messagesWith, pubkey]);
  const messages = useMemo(() => all.slice().reverse(), [all]);
  const byId = useMemo(() => new Map(all.map((m) => [m.id, m])), [all]);
  const reactions = useMemo(() => reactionsWith(pubkey), [reactionsWith, pubkey]);
  // Only messages written while the chat is open pop in (not the ones loading).
  const [opened] = useState(() => Date.now());
  // Read means seen: not while the app is in the background with this chat open.
  const active = useAppActive();
  useEffect(() => {
    if (active) markRead(pubkey);
  }, [markRead, pubkey, messages.length, active]);

  // A message no relay took stays in the chat, red, with "send again" in its
  // route: no extra error line for that.
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof DeliveryFailed) return;
      setError(t('common.error', { message: e instanceof Error ? e.message : String(e) }));
    },
    [t],
  );

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    setError('');
    setText('');
    const answer = replyTo?.id;
    setReplyTo(null);
    // The bubble is there at once; its route shows how the relays answer.
    send(pubkey, body, answer).catch((e) => {
      fail(e);
      // Only when the message never left the phone (e.g. the signer app refused).
      if (!(e instanceof DeliveryFailed)) setText((cur) => cur || body);
    });
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const react = useCallback(
    (m: DirectMessage, emoji: string, anchor?: Anchor) => {
      if (anchor) burst(anchor, emoji);
      sendRumor(pubkey, { kind: 7, content: emoji, tags: [['e', m.id], ['k', String(m.kind)]] }).catch(fail);
    },
    [pubkey, sendRumor, fail],
  );

  const sendFile = async (f: Picked) => {
    setError('');
    const name = f.name ?? f.uri.split('/').pop() ?? 'file';
    if (f.size && f.size > MAX_FILE_BYTES) {
      fail(new Error(t('attach.tooBig', { max: humanSize(MAX_FILE_BYTES) })));
      return;
    }
    setUpload({ name, stage: 'reading' });
    try {
      const bytes = await new File(f.uri).bytes();
      const out = await prepareFile(bytes, f.mime, f.name, f.dim, mediaServer, anonymousSign, (stage) => setUpload({ name, stage }));
      setUpload({ name, stage: 'sending' });
      await sendRumor(pubkey, { kind: 15, content: out.content, tags: out.tags });
    } catch (e) {
      fail(e);
    } finally {
      setUpload(null);
    }
  };

  const toggleRoute = useCallback((id: string) => {
    setOpenRoutes((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const onMenu = useCallback((m: DirectMessage, anchor: Anchor) => setMenu({ m, anchor }), []);

  const renderItem = useCallback(
    ({ item }: { item: DirectMessage }) => (
      <Row
        m={item}
        reply={item.replyTo ? byId.get(item.replyTo) ?? null : null}
        reactions={reactions.get(item.id) ?? []}
        animate={item.created_at * 1000 > opened - 5_000}
        routeOpen={openRoutes.has(item.id)}
        peerName={peerName}
        onToggleRoute={toggleRoute}
        onMenu={onMenu}
        onReact={react}
        onCheck={checkDelivery}
        onResend={(id) => resend(id).then(() => setError(''))}
      />
    ),
    [byId, reactions, openRoutes, peerName, opened, toggleRoute, onMenu, react, checkDelivery, resend],
  );

  return (
    <Screen padded={false}>
      <View style={s.top}>
        <Header
          title={peerName}
          right={
            <Pressable onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}>
              <Avatar pubkey={pubkey} size={30} />
            </Pressable>
          }
        />
        <Mono style={s.privacy}>{t('dm.privacy')}</Mono>
      </View>
      {/* Inverted: newest at the bottom, the list starts there. */}
      <PullToRefresh inverted onRefresh={refresh} active={available}>
        <FlatList
          ref={list}
          inverted
          style={s.fill}
          contentContainerStyle={s.list}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          extraData={openRoutes}
        />
      </PullToRefresh>
      {available ? (
        <View style={s.compose}>
          <ErrorText>{error}</ErrorText>
          {upload ? (
            <View style={s.upload}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={s.uploadText} numberOfLines={1}>
                {t(`attach.stage.${upload.stage}`)} · {upload.name}
              </Text>
            </View>
          ) : null}
          {replyTo ? (
            <View style={s.replyBar}>
              <View style={s.fill}>
                <Text style={s.quoteWho}>
                  {t('groups.replyTo')} {replyTo.fromMe ? t('route.you') : peerName}
                </Text>
                <Text style={s.quoteText} numberOfLines={1}>
                  {previewOf(replyTo)}
                </Text>
              </View>
              <Pressable onPress={() => setReplyTo(null)} hitSlop={10}>
                <Text style={s.close}>✕</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={s.inputRow}>
            <Pressable style={({ pressed }) => [s.plus, pressed && s.plusPressed]} onPress={() => setAttach(true)} disabled={!!upload} accessibilityLabel={t('attach.title')}>
              <Text style={s.plusText}>+</Text>
            </Pressable>
            <View style={s.fill}>
              <Input value={text} onChangeText={setText} placeholder={t('dm.placeholder')} multiline autoCapitalize="sentences" autoCorrect style={s.input} />
            </View>
            <Button label={t('dm.send')} onPress={submit} disabled={!text.trim()} />
          </View>
        </View>
      ) : null}
      {attach ? (
        <AttachSheet
          onClose={() => setAttach(false)}
          onPick={(f) => void sendFile(f)}
          onGif={(g) => send(pubkey, g.url).catch(fail)}
          onEmoji={(e) => send(pubkey, e).catch(fail)}
        />
      ) : null}
      {menu ? (
        <MessageMenu
          m={menu.m}
          onClose={() => setMenu(null)}
          onReact={(e) => react(menu.m, e, menu.anchor)}
          onReply={() => setReplyTo(menu.m)}
          onRoute={() => setOpenRoutes((cur) => new Set(cur).add(menu.m.id))}
        />
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md },
    privacy: { color: colors.textFaint, fontSize: 10, paddingBottom: space.xs },
    fill: { flex: 1 },
    list: { padding: space.md, gap: space.sm },
    row: { gap: 2 },
    bubble: { maxWidth: '85%', padding: 10, borderRadius: 14, gap: 4 },
    jumbo: { maxWidth: '85%', gap: 0 },
    mine: { alignSelf: 'flex-end', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary, borderBottomRightRadius: 4 },
    theirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
    failed: { borderColor: colors.danger },
    alignRight: { alignSelf: 'flex-end' },
    alignLeft: { alignSelf: 'flex-start' },
    metaRow: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 5 },
    meta: { color: colors.textFaint, fontSize: 10, fontFamily: fonts.regular },
    quote: { borderLeftWidth: 3, borderLeftColor: colors.primary, paddingLeft: 8, paddingVertical: 2, marginBottom: 2 },
    quoteWho: { color: colors.primary, fontSize: 11, fontWeight: '700' },
    quoteText: { color: colors.textDim, fontSize: 12 },
    reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -2 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 7, paddingVertical: 2 },
    chipMine: { borderColor: colors.primary },
    chipEmoji: { fontSize: 14 },
    chipCount: { color: colors.textDim, fontSize: 11, fontWeight: '600' },
    menu: { gap: space.sm },
    menuPreview: { color: colors.textDim, fontSize: 13 },
    emojiRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
    emoji: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
    emojiPressed: { backgroundColor: colors.border, transform: [{ scale: 1.2 }] },
    emojiText: { fontSize: 26 },
    compose: { paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, gap: 6 },
    upload: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    uploadText: { color: colors.textDim, fontSize: 12, flex: 1 },
    replyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, borderLeftWidth: 3, borderLeftColor: colors.primary, paddingLeft: 8 },
    close: { color: colors.textDim, fontSize: 16 },
    inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
    plus: { width: 44, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    plusPressed: { borderColor: colors.primary, transform: [{ rotate: '45deg' }] },
    plusText: { color: colors.primary, fontSize: 26, lineHeight: 30, fontWeight: '300' },
    input: { minHeight: 48, maxHeight: 140, fontFamily: undefined, fontSize: 15 },
  }),
);

