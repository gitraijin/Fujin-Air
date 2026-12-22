import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  PanResponder,
  type PanResponderInstance,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { NetImage as Image } from '@/components/NetImage';
import { canSaveImages, saveImage, shareMedia } from '@/media/share';
import { closeViewer, useViewer } from '@/media/viewer';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, space } from '@/theme';

const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 280;
/** Dragged this far down (not zoomed in), the viewer closes. */
const CLOSE_DISTANCE = 120;
/** How long "Saved" and errors stay. */
const MESSAGE_MS = 2500;

type Touch = { pageX: number; pageY: number };
const distance = (a: Touch, b: Touch) => Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The gestures of one zoomable picture: two fingers pinch (around the point
 * between them), a double tap zooms in at that spot or back out, one finger
 * moves a zoomed picture. Not zoomed, a drag down closes the viewer; sideways
 * goes to the next picture (the list around it). A class, so the gesture
 * state lives outside React's render.
 */
class ZoomGesture {
  readonly scale = new Animated.Value(1);
  readonly x = new Animated.Value(0);
  readonly y = new Animated.Value(0);
  readonly responder: PanResponderInstance;
  private now = { scale: 1, x: 0, y: 0 };
  private start = { scale: 1, x: 0, y: 0, dist: 0, cx: 0, cy: 0, fingers: 0 };
  private lastTap = 0;
  private tapTimer: ReturnType<typeof setTimeout> | null = null;
  private width = 1;
  private height = 1;
  private onZoom: (zoomed: boolean) => void = () => {};
  private onTap: () => void = () => {};

  constructor(private readonly drag: Animated.Value) {
    this.responder = PanResponder.create({
      onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length === 2,
      onMoveShouldSetPanResponder: (e, g) =>
        e.nativeEvent.touches.length === 2 || this.now.scale > 1.01 || (g.dy > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => this.begin(e.nativeEvent.touches as unknown as Touch[]),
      onPanResponderMove: (e, g) => this.move(e.nativeEvent.touches as unknown as Touch[], g.dy),
      onPanResponderRelease: (_, g) => this.release(g.dy),
      onPanResponderTerminate: () => Animated.spring(this.drag, { toValue: 0, useNativeDriver: true }).start(),
    });
  }

  setup(width: number, height: number, onZoom: (zoomed: boolean) => void, onTap: () => void) {
    this.width = width;
    this.height = height;
    this.onZoom = onZoom;
    this.onTap = onTap;
  }

  private set(scale: number, x: number, y: number, animated = false) {
    const lx = (this.width * (scale - 1)) / 2;
    const ly = (this.height * (scale - 1)) / 2;
    const v = { scale, x: clamp(x, -lx, lx), y: clamp(y, -ly, ly) };
    const wasZoomed = this.now.scale > 1.01;
    this.now = v;
    if (animated) {
      Animated.parallel([
        Animated.spring(this.scale, { toValue: v.scale, useNativeDriver: true, bounciness: 0 }),
        Animated.spring(this.x, { toValue: v.x, useNativeDriver: true, bounciness: 0 }),
        Animated.spring(this.y, { toValue: v.y, useNativeDriver: true, bounciness: 0 }),
      ]).start();
    } else {
      this.scale.setValue(v.scale);
      this.x.setValue(v.x);
      this.y.setValue(v.y);
    }
    if (wasZoomed !== v.scale > 1.01) this.onZoom(v.scale > 1.01);
  }

  private begin(touches: Touch[]) {
    const [a, b] = touches;
    this.start = {
      ...this.now,
      fingers: touches.length,
      dist: b ? distance(a, b) : 0,
      cx: b ? (a.pageX + b.pageX) / 2 : a.pageX,
      cy: b ? (a.pageY + b.pageY) / 2 : a.pageY,
    };
  }

  private move(touches: Touch[], dy: number) {
    if (touches.length !== this.start.fingers) this.begin(touches);
    const s = this.start;
    const { width, height } = this;
    if (touches.length === 2) {
      const [a, b] = touches;
      const scale = clamp((s.scale * distance(a, b)) / (s.dist || 1), 1, MAX_SCALE);
      const cx = (a.pageX + b.pageX) / 2;
      const cy = (a.pageY + b.pageY) / 2;
      // The spot under the fingers stays under the fingers.
      const px = (s.cx - width / 2 - s.x) / s.scale;
      const py = (s.cy - height / 2 - s.y) / s.scale;
      this.set(scale, cx - width / 2 - px * scale, cy - height / 2 - py * scale);
    } else if (this.now.scale > 1.01) {
      this.set(this.now.scale, s.x + (touches[0].pageX - s.cx), s.y + (touches[0].pageY - s.cy));
    } else {
      this.drag.setValue(Math.max(0, dy));
    }
  }

  private release(dy: number) {
    if (this.now.scale > 1.05) return;
    this.set(1, 0, 0, true);
    if (this.start.fingers === 1 && dy > CLOSE_DISTANCE) closeViewer();
    else Animated.spring(this.drag, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
  }

  /** One tap shows or hides the bar; two zoom in at that spot, or back out. */
  tap(pageX: number, pageY: number) {
    const t = Date.now();
    if (t - this.lastTap < DOUBLE_TAP_MS) {
      if (this.tapTimer) clearTimeout(this.tapTimer);
      this.lastTap = 0;
      if (this.now.scale > 1.01) this.set(1, 0, 0, true);
      else {
        const k = DOUBLE_TAP_SCALE;
        this.set(k, -(pageX - this.width / 2) * (k - 1), -(pageY - this.height / 2) * (k - 1), true);
      }
      return;
    }
    this.lastTap = t;
    this.tapTimer = setTimeout(() => this.onTap(), DOUBLE_TAP_MS);
  }
}

function ZoomImage({
  url,
  width,
  height,
  onZoom,
  onTap,
  drag,
}: {
  url: string;
  width: number;
  height: number;
  onZoom: (zoomed: boolean) => void;
  onTap: () => void;
  drag: Animated.Value;
}) {
  const [gesture] = useState(() => new ZoomGesture(drag));
  useEffect(() => gesture.setup(width, height, onZoom, onTap), [gesture, width, height, onZoom, onTap]);
  return (
    <View style={{ width, height }} {...gesture.responder.panHandlers}>
      <Pressable style={StyleSheet.absoluteFill} onPress={(e) => gesture.tap(e.nativeEvent.pageX, e.nativeEvent.pageY)}>
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: gesture.x }, { translateY: gesture.y }, { scale: gesture.scale }] }]}>
          <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" />
        </Animated.View>
      </Pressable>
    </View>
  );
}

