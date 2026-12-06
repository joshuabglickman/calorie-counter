import { ComponentRef, useEffect, useRef, useState } from 'react';
import { Animated, GestureResponderEvent, View } from 'react-native';
import { Entry, entryMeal, Meal, MEALS } from './storage';

type ViewNode = ComponentRef<typeof View>;

/** Distance from the list's top/bottom edge where dragging scrolls it. */
const EDGE = 56;
const MAX_SPEED = 12; // px per frame
/** The dragged row floats this far above the finger so it stays visible. */
const LIFT = 48;

/** Positions measured when a drag starts (the list's layout doesn't change during one). */
type Session = {
  entry: Entry;
  /** Finger position on the page. */
  y: number;
  over: Meal | null;
  listTop: number;
  listHeight: number;
  /** Top of each meal header, relative to the top of the list's content. */
  mealTops: { meal: Meal; top: number }[];
  scroll: number;
};

/**
 * Long-press a food, then drag it to another meal. Uses React Native's built-in touch handling
 * rather than a gesture library, so it needs no native code.
 */
export function useMealDrag({
  scrollTo,
  onDrop,
}: {
  scrollTo: (y: number) => void;
  onDrop: (entry: Entry, meal: Meal) => void;
}) {
  const [dragging, setDragging] = useState<{ entry: Entry; over: Meal | null } | null>(null);
  const [ghostY] = useState(() => new Animated.Value(0));
  const session = useRef<Session | null>(null);
  const listNode = useRef<ViewNode | null>(null);
  const headerNodes = useRef<Partial<Record<Meal, ViewNode | null>>>({});
  const contentHeight = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => () => clearInterval(timer.current), []);

  /** Moves the floating row and works out which meal the finger is over. */
  const update = (d: Session) => {
    const y = d.y - d.listTop;
    ghostY.setValue(y - LIFT);
    let over: Meal | null = null;
    // Letting go outside the list cancels.
    if (y >= 0 && y <= d.listHeight) {
      for (const m of d.mealTops) if (over === null || y + d.scroll >= m.top) over = m.meal;
    }
    if (over !== d.over) {
      d.over = over;
      setDragging({ entry: d.entry, over });
    }
  };

  /** Scrolls while the finger is near an edge, faster the closer it gets. */
  const autoScroll = () => {
    const d = session.current;
    if (!d) return;
    const y = d.y - d.listTop;
    const past = y < EDGE ? y - EDGE : Math.max(0, y - (d.listHeight - EDGE));
    if (past === 0) return;
    const step = Math.max(-1, Math.min(1, past / EDGE)) * MAX_SPEED;
    const max = Math.max(0, contentHeight.current - d.listHeight);
    const next = Math.max(0, Math.min(max, d.scroll + step));
    if (next === d.scroll) return;
    d.scroll = next;
    scrollTo(next);
    update(d);
  };

  const start = (entry: Entry, e: GestureResponderEvent) => {
    const d: Session = {
      entry,
      y: e.nativeEvent.pageY,
      over: entryMeal(entry),
      listTop: 0,
      listHeight: 0,
      mealTops: [],
      scroll: 0,
    };
    listNode.current?.measure((_x, _y, _w, height, _px, listTop) => {
      d.listTop = listTop;
      d.listHeight = height;
    });
    const pageTops: { meal: Meal; top: number }[] = [];
    for (const m of MEALS) {
      headerNodes.current[m.key]?.measure((_x, _y, _w, _h, _px, top) => pageTops.push({ meal: m.key, top }));
    }
    // Measuring answers immediately; without every position there's nothing safe to drop on.
    if (d.listHeight === 0 || pageTops.length !== MEALS.length) return;
    // The first header is at the very top of the content, so its position gives the scroll offset.
    const contentTop = pageTops[0].top;
    d.mealTops = pageTops.map((m) => ({ ...m, top: m.top - contentTop }));
    d.scroll = Math.max(0, d.listTop - contentTop);

    session.current = d;
    setDragging({ entry, over: d.over });
    update(d);
    clearInterval(timer.current);
    timer.current = setInterval(autoScroll, 16);
  };

  const finish = (drop: boolean) => {
    const d = session.current;
    if (!d) return;
    session.current = null;
    clearInterval(timer.current);
    setDragging(null);
    if (drop && d.over && d.over !== entryMeal(d.entry)) onDrop(d.entry, d.over);
  };

  return {
    dragging,
    ghostY,
    startDrag: start,
    setListNode: (node: ViewNode | null) => {
      listNode.current = node;
    },
    setHeaderNode: (meal: Meal, node: ViewNode | null) => {
      headerNodes.current[meal] = node;
    },
    setContentHeight: (height: number) => {
      contentHeight.current = height;
    },
    /** Touch handlers for the view around the list. */
    dragHandlers: {
      // Once a row is picked up, take the touch over from it.
      onMoveShouldSetResponderCapture: () => session.current !== null,
      // Returning true stops the native list from scrolling with the finger.
      onResponderGrant: () => true,
      onResponderTerminationRequest: () => false,
      onResponderMove: (e: GestureResponderEvent) => {
        const d = session.current;
        if (!d) return;
        d.y = (e.nativeEvent.touches[0] ?? e.nativeEvent).pageY;
        update(d);
      },
      // Not onResponderRelease: that is skipped if the finger lifts without having moved.
      onTouchEnd: (e: GestureResponderEvent) => {
        if (e.nativeEvent.touches.length === 0) finish(true);
      },
      onTouchCancel: () => finish(false),
    },
  };
}
