import AsyncStorage from '@react-native-async-storage/async-storage';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppVersion } from './AppVersion';
import { Column, Display, GlucoseUnit, SummaryItem } from './storage';
import { Theme, useTheme } from './theme';

export const COLUMN_LABELS: Record<Column, string> = {
  kcal: 'Calories',
  carbs: 'Net carbs',
  protein: 'Protein',
  sodium: 'Sodium',
};

export const SUMMARY_LABELS: Record<SummaryItem, string> = {
  ...COLUMN_LABELS,
  weight: 'Weight',
  glucose: 'Blood sugar',
};

export const shown = (map: Partial<Record<string, boolean>>, key: string) => map[key] !== false;

const COLLAPSED_KEY = 'caloriecounter:collapsedSettings';

type Group = 'favorites' | 'ideas' | 'columns' | 'summary' | 'glucose' | 'version';

/** Preferences: favorite meals, which columns and summary items to show, blood sugar unit. Also app updates. */
export function SettingsModal({
  visible,
  display,
  glucoseUnit,
  favoriteMeals,
  foodIdeas,
  onClose,
  onChange,
  onGlucoseUnit,
}: {
  visible: boolean;
  display: Display;
  glucoseUnit: GlucoseUnit;
  /** The list of favorite meals to edit. */
  favoriteMeals: ReactNode;
  /** API key and notes for AI food ideas. */
  foodIdeas: ReactNode;
  onClose: () => void;
  onChange: (display: Display) => void;
  onGlucoseUnit: (unit: GlucoseUnit) => void;
}) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const insets = useSafeAreaInsets();

  // Collapsed groups (remembered on this phone, like collapsed meals).
  const [collapsed, setCollapsed] = useState<Group[]>([]);
  useEffect(() => {
    AsyncStorage.getItem(COLLAPSED_KEY)
      .then((raw) => raw && setCollapsed(JSON.parse(raw)))
      .catch(() => {});
  }, []);
  const toggleGroup = (key: Group) => {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
    setCollapsed(next);
    AsyncStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)).catch(() => {});
  };

  /** A titled group; tap the title to collapse or expand it. */
  const group = (key: Group, title: string, content: ReactNode) => {
    const open = !collapsed.includes(key);
    return (
      <View>
        <Pressable
          onPress={() => toggleGroup(key)}
          style={({ pressed }) => [s.sectionRow, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <Text style={s.chevron}>{open ? '▾' : '▸'}</Text>
          <Text style={s.section}>{title}</Text>
        </Pressable>
        {open && content}
      </View>
    );
  };

  const toggles = <K extends string>(
    labels: Record<K, string>,
    map: Partial<Record<K, boolean>>,
    set: (next: Partial<Record<K, boolean>>) => void,
  ) =>
    (Object.keys(labels) as K[]).map((k, i) => (
      <View key={k} style={[s.row, i > 0 && s.rowBorder]}>
        <Text style={s.rowText}>{labels[k]}</Text>
        <Switch
          value={shown(map, k)}
          onValueChange={(v) => set({ ...map, [k]: v })}
          trackColor={{ true: t.accent, false: t.track }}
          thumbColor="#fff"
        />
      </View>
    ));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={[s.screen, { paddingTop: insets.top }]}>
        <View style={s.header}>
          <Text style={s.title}>Settings</Text>
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={s.done}>Done</Text>
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24 }}
        >
          {group('favorites', 'Favorite meals', <View style={s.card}>{favoriteMeals}</View>)}
          {group('ideas', 'Food ideas', <View style={s.card}>{foodIdeas}</View>)}
          {group(
            'columns',
            'Columns in the food list',
            <View style={s.card}>
              {toggles(COLUMN_LABELS, display.columns, (columns) => onChange({ ...display, columns }))}
            </View>,
          )}
          {group(
            'summary',
            'Summary at the top',
            <View style={s.card}>
              {toggles(SUMMARY_LABELS, display.summary, (summary) => onChange({ ...display, summary }))}
            </View>,
          )}
          {group(
            'glucose',
            'Blood sugar unit',
            <View style={[s.card, s.row]}>
              <Text style={s.rowText}>Unit</Text>
              <View style={s.tabs}>
                {(['mg/dL', 'mmol/L'] as GlucoseUnit[]).map((k) => (
                  <Pressable key={k} onPress={() => onGlucoseUnit(k)} style={[s.tab, glucoseUnit === k && s.tabActive]}>
                    <Text style={[s.tabText, glucoseUnit === k && s.tabTextActive]}>{k}</Text>
                  </Pressable>
                ))}
              </View>
            </View>,
          )}
          {group(
            'version',
            'App version',
            <View style={[s.card, s.row]}>
              <AppVersion />
            </View>,
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
    title: { flex: 1, fontSize: 20, fontWeight: '700', color: t.text },
    done: { fontSize: 16, fontWeight: '700', color: t.accent },
    sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
    chevron: { width: 12, fontSize: 12, color: t.muted, textAlign: 'center' },
    section: {
      flex: 1,
      fontSize: 12,
      fontWeight: '700',
      color: t.muted,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    card: { backgroundColor: t.card, borderRadius: 12, paddingHorizontal: 14 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
    rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
    rowText: { fontSize: 15, color: t.text },
    tabs: { flexDirection: 'row', backgroundColor: t.chip, borderRadius: 9, padding: 2 },
    tab: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7 },
    tabActive: { backgroundColor: t.bg },
    tabText: { color: t.muted, fontSize: 13, fontWeight: '600' },
    tabTextActive: { color: t.text },
  });