/** The picture viewer, full screen over everything (opened with openViewer). */
export function ImageViewerHost() {
  const viewer = useViewer();
  if (!viewer) return null;
  return <Viewer key={`${viewer.urls.join('|')}#${viewer.index}`} urls={viewer.urls} index={viewer.index} />;
}

function Viewer({ urls, index }: { urls: string[]; index: number }) {
  const { t } = usePreferences();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState(index);
  const [zoomed, setZoomed] = useState(false);
  const [bar, setBar] = useState(true);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const [message, setMessage] = useState('');
  const [drag] = useState(() => new Animated.Value(0));
  const toggleBar = useCallback(() => setBar((b) => !b), []);
  const fade = drag.interpolate({ inputRange: [0, 300], outputRange: [1, 0.3], extrapolate: 'clamp' });

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const share = async () => {
    setBusy('share');
    setMessage('');
    try {
      await shareMedia(urls[current], 'image');
    } catch {
      setMessage(t('viewer.shareFailed'));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setBusy('save');
    setMessage('');
    try {
      await saveImage(urls[current]);
      setMessage(t('viewer.saved'));
    } catch {
      setMessage(t('viewer.saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={closeViewer}>
      <StatusBar barStyle="light-content" />
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]} />
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: drag }] }]}>
        <FlatList
          data={urls}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed && urls.length > 1}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(u, i) => `${i}:${u}`}
          onMomentumScrollEnd={(e) => setCurrent(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => <ZoomImage url={item} width={width} height={height} onZoom={setZoomed} onTap={toggleBar} drag={drag} />}
        />
      </Animated.View>
      {bar ? (
        <View style={[styles.bar, { paddingTop: insets.top + space.sm }]}>
          <View style={styles.side}>
            <Pressable onPress={closeViewer} hitSlop={12} accessibilityLabel={t('common.back')} style={styles.button}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          <Text style={styles.count}>{urls.length > 1 ? `${current + 1} / ${urls.length}` : ''}</Text>
          <View style={[styles.side, styles.actions]}>
            {canSaveImages ? (
              <Pressable onPress={save} hitSlop={4} accessibilityRole="button" accessibilityLabel={t('viewer.save')} style={styles.button} disabled={busy !== null}>
                {busy === 'save' ? <ActivityIndicator color="#fff" /> : <Icon name="download" color="#fff" size={22} />}
              </Pressable>
            ) : null}
            <Pressable onPress={share} hitSlop={4} accessibilityRole="button" accessibilityLabel={t('viewer.share')} style={styles.button} disabled={busy !== null}>
              {busy === 'share' ? <ActivityIndicator color="#fff" /> : <Icon name="share" color="#fff" size={22} />}
            </Pressable>
          </View>
        </View>
      ) : null}
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.message, { bottom: insets.bottom + space.lg }]}>{message}</Text> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#000' },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingBottom: space.sm,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  side: { flex: 1, flexDirection: 'row' },
  actions: { justifyContent: 'flex-end', gap: space.sm },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  close: { color: '#fff', fontSize: 20 },
  count: { color: '#fff', fontFamily: fonts.medium, fontSize: 15 },
  message: { position: 'absolute', alignSelf: 'center', color: '#fff', backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 12 },
});
