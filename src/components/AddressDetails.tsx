import { router } from 'expo-router';
import type { NostrEvent } from 'nostr-tools';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { openLink } from '@/lib/open-link';
import { CALENDAR_KINDS, decodeAddressTag, eventWhen, isListKind, LISTING_KIND } from '@/nostr/address';
import { useAccount } from '@/nostr/account';
import { shortNpub } from '@/nostr/keys';
import { displayName, useProfile } from '@/nostr/profiles';
import { type RsvpStatus, rsvpTemplate, useRsvps } from '@/nostr/rsvp';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { Avatar } from './Avatar';
import { EmbeddedAddress } from './EmbeddedAddress';
import { EmbeddedNote } from './EmbeddedNote';

/** How many entries of each sort a list shows (a follow set can hold hundreds). */
const MAX_ENTRIES = 30;

/** All tags of one name that carry a value. */
const tagValues = (e: NostrEvent, name: string) => e.tags.filter((t) => t[0] === name && t[1]);
const first = (e: NostrEvent, name: string) => e.tags.find((t) => t[0] === name)?.[1];

/** A label and its value, one line each. */
function Fact({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue} selectable>
        {value}
      </Text>
    </View>
  );
}

/** A person in a list: picture and name, tap opens the profile. */
function PersonRow({ pubkey }: { pubkey: string }) {
  const styles = useStyles();
  const profile = useProfile(pubkey);
  return (
    <Pressable style={styles.person} onPress={() => router.push({ pathname: '/profile/[pubkey]', params: { pubkey } })}>
      <Avatar pubkey={pubkey} size={32} />
      <Text style={styles.personName} numberOfLines={1}>
        {displayName(profile, shortNpub(pubkey))}
      </Text>
    </Pressable>
  );
}

/** How many faces of people who come are shown next to the numbers. */
const MAX_FACES = 8;

/**
 * Answering a calendar event: three buttons (my answer highlighted) and who
 * comes. A tap publishes an RSVP; a new answer replaces the old one.
 */
