import { router } from 'expo-router';
import { openLink } from '@/lib/open-link';
import { parse } from 'nostr-tools/nip27';
import { Fragment, isValidElement, type ReactNode, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type Address, addressKey } from '@/nostr/address';
import { openViewer } from '@/media/viewer';
import { mirrorsOf } from '@/nostr/blossom';
import { shortNpub } from '@/nostr/keys';
import { Collapsible } from './Collapsible';
import { ReaderText } from './ReaderOptions';
import { EmbeddedAddress } from './EmbeddedAddress';
import { EmbeddedNote } from './EmbeddedNote';
import { FitImage } from './FitImage';
import { LinkPreview } from './LinkPreview';
import { AudioBlock, VideoBlock } from './MediaBlocks';
import { youtubeId } from '@/media/youtube';
import { usePreferences } from '@/preferences/PreferencesContext';
import { displayName, useProfile } from '@/nostr/profiles';
import { makeStyles, space } from '@/theme';

function Mention({ pubkey }: { pubkey: string }) {
  const styles = useStyles();
  const profile = useProfile(pubkey);
  return (
    <Text style={styles.link} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}>
      @{displayName(profile, shortNpub(pubkey))}
    </Text>
  );
}

/** A picture of a note; when its server fails, the same blob is tried on other Blossom servers. */
/** A picture of the note; a tap opens it full screen (zoom, swipe to the others, share). */
function NoteImage({ url, all, onLongPress }: { url: string; all: string[]; onLongPress?: () => void }) {
  const styles = useStyles();
  const [attempt, setAttempt] = useState(0);
  const candidates = useMemo(() => [url, ...mirrorsOf(url)], [url]);
  const src = candidates[attempt];
  if (!src) return null;
  return (
    <Pressable onPress={() => openViewer(all.map((u) => (u === url ? src : u)), all.indexOf(url))} onLongPress={onLongPress} accessibilityRole="imagebutton">
      <FitImage uri={src} style={styles.image} onError={() => setAttempt((a) => a + 1)} />
    </Pressable>
  );
}

type Block = ReturnType<typeof parse> extends Iterable<infer B> ? B : never;

/** Blocks that are not part of the text: media below it, quoted notes as cards, the link of a shown preview card. */
function isHidden(b: Block, previewed: string | null): boolean {
  if (b.type === 'image' || b.type === 'video' || b.type === 'audio') return true;
  if (b.type === 'url') return b.url === previewed;
  return b.type === 'reference' && (('id' in b.pointer && !!(b.pointer as { id?: string }).id) || isAddress(b.pointer));
}

/** An naddr pointer: kind, author and name (`identifier`) instead of an id. */
function isAddress(p: object): p is Address {
  return 'identifier' in p && 'kind' in p && 'pubkey' in p;
}

/** Note text with links, mentions, hashtags; images are shown below the text. */
/** `collapse`: long text (with its quoted notes) is cut with "Show more"; pictures and players below stay whole. */
type NoteContentProps = Parameters<typeof NoteContentBody>[0];

/**
 * The text of a note in the reading settings (text size, font, line spacing):
 * its styles must be made inside them, so the body is its own component.
 */
export function NoteContent(props: NoteContentProps) {
  return (
    <ReaderText>
      <NoteContentBody {...props} />
    </ReaderText>
  );
}

