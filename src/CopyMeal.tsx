import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDay } from './dates';
import { Entry, entryMeal, formatAmount, Meal, MEALS } from './storage';
import { Theme, useTheme } from './theme';

/**
 * Copies a meal from an earlier day into the day being viewed. Starts on the most
 * recent earlier day that has something logged for the same meal.
 */
export function CopyMealModal({
  visible,
  day,
  meal,
  entries,
  onClose,
  onCopy,
}: {
  visible: boolean;
  /** The day being copied into. */
  day: string;
  /** The meal being copied into. */
  meal: Meal;
  entries: Entry[];
  onClose: () => void;
  onCopy: (items: Entry[]) => void;
}) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);

  // Earlier days with anything logged, newest first.
  const days = useMemo(
    () => [...new Set(entries.filter((e) => e.date < day).map((e) => e.date))].sort().reverse(),
    [entries, day],
  );

  const [from, setFrom] = useState<string | null>(null);
  const [fromMeal, setFromMeal] = useState<Meal>(meal);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());

  const reset = () => {
    const match = days.find((d) => entries.some((e) => e.date === d && entryMeal(e) === meal));
    const start = match ?? days[0] ?? null;
    setFrom(start);
    setSkipped(new Set());
    const first = entries.find((e) => e.date === start);
    setFromMeal(match || !first ? meal : entryMeal(first));
  };

  const dayEntries = useMemo(
    () => entries.filter((e) => e.date === from).sort((a, b) => a.createdAt - b.createdAt),
    [entries, from],
  );
  const items = dayEntries.filter((e) => entryMeal(e) === fromMeal);
  const picked = items.filter((e) => !skipped.has(e.id));
  const kcal = picked.reduce((sum, e) => sum + e.kcal, 0);

  const idx = from ? days.indexOf(from) : -1;
  const goDay = (d: string) => {
    setFrom(d);
    setSkipped(new Set());
    // Stay on the same meal if that day has it, otherwise show one that day does have.
    const meals = entries.filter((e) => e.date === d).map(entryMeal);
    if (!meals.includes(fromMeal) && meals.length) setFromMeal(meals.includes(meal) ? meal : meals[0]);
  };
  const toggle = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const target = MEALS.find((m) => m.key === meal)?.label ?? '';
  const copy = () => picked.length && onCopy(picked);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onShow={reset}>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={s.dialog}>
          <Text style={s.title}>Copy into {target} · {formatDay(day)}</Text>

          {from === null ? (
            <Text style={s.empty}>No earlier days logged.</Text>
          ) : (
            <>
              <View style={s.dayRow}>
                <Pressable
                  onPress={() => goDay(days[idx + 1])}
                  disabled={idx >= days.length - 1}
                  hitSlop={10}
                  style={[s.arrow, idx >= days.length - 1 && { opacity: 0.25 }]}
                  accessibilityLabel="Earlier day"
                >
                  <Text style={s.arrowText}>‹</Text>
                </Pressable>
                <Text style={s.dayText} numberOfLines={1}>
                  {formatDay(from)}
                </Text>
                <Pressable
                  onPress={() => goDay(days[idx - 1])}
                  disabled={idx <= 0}
                  hitSlop={10}
                  style={[s.arrow, idx <= 0 && { opacity: 0.25 }]}
                  accessibilityLabel="Later day"
                >
                  <Text style={s.arrowText}>›</Text>
                </Pressable>
              </View>

              <View style={s.chips}>
                {MEALS.map((m) => {
                  const n = dayEntries.filter((e) => entryMeal(e) === m.key).length;
                  const active = m.key === fromMeal;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setFromMeal(m.key);
                        setSkipped(new Set());
                      }}
                      disabled={n === 0}
                      style={[s.chip, active && s.chipActive, n === 0 && { opacity: 0.4 }]}
                    >
                      <Text style={[s.chipText, active && s.chipTextActive]}>
                        {m.label}
                        {n > 0 ? ` ${n}` : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <ScrollView style={s.list}>
                {items.length === 0 ? (
                  <Text style={s.empty}>Nothing logged for this meal.</Text>
                ) : (
                  items.map((e) => {
                    const on = !skipped.has(e.id);
                    return (
                      <Pressable
                        key={e.id}
                        onPress={() => toggle(e.id)}
                        style={({ pressed }) => [s.item, pressed && { opacity: 0.6 }]}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                      >
                        <View style={[s.check, on && s.checkOn]}>
                          {on && <Text style={s.checkMark}>✓</Text>}
                        </View>
                        <Text style={[s.itemName, !on && { color: t.muted }]} numberOfLines={1}>
                          {e.name}
                          <Text style={s.itemMeta}> {formatAmount(e.amount, e.unit)}</Text>
                        </Text>
                        <Text style={[s.itemKcal, !on && { color: t.muted }]}>{e.kcal.toLocaleString()}</Text>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </>
          )}

          <View style={s.buttons}>
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={[s.btn, { color: t.muted }]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={copy} disabled={!picked.length} hitSlop={8}>
              <Text style={[s.btn, { color: t.accent }, !picked.length && { opacity: 0.4 }]}>
                {picked.length ? `Copy ${picked.length} · ${kcal.toLocaleString()} kcal` : 'Copy'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
    dialog: { backgroundColor: t.card, borderRadius: 18, padding: 18, maxHeight: '85%' },
    title: { fontSize: 17, fontWeight: '700', color: t.text, marginBottom: 6 },
    dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    arrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    arrowText: { fontSize: 28, color: t.text, lineHeight: 32 },
    dayText: { flexShrink: 1, minWidth: 110, fontSize: 16, fontWeight: '700', color: t.text, textAlign: 'center' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 8 },
    chip: { backgroundColor: t.chip, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
    chipActive: { backgroundColor: t.accent },
    chipText: { fontSize: 13, color: t.text, fontWeight: '600' },
    chipTextActive: { color: t.accentText },
    list: { flexGrow: 0 },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.border,
    },
    check: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: t.muted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: t.accent, borderColor: t.accent },
    checkMark: { color: t.accentText, fontSize: 13, fontWeight: '800', lineHeight: 15 },
    itemName: { flex: 1, fontSize: 14, color: t.text, fontWeight: '500' },
    itemMeta: { fontSize: 13, color: t.muted, fontWeight: '400' },
    itemKcal: { fontSize: 14, color: t.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
    empty: { textAlign: 'center', color: t.muted, fontSize: 14, marginVertical: 16 },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 28, marginTop: 18 },
    btn: { fontSize: 16, fontWeight: '700' },
  });