function Rsvp({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const { account, canSign, publish, readRelays } = useAccount();
  const address = useMemo(() => ({ kind: event.kind, pubkey: event.pubkey, identifier: first(event, 'd') ?? '' }), [event]);
  const answers = useRsvps(address, readRelays);
  // Shown at once; the relays' copy arrives a moment later.
  const [mine, setMine] = useState<RsvpStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const current = mine ?? (account ? (answers.get(account.pubkey) ?? null) : null);
  const who = (s: RsvpStatus) => [...answers.entries()].filter(([, v]) => v === s).map(([p]) => p);
  const count = (s: RsvpStatus) => [...answers.values()].filter((v) => v === s).length;
  const coming = [...answers.entries()].filter(([, v]) => v === 'accepted').map(([p]) => p);

  const answer = async (status: RsvpStatus) => {
    setBusy(true);
    setError('');
    try {
      await publish(rsvpTemplate(event, address, status));
      setMine(status);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const options: { status: RsvpStatus; label: string }[] = [
    { status: 'accepted', label: t('rsvp.accepted') },
    { status: 'tentative', label: t('rsvp.tentative') },
    { status: 'declined', label: t('rsvp.declined') },
  ];
  return (
    <View style={styles.rsvp}>
      {canSign ? (
        <View style={styles.rsvpRow}>
          {options.map((o) => {
            const on = current === o.status;
            return (
              <Pressable
                key={o.status}
                disabled={busy}
                onPress={() => answer(o.status)}
                style={[styles.rsvpButton, on && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}>
                <Text style={[styles.rsvpText, on && { color: colors.onPrimary }]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {/* Who comes, once anyone answered (a row of zeros says nothing). */}
      {answers.size ? (
        <View style={styles.rsvpRow}>
          {coming.slice(0, MAX_FACES).map((p) => (
            <View key={p} style={styles.face}>
              <Avatar pubkey={p} size={24} />
            </View>
          ))}
          <Text style={styles.rsvpSummary}>{t('rsvp.summary', { yes: count('accepted'), maybe: count('tentative'), no: count('declined') })}</Text>
          <Text style={styles.rsvpToggle} onPress={() => setShowAll((v) => !v)}>
            {showAll ? t('rsvp.showLess') : t('rsvp.showAll')}
          </Text>
        </View>
      ) : null}
      {/* Everyone who answered, grouped by answer. */}
      {showAll
        ? options.map((o) =>
            who(o.status).length ? (
              <View key={o.status} style={styles.list}>
                <Section title={o.label} count={who(o.status).length} />
                {who(o.status).map((p) => (
                  <PersonRow key={p} pubkey={p} />
                ))}
              </View>
            ) : null,
          )
        : null}
    </View>
  );
}

/** A section heading with the number of entries. */
function Section({ title, count }: { title: string; count: number }) {
  const styles = useStyles();
  return <Text style={styles.section}>{`${title} · ${count}`}</Text>;
}

/**
 * What is special about an addressable event beyond its text: date and place
 * of a calendar event, price and place of a listing, the entries of a list.
 * Articles have nothing here (their text is all).
 */
export function AddressDetails({ event }: { event: NostrEvent }) {
  const styles = useStyles();
  const { t, lang } = usePreferences();
  const locations = tagValues(event, 'location').map((tag) => tag[1]);

  if (CALENDAR_KINDS.has(event.kind)) {
    const when = eventWhen(event, lang);
    return (
      <View style={styles.box}>
        {when ? <Fact label={t('article.when')} value={when} /> : null}
        {locations.length ? <Fact label={t('article.where')} value={locations.join('\n')} /> : null}
        <Rsvp event={event} />
      </View>
    );
  }

  if (event.kind === LISTING_KIND) {
    const price = event.tags.find((tag) => tag[0] === 'price');
    const sold = first(event, 'status') === 'sold';
    // ["price", "50", "EUR"] or ["price", "15", "EUR", "month"] for a recurring price.
    const priceText = price ? `${price[1]} ${price[2] ?? ''}${price[3] ? ` / ${price[3]}` : ''}`.trim() : null;
    return (
      <View style={styles.box}>
        {priceText ? <Fact label={t('article.price')} value={sold ? `${priceText} · ${t('article.sold')}` : priceText} /> : null}
        {locations.length ? <Fact label={t('article.where')} value={locations.join('\n')} /> : null}
      </View>
    );
  }

  if (isListKind(event.kind)) {
    const people = tagValues(event, 'p').map((tag) => tag[1]);
    const notes = tagValues(event, 'e').map((tag) => ({ id: tag[1], relays: tag[2] ? [tag[2]] : [] }));
    const addresses = tagValues(event, 'a').flatMap((tag) => {
      const a = decodeAddressTag(tag[1], tag[2]);
      return a ? [a] : [];
    });
    const hashtags = tagValues(event, 't').map((tag) => tag[1]);
    const links = tagValues(event, 'r').map((tag) => tag[1]);
    return (
      <View style={styles.list}>
        {people.length ? (
          <>
            <Section title={t('article.people')} count={people.length} />
            {people.slice(0, MAX_ENTRIES).map((p) => (
              <PersonRow key={p} pubkey={p} />
            ))}
          </>
        ) : null}
        {addresses.length ? (
          <>
            <Section title={t('article.entries')} count={addresses.length} />
            {addresses.slice(0, MAX_ENTRIES).map((a) => (
              <EmbeddedAddress key={`${a.kind}:${a.pubkey}:${a.identifier}`} address={a} />
            ))}
          </>
        ) : null}
        {notes.length ? (
          <>
            <Section title={t('article.notes')} count={notes.length} />
            {notes.slice(0, MAX_ENTRIES).map((n) => (
              <EmbeddedNote key={n.id} id={n.id} relays={n.relays} hideMissing />
            ))}
          </>
        ) : null}
        {hashtags.length ? (
          <View style={styles.tags}>
            {hashtags.map((tag) => (
              <Text key={tag} style={styles.hashtag} onPress={() => router.push({ pathname: '/tag/[tag]', params: { tag: tag.toLowerCase() } })}>
                #{tag}
              </Text>
            ))}
          </View>
        ) : null}
        {links.length ? (
          <>
            <Section title={t('article.links')} count={links.length} />
            {links.slice(0, MAX_ENTRIES).map((url) => (
              <Text key={url} style={styles.link} numberOfLines={1} onPress={() => openLink(url)}>
                {url.replace(/^https?:\/\//, '')}
              </Text>
            ))}
          </>
        ) : null}
      </View>
    );
  }

  return null;
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    box: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: space.sm + 4, gap: space.sm, backgroundColor: colors.surface },
    fact: { gap: 2 },
    factLabel: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase' },
    factValue: { color: colors.text, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
    list: { gap: space.sm },
    rsvp: { gap: space.sm, paddingTop: space.xs },
    rsvpRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
    rsvpButton: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 16, paddingHorizontal: space.sm + 4, paddingVertical: 6 },
    rsvpText: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
    rsvpSummary: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13 },
    rsvpToggle: { color: colors.primary, fontFamily: fonts.medium, fontSize: 13 },
    face: { marginRight: -space.sm - 4 },
    error: { color: colors.danger, fontFamily: fonts.regular, fontSize: 12 },
    section: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', paddingTop: space.sm },
    person: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 2 },
    personName: { flexShrink: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 15 },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    hashtag: { color: colors.accent, fontFamily: fonts.medium, fontSize: 15 },
    link: { color: colors.accent, fontFamily: fonts.regular, fontSize: 14 },
  }),
);