function NoteContentBody({
  content,
  numberOfLines,
  textOnly = false,
  collapse = false,
  collapseHeight,
  fadeColor,
  onMediaLongPress,
}: {
  content: string;
  /** A long press on a picture (e.g. a chat's message menu instead of the viewer). */
  onMediaLongPress?: () => void;
  numberOfLines?: number;
  textOnly?: boolean;
  collapse?: boolean;
  collapseHeight?: number;
  /** Background under the text, for the fade of a cut text (cards are not the page colour). */
  fadeColor?: string;
}) {
  const styles = useStyles();
  const blocks = useMemo(() => [...parse(content)], [content]);
  const { linkPreviews, youtube } = usePreferences();
  const images = blocks.filter((b) => b.type === 'image').map((b) => (b as { url: string }).url);
  const urlsOf = (type: string) => blocks.filter((b) => b.type === type).map((b) => (b as { url: string }).url);
  const videos = urlsOf('video');
  const audios = urlsOf('audio');
  // One preview card per note, for the first plain link (compact views show none).
  const previewUrl = linkPreviews && !numberOfLines && !textOnly ? urlsOf('url').find((u) => youtube || !youtubeId(u)) : undefined;
  // The link the preview card stands for, once the card is there (until then, and if it fails, the link stays).
  const [shownPreview, setShownPreview] = useState<string | null>(null);
  const previewed = previewUrl && shownPreview === previewUrl ? previewUrl : null;
  // Quoted notes (nostr:note / nevent) are shown as cards below the text.
  const quotes = blocks
    .flatMap((b) => {
      if (b.type !== 'reference') return [];
      const p = b.pointer as { id?: string; relays?: string[] };
      return p.id ? [{ id: p.id, relays: p.relays ?? [] }] : [];
    })
    .filter((q, i, all) => all.findIndex((x) => x.id === q.id) === i);
  // Linked addressable events (nostr:naddr: articles, live streams …) as cards too.
  const addresses = blocks
    .flatMap((b) => (b.type === 'reference' && isAddress(b.pointer) ? [b.pointer] : []))
    .filter((a, i, all) => all.findIndex((x) => addressKey(x) === addressKey(a)) === i);

  const inline = blocks.map((b, i) => {
    switch (b.type) {
      case 'text':
        // Before nothing but pictures and players, trailing line breaks would leave a gap.
        return <Fragment key={i}>{blocks.slice(i + 1).every((x) => isHidden(x, previewed)) ? b.text.trimEnd() : b.text}</Fragment>;
      case 'image':
      case 'video':
      case 'audio':
        // Shown as a picture or player below the text, not as a link.
        return null;
      case 'url':
        if (b.url === previewed) return null;
        return (
          <Text key={i} style={styles.link} onPress={() => openLink(b.url)}>
            {b.url.replace(/^https?:\/\//, '')}
          </Text>
        );
      case 'hashtag':
        return (
          <Text
            key={i}
            style={styles.hashtag}
            onPress={() => router.push({ pathname: '/tag/[tag]', params: { tag: b.value.toLowerCase() } })}>
            #{b.value}
          </Text>
        );
      case 'reference': {
        const p = b.pointer as { pubkey?: string; id?: string; identifier?: string };
        if ('id' in p && p.id) return null; // shown as a card below
        if (isAddress(p)) return null; // also a card below
        if (p.pubkey && !('identifier' in p)) return <Mention key={i} pubkey={p.pubkey} />;
        return <Fragment key={i}>{content.slice(b.start, b.end)}</Fragment>;
      }
      default:
        return <Fragment key={i}>{content.slice(b.start, b.end)}</Fragment>;
    }
  });

  // Quoted notes and linked articles sit where they are in the text (as in Amethyst):
  // the text is split into pieces around them.
  const pieces: { text: ReactNode[]; card?: ReactNode }[] = [{ text: [] }];
  const placed = new Set<string>();
  blocks.forEach((b, i) => {
    if (b.type === 'reference' && !textOnly) {
      const p = b.pointer as { id?: string; relays?: string[] };
      const key = p.id ? p.id : isAddress(b.pointer) ? addressKey(b.pointer) : null;
      if (key && !placed.has(key) && placed.size < 3) {
        placed.add(key);
        const card = p.id ? <EmbeddedNote key={key} id={p.id} relays={p.relays ?? []} /> : <EmbeddedAddress key={key} address={b.pointer as Address} />;
        pieces.push({ text: [], card });
        return;
      }
    }
    pieces[pieces.length - 1].text.push(inline[i]);
  });
  // Line breaks around a card would leave gaps: trim the text on both sides of it.
  const textOf = (n: ReactNode) =>
    isValidElement(n) && n.type === Fragment && typeof (n.props as { children?: unknown }).children === 'string' ? (n.props as { children: string }).children : null;
  pieces.forEach((piece, i) => {
    const first = piece.text.findIndex((n) => n !== null);
    const firstText = first >= 0 ? textOf(piece.text[first]) : null;
    if (i > 0 && firstText !== null) piece.text[first] = <Fragment key={`s${i}`}>{firstText.trimStart()}</Fragment>;
    const lastIdx = piece.text.length - 1 - [...piece.text].reverse().findIndex((n) => n !== null);
    const lastText = lastIdx < piece.text.length ? textOf(piece.text[lastIdx]) : null;
    if (i < pieces.length - 1 && lastText !== null) piece.text[lastIdx] = <Fragment key={`e${i}`}>{lastText.trimEnd()}</Fragment>;
  });
  const isBlank = (nodes: ReactNode[]) =>
    nodes.every((n) => n === null || textOf(n)?.trim() === '');

  return (
    <View style={styles.wrap}>
      <Collapsible id={content} enabled={collapse} maxHeight={collapseHeight} fadeColor={fadeColor}>
        <View style={styles.wrap}>
          {pieces.map((piece, i) => (
            <Fragment key={i}>
              {piece.card}
              {!isBlank(piece.text) ? (
                // Keyed by the note: a selectable text on Android keeps painting the old
                // text when a recycled feed row only gets new children (ghost lines over
                // the new note). A new key makes it a fresh view for every note.
                <Text
                  key={`${i}:${content}`}
                  style={textOnly ? styles.brief : styles.text}
                  numberOfLines={numberOfLines}
                  selectable={!textOnly}>
                  {piece.text}
                </Text>
              ) : null}
            </Fragment>
          ))}
        </View>
      </Collapsible>
      {textOnly ? null : (
        <>
          {videos.slice(0, 2).map((url) => (
            <VideoBlock key={url} url={url} />
          ))}
          {audios.slice(0, 2).map((url) => (
            <AudioBlock key={url} url={url} />
          ))}
          {previewUrl && !quotes.length && !addresses.length ? <LinkPreview url={previewUrl} onShown={(shown) => setShownPreview(shown ? previewUrl : null)} /> : null}
          {images.slice(0, 4).map((url) => (
            <NoteImage key={url} url={url} all={images} onLongPress={onMediaLongPress} />
          ))}
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.sm },
    text: { color: colors.text, fontSize: 15, lineHeight: 21 },
    brief: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
    link: { color: colors.accent },
    hashtag: { color: colors.primary },
    image: { borderRadius: 8, backgroundColor: colors.surface },
  }),
);
