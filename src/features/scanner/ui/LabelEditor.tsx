import { ActionIcon, Badge, Box, Button, Center, Group, Text, Tooltip } from '@mantine/core';
import { IconEye, IconEyeOff, IconMinus, IconPlus } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { centroid, orderCorners, type Point, type Quad } from '../geometry';
import { svgPoints, type LabelCard } from '../labels';
import { centerOn, clampView, fitFrame, fitView, inFrame, MAX_ZOOM, movable, onScreen, panBy, panelPlace, photoArea, sameArea, screenBox, unionArea, ZOOM_STEP, zoomAt, type Area, type ScreenBox, type View } from './photo-view';

/** The frame is at most this share of the window's height, so the table below stays in reach. */
const MAX_FRAME = 0.7;
/** A press that moves less than this (screen pixels) is a click, not a drag of the photo. */
const DRAG_PX = 4;
/** The key held to zoom with the wheel (a trackpad's pinch sends it too); the wheel alone scrolls the page. */
const ZOOM_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
/** How long "Hold Ctrl…" stays on the photo after a wheel turn without the key. */
const HINT_MS = 1500;
/** A card's floating panel opens once the pointer has stayed on it this long, and closes this long after it left. */
const PANEL_OPEN_MS = 200;
const PANEL_CLOSE_MS = 300;
/** The panel's space from the card, and from the window's and the photo's edges. */
const PANEL_GAP = 8;

export interface LabelEditorProps {
  /** Object URL of the photo (the <img> applies its orientation, like the labels' corners); none while it's read. */
  src: string | undefined;
  /** Full-resolution size. */
  width: number;
  height: number;
  cards: readonly LabelCard[];
  /** Outline colour of each card. */
  colorOf: (c: LabelCard) => string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** A corner was dragged (released). */
  onQuadChange?: (id: string, quad: Quad) => void;
  /** Clicking corners: 4 clicks give a card's outline. */
  adding?: boolean;
  onAdded?: (quad: Quad) => void;
  /** Corners can be dragged (the default); false: the photo is only looked at (no corners, no adding). */
  editable?: boolean;
  /** A card shown from elsewhere (its row under the pointer in the table): tinted like one under the pointer. */
  highlighted?: string | null;
  /**
   * What floats beside a card: the selected one (`pinned`), else, while none is, the card under the pointer (once it
   * stayed there a moment; moving onto the panel keeps it). A press in the panel selects its card, which pins it; a
   * press outside the photo closes it and lets go of the card.
   */
  panel?: (id: string, pinned: boolean) => ReactNode;
  /** The number drawn on each card (default: its place in `cards`, from 1). */
  numberOf?: (c: LabelCard, i: number) => number;
  /** Cards still being worked on: a spinning ring around their number. */
  busy?: (c: LabelCard) => boolean;
}

/**
 * The photo with its labels drawn over it, in the photo's full-resolution pixels (viewBox), with a margin all around
 * (photoArea: corners outside the photo show, and can be moved or placed there), in a frame that works like a map
 * (photo-view.ts): the photo filling the frame at first ("Fit"; zooming out past it shows the margin), Ctrl (⌘) and the mouse wheel zoom around the
 * pointer, dragging moves it, and +/− zoom around the middle. The wheel alone scrolls the page, and says on the photo
 * which key zooms. O (or the eye button) hides every drawing, to see the cards themselves. Selecting a card off screen (from the table) brings it into view.
 * The selected card is tinted with its colour (a card under the pointer, lighter), and shows its 4 corners as
 * handles to drag, drawn above every outline so a corner over another card can still be grabbed; the card's own
 * top-left corner is the filled one. In "adding" mode, clicks place 4 corners (any order).
 */
