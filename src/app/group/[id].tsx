import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import type { NostrEvent } from 'nostr-tools/pure';
import { useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { GroupAvatar } from '@/components/GroupAvatar';
import { NoteContent } from '@/components/NoteContent';
import { PullToRefresh } from '@/components/PullToRefresh';
import { reactionGlyph } from '@/components/ReactionLayer';
import { Sheet } from '@/components/Sheet';
import { Button, ErrorText, Header, Input, Mono, Screen, Spinner } from '@/components/ui';
import { ZapSheet } from '@/components/ZapSheet';
import { shortAge } from '@/lib/time';
import { useAccount } from '@/nostr/account';
import { useGroupAuth } from '@/nostr/group-auth';
import {
  chatTemplate,
  chatText,
  type GroupMessage,
  type GroupRef,
  groupCode,
  groupKey,
  joinOutcome,
  joinTemplate,
  leaveTemplate,
  publishToGroup,
  reactionTemplate,
  type ReactionSummary,
  relayHost,
  replyTarget,
  refreshGroupMetas,
  useGroupChat,
  useGroupMembers,
  useGroupMeta,
  useGroupMetas,
} from '@/nostr/groups';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { normalizeRelay } from '@/nostr/relays';
import { usePreferences } from '@/preferences/PreferencesContext';
import { canZap } from '@/zap/zap';
import { fonts, makeStyles, space } from '@/theme';

/** A new author, or a pause of five minutes, starts a new block (like Discord). */
const RUN_GAP = 5 * 60;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function AuthorName({ pubkey, style }: { pubkey: string; style: object }) {
  const profile = useProfile(pubkey);
  return (
    <Text style={style} numberOfLines={1}>
      {displayName(profile, shortNpub(pubkey))}
    </Text>
  );
}

/** The quoted message above a reply: author and the start of the text. */
function Quote({ target, onPress }: { target: GroupMessage | null; onPress?: () => void }) {
  const styles = useStyles();
  return (
    <Pressable style={styles.quote} onPress={onPress} disabled={!onPress}>
      <View style={styles.quoteBar} />
      {target ? <AuthorName pubkey={target.pubkey} style={styles.quoteName} /> : null}
      <Text style={styles.quoteText} numberOfLines={1}>
        {target ? chatText(target).replace(/\s+/g, ' ') : '…'}
      </Text>
    </Pressable>
  );
}

function Reactions({ summary, me, onReact }: { summary: Map<string, Set<string>> | undefined; me: string | undefined; onReact: (emoji: string) => void }) {
  const styles = useStyles();
  if (!summary?.size) return null;
  return (
    <View style={styles.reactions}>
      {[...summary].map(([emoji, who]) => {
        const mine = !!me && who.has(me);
        return (
          <Pressable key={emoji} style={[styles.reaction, mine && styles.reactionMine]} onPress={() => !mine && onReact(emoji)}>
            <Text style={styles.reactionText}>
              {reactionGlyph(emoji)} {who.size}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Message({
  m,
  head,
  parent,
  reactions,
  me,
  onMenu,
  onReact,
}: {
  m: GroupMessage;
  head: boolean;
  parent: GroupMessage | null | undefined;
  reactions: Map<string, Set<string>> | undefined;
  me: string | undefined;
  onMenu: (m: GroupMessage) => void;
  onReact: (m: GroupMessage, emoji: string) => void;
}) {
  const styles = useStyles();
  const { lang } = usePreferences();
  const isReply = parent !== undefined;
  const showHead = head || isReply;
  const openProfile = () => router.push({ pathname: '/profile/[pubkey]', params: { pubkey: m.pubkey } });
  return (
    <Pressable style={[styles.msg, showHead && styles.msgHead]} onLongPress={() => onMenu(m)} delayLongPress={350}>
      {showHead ? (
        <Pressable onPress={openProfile}>
          <Avatar pubkey={m.pubkey} size={36} />
        </Pressable>
      ) : (
        <View style={styles.gutter} />
      )}
      <View style={styles.msgBody}>
        {isReply ? <Quote target={parent} /> : null}
        {showHead ? (
          <View style={styles.msgMeta}>
            <Pressable style={styles.shrink} onPress={openProfile}>
              <AuthorName pubkey={m.pubkey} style={styles.author} />
            </Pressable>
            <Text style={styles.time}>{shortAge(m.created_at, undefined, lang)}</Text>
          </View>
        ) : null}
        <NoteContent content={chatText(m)} />
        <Reactions summary={reactions} me={me} onReact={(emoji) => onReact(m, emoji)} />
      </View>
    </Pressable>
  );
}

/** Long press on a message: emoji row, reply, zap, copy. */
function MessageMenu({
  m,
  onClose,
  onReact,
  onReply,
  onZap,
}: {
  m: GroupMessage;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onZap: () => void;
}) {
  const styles = useStyles();
  const { t, reactions, defaultReaction } = usePreferences();
  const { canSign } = useAccount();
  const profile = useProfile(m.pubkey);
  const emojis = [...new Set([defaultReaction, ...reactions])].slice(0, 8);
  return (
    <Sheet title={t('dm.message')} onClose={onClose}>
      <Text style={styles.menuPreview} numberOfLines={3}>
        {chatText(m)}
      </Text>
      {canSign ? (
        <View style={styles.emojiRow}>
          {emojis.map((e) => (
            <Pressable key={e} style={styles.emoji} onPress={() => onReact(e)}>
              <Text style={styles.emojiText}>{reactionGlyph(e)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {canSign ? <Button label={t('groups.reply')} variant="secondary" onPress={onReply} /> : null}
      {canSign && canZap(profile) ? <Button label={`⚡ ${t('zap.button')}`} variant="secondary" onPress={onZap} /> : null}
      <Button
        label={t('common.copy')}
        variant="secondary"
        onPress={async () => {
          await Clipboard.setStringAsync(chatText(m));
          onClose();
        }}
      />
    </Sheet>
  );
}

/** Channels: the subgroups of this group, or its siblings under the parent. */
function ChannelBar({ relay, current, ids, parentId }: { relay: string; current: string; ids: string[]; parentId?: string }) {
  const styles = useStyles();
  const onauth = useGroupAuth();
  const refs = useMemo(() => [...(parentId ? [parentId] : []), ...ids].map((id) => ({ relay, id })), [relay, ids, parentId]);
  const metas = useGroupMetas(refs, onauth);
  if (refs.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.channels}>
      {refs.map((r) => {
        const active = r.id === current;
        const name = metas.get(groupKey(r))?.name ?? r.id;
        return (
          <Pressable
            key={r.id}
            style={[styles.channel, active && styles.channelActive]}
            onPress={() => !active && router.replace({ pathname: '/group/[id]', params: { id: r.id, relay } })}>
            <Text style={[styles.channelLabel, active && styles.channelLabelActive]} numberOfLines={1}>
              {r.id === parentId ? name : `# ${name}`}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** One group: info, membership, channels, the chat and the input. */
export default function Group() {
  const styles = useStyles();
  const { t } = usePreferences();
  const params = useLocalSearchParams<{ id: string; relay: string; code?: string }>();
  const relay = normalizeRelay(params.relay ?? '') ?? '';
  const ref = useMemo<GroupRef | null>(() => (params.id && relay ? { id: params.id, relay } : null), [params.id, relay]);
  const onauth = useGroupAuth();
  const { account, canSign, sign, groups, followsLoaded, setGroupSaved } = useAccount();
  const me = account?.pubkey;
  const { meta, parent, loading: metaLoading, failed } = useGroupMeta(ref, onauth);
  const { messages, reactions, loading, refused, reload } = useGroupChat(ref, onauth);
  const { members } = useGroupMembers(ref, onauth);
  const [busy, setBusy] = useState<'' | 'save' | 'join' | 'leave' | 'send'>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [info, setInfo] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [menu, setMenu] = useState<GroupMessage | null>(null);
  const [zapping, setZapping] = useState<GroupMessage | null>(null);

  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  if (!ref) return null;
  const saved = groups.some((g) => groupKey(g) === groupKey(ref));
  const isMember = me && members ? members.has(me) : null;
  const name = meta?.name ?? ref.id;
  const channelIds = parent ? parent.children : (meta?.children ?? []);

  const run = async (what: typeof busy, task: () => Promise<void>) => {
    setBusy(what);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setError(t('common.error', { message: errorText(e) }));
    } finally {
      setBusy('');
    }
  };

  const toggleSaved = () => run('save', () => setGroupSaved({ ...ref, name: meta?.name }, !saved));

  const join = () =>
    run('join', async () => {
      let outcome: 'member' | 'pending' | 'failed' = 'member';
      try {
        await publishToGroup(ref.relay, joinTemplate(ref, params.code), sign);
      } catch (e) {
        outcome = joinOutcome(e);
        if (outcome === 'failed') throw e;
      }
      if (outcome === 'pending' || meta?.isClosed) setNotice(t('groups.pending'));
      // Joining keeps the group in your list, like other clients do.
      if (!saved && followsLoaded) await setGroupSaved({ ...ref, name: meta?.name }, true);
    });

  const leave = () =>
    run('leave', async () => {
      setConfirmLeave(false);
      await publishToGroup(ref.relay, leaveTemplate(ref), sign);
      if (saved && followsLoaded) await setGroupSaved(ref, false);
    });

  const send = () =>
    run('send', async () => {
      const body = text.trim();
      if (!body || !me) return;
      await publishToGroup(ref.relay, chatTemplate(ref, body, messages, me, replyTo ?? undefined), sign);
      setText('');
      setReplyTo(null);
    });

  const react = (m: GroupMessage, emoji: string) => {
    setMenu(null);
    run('', async () => {
      await publishToGroup(ref.relay, reactionTemplate(ref, m, emoji), sign);
    });
  };

  const badges = [relayHost(ref.relay), meta?.isPrivate ? t('groups.private') : null, meta?.isClosed ? t('groups.closed') : null, isMember ? t('groups.member') : null]
    .filter(Boolean)
    .join(' · ');
  const emptyText = loading
    ? t('common.loading')
    : refused
      ? canSign
        ? t('groups.refused')
        : t('groups.readonlyAccount')
      : !meta && !metaLoading && failed
        ? t('groups.relayFailed')
        : t('groups.chatEmpty');

  return (
    <Screen padded={false}>
      <View style={styles.top}>
        <Header
          title={name}
          busy={loading || metaLoading || !!busy}
          right={
            <Pressable onPress={() => setInfo(true)} hitSlop={8} accessibilityLabel={t('groups.info')}>
              <GroupAvatar id={ref.id} name={name} picture={meta?.picture} size={32} />
            </Pressable>
          }
        />
        <Pressable onPress={() => setInfo(true)}>
          <Text style={styles.badges} numberOfLines={1}>
            {badges}
          </Text>
          {meta?.about ? (
            <Text style={styles.about} numberOfLines={2}>
              {meta.about}
            </Text>
          ) : null}
        </Pressable>
        {/* Unknown membership (hidden member list) still offers joining: "already a member" counts as success. */}
        {canSign && isMember !== true ? (
          <View style={styles.actions}>
            <Button label={meta?.isClosed ? t('groups.requestJoin') : t('groups.join')} onPress={join} loading={busy === 'join'} />
          </View>
        ) : null}
        {notice ? <Mono style={styles.notice}>{notice}</Mono> : null}
        <ErrorText>{error}</ErrorText>
        <ChannelBar relay={ref.relay} current={ref.id} ids={channelIds} parentId={parent?.id ?? (meta?.children.length ? ref.id : undefined)} />
      </View>
      {/* Inverted: newest at the bottom, the list starts there. */}
      <PullToRefresh inverted onRefresh={() => Promise.all([reload(), refreshGroupMetas([ref], onauth)])}>
        <FlatList
          inverted
          style={styles.fill}
          contentContainerStyle={styles.list}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item, index }) => {
            const older = messages[index + 1];
            const head = !older || older.pubkey !== item.pubkey || item.created_at - older.created_at > RUN_GAP;
            const target = replyTarget(item);
            return (
              <Message
                m={item}
                head={head}
                parent={target ? (byId.get(target) ?? null) : undefined}
                reactions={(reactions as ReactionSummary).get(item.id)}
                me={me}
                onMenu={setMenu}
                onReact={react}
              />
            );
          }}
          ListEmptyComponent={
            loading ? <Spinner size={56} style={[styles.flip, styles.loading]} /> : <Mono style={[styles.help, styles.flip]}>{emptyText}</Mono>
          }
        />
      </PullToRefresh>
      <View style={styles.bottom}>
        {!canSign ? (
          <Mono style={styles.note}>{t('groups.readonlyWrite')}</Mono>
        ) : refused || isMember === false ? (
          <Mono style={styles.note}>{meta?.restricted || refused ? t('groups.notMember') : t('groups.joinHint')}</Mono>
        ) : null}
        {canSign && !refused && (isMember !== false || !meta?.restricted) ? (
          <>
            {replyTo ? (
              <View style={styles.replyBar}>
                <View style={styles.fill}>
                  <Text style={styles.replyLabel} numberOfLines={1}>
                    {t('groups.replyTo')}
                  </Text>
                  <Quote target={replyTo} />
                </View>
                <Pressable onPress={() => setReplyTo(null)} hitSlop={10} accessibilityLabel={t('common.cancel')}>
                  <Text style={styles.replyClose}>×</Text>
                </Pressable>
              </View>
            ) : null}
            <View style={styles.row}>
              <View style={styles.fill}>
                <Input
                  value={text}
                  onChangeText={setText}
                  placeholder={t('groups.placeholder', { name })}
                  multiline
                  autoCapitalize="sentences"
                  autoCorrect
                  style={styles.input}
                />
              </View>
              <Button label={t('dm.send')} onPress={send} loading={busy === 'send'} disabled={!text.trim()} />
            </View>
          </>
        ) : null}
      </View>
      {menu ? (
        <MessageMenu
          m={menu}
          onClose={() => setMenu(null)}
          onReact={(emoji) => react(menu, emoji)}
          onReply={() => {
            setReplyTo(menu);
            setMenu(null);
          }}
          onZap={() => {
            setZapping(menu);
            setMenu(null);
          }}
        />
      ) : null}
      {info ? (
        <Sheet
          title={name}
          onClose={() => {
            setInfo(false);
            setConfirmLeave(false);
          }}>
          <Text style={styles.badges}>{badges}</Text>
          {meta?.about ? <Text style={styles.about}>{meta.about}</Text> : null}
          <Pressable
            style={styles.codeRow}
            onPress={async () => {
              await Clipboard.setStringAsync(groupCode(ref));
              setCopied(true);
            }}>
            <Text style={styles.codeLabel}>{t('groups.code')}</Text>
            <Text style={styles.code} numberOfLines={1}>
              {groupCode(ref)}
            </Text>
            <Text style={styles.codeLabel}>{copied ? t('common.copied') : t('common.copy')}</Text>
          </Pressable>
          {canSign ? (
            <Button
              label={saved ? t('groups.remove') : t('groups.save')}
              variant="secondary"
              onPress={toggleSaved}
              loading={busy === 'save'}
              disabled={!followsLoaded}
            />
          ) : null}
          {canSign && isMember && !confirmLeave ? <Button label={t('groups.leave')} variant="secondary" onPress={() => setConfirmLeave(true)} /> : null}
          {canSign && isMember && confirmLeave ? (
            <Button
              label={t('groups.leaveSure')}
              variant="danger"
              onPress={async () => {
                await leave();
                setInfo(false);
              }}
              loading={busy === 'leave'}
            />
          ) : null}
          <ErrorText>{error}</ErrorText>
        </Sheet>
      ) : null}
      {zapping ? <ZapSheet recipient={zapping.pubkey} event={zapping as NostrEvent} relays={[ref.relay]} onClose={() => setZapping(null)} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    top: { paddingHorizontal: space.md, gap: space.xs, paddingBottom: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    fill: { flex: 1 },
    shrink: { flexShrink: 1 },
    badges: { color: colors.textFaint, fontSize: 12 },
    about: { color: colors.textDim, fontSize: 14, lineHeight: 20, marginTop: 2 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs },
    codeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    codeLabel: { color: colors.primary, fontSize: 12, fontFamily: fonts.bold },
    code: { flex: 1, color: colors.textDim, fontSize: 13 },
    notice: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    channels: { gap: space.xs, paddingVertical: space.xs },
    channel: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border, maxWidth: 200 },
    channelActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    channelLabel: { color: colors.textDim, fontSize: 13, fontFamily: fonts.bold },
    channelLabelActive: { color: colors.bg },
    list: { paddingVertical: space.sm },
    loading: { paddingTop: 80 },
    help: { color: colors.textDim, fontSize: 12, lineHeight: 18, padding: space.md },
    // The empty text sits inside the inverted list: turn it upright again.
    flip: { transform: [Platform.OS === 'android' ? { scale: -1 } : { scaleY: -1 }] },
    msg: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.md, paddingVertical: 2 },
    msgHead: { paddingTop: space.sm },
    gutter: { width: 36 },
    msgBody: { flex: 1, gap: 2 },
    msgMeta: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    author: { color: colors.text, fontSize: 14, fontWeight: '700' },
    time: { color: colors.textFaint, fontSize: 11, fontFamily: fonts.regular },
    quote: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
    quoteBar: { width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: colors.primary },
    quoteName: { color: colors.textDim, fontSize: 12, fontWeight: '700', maxWidth: '40%' },
    quoteText: { flex: 1, color: colors.textFaint, fontSize: 12 },
    reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 },
    reaction: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    reactionMine: { borderColor: colors.primary },
    reactionText: { color: colors.text, fontSize: 13 },
    menuPreview: { color: colors.textDim, fontSize: 14, lineHeight: 20 },
    emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: 'center' },
    emoji: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
    emojiText: { fontSize: 24 },
    bottom: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    note: { color: colors.textFaint, fontSize: 11, lineHeight: 16 },
    replyBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    replyLabel: { color: colors.primary, fontSize: 11, fontFamily: fonts.bold },
    replyClose: { color: colors.textDim, fontSize: 24, paddingHorizontal: 6 },
    row: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
    input: { minHeight: 48, maxHeight: 140, fontFamily: undefined, fontSize: 15 },
  }),
);
