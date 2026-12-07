import { type Token, type Tokens, lexer } from 'marked';
import { nip19 } from 'nostr-tools';
import { Fragment, type ReactNode, useMemo } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, type TextStyle, View } from 'react-native';

import { openLink } from '@/lib/open-link';
import { NOSTR_REF, openNostrRef } from '@/lib/nostr-link';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { fonts, makeStyles, space } from '@/theme';

import { openViewer } from '@/media/viewer';
import { FitImage } from './FitImage';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/** A person named in the text: @name, tap opens the profile. */
function PersonRef({ pubkey, code }: { pubkey: string; code: string }) {
  const styles = useStyles();
  const profile = useProfile(pubkey);
  return (
    <Text style={styles.link} onPress={() => openNostrRef(code)}>
      @{displayName(profile, shortNpub(pubkey))}
    </Text>
  );
}

/** Plain text with nostr references (nostr:npub…, note…, naddr…) turned into links. */
function RichText({ text, k }: { text: string; k: string }) {
  const styles = useStyles();
  const parts = text.split(new RegExp(NOSTR_REF.source, 'g'));
  // split with one capture group: even indexes are text, odd ones the codes.
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part ? <Fragment key={`${k}.${i}`}>{part}</Fragment> : null;
        let pubkey: string | null = null;
        try {
          const d = nip19.decode(part);
          if (d.type === 'npub') pubkey = d.data;
          if (d.type === 'nprofile') pubkey = d.data.pubkey;
        } catch {
          return <Fragment key={`${k}.${i}`}>{part}</Fragment>;
        }
        if (pubkey) return <PersonRef key={`${k}.${i}`} pubkey={pubkey} code={part} />;
        return (
          <Text key={`${k}.${i}`} style={styles.link} onPress={() => openNostrRef(part)}>
            {`${part.slice(0, 12)}…`}
          </Text>
        );
      })}
    </>
  );
}

/** Inline tokens (inside a paragraph, heading, list item) as nested Text. */
function Inline({ tokens, k }: { tokens: Token[]; k: string }) {
  const styles = useStyles();
  return (
    <>
      {tokens.map((t, i) => {
        const key = `${k}.${i}`;
        switch (t.type) {
          case 'strong':
            return (
              <Text key={key} style={styles.strong}>
                <Inline tokens={t.tokens ?? []} k={key} />
              </Text>
            );
          case 'em':
            return (
              <Text key={key} style={styles.em}>
                <Inline tokens={t.tokens ?? []} k={key} />
              </Text>
            );
          case 'del':
            return (
              <Text key={key} style={styles.del}>
                <Inline tokens={t.tokens ?? []} k={key} />
              </Text>
            );
          case 'codespan':
            return (
              <Text key={key} style={styles.codespan}>
                {t.text}
              </Text>
            );
          case 'br':
            return <Fragment key={key}>{'\n'}</Fragment>;
          case 'link': {
            const href = (t as Tokens.Link).href;
            return (
              <Text key={key} style={styles.link} onPress={() => (/^nostr:/.test(href) ? openNostrRef(href) : openLink(href))}>
                <Inline tokens={t.tokens ?? []} k={key} />
              </Text>
            );
          }
          case 'text':
          case 'escape':
            // A text token can hold more inline tokens (e.g. inside list items).
            return 'tokens' in t && t.tokens?.length ? <Inline key={key} tokens={t.tokens} k={key} /> : <RichText key={key} text={t.text} k={key} />;
          default:
            // html and anything unknown: show the raw text rather than nothing.
            return <Fragment key={key}>{'text' in t ? String(t.text) : t.raw}</Fragment>;
        }
      })}
    </>
  );
}

/**
 * A paragraph may hold pictures, and a picture cannot sit inside Text:
 * split it into text runs and pictures, each its own block.
 */
function Paragraph({ tokens, k, style }: { tokens: Token[]; k: string; style?: TextStyle }) {
  const styles = useStyles();
  const runs: (Token[] | Tokens.Image)[] = [];
  for (const t of tokens) {
    if (t.type === 'image') runs.push(t as Tokens.Image);
    else if (Array.isArray(runs[runs.length - 1])) (runs[runs.length - 1] as Token[]).push(t);
    else runs.push([t]);
  }
  return (
    <>
      {runs.map((run, i) =>
        Array.isArray(run) ? (
          // Leave out runs that are only blanks (between two pictures).
          run.every((t) => t.type === 'text' && !t.raw.trim()) ? null : (
            <Text key={`${k}.${i}`} style={[styles.text, style]} selectable>
              <Inline tokens={run} k={`${k}.${i}`} />
            </Text>
          )
        ) : (
          <Pressable key={`${k}.${i}`} onPress={() => openViewer([run.href])} accessibilityRole="imagebutton">
            <FitImage uri={run.href} style={styles.image} />
          </Pressable>
        ),
      )}
    </>
  );
}