export function LabelEditor({ src, width, height, cards, colorOf, selected, onSelect, onQuadChange, adding: addingProp = false, onAdded, editable = true, highlighted = null, panel, numberOf = (_, i) => i + 1, busy }: LabelEditorProps) {
  const adding = editable && addingProp;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; corner: number; quad: Quad } | null>(null);
  /** The card under the pointer (tinted lighter than the selected one). */
  const [hovered, setHovered] = useState<string | null>(null);
  const [clicks, setClicks] = useState<Point[]>([]);
  // The corners clicked so far, also in a ref: quick clicks must not read a stale list.
  const clicksRef = useRef<Point[]>([]);
  const stroke = Math.max(2, Math.round(Math.max(width, height) / 500));
  const font = Math.max(14, Math.round(Math.max(width, height) / 70));
  const handle = stroke * 4;

  // The frame: as wide as the page, as tall as the photo at that width (at most MAX_FRAME of the window).
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  const [winH, setWinH] = useState(() => window.innerHeight);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBoxW(e.contentRect.width));
    ro.observe(el);
    const onResize = () => setWinH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, []);
  // What's drawn (the canvas): the photo with a margin all around, grown to any corner further out (photoArea), so a
  // card cut by the photo's edge shows its corners, and corners can be moved or placed outside it. It only grows while
  // this photo is shown: a far corner moved back in doesn't re-fit the photo under the pointer.
  const computed = photoArea(width, height, cards.flatMap((c) => (c.quad ? [c.quad] : [])));
  const [kept, setKept] = useState<{ src: string | undefined; area: Area } | null>(null);
  const area = kept && kept.src === src ? unionArea(kept.area, computed) : computed;
  useEffect(() => {
    if (!kept || kept.src !== src || !sameArea(kept.area, area)) setKept({ src, area });
  });
  const cw = area.x1 - area.x0;
  const ch = area.y1 - area.y0;
  /** A photo point in the canvas (its top-left corner at 0, 0). */
  const inCanvas = (p: Point): Point => ({ x: p.x - area.x0, y: p.y - area.y0 });
  // The frame fits the photo (zoom 1 fills it with the photo); zooming out past that shows the margin.
  const frame = fitFrame(boxW, winH * MAX_FRAME, width, height, area);
  /** Null: the fit (as the photo opens, and after "Fit"), which follows the frame and the canvas as they change. */
  const [rawView, setView] = useState<View | null>(null);
  const view = clampView(rawView ?? fitView(frame), frame);
  // The latest frame and view, for the wheel's listener (added once, not passive, to keep the page from scrolling).
  const live = useRef({ frame, view, area });
  live.current = { frame, view, area };
  // A new photo starts whole.
  useEffect(() => setView(null), [src]);

  // The card whose panel shows because the pointer is on it (or on its panel), and the timer opening or closing it.
  const [panelHover, setPanelHover] = useState<string | null>(null);
  const panelTimer = useRef(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelLater = (id: string | null, ms: number) => {
    clearTimeout(panelTimer.current);
    panelTimer.current = window.setTimeout(() => setPanelHover(id), ms);
  };
  const panelStay = () => clearTimeout(panelTimer.current);
  useEffect(() => () => clearTimeout(panelTimer.current), []);
  useEffect(() => {
    clearTimeout(panelTimer.current);
    setPanelHover(null);
  }, [src]);
  // A press anywhere outside the photo (the page, the table…) closes the panel and lets go of the selected card, before
  // that press does its own thing (a row then selects its card). Presses on the photo keep their meaning (a card
  // selects it, the photo itself lets go, its buttons zoom), and so do overlays (Mantine's portals: the panel's own
  // menus, the print picker it opens, tooltips).
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  /** Closes the panel and lets go of the selected card. */
  const letGo = () => {
    clearTimeout(panelTimer.current);
    setPanelHover(null);
    onSelectRef.current(null);
  };
  const panelOpen = !!panel && (selected !== null || panelHover !== null);
  useEffect(() => {
    if (!panelOpen) return;
    const onDown = (e: Event) => {
      const t = e.target as Element | null;
      if (!t || t === document.documentElement || boxRef.current?.contains(t) || t.closest?.('[data-portal]')) return;
      letGo();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [panelOpen]);

  // Ctrl (⌘) and the wheel zoom around the pointer (and not the browser's page). The wheel alone scrolls the page,
  // and shows which key zooms.
  const [hint, setHint] = useState(false);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let timer = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        setHint(true);
        clearTimeout(timer);
        timer = window.setTimeout(() => setHint(false), HINT_MS);
        return;
      }
      e.preventDefault();
      clearTimeout(timer);
      setHint(false);
      const f = live.current.frame;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * f.boxH : e.deltaY;
      if (!dy) return;
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left - el.clientLeft;
      const cy = e.clientY - r.top - el.clientTop;
      setView((cur) => zoomAt(cur ?? fitView(live.current.frame), live.current.frame, Math.exp(-dy * 0.002), cx, cy));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  // Dragging the photo moves it (a press that hardly moves stays a click).
  const pan = useRef<{ id: number; sx: number; sy: number; from: View; moved: boolean } | null>(null);
  const [panning, setPanning] = useState(false);
  /** A drag just moved the photo: the click ending it selects nothing and places no corner. */
  const panned = useRef(false);
  const downPan = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag) return;
    pan.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, from: view, moved: false };
  };
  const movePan = (e: PointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.sx;
    const dy = e.clientY - p.sy;
    if (!p.moved) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      p.moved = true;
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setView(panBy(p.from, frame, dx, dy));
  };
  const upPan = () => {
    if (pan.current?.moved) {
      panned.current = true;
      setTimeout(() => (panned.current = false), 0);
    }
    pan.current = null;
    setPanning(false);
  };
  // O, or the eye button, hides the outlines, numbers and corners, to see the cards themselves (adding a missed card
  // shows them again). Only while the photo is on screen: the page stays mounted behind the dashboard's others.
  const [plain, setPlain] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!boxRef.current?.offsetParent || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'o' || e.key === 'O') setPlain((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const drawn = !plain || adding;
  // The panel: the selected card's (pointing at others doesn't replace it), else the one under the pointer; hidden while
  // a corner or the photo is dragged, while adding a card, and with the outlines hidden.
  const pinnedId = selected !== null && cards.some((x) => x.id === selected && x.quad) ? selected : null;
  const panelId = panel && drawn && !adding && !drag && !panning ? (pinnedId ?? panelHover) : null;
  const panelCard = panelId === null ? undefined : cards.find((x) => x.id === panelId && x.quad);
  const panelBox = panelCard && frame.boxH ? screenBox(view, frame, cw, panelCard.quad!.map(inCanvas)) : null;
  const panelShown = !!panelCard && !!panelBox && inFrame(panelBox, frame);
  // The panel floats above the page (fixed, in a portal: neither the photo's frame nor the page's scrolling cuts it),
  // placed beside its card, inside the window from top to bottom and the photo's column from side to side (taller than
  // the window, it scrolls: ScanCardPanel). It's placed again after each render, as the page scrolls or the window
  // changes, and as it grows (its picture loading).
  const panelCardBox = useRef<ScreenBox | null>(null);
  panelCardBox.current = panelShown ? panelBox : null;
  const placePanel = useCallback(() => {
    const el = panelRef.current;
    const frameEl = boxRef.current;
    const card = panelCardBox.current;
    if (!el || !frameEl || !card) return;
    // The photo not shown (the page kept behind another dashboard page): neither is its panel.
    if (!frameEl.offsetParent) {
      el.style.visibility = 'hidden';
      return;
    }
    const r = frameEl.getBoundingClientRect();
    const x0 = r.left + frameEl.clientLeft;
    const y0 = r.top + frameEl.clientTop;
    const onPage = { left: x0 + card.left, right: x0 + card.right, top: y0 + card.top, bottom: y0 + card.bottom };
    const at = panelPlace(onPage, { left: r.left, right: r.right, top: 0, bottom: window.innerHeight }, { w: el.offsetWidth, h: el.offsetHeight }, PANEL_GAP);
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y}px`;
    // Its card scrolled out of the window: the panel waits for it.
    el.style.visibility = onPage.bottom < 0 || onPage.top > window.innerHeight ? 'hidden' : 'visible';
  }, []);
  useLayoutEffect(placePanel);
  useEffect(() => {
    if (!panelShown) return;
    const el = panelRef.current;
    const ro = new ResizeObserver(placePanel);
    if (el) ro.observe(el);
    // The page growing or shrinking above the photo (a progress line, a message) moves it without drawing it again.
    ro.observe(document.body);
    window.addEventListener('scroll', placePanel, true);
    window.addEventListener('resize', placePanel);
    return () => {
      ro.disconnect();
      window.removeEventListener('scroll', placePanel, true);
      window.removeEventListener('resize', placePanel);
    };
  }, [panelShown, placePanel]);
  const zoomBy = (factor: number) => setView((cur) => zoomAt(cur ?? fitView(frame), frame, factor, frame.boxW / 2, frame.boxH / 2));

  // A card selected off screen (from the table; or in the margin, past the fit) comes to the middle.
  useEffect(() => {
    const c = cards.find((x) => x.id === selected && x.quad);
    const { frame: f, view: v, area: a } = live.current;
    if (!c) return;
    const m = centroid(c.quad!);
    const [mx, my, aw] = [m.x - a.x0, m.y - a.y0, a.x1 - a.x0];
    const at = onScreen(v, f, aw, mx, my);
    if (at.x < 0 || at.y < 0 || at.x > f.boxW || at.y > f.boxH) setView(centerOn(v, f, aw, mx, my));
    // Only when the selection changes (not as the photo moves).
  }, [selected]);

  const toPhoto = (e: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    // Anywhere in the canvas: the margin around the photo too.
    return { x: Math.min(area.x1, Math.max(area.x0, p.x)), y: Math.min(area.y1, Math.max(area.y0, p.y)) };
  };

  const startDrag = (e: PointerEvent, id: string, corner: number, quad: Quad) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ id, corner, quad });
  };
  const moveDrag = (e: PointerEvent) => {
    if (!drag) return;
    const p = toPhoto(e);
    const quad = drag.quad.map((q, i) => (i === drag.corner ? p : q)) as Quad;
    setDrag({ ...drag, quad });
  };
  const endDrag = () => {
    if (!drag) return;
    onQuadChange?.(drag.id, drag.quad);
    setDrag(null);
  };

  const clickPhoto = (e: MouseEvent) => {
    if (panned.current) return;
    if (!adding) {
      letGo();
      return;
    }
    const pts = [...clicksRef.current, toPhoto(e)];
    clicksRef.current = pts.length < 4 ? pts : [];
    setClicks(clicksRef.current);
    if (pts.length === 4) onAdded?.(orderCorners(pts));
  };
  // Leaving the adding mode drops the corners clicked so far.
  useEffect(() => {
    if (adding) return;
    clicksRef.current = [];
    setClicks([]);
  }, [adding]);

  return (
    <Box
      ref={boxRef}
      pos="relative"
      onPointerDown={downPan}
      onPointerMove={movePan}
      onPointerUp={upPan}
      onPointerCancel={upPan}
      // The frame around the photo (beside a tall photo, or zoomed out past its margin) is outside the photo too: a
      // click there lets go of the card, as on the photo itself.
      onClick={(e) => {
        if (e.target === e.currentTarget && !panned.current && !adding) letGo();
      }}
      style={{
        height: frame.boxH || undefined,
        // The height is the inside's (the border around it): the fit's photo reaches the edges exactly.
        boxSizing: 'content-box',
        overflow: 'hidden',
        border: '1px solid var(--mantine-color-default-border)',
        background: 'var(--mantine-color-default-hover)',
        cursor: panning ? 'grabbing' : movable(view, frame) && !adding ? 'grab' : undefined,
        touchAction: 'none',
        userSelect: 'none',
      }}
    >
      <div style={{ position: 'absolute', left: 0, top: 0, width: frame.baseW * view.z, height: frame.baseH * view.z, transform: `translate(${view.x}px, ${view.y}px)`, lineHeight: 0 }}>
        {/* The photo in its canvas, its edge outlined (the margin around it shows the frame's background). */}
        {src && (
        <img
          src={src}
          alt=""
          style={{
            position: 'absolute',
            left: `${(-area.x0 / cw) * 100}%`,
            top: `${(-area.y0 / ch) * 100}%`,
            width: `${(width / cw) * 100}%`,
            height: `${(height / ch) * 100}%`,
            display: 'block',
            userSelect: 'none',
            outline: '1px solid var(--mantine-color-default-border)',
          }}
          draggable={false}
          // A new photo doesn't hold the page's next frame back while it's decoded.
          decoding="async"
        />
        )}
        <svg
          ref={svgRef}
          viewBox={`${area.x0} ${area.y0} ${cw} ${ch}`}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', cursor: adding ? 'crosshair' : 'inherit', touchAction: 'none' }}
          onClick={clickPhoto}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
        >
          {drawn && cards.map((c, i) => {
            if (!c.quad) return null;
            const quad = drag && drag.id === c.id ? drag.quad : c.quad;
            const color = colorOf(c);
            const isSel = selected === c.id;
            const tint = isSel ? 0.4 : (hovered === c.id || highlighted === c.id) && !adding && !drag ? 0.2 : 0;
            const center = centroid(quad);
            return (
              <g key={c.id}>
                <polygon
                  points={svgPoints(quad)}
                  // Tinted with the card's own colour (a CSS variable or hex: the opacity works for both).
                  fill={tint ? color : 'transparent'}
                  fillOpacity={tint || undefined}
                  stroke={color}
                  strokeWidth={isSel ? stroke * 2 : stroke}
                  strokeDasharray={c.hidden ? `${stroke * 4} ${stroke * 3}` : undefined}
                  style={{ cursor: adding ? 'crosshair' : 'pointer' }}
                  onPointerEnter={() => {
                    setHovered(c.id!);
                    if (panel) panelLater(c.id!, PANEL_OPEN_MS);
                  }}
                  onPointerLeave={() => {
                    setHovered((h) => (h === c.id ? null : h));
                    if (panel) panelLater(null, PANEL_CLOSE_MS);
                  }}
                  onClick={(e) => {
                    if (adding || panned.current) return;
                    e.stopPropagation();
                    onSelect(isSel ? null : c.id!);
                  }}
                >
                  {!panel && <title>{`#${numberOf(c, i)} ${c.name}${c.set ? ` (${c.set.toUpperCase()} #${c.cn})` : ''}`}</title>}
                </polygon>
                <circle cx={center.x} cy={center.y} r={font * 0.9} fill={color} pointerEvents="none" />
                <text x={center.x} y={center.y} fill="white" fontSize={font} fontWeight={700} textAnchor="middle" dominantBaseline="central" pointerEvents="none">
                  {numberOf(c, i)}
                </text>
              </g>
            );
          })}
          {/* The selected card's corners, after every card: above the outlines of the cards drawn later. */}
          {drawn && editable && !adding &&
            (() => {
              const c = cards.find((x) => x.id === selected && x.quad);
              if (!c) return null;
              const quad = drag && drag.id === c.id ? drag.quad : c.quad!;
              const color = colorOf(c);
              return quad.map((p, k) => (
                <circle
                  key={k}
                  cx={p.x}
                  cy={p.y}
                  r={handle}
                  fill={k === 0 ? color : 'white'}
                  stroke={color}
                  strokeWidth={stroke}
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => startDrag(e, c.id!, k, quad)}
                  onClick={(e) => e.stopPropagation()}
                />
              ));
            })()}
          {adding && clicks.length > 0 && (
            <>
              <polyline points={svgPoints(clicks)} fill="none" stroke="magenta" strokeWidth={stroke} pointerEvents="none" />
              {clicks.map((p, k) => (
                <circle key={k} cx={p.x} cy={p.y} r={handle} fill="magenta" pointerEvents="none" />
              ))}
            </>
          )}
        </svg>
        {/* The rings around the cards being worked on, spinning: each apart from the photo, turned by the browser's
            compositor (an SVG animation drew the photo's whole layer again on the page's thread, every frame). */}
        {drawn &&
          busy &&
          cards.map((c) => {
            if (!c.quad || !busy(c)) return null;
            const center = centroid(drag && drag.id === c.id ? drag.quad : c.quad);
            const r = font * 1.3;
            const half = r + stroke;
            return (
              <div
                key={c.id}
                className="ti-spin"
                style={{
                  position: 'absolute',
                  left: `${((center.x - half - area.x0) / cw) * 100}%`,
                  top: `${((center.y - half - area.y0) / ch) * 100}%`,
                  width: `${((2 * half) / cw) * 100}%`,
                  aspectRatio: '1',
                  animationDuration: '1s',
                  pointerEvents: 'none',
                }}
              >
                <svg viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`} style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}>
                  <circle r={r} fill="none" stroke={colorOf(c)} strokeWidth={stroke * 1.5} strokeLinecap="round" strokeDasharray={`${font * 2} ${font * 6.2}`} />
                </svg>
              </div>
            );
          })}
      </div>
      {/* The panel of the selected card, or of the card under the pointer, beside it (data-portal: it floats like
          Mantine's dropdowns, dashboard.css, and a press in it isn't "outside"). Under dialogs (200) and dropdowns. */}
      {panelShown &&
        createPortal(
        <Box
          ref={panelRef}
          data-portal="true"
          style={{ position: 'fixed', left: 0, top: 0, visibility: 'hidden', zIndex: 150, cursor: 'default', lineHeight: 'normal' }}
          onPointerEnter={panelStay}
          onPointerLeave={() => panelLater(null, PANEL_CLOSE_MS)}
          onPointerDown={(e) => {
            // Not a drag of the photo; using the panel pins it.
            e.stopPropagation();
            if (panelCard!.id !== selected) onSelect(panelCard!.id!);
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {panel!(panelCard!.id!, panelCard!.id === selected)}
        </Box>,
          document.body,
        )}
      {/* The wheel turned without the key: how to zoom (it fades away; clicks go through). */}
      <Center pos="absolute" inset={0} style={{ background: 'rgba(0, 0, 0, 0.45)', pointerEvents: 'none', opacity: hint ? 1 : 0, transition: 'opacity 200ms' }}>
        <Text c="white" fw={600} size="lg" ta="center" px="md">
          Hold {ZOOM_KEY} and use the mouse wheel to zoom
        </Text>
      </Center>
      {/* Like a map's: zoom out and in around the middle, and back to the whole photo. */}
      {plain && !adding && (
        <Badge variant="filled" color="dark" style={{ position: 'absolute', left: 8, top: 8, pointerEvents: 'none', textTransform: 'none' }}>
          Outlines hidden · O shows them
        </Badge>
      )}
      <Group gap={6} style={{ position: 'absolute', right: 8, bottom: 8 }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <Tooltip label={plain ? 'Show the outlines (O)' : 'Hide the outlines, to see the cards (O)'} withinPortal>
          <ActionIcon variant={plain ? 'filled' : 'default'} aria-label={plain ? 'Show the outlines' : 'Hide the outlines'} aria-pressed={plain} onClick={() => setPlain((v) => !v)}>
            {plain ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Fit the photo to the frame (zoom out past it to see around it)" withinPortal>
          <Button size="compact-sm" variant="default" onClick={() => setView(null)} disabled={rawView === null}>
            Fit
          </Button>
        </Tooltip>
        <ActionIcon.Group>
          <Tooltip label={`Zoom out (or ${ZOOM_KEY} + the mouse wheel)`} withinPortal>
            <ActionIcon variant="default" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={view.z <= frame.minZ + 1e-6}>
              <IconMinus size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={`Zoom in (or ${ZOOM_KEY} + the mouse wheel)`} withinPortal>
            <ActionIcon variant="default" aria-label="Zoom in" onClick={() => zoomBy(ZOOM_STEP)} disabled={view.z >= MAX_ZOOM}>
              <IconPlus size={16} />
            </ActionIcon>
          </Tooltip>
        </ActionIcon.Group>
      </Group>
    </Box>
  );
}
