import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Entry, Favorite, FavoriteItem, formatAmount } from './storage';
import { Theme, useTheme } from './theme';

type Props = {
  /** Name of the meal being added to, e.g. "Lunch". */
  mealLabel: string;
  /** What's logged for that meal now, which can be saved as a favorite. */
  mealEntries: Entry[];
  favorites: Favorite[];
  onClose: () => void;
  /** Adds a favorite's foods to the meal. */
  onAdd: (items: FavoriteItem[]) => void;
  /** Saves a favorite, replacing the one with replaceId if given. */
  onSave: (name: string, items: FavoriteItem[], replaceId?: string) => void;
  onDelete: (id: string) => void;
};

/** Adds a favorite meal to the day being viewed, or saves what's logged as a new favorite. */
export function FavoritesModal({ visible, ...props }: Props & { visible: boolean }) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={props.onClose}>
      <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={props.onClose} />
        {/* Unmounted while closed, so it always opens on the list. */}
        <View style={s.dialog}>
          <Content {...props} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const totalKcal = (items: FavoriteItem[]) => items.reduce((sum, e) => sum + e.kcal, 0);
const countLabel = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

function Content({ mealLabel, mealEntries, favorites, onClose, onAdd, onSave, onDelete }: Props) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);

  // The list of favorites, one opened favorite, or saving the current meal.
  const [view, setView] = useState<'list' | 'save' | Favorite>('list');
  const [name, setName] = useState('');
  /** Positions of unticked foods. */
  const [skipped, setSkipped] = useState<number[]>([]);

  const sorted = useMemo(() => [...favorites].sort((a, b) => a.name.localeCompare(b.name)), [favorites]);

  const open = (next: typeof view) => {
    setSkipped([]);
    setName('');
    setView(next);
  };

  if (view === 'list') {
    return (
      <>
        <Text style={s.title}>Add a favorite to {mealLabel}</Text>
        <ScrollView style={s.list}>
          {sorted.length === 0 && (
            <Text style={s.empty}>
              No favorite meals yet.{' '}
              {mealEntries.length ? 'Save this one to get started.' : 'Log a meal, then tap its ★ to save it.'}
            </Text>
          )}
          {sorted.map((f) => (
            <Pressable
              key={f.id}
              onPress={() => open(f)}
              style={({ pressed }) => [s.item, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
            >
              <View style={s.favText}>
                <Text style={s.favName} numberOfLines={1}>
                  {f.name}
                  <Text style={s.itemMeta}> {countLabel(f.items.length)}</Text>
                </Text>
                <Text style={s.hint} numberOfLines={1}>
                  {f.items.map((i) => i.name).join(', ')}
                </Text>
              </View>
              <Text style={s.itemKcal}>{totalKcal(f.items).toLocaleString()}</Text>
            </Pressable>
          ))}
        </ScrollView>
        {mealEntries.length > 0 && (
          <Pressable onPress={() => open('save')} style={({ pressed }) => [s.saveBtn, pressed && { opacity: 0.6 }]}>
            <Text style={s.saveBtnText}>
              ★ Save this {mealLabel} as a favorite ({countLabel(mealEntries.length)})
            </Text>
          </Pressable>
        )}
        <View style={s.buttons}>
          <Pressable onPress={onClose} hitSlop={8}>
            <Text style={[s.btn, { color: t.muted }]}>Close</Text>
          </Pressable>
        </View>
      </>
    );
  }

  const saving = view === 'save';
  const items: FavoriteItem[] = saving ? mealEntries : view.items;
  const picked = items.filter((_, i) => !skipped.includes(i));
  const existing = saving ? favorites.find((f) => f.name.toLowerCase() === name.trim().toLowerCase()) : undefined;
  const ready = picked.length > 0 && (!saving || name.trim() !== '');

  const submit = () => {
    if (!ready) return;
    if (!saving) return onAdd(picked);
    onSave(name.trim(), picked, existing?.id);
    open('list');
  };

  const confirmDelete = (f: Favorite) =>
    Alert.alert('Delete favorite?', `“${f.name}” will be removed from your favorites. Days you logged it stay the same.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          onDelete(f.id);
          open('list');
        },
      },
    ]);

  return (
    <>
      <Text style={s.title} numberOfLines={2}>
        {saving ? `Save ${mealLabel} as a favorite` : view.name}
      </Text>
      {saving && (
        <TextInput
          style={s.input}
          value={name}
          onChangeText={setName}
          placeholder="Name, e.g. Usual breakfast"
          placeholderTextColor={t.muted}
          autoFocus
          returnKeyType="done"
        />
      )}
      {existing && <Text style={s.hint}>You already have “{existing.name}”. Saving replaces it.</Text>}
      <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
        {items.map((e, i) => {
          const on = !skipped.includes(i);
          return (
            <Pressable
              key={i}
              onPress={() => setSkipped((prev) => (on ? [...prev, i] : prev.filter((x) => x !== i)))}
              style={({ pressed }) => [s.item, pressed && { opacity: 0.6 }]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              <View style={[s.check, on && s.checkOn]}>{on && <Text style={s.checkMark}>✓</Text>}</View>
              <Text style={[s.itemName, !on && { color: t.muted }]} numberOfLines={1}>
                {e.name}
                <Text style={s.itemMeta}> {formatAmount(e.amount, e.unit)}</Text>
              </Text>
              <Text style={[s.itemKcal, !on && { color: t.muted }]}>{e.kcal.toLocaleString()}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={s.buttons}>
        {!saving && (
          <Pressable onPress={() => confirmDelete(view)} hitSlop={8} style={{ marginRight: 'auto' }}>
            <Text style={[s.btn, { color: t.danger }]}>Delete</Text>
          </Pressable>
        )}
        <Pressable onPress={() => open('list')} hitSlop={8}>
          <Text style={[s.btn, { color: t.muted }]}>Back</Text>
        </Pressable>
        <Pressable onPress={submit} disabled={!ready} hitSlop={8}>
          <Text style={[s.btn, { color: t.accent }, !ready && { opacity: 0.4 }]}>
            {saving ? (existing ? 'Replace' : 'Save') : `Add ${picked.length} · ${totalKcal(picked).toLocaleString()} kcal`}
          </Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
    dialog: { backgroundColor: t.card, borderRadius: 18, padding: 18, maxHeight: '85%' },
    title: { fontSize: 17, fontWeight: '700', color: t.text, marginBottom: 6 },
    input: {
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      color: t.text,
      backgroundColor: t.bg,
      marginBottom: 6,
    },
    saveBtn: { backgroundColor: t.chip, borderRadius: 10, paddingVertical: 10, alignItems: 'center', marginTop: 12 },
    saveBtnText: { color: t.accent, fontSize: 14, fontWeight: '700' },
    hint: { fontSize: 12, color: t.muted },
    favText: { flex: 1 },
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
    favName: { fontSize: 15, color: t.text, fontWeight: '600' },
    itemName: { flex: 1, fontSize: 14, color: t.text, fontWeight: '500' },
    itemMeta: { fontSize: 13, color: t.muted, fontWeight: '400' },
    itemKcal: { fontSize: 14, color: t.text, fontWeight: '700', fontVariant: ['tabular-nums'] },
    empty: { textAlign: 'center', color: t.muted, fontSize: 14, marginVertical: 16 },
    buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24, marginTop: 18 },
    btn: { fontSize: 16, fontWeight: '700' },
  });