/** Block tokens: headings, paragraphs, lists, quotes, code, rules, tables. */
function Blocks({ tokens, k }: { tokens: Token[]; k: string }) {
  const styles = useStyles();
  return (
    <>
      {tokens.map((t, i) => {
        const key = `${k}.${i}`;
        switch (t.type) {
          case 'space':
            return null;
          case 'heading': {
            const level = Math.min((t as Tokens.Heading).depth, 4) as 1 | 2 | 3 | 4;
            return (
              <Text key={key} style={[styles.heading, styles[`h${level}`]]} selectable>
                <Inline tokens={t.tokens ?? []} k={key} />
              </Text>
            );
          }
          case 'paragraph':
            return <Paragraph key={key} tokens={t.tokens ?? []} k={key} />;
          case 'text':
            // Loose text at block level (list items): same as a paragraph.
            return <Paragraph key={key} tokens={'tokens' in t && t.tokens ? t.tokens : [t]} k={key} />;
          case 'blockquote':
            return (
              <View key={key} style={styles.quote}>
                <Blocks tokens={t.tokens ?? []} k={key} />
              </View>
            );
          case 'list': {
            const list = t as Tokens.List;
            const start = typeof list.start === 'number' ? list.start : 1;
            return (
              <View key={key} style={styles.list}>
                {list.items.map((item, n) => (
                  <View key={`${key}.${n}`} style={styles.item}>
                    <Text style={styles.bullet}>{item.task ? (item.checked ? '☑' : '☐') : list.ordered ? `${start + n}.` : '•'}</Text>
                    <View style={styles.grow}>
                      <Blocks tokens={item.tokens} k={`${key}.${n}`} />
                    </View>
                  </View>
                ))}
              </View>
            );
          }
          case 'code':
            return (
              <ScrollView key={key} horizontal style={styles.codeBox} contentContainerStyle={styles.codeInner}>
                <Text style={styles.code} selectable>
                  {(t as Tokens.Code).text}
                </Text>
              </ScrollView>
            );
          case 'hr':
            return <View key={key} style={styles.hr} />;
          case 'table': {
            const table = t as Tokens.Table;
            return (
              <ScrollView key={key} horizontal style={styles.tableBox}>
                <View>
                  {[table.header, ...table.rows].map((row, r) => (
                    <View key={`${key}.${r}`} style={[styles.row, r === 0 && styles.headRow]}>
                      {row.map((cell, c) => (
                        <Text key={`${key}.${r}.${c}`} style={[styles.cell, r === 0 && styles.strong]}>
                          <Inline tokens={cell.tokens} k={`${key}.${r}.${c}`} />
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          }
          default:
            // html blocks and the rest: as plain text, never silently dropped.
            return t.raw.trim() ? (
              <Text key={key} style={styles.text} selectable>
                {t.raw.trim()}
              </Text>
            ) : null;
        }
      })}
    </>
  );
}

/** Markdown (an article body) as native views; `marked` only splits it into tokens. */
export function Markdown({ text }: { text: string }): ReactNode {
  const styles = useStyles();
  const tokens = useMemo(() => lexer(text), [text]);
  return (
    <View style={styles.wrap}>
      <Blocks tokens={tokens} k="md" />
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.sm + 4 },
    text: { color: colors.text, fontFamily: fonts.regular, fontSize: 16, lineHeight: 25 },
    heading: { color: colors.text, fontFamily: fonts.bold, marginTop: space.sm },
    h1: { fontSize: 24, lineHeight: 30 },
    h2: { fontSize: 21, lineHeight: 27 },
    h3: { fontSize: 18, lineHeight: 24 },
    h4: { fontSize: 16, lineHeight: 22 },
    strong: { fontFamily: fonts.bold },
    em: { fontStyle: 'italic' },
    del: { textDecorationLine: 'line-through' },
    link: { color: colors.accent },
    codespan: { fontFamily: MONO, fontSize: 14, backgroundColor: colors.surface },
    codeBox: { borderRadius: 8, backgroundColor: colors.surface },
    codeInner: { padding: space.sm + 2 },
    code: { color: colors.text, fontFamily: MONO, fontSize: 13, lineHeight: 19 },
    quote: { borderLeftWidth: 3, borderLeftColor: colors.primary, paddingLeft: space.sm + 4, gap: space.sm },
    list: { gap: space.xs },
    item: { flexDirection: 'row', gap: space.sm },
    bullet: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 16, lineHeight: 25, minWidth: 16 },
    grow: { flex: 1, gap: space.xs },
    hr: { height: 1, backgroundColor: colors.border, marginVertical: space.sm },
    image: { borderRadius: 8, backgroundColor: colors.surface },
    tableBox: { borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
    row: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border },
    headRow: { borderTopWidth: 0, backgroundColor: colors.surface },
    cell: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, padding: space.sm, minWidth: 90, maxWidth: 220 },
  }),
);
