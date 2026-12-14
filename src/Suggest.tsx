import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AiSettings } from './aiSettings';
import { MAX_MENU_FILES, MenuFile, MenuFileError, pickMenuFiles } from './menuFiles';
import { FavoriteItem, fmtCarbs, formatAmount } from './storage';
import { brokenLimits, kcalPerUnit, remaining, SuggestError, suggestFoods, SuggestInput, Suggestion } from './suggestApi';
import { Theme, useTheme } from './theme';

const KEYS_URL = 'https://platform.claude.com/settings/keys';
const openKeysPage = () => Linking.openURL(KEYS_URL).catch(() => {});

/** The API key and standing food notes. Shown in Settings, and before the first use. */
export function AiSettingsForm({ ai, onSave }: { ai: AiSettings; onSave: (next: AiSettings) => void }) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const [key, setKey] = useState('');
  /** Typed notes; null until changed, so saved ones show once loaded. */
  const [notesEdit, setNotesEdit] = useState<string | null>(null);
  const notes = notesEdit ?? ai.notes;
  const changed = key.trim() !== '' || notes.trim() !== ai.notes;

  const save = () => {
    onSave({ apiKey: key.trim() || ai.apiKey, notes: notes.trim() });
    setKey('');
    setNotesEdit(null);
  };
  const confirmRemove = () =>
    Alert.alert('Remove API key?', 'Food ideas stop working until you add one again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onSave({ ...ai, apiKey: '' }) },
    ]);

  return (
    <View style={s.form}>
      <View style={s.labelRow}>
        <Text style={s.label}>Claude API key</Text>
        {ai.apiKey !== '' && (
          <Pressable onPress={confirmRemove} hitSlop={10}>
            <Text style={[s.link, { color: t.danger }]}>Remove</Text>
          </Pressable>
        )}
      </View>
      <TextInput
        style={s.input}
        value={key}
        onChangeText={setKey}
        placeholder={ai.apiKey ? `Saved (ends in ${ai.apiKey.slice(-4)})` : 'sk-ant-…'}
        placeholderTextColor={t.muted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
      />
      {ai.apiKey === '' && (
        <Text style={s.hint}>
          Food ideas come from Claude, which needs your own key. Each request costs a few cents.{' '}
          <Text style={s.link} onPress={openKeysPage}>
            Get a key
          </Text>
        </Text>
      )}
      <Text style={s.label}>Allergies, dislikes or diet</Text>
      <TextInput
        style={s.input}
        value={notes}
        onChangeText={setNotesEdit}
        placeholder="e.g. allergic to peanuts, no fish"
        placeholderTextColor={t.muted}
        multiline
      />
      <Text style={s.hint}>
        Asking sends Claude your goals, today’s totals and foods, recent food names, these notes and any menu you attach.
        The key stays on this phone and isn’t in backups.
      </Text>
      {changed && (
        <Pressable onPress={save} style={({ pressed }) => [s.primary, pressed && { opacity: 0.8 }]}>
          <Text style={s.primaryText}>Save</Text>
        </Pressable>
      )}
    </View>
  );
}

type Props = {
  /** Everything about the day except what's typed here. */
  input: Omit<SuggestInput, 'time' | 'notes' | 'request' | 'menu'>;
  mealLabel: string;
  ai: AiSettings;
  onSaveAi: (next: AiSettings) => void;
  onAdd: (item: FavoriteItem) => void;
  onClose: () => void;
};

