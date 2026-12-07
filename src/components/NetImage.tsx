import { Image, type ImageProps } from 'expo-image';
import { useEffect, useRef, useState } from 'react';

import { RaijinTor } from '../../modules/raijin-tor';
import { isOnionUrl, torAvailable, useTorMode } from '@/net/tor';

/**
 * expo-image, but with "everything over Tor" the picture is fetched through
 * Tor (as bytes, shown from memory): the image loader itself cannot use a
 * proxy, and a picture loaded directly would reveal the IP address.
 */
const MAX_CACHED = 150;
const PARALLEL = 4;
const cache = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let running = 0;

function next() {
  if (running >= PARALLEL) return;
  const job = queue.shift();
  if (!job) return;
  running++;
  job();
}

function fetchViaTor(uri: string): Promise<string | null> {
  const known = cache.get(uri);
  if (known) {
    // Most recently used goes to the end.
    cache.delete(uri);
    cache.set(uri, known);
    return known;
  }
  const promise = new Promise<string | null>((resolve) => {
    queue.push(() => {
      RaijinTor!
        .request({
          url: uri,
          method: 'GET',
          headers: { Accept: 'image/*' },
          timeoutMs: 60_000,
          viaTor: true,
          trustAllCerts: isOnionUrl(uri),
          firstLineOnly: false,
          responseBase64: true,
        })
        .then((res) => {
          const type = (res.contentType || 'image/jpeg').split(';')[0];
          resolve(res.status >= 200 && res.status < 300 && res.body ? `data:${type};base64,${res.body}` : null);
        })
        .catch(() => resolve(null))
        .finally(() => {
          running--;
          next();
        });
    });
    next();
  });
  cache.set(uri, promise);
  // Failed loads may be retried later.
  promise.then((v) => v === null && cache.delete(uri));
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  return promise;
}

function remoteUri(source: ImageProps['source']): string | null {
  const uri = source && typeof source === 'object' && !Array.isArray(source) ? (source as { uri?: string }).uri : undefined;
  return uri && /^https?:\/\//i.test(uri) ? uri : null;
}

export function NetImage(props: ImageProps) {
  const mode = useTorMode();
  const uri = remoteUri(props.source);
  const viaTor = torAvailable && mode === 'all' && uri !== null;
  const [loaded, setLoaded] = useState<{ uri: string; data: string | null } | null>(null);
  // A ref, not a dependency: callers pass inline functions.
  const onError = useRef(props.onError);
  useEffect(() => {
    onError.current = props.onError;
  });

  useEffect(() => {
    if (!viaTor || !uri) return;
    let alive = true;
    fetchViaTor(uri).then((data) => {
      if (!alive) return;
      setLoaded({ uri, data });
      if (data === null) onError.current?.({ error: 'tor' });
    });
    return () => {
      alive = false;
    };
  }, [viaTor, uri]);

  if (!viaTor) return <Image {...props} />;
  const data = loaded?.uri === uri ? loaded.data : null;
  // Until the bytes are there, an empty image keeps the layout.
  return <Image {...props} source={data ? { uri: data } : null} cachePolicy="memory" />;
}
