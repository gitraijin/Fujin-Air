import { type ReactNode, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  type PanResponderGestureState,
  type PanResponderInstance,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { fonts, makeStyles, space, useTheme } from '@/theme';

import { Mono } from './ui';

/** Dragged this far down (or flicked), the sheet closes. */
const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 0.9;

/** idle, being dragged, or far enough that letting go closes it. */
type Phase = 'idle' | 'drag' | 'armed';

/**
 * Drag-to-close for a sheet. Two ways in: the handle (bar, title, side
 * edges) grabs at once; the content only gives the drag away when it is
 * scrolled to the top and the move is clearly downward.
 */
class SheetGesture {
  // Starts below the screen: the sheet slides in itself (see Sheet).
  readonly drag: Animated.Value;
  private scrollY = 0;
  private onClose: () => void = () => {};
  private onPhase: (phase: Phase) => void = () => {};
  private phase: Phase = 'idle';
  readonly handle: PanResponderInstance;
  readonly content: PanResponderInstance;

  constructor(private readonly height: number) {
    this.drag = new Animated.Value(height);
    const move = (_: unknown, g: PanResponderGestureState) => {
      const dy = Math.max(0, g.dy);
      this.drag.setValue(dy);
      this.setPhase(dy > CLOSE_DISTANCE ? 'armed' : 'drag');
    };
    const release = (_: unknown, g: PanResponderGestureState) => {
      if (g.dy > CLOSE_DISTANCE || g.vy > CLOSE_VELOCITY) {
        this.close();
      } else {
        this.springBack();
      }
    };
    const shared = {
      onPanResponderGrant: () => this.setPhase('drag'),
      onPanResponderMove: move,
      onPanResponderRelease: release,
      onPanResponderTerminate: () => this.springBack(),
      onPanResponderTerminationRequest: () => false,
    };
    this.handle = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      ...shared,
    });
    this.content = PanResponder.create({
      // Taps keep working; only a clear downward drag at the top takes over (also from the list).
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5 && this.scrollY <= 0,
      ...shared,
    });
  }

  /** In from below; the backdrop fades in with it. */
  open() {
    Animated.timing(this.drag, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }

  /** Out to the bottom (backdrop fading with it), then gone. */
  close() {
    Animated.timing(this.drag, { toValue: this.height, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => this.onClose());
  }

  private springBack() {
    this.setPhase('idle');
    Animated.spring(this.drag, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
  }

  private setPhase(phase: Phase) {
    if (phase === this.phase) return;
    this.phase = phase;
    this.onPhase(phase);
  }

  setScroll(y: number) {
    this.scrollY = y;
  }

  setCallbacks(onClose: () => void, onPhase: (phase: Phase) => void) {
    this.onClose = onClose;
    this.onPhase = onPhase;
  }
}

/**
 * A panel sliding up from the bottom. Closes with a tap outside, back, or by
 * dragging it down: at the bar, the title, the side edges, or anywhere once
 * its content is scrolled to the top. The bar shows the drag: wider in the
 * accent color while held, green once letting go would close the sheet.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Or a function, given a close that slides the sheet out first. */
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { height } = useWindowDimensions();
  const [gesture] = useState(() => new SheetGesture(height));
  const [phase, setPhase] = useState<Phase>('idle');
  const drag = gesture.drag;
  useEffect(() => {
    gesture.setCallbacks(onClose, setPhase);
  }, [gesture, onClose]);
  useEffect(() => gesture.open(), [gesture]);
  // Android's scroll view takes a vertical drag for itself, even with nothing to
  // scroll: let it scroll only when the content is taller than the sheet, so a
  // drag anywhere on a short sheet pulls the sheet down.
  const [sizes, setSizes] = useState({ box: 0, content: 0 });
  const scrollable = sizes.content > sizes.box + 1;

  // The backdrop comes and goes with the sheet: the Modal itself does not
  // animate, or the backdrop would show before the sheet and stay after it.
  const fade = drag.interpolate({ inputRange: [0, height * 0.6], outputRange: [1, 0], extrapolate: 'clamp' });
  const gripColor = phase === 'armed' ? colors.success : phase === 'drag' ? colors.primary : colors.borderStrong;
  return (
    <Modal visible transparent animationType="none" onRequestClose={() => gesture.close()}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={[styles.backdrop, { opacity: fade }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => gesture.close()} />
        </Animated.View>
        <Animated.View style={[styles.sheet, phase !== 'idle' && { borderColor: gripColor }, { transform: [{ translateY: drag }] }]} {...gesture.content.panHandlers}>
          {/* The handle: bar and title, grabs at once */}
          <View {...gesture.handle.panHandlers} style={styles.handle}>
            <View style={styles.gripArea}>
              <View style={[styles.grip, { backgroundColor: gripColor }, phase !== 'idle' && styles.gripActive]} />
            </View>
            <Mono style={styles.title}>{title}</Mono>
          </View>
          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            scrollEnabled={scrollable}
            onLayout={(e) => {
              const box = e.nativeEvent.layout.height;
              setSizes((s) => (s.box === box ? s : { ...s, box }));
            }}
            onContentSizeChange={(_, content) => setSizes((s) => (s.content === content ? s : { ...s, content }))}
            scrollEventThrottle={16}
            onScroll={(e) => {
              gesture.setScroll(e.nativeEvent.contentOffset.y);
            }}>
            {typeof children === 'function' ? children(() => gesture.close()) : children}
          </ScrollView>
          {/* Side edges: grab handles too (in the padding, so they never cover content) */}
          <View {...gesture.handle.panHandlers} style={[styles.edge, styles.edgeLeft]} />
          <View {...gesture.handle.panHandlers} style={[styles.edge, styles.edgeRight]} />
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      borderTopWidth: 1,
      borderColor: colors.borderStrong,
      paddingHorizontal: space.lg,
      paddingTop: space.sm,
      maxHeight: '90%',
    },
    // Bar and title together: a tall, full-width grab zone.
    handle: { marginHorizontal: -space.lg, paddingHorizontal: space.lg, marginTop: -space.sm, paddingTop: space.sm },
    gripArea: { alignItems: 'center', paddingVertical: space.md },
    grip: { width: 48, height: 5, borderRadius: 3 },
    gripActive: { width: 88, height: 6 },
    title: { fontFamily: fonts.bold, fontSize: 16, color: colors.text, marginBottom: space.sm },
    body: { gap: space.sm, paddingBottom: space.xl },
    edge: { position: 'absolute', top: 0, bottom: 0, width: space.lg },
    edgeLeft: { left: 0 },
    edgeRight: { right: 0 },
  }),
);
