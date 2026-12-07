import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { EntryDraft, EntryForm } from './EntryForm';
import { calcCalories, Entry, Favorite, FavoriteItem, formatAmount, SavedFood } from './storage';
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
};

type EditProps = Pick<Props, 'favorites' | 'onSave'> & {
  foods: Record<string, SavedFood>;
  /** Saves a food typed while editing a favorite to the user's foods. */
  onRemember: (draft: EntryDraft) => void;
  onForget: (name: string) => void;
  onDelete: (id: string) => void;
};

const byName = (favorites: Favorite[]) => [...favorites].sort((a, b) => a.name.localeCompare(b.name));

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

function Content({ mealLabel, mealEntries, favorites, onClose, onAdd, onSave }: Props) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);

  // The list of favorites, one opened favorite, or saving the current meal.
  const [view, setView] = useState<'list' | 'save' | Favorite>('list');
  const [name, setName] = useState('');
  /** Positions of unticked foods. */
  const [skipped, setSkipped] = useState<number[]>([]);

  const sorted = useMemo(() => byName(favorites), [favorites]);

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

/** The favorite meals in Settings. Tap one to edit or delete it. */
export function FavoritesSettings({ onSave, onDelete, ...props }: EditProps) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const [editing, setEditing] = useState<Favorite | null>(null);
  const close = () => setEditing(null);

  return (
    <>
      {props.favorites.length === 0 && (
        <Text style={s.empty}>No favorite meals yet. Tap ★ on a logged meal to save one.</Text>
      )}
      {byName(props.favorites).map((f, i) => (
        <Pressable
          key={f.id}
          onPress={() => setEditing(f)}
          style={({ pressed }) => [s.settingsRow, i > 0 && s.settingsBorder, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${f.name}`}
        >
          <View style={s.favText}>
            <Text style={s.favName} numberOfLines={1}>
              {f.name}
            </Text>
            <Text style={s.hint} numberOfLines={1}>
              {countLabel(f.items.length)} · {totalKcal(f.items).toLocaleString()} kcal
            </Text>
          </View>
          <Text style={s.saveBtnText}>Edit</Text>
        </Pressable>
      ))}

      <Modal visible={editing !== null} transparent animationType="fade" onRequestClose={close}>
        {/* Tapping outside does nothing, so a stray tap can't throw away edits. */}
        <KeyboardAvoidingView behavior="padding" style={s.backdrop}>
          <View style={s.dialog}>
            {editing && (
              <EditFavorite
                {...props}
                favorite={editing}
                onCancel={close}
                onSave={(name, items) => {
                  onSave(name, items, editing.id);
                  close();
                }}
                onDelete={() => {
                  onDelete(editing.id);
                  close();
                }}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

/** Renames a favorite and changes, adds or removes its foods. Nothing is kept until Save. */
function EditFavorite({
  favorite,
  favorites,
  foods,
  onRemember,
  onForget,
  onSave,
  onDelete,
  onCancel,
}: Omit<EditProps, 'onSave' | 'onDelete'> & {
  favorite: Favorite;
  onDelete: () => void;
  onSave: (name: string, items: FavoriteItem[]) => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const [name, setName] = useState(favorite.name);
  const [items, setItems] = useState(favorite.items);
  const [formOpen, setFormOpen] = useState(false);
  /** The food open in the form (as an entry, which the form expects); null when adding one. */
  const [target, setTarget] = useState<{ index: number; entry: Entry } | null>(null);

  const clash = favorites.find((f) => f.id !== favorite.id && f.name.toLowerCase() === name.trim().toLowerCase());
  const ready = name.trim() !== '' && !clash && items.length > 0;

  const openForm = (index: number | null) => {
    setTarget(
      index === null
        ? null
        : { index, entry: { ...items[index], id: String(index), date: '', meal: 'breakfast', createdAt: 0 } },
    );
    setFormOpen(true);
  };
  const remove = (index: number) => setItems((prev) => prev.filter((_, i) => i !== index));

  const saveFood = (draft: EntryDraft) => {
    const item: FavoriteItem = {
      name: draft.name,
      amount: draft.amount,
      unit: draft.unit,
      kcalPer: draft.kcalPer,
      kcal: calcCalories(draft.amount, draft.unit, draft.kcalPer),
      carbs: draft.carbs,
      protein: draft.protein,
      sodium: draft.sodium,
    };
    setItems((prev) => (target ? prev.map((e, i) => (i === target.index ? item : e)) : [...prev, item]));
    onRemember(draft);
    setFormOpen(false);
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete favorite?',
      `“${favorite.name}” will be removed from your favorites. Days you logged it stay the same.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: onDelete },
      ],
    );

  return (
    <>
      <Text style={s.title}>Edit favorite</Text>
      <TextInput
        style={s.input}
        value={name}
        onChangeText={setName}
        placeholder="Name"
        placeholderTextColor={t.muted}
        returnKeyType="done"
      />
      {clash && <Text style={[s.hint, { color: t.danger }]}>You already have a favorite called “{clash.name}”.</Text>}
      <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
        {items.length === 0 && <Text style={s.empty}>Add at least one food.</Text>}
        {items.map((e, i) => (
          <View key={i} style={s.item}>
            <Pressable
              onPress={() => openForm(i)}
              style={({ pressed }) => [s.editFood, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityHint="Edit this food"
            >
              <Text style={s.itemName} numberOfLines={1}>
                {e.name}
                <Text style={s.itemMeta}> {formatAmount(e.amount, e.unit)}</Text>
              </Text>
              <Text style={s.itemKcal}>{e.kcal.toLocaleString()}</Text>
            </Pressable>
            <Pressable onPress={() => remove(i)} hitSlop={8} accessibilityLabel={`Remove ${e.name}`}>
              <Text style={s.remove}>✕</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
      {items.length > 0 && <Text style={[s.hint, { marginTop: 8 }]}>Tap a food to change it.</Text>}
      <Pressable onPress={() => openForm(null)} style={({ pressed }) => [s.saveBtn, pressed && { opacity: 0.6 }]}>
        <Text style={s.saveBtnText}>＋ Add food</Text>
      </Pressable>
      <View style={s.buttons}>
        <Pressable onPress={confirmDelete} hitSlop={8} style={{ marginRight: 'auto' }}>
          <Text style={[s.btn, { color: t.danger }]}>Delete</Text>
        </Pressable>
        <Pressable onPress={onCancel} hitSlop={8}>
          <Text style={[s.btn, { color: t.muted }]}>Cancel</Text>
        </Pressable>
        <Pressable onPress={() => ready && onSave(name.trim(), items)} disabled={!ready} hitSlop={8}>
          <Text style={[s.btn, { color: t.accent }, !ready && { opacity: 0.4 }]}>Save</Text>
        </Pressable>
      </View>

      <EntryForm
        inFavorite
        visible={formOpen}
        editing={target?.entry ?? null}
        defaultMeal="breakfast"
        foods={foods}
        dayLabel="favorite"
        onSave={saveFood}
        onDelete={() => {
          if (target) remove(target.index);
          setFormOpen(false);
        }}
        onForget={onForget}
        onClose={() => setFormOpen(false)}
      />
    </>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
    dialog: { backgroundColor: t.card, borderRadius: 18, padding: 18, maxHeight: '85%' },
    title: { fontSize: 17, fontWeight: '700', color: t.text, marginBottom: 6 },
    editFood: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    remove: { fontSize: 15, color: t.muted, paddingHorizontal: 4 },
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
    settingsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 6 },
    settingsBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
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