/** "What can I still eat?": asks Claude for foods that fit the rest of the day. */
export function SuggestModal({ visible, ...props }: Props & { visible: boolean }) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={props.onClose}>
      <KeyboardAvoidingView behavior="padding" style={[s.screen, { paddingTop: insets.top }]}>
        <View style={s.header}>
          <Text style={s.title}>What can I still eat?</Text>
          <Pressable onPress={props.onClose} hitSlop={10}>
            <Text style={s.done}>Done</Text>
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12, paddingBottom: insets.bottom + 24, gap: 10 }}
        >
          {/* Unmounted while closed, so each visit starts fresh. */}
          <Content {...props} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Content({ input, mealLabel, ai, onSaveAi, onAdd }: Props) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Suggestion[]>([]);
  /** Positions of suggestions already added. */
  const [added, setAdded] = useState<number[]>([]);
  const [menu, setMenu] = useState<MenuFile[]>([]);
  const [changingKey, setChangingKey] = useState(false);
  const pending = useRef<AbortController | null>(null);
  // Closing the screen cancels a request in progress.
  useEffect(() => () => pending.current?.abort(), []);

  // Updates as suggestions are added, so the rest are checked against what's left then.
  const left = remaining(input);

  if (!ai.apiKey) {
    return (
      <View style={s.card}>
        <AiSettingsForm ai={ai} onSave={onSaveAi} />
      </View>
    );
  }

  const ask = async () => {
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError(null);
    try {
      const time = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      const found = await suggestFoods({ ...input, time, notes: ai.notes, request, menu }, ai.apiKey, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setResults(found);
      setAdded([]);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof SuggestError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      if (!ctrl.signal.aborted) setBusy(false);
    }
  };

  const attach = async () => {
    setError(null);
    try {
      const files = await pickMenuFiles(MAX_MENU_FILES - menu.length);
      setMenu((prev) => [...prev, ...files]);
    } catch (e) {
      setError(e instanceof MenuFileError ? e.message : 'The file could not be opened.');
    }
  };

  const add = (f: Suggestion, i: number) => {
    onAdd({
      name: f.name,
      amount: f.amount,
      unit: f.unit,
      kcalPer: kcalPerUnit(f),
      kcal: f.kcal,
      carbs: f.carbs,
      protein: f.protein,
      sodium: f.sodium,
    });
    setAdded((prev) => [...prev, i]);
  };

  const stat = (label: string, value: number | undefined, unit: string, isLimit = true) =>
    value !== undefined && (
      <Text style={s.stat}>
        {label}:{' '}
        <Text style={[s.statValue, isLimit && value < 0 && { color: t.over }]}>
          {isLimit
            ? `${Math.abs(value).toLocaleString()}${unit} ${value < 0 ? 'over' : 'left'}`
            : value > 0
              ? `${value.toLocaleString()}${unit} to go`
              : 'reached'}
        </Text>
      </Text>
    );

  return (
    <>
      <View style={[s.card, s.stats]}>
        {stat('Calories', left.kcal, '')}
        {stat('Net carbs', left.carbs, 'g')}
        {stat('Sodium', left.sodium, 'mg')}
        {stat('Protein', left.protein, 'g', false)}
      </View>

      <TextInput
        style={[s.input, { backgroundColor: t.card }]}
        value={request}
        onChangeText={setRequest}
        placeholder={
          menu.length
            ? 'In the mood for…? (optional) e.g. no fried food'
            : 'In the mood for…? (optional) e.g. something salty, I have eggs'
        }
        placeholderTextColor={t.muted}
        multiline
      />
      {menu.map((f, i) => (
        <View key={i} style={[s.card, s.file]}>
          <Text style={s.fileName} numberOfLines={1}>
            {f.name}
          </Text>
          <Pressable
            onPress={() => setMenu((prev) => prev.filter((_, x) => x !== i))}
            disabled={busy}
            hitSlop={10}
            accessibilityLabel={`Remove ${f.name}`}
          >
            <Text style={s.remove}>✕</Text>
          </Pressable>
        </View>
      ))}
      {menu.length < MAX_MENU_FILES && (
        <Pressable
          onPress={attach}
          disabled={busy}
          style={({ pressed }) => [s.secondary, (pressed || busy) && { opacity: 0.6 }]}
        >
          <Text style={s.secondaryText}>{menu.length ? '＋ Add another page' : '＋ Add a menu (photo or PDF)'}</Text>
        </Pressable>
      )}
      <Pressable
        onPress={ask}
        disabled={busy}
        style={({ pressed }) => [s.primary, (pressed || busy) && { opacity: 0.6 }]}
      >
        <Text style={s.primaryText}>
          {busy
            ? menu.length
              ? 'Reading the menu…'
              : 'Thinking…'
            : menu.length
              ? 'Suggest from this menu'
              : results.length
                ? 'Suggest again'
                : 'Suggest foods'}
        </Text>
      </Pressable>
      {busy && <ActivityIndicator color={t.accent} />}
      {error && <Text style={s.error}>{error}</Text>}

      {results.map((f, i) => {
        const isAdded = added.includes(i);
        const over = isAdded ? [] : brokenLimits(f, left);
        return (
          <View key={i} style={[s.card, s.result]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.name}>
                {f.name}
                <Text style={s.meta}> {formatAmount(f.amount, f.unit)}</Text>
              </Text>
              <Text style={s.nums}>
                {f.kcal.toLocaleString()} kcal · {fmtCarbs(f.carbs)}g net carbs · {f.protein}g protein ·{' '}
                {f.sodium.toLocaleString()}mg sodium
              </Text>
              <Text style={s.meta}>{f.reason}</Text>
              {over.length > 0 && <Text style={s.over}>Goes over your {over.join(' and ')}</Text>}
            </View>
            <Pressable
              onPress={() => add(f, i)}
              disabled={isAdded}
              hitSlop={8}
              style={({ pressed }) => [s.add, (pressed || isAdded) && { opacity: 0.5 }]}
              accessibilityLabel={`Add ${f.name} to ${mealLabel}`}
            >
              <Text style={s.link}>{isAdded ? 'Added' : 'Add'}</Text>
            </Pressable>
          </View>
        );
      })}
      {results.length > 0 && (
        <Text style={s.hint}>
          Added foods go to {mealLabel}. These are AI estimates: check labels or ask the restaurant, especially if you have an
          allergy.
        </Text>
      )}

      {/* Always here, since a saved key can expire or be deleted. */}
      <View style={s.keyHelp}>
        <Text style={s.hint}>API key expired or not working?</Text>
        <Text style={s.link} onPress={openKeysPage} accessibilityRole="link">
          {KEYS_URL}
        </Text>
        <Pressable onPress={() => setChangingKey(!changingKey)} hitSlop={8}>
          <Text style={s.link}>{changingKey ? 'Cancel' : 'Enter a new key'}</Text>
        </Pressable>
      </View>
      {changingKey && (
        <View style={s.card}>
          <AiSettingsForm
            ai={ai}
            onSave={(next) => {
              onSaveAi(next);
              setChangingKey(false);
              setError(null);
            }}
          />
        </View>
      )}
    </>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
    title: { flex: 1, fontSize: 20, fontWeight: '700', color: t.text },
    done: { fontSize: 16, fontWeight: '700', color: t.accent },
    card: { backgroundColor: t.card, borderRadius: 12, paddingHorizontal: 14 },
    form: { paddingVertical: 12, gap: 8 },
    labelRow: { flexDirection: 'row', justifyContent: 'space-between' },
    label: { fontSize: 14, fontWeight: '600', color: t.text },
    input: {
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      color: t.text,
      backgroundColor: t.bg,
    },
    hint: { fontSize: 12, color: t.muted },
    link: { fontSize: 13, fontWeight: '700', color: t.accent },
    primary: { backgroundColor: t.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
    primaryText: { color: t.accentText, fontSize: 15, fontWeight: '700' },
    secondary: { backgroundColor: t.chip, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
    secondaryText: { color: t.accent, fontSize: 15, fontWeight: '700' },
    file: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
    fileName: { flex: 1, fontSize: 14, color: t.text },
    remove: { fontSize: 15, color: t.muted, paddingHorizontal: 4 },
    error: { fontSize: 14, color: t.danger },
    keyHelp: { gap: 10, marginTop: 8, paddingHorizontal: 4, alignItems: 'flex-start' },
    stats: { paddingVertical: 10, gap: 4 },
    stat: { fontSize: 14, color: t.muted, fontWeight: '600' },
    statValue: { color: t.text, fontWeight: '800' },
    result: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
    name: { fontSize: 15, fontWeight: '700', color: t.text },
    nums: { fontSize: 13, color: t.text },
    meta: { fontSize: 13, color: t.muted, fontWeight: '400' },
    over: { fontSize: 13, color: t.over, fontWeight: '600' },
    add: { backgroundColor: t.chip, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  });
