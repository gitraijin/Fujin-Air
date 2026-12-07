import { encodeQR } from 'qr';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { type QrStyle, usePreferences } from '@/preferences/PreferencesContext';

import { BrandMark } from './BrandMark';

/** Diameter of the round hole for the logo, as a share of the code's width. */
const LOGO_SHARE = 0.24;
const BORDER = 2;

const f = (x: number) => +x.toFixed(3);

/** A rounded rectangle as a path (r = corner radius). */
function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  const q = Math.min(r, w / 2, h / 2);
  return (
    `M${f(x + q)} ${f(y)}h${f(w - 2 * q)}a${f(q)} ${f(q)} 0 0 1 ${f(q)} ${f(q)}v${f(h - 2 * q)}` +
    `a${f(q)} ${f(q)} 0 0 1 ${f(-q)} ${f(q)}h${f(-(w - 2 * q))}a${f(q)} ${f(q)} 0 0 1 ${f(-q)} ${f(-q)}v${f(-(h - 2 * q))}` +
    `a${f(q)} ${f(q)} 0 0 1 ${f(q)} ${f(-q)}z`
  );
}

function dot(x: number, y: number, r: number): string {
  const cx = x + 0.5;
  const cy = y + 0.5;
  return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;
}

/** One finder pattern (the big corner squares): ring plus center, solid in every style. */
function finder(x: number, y: number, style: QrStyle): string {
  const outer = style === 'square' ? 0 : style === 'rounded' ? 1.8 : 2.6;
  const inner = style === 'square' ? 0 : style === 'rounded' ? 1.1 : 1.8;
  const center = style === 'square' ? 0 : style === 'rounded' ? 0.9 : 1.5;
  // Outer ring = 7x7 minus 5x5 (drawn with the even-odd rule).
  return roundRect(x, y, 7, 7, outer) + roundRect(x + 1, y + 1, 5, 5, inner) + roundRect(x + 2, y + 2, 3, 3, center);
}

/**
 * A QR code, dark on white (scanners want that), with a quiet zone. Style
 * (square / rounded / dots) and the Fujin drum in a round hole in the middle
 * follow the settings unless given. With the logo the highest error
 * correction (about 30 %) keeps the code readable.
 */
export function QrCode({ value, size = 220, logo, variant }: { value: string; size?: number; logo?: boolean; variant?: QrStyle }) {
  const prefs = usePreferences();
  const style = variant ?? prefs.qrStyle;
  const withLogo = logo ?? prefs.qrLogo;

  const { finders, modules, n, radius } = useMemo(() => {
    // Bech32 strings scan faster in upper case (alphanumeric QR mode).
    const text = /^(lnbc|lntb|bc1|tb1|bcrt1|lnurl)/i.test(value) ? value.toUpperCase() : value;
    const grid = encodeQR(text, 'raw', { ecc: withLogo || style !== 'square' ? 'high' : 'medium', border: BORDER });
    const count = grid.length;
    const far = count - BORDER - 7;
    const inFinder = (x: number, y: number) =>
      (x >= BORDER && x < BORDER + 7 && y >= BORDER && y < BORDER + 7) ||
      (x >= far && x < far + 7 && y >= BORDER && y < BORDER + 7) ||
      (x >= BORDER && x < BORDER + 7 && y >= far && y < far + 7);
    const r = withLogo ? (count * LOGO_SHARE) / 2 : 0;
    const mid = count / 2;
    // Modules whose square touches the circle are left out, so the hole is clean.
    const inHole = (x: number, y: number) => r > 0 && Math.hypot(x + 0.5 - mid, y + 0.5 - mid) < r + 0.7;
    let path = '';
    grid.forEach((row, y) =>
      row.forEach((on, x) => {
        if (!on || inFinder(x, y) || inHole(x, y)) return;
        if (style === 'dots') path += dot(x, y, 0.48);
        else if (style === 'rounded') path += roundRect(x, y, 1, 1, 0.3);
        else path += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { finders: finder(BORDER, BORDER, style) + finder(far, BORDER, style) + finder(BORDER, far, style), modules: path, n: count, radius: r };
  }, [value, withLogo, style]);

  const unit = size / n;
  const logoSize = radius * 2 * unit * 0.9;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} fill="#FFFFFF" />
        <Path d={finders} fill="#000000" fillRule="evenodd" />
        <Path d={modules} fill="#000000" />
      </Svg>
      {withLogo ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: (size - logoSize) / 2, top: (size - logoSize) / 2 }}>
          <BrandMark size={logoSize} />
        </View>
      ) : null}
    </View>
  );
}
