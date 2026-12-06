import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kcalPerOz, normalize } from './foodDb';
import { FoodOption, findExact, mineOptions, parseQuery, resolve, searchFoods, startUnit } from './foodSearch';
import { OnlineError, searchOnline } from './online';
import {
  calcCalories,
  calcCarbs,
  calcGrams,
  fmtCarbs,
  Entry,
  entryMeal,
  Meal,
  MEALS,
  parseNumber,
  SavedFood,
  Unit,
  unitBasis,
  UNITS,
} from './storage';
import { Theme, useTheme } from './theme';

export type EntryDraft = Pick<Entry, 'name' | 'amount' | 'unit' | 'kcalPer' | 'carbs' | 'protein' | 'sodium'> & {
  meal: Meal;
  /** Set when the food should be saved to the user's foods (typed calories or online pick). */
  remember: null | {
    units: Record<string, number>;
    countUnit: string | null;
    carbsPerKcal: number | null;
    proteinPerKcal: number | null;
    sodiumPerKcal: number | null;
  };
};

type Props = {
  visible: boolean;
  editing: Entry | null;
  /** Meal to preselect when adding. */
  defaultMeal: Meal;
  foods: Record<string, SavedFood>;
  dayLabel: string;
  /** Editing a food inside a favorite meal: no meal picker, and removing it isn't confirmed. */
  inFavorite?: boolean;
  onSave: (draft: EntryDraft) => void;
  onDelete: (entry: Entry) => void;
  /** Removes one of the user's saved foods (by name). */
  onForget: (name: string) => void;
  onClose: () => void;
};

type OnlineState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; results: FoodOption[] }
  | { status: 'error'; query: string; message: string };

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function perLabel(unit: Unit): string {
  return unitBasis(unit) === 100 ? `100 ${unit}` : unit;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** A typed nutrient value: undefined when left blank, NaN when not a number. */
function optNumber(text: string): number | undefined {
  return text.trim() === '' ? undefined : parseNumber(text);
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const SOURCE_LABEL: Record<FoodOption['source'], string> = {
  mine: 'your food',
  db: 'food list',
  usda: 'USDA',
  online: 'USDA online',
};

export function EntryForm({
  visible,
  editing,
  defaultMeal,
  foods,
  dayLabel,
  inFavorite = false,
  onSave,
  onDelete,
  onForget,
  onClose,
}: Props) {
  const t = useTheme();
  const s = useMemo(() => styles(t), [t]);
  const insets = useSafeAreaInsets();
  const mine = useMemo(() => mineOptions(foods), [foods]);

  const [meal, setMeal] = useState<Meal>(defaultMeal);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<Unit>('serving');
  const [kcalText, setKcalText] = useState('');
  // Net carbs (g), protein (g) and sodium (mg) per unit, when adjusting or typing a new food.
  const [carbsText, setCarbsText] = useState('');
  const [proteinText, setProteinText] = useState('');
  const [sodiumText, setSodiumText] = useState('');
  const [manual, setManual] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(true);
  /** A food chosen from the suggestions; it sticks while the name field still shows its name. */
  const [picked, setPicked] = useState<FoodOption | null>(null);
  /** "Add as a new food": use the typed name and values, don't match anything. */
  const [custom, setCustom] = useState(false);
  /** Typed "1 serving = X oz"; null shows the food's own serving size. */
  const [ozEdit, setOzEdit] = useState<string | null>(null);
  const [online, setOnline] = useState<OnlineState>({ status: 'idle' });
  const lastFood = useRef<string | null>(null);
  const amountRef = useRef<TextInputInstance>(null);
  const kcalRef = useRef<TextInputInstance>(null);
  const carbsRef = useRef<TextInputInstance>(null);
  const proteinRef = useRef<TextInputInstance>(null);
  const sodiumRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (!visible) return;
    setOnline({ status: 'idle' });
    setPicked(null);
    setCustom(false);
    setOzEdit(null);
    setMeal(editing ? entryMeal(editing) : defaultMeal);
    if (editing) {
      const f = findExact(editing.name, mine);
      // Same as the list unless calories or a nutrient was adjusted (allowing for rounding).
      const same = (v: number | undefined, per: number | null | undefined, tol: number) =>
        v === undefined || per == null || Math.abs(v - editing.kcal * per) <= tol;
      const matchesList =
        !!f &&
        editing.unit in f.units &&
        Math.abs(f.units[editing.unit] - editing.kcalPer) < 0.5 &&
        same(editing.carbs, f.carbsPerKcal, 0.15) &&
        same(editing.protein, f.proteinPerKcal, 0.6) &&
        same(editing.sodium, f.sodiumPerKcal, 0.6);
      const factor = editing.amount / unitBasis(editing.unit);
      const perUnit = (v: number | undefined, round: (n: number) => number) =>
        v === undefined || !(factor > 0) ? '' : fmt(round(v / factor));
      setName(editing.name);
      setAmount(fmt(editing.amount));
      setUnit(editing.unit);
      setKcalText(fmt(editing.kcalPer));
      setCarbsText(perUnit(editing.carbs, round1));
      setProteinText(perUnit(editing.protein, round1));
      setSodiumText(perUnit(editing.sodium, Math.round));
      setManual(!matchesList);
      setShowSuggestions(false);
      lastFood.current = f?.name ?? null;
    } else {
      setName('');
      setAmount('1');
      setUnit('serving');
      setKcalText('');
      setCarbsText('');
      setProteinText('');
      setSodiumText('');
      setManual(false);
      setShowSuggestions(true);
      lastFood.current = null;
    }
    // Only reset when the sheet opens, not when saved foods change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, editing, defaultMeal]);

  const resolved = useMemo(() => {
    if (custom) return { food: null, parsed: parseQuery(name), guessed: false };
    if (picked && picked.name === name) {
      return { food: picked, parsed: { amount: null, unit: null, query: name }, guessed: false };
    }
    return resolve(name, mine);
  }, [name, mine, picked, custom]);
  const { food, parsed, guessed } = resolved;

  const useList = !!food && !manual;
  // Serving size in oz: the food's own (kcal per serving / kcal per oz), or what was typed.
  const baseOzKcal = food ? kcalPerOz(food.units) : null;
  const baseServingOz = food?.units.serving && baseOzKcal ? food.units.serving / baseOzKcal : null;
  const ozText = ozEdit ?? (baseServingOz ? String(round2(baseServingOz)) : '');
  const servingOz = optNumber(ozText);
  const ozBad = servingOz !== undefined && !(servingOz > 0);
  const ozChanged =
    ozEdit !== null && !ozBad && servingOz !== undefined && Math.abs(servingOz - (baseServingOz ?? 0)) >= 0.005;
  // The food's units with the typed serving size applied: a known weight sets the
  // serving's calories; otherwise the serving's calories give the oz.
  const listUnits = useMemo(() => {
    if (!food || !ozChanged || servingOz === undefined) return food?.units ?? {};
    if (baseOzKcal) return { ...food.units, oz: food.units.oz ?? round2(baseOzKcal), serving: round1(baseOzKcal * servingOz) };
    if (food.units.serving) return { ...food.units, oz: round2(food.units.serving / servingOz) };
    return food.units;
  }, [food, ozChanged, servingOz, baseOzKcal]);
  const unitChoices = useList
    ? Object.keys(listUnits)
    : food
      ? [...new Set([...Object.keys(food.units), ...UNITS])]
      : UNITS;
  const effUnit = unitChoices.includes(unit) ? unit : food ? food.defaultUnit : 'serving';

  const query = parsed.query.trim();
  const suggestions = useMemo(() => {
    if (!showSuggestions) return [];
    return searchFoods(query, mine, 6)
      .filter((o) => o.name !== food?.name)
      .slice(0, 5);
  }, [showSuggestions, query, mine, food]);

  const onlineForQuery = online.status !== 'idle' && normalize(online.query) === normalize(query) ? online : null;

  const applyFood = (f: FoodOption | null, p: { amount: number | null; unit: string | null; query: string }) => {
    if ((f?.name ?? null) === lastFood.current) {
      if (p.amount !== null) setAmount(fmt(p.amount));
      if (p.unit) setUnit(p.unit);
      return;
    }
    // A different food was recognized: start from its usual portion.
    lastFood.current = f?.name ?? null;
    setManual(false);
    setOzEdit(null);
    if (f) {
      setAmount(fmt(p.amount ?? 1));
      setUnit(startUnit(f, p));
    } else {
      if (p.amount !== null) setAmount(fmt(p.amount));
      if (p.unit) setUnit(p.unit);
    }
  };

  const onChangeName = (text: string) => {
    setName(text);
    // Still a new food while its name is being edited; start over when the field is cleared.
    if (custom && text.trim() !== '') return;
    setCustom(false);
    setShowSuggestions(true);
    const r = picked && picked.name === text ? null : resolve(text, mine);
    if (r) applyFood(r.food, r.parsed);
  };

  const pickFood = (f: FoodOption) => {
    const p = parseQuery(name);
    setPicked(f);
    setName(f.name);
    setManual(false);
    setOzEdit(null);
    setShowSuggestions(false);
    lastFood.current = f.name;
    setAmount(fmt(p.amount ?? 1));
    setUnit(startUnit(f, p));
    amountRef.current?.focus();
  };

  const addNew = () => {
    setCustom(true);
    setPicked(null);
    setManual(true);
    setOzEdit(null);
    setShowSuggestions(false);
    lastFood.current = null;
    setKcalText('');
    setCarbsText('');
    setProteinText('');
    setSodiumText('');
    if (!UNITS.includes(unit)) setUnit('serving');
    setTimeout(() => kcalRef.current?.focus(), 50);
  };

  const confirmForget = (f: FoodOption) => {
    Alert.alert('Forget this food?', `Remove your saved “${f.name}” and its values? Logged entries stay as they are.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Forget', style: 'destructive', onPress: () => onForget(f.name) },
    ]);
  };

  const runOnline = async () => {
    const q = query;
    setOnline({ status: 'loading', query: q });
    try {
      const results = await searchOnline(q);
      setOnline({ status: 'done', query: q, results });
    } catch (e) {
      setOnline({
        status: 'error',
        query: q,
        message: e instanceof OnlineError ? e.message : 'Online search failed.',
      });
    }
  };

  const startAdjust = () => {
    if (!food) return;
    const k = food.units[effUnit];
    const perUnit = (per: number | null, round: (n: number) => number) => (per == null ? '' : fmt(round(k * per)));
    setKcalText(fmt(k));
    setCarbsText(perUnit(food.carbsPerKcal, round1));
    setProteinText(perUnit(food.proteinPerKcal, round1));
    setSodiumText(perUnit(food.sodiumPerKcal, Math.round));
    setUnit(effUnit);
    setManual(true);
    setTimeout(() => kcalRef.current?.focus(), 50);
  };

  const amountNum = parseNumber(amount);
  const kcalPer = useList ? listUnits[effUnit] : parseNumber(kcalText);
  // A guessed food that gets adjusted is really a different food: keep the name that was typed.
  const keepTyped = !food || (manual && guessed);
  const entryName = keepTyped ? capitalize(query) : food.name;
  // Typed nutrients per unit (only used when adjusting / typing calories).
  const carbsU = optNumber(carbsText);
  const proteinU = optNumber(proteinText);
  const sodiumU = optNumber(sodiumText);
  const nutrientsOk = useList || [carbsU, proteinU, sodiumU].every((v) => v === undefined || v >= 0);
  const valid =
    entryName !== '' && amountNum > 0 && kcalPer >= 0 && !Number.isNaN(kcalPer) && nutrientsOk && !ozBad;
  const total = valid ? calcCalories(amountNum, effUnit, kcalPer) : null;
  const factor = amountNum / unitBasis(effUnit);
  // Nutrients per kcal: from the list, or from what was typed.
  const perKcalOf = (v: number | undefined) => (v === undefined || !(kcalPer > 0) ? null : v / kcalPer);
  const carbsPer = useList ? food.carbsPerKcal : perKcalOf(carbsU);
  const proteinPer = useList ? food.proteinPerKcal : perKcalOf(proteinU);
  const sodiumPer = useList ? food.sodiumPerKcal : perKcalOf(sodiumU);
  let totalCarbs: number | undefined;
  let totalProtein: number | undefined;
  let totalSodium: number | undefined;
  if (total !== null && useList) {
    totalCarbs = calcCarbs(total, carbsPer);
    totalProtein = calcGrams(total, proteinPer);
    totalSodium = calcGrams(total, sodiumPer);
  } else if (total !== null) {
    totalCarbs = carbsU === undefined ? undefined : round1(carbsU * factor);
    totalProtein = proteinU === undefined ? undefined : Math.round(proteinU * factor);
    totalSodium = sodiumU === undefined ? undefined : Math.round(sodiumU * factor);
  }

  const submit = () => {
    if (!valid) return;
    let remember: EntryDraft['remember'] = null;
    const per = { carbsPerKcal: carbsPer, proteinPerKcal: proteinPer, sodiumPerKcal: sodiumPer };
    if (!useList) {
      const units: Record<string, number> = { [effUnit]: kcalPer };
      if (effUnit === 'serving' && servingOz !== undefined && servingOz > 0 && kcalPer > 0)
        units.oz = round2(kcalPer / servingOz);
      remember = { units, countUnit: null, ...per };
    } else if (food.source === 'online' || ozChanged) {
      remember = { units: listUnits, countUnit: food.countUnit, ...per };
    }
    onSave({
      meal,
      name: entryName,
      amount: amountNum,
      unit: effUnit,
      kcalPer,
      carbs: totalCarbs,
      protein: totalProtein,
      sodium: totalSodium,
      remember,
    });
  };

  const confirmDelete = () => {
    if (!editing) return;
    if (inFavorite) return onDelete(editing);
    Alert.alert('Delete entry?', `Remove "${editing.name}" from ${dayLabel.toLowerCase()}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDelete(editing) },
    ]);
  };

  const foodRow = (f: FoodOption) => (
    <Pressable
      key={`${f.source}:${f.name}`}
      onPress={() => pickFood(f)}
      style={({ pressed }) => [s.suggestion, pressed && { opacity: 0.6 }]}
    >
      <Text style={s.suggestionName} numberOfLines={2}>
        {f.name}
      </Text>
      <Text style={s.suggestionMeta}>
        {Math.round(f.units[f.defaultUnit])} kcal{'\n'}per {perLabel(f.defaultUnit)}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable
          style={[s.backdrop, { minHeight: insets.top + 8 }]}
          onPress={onClose}
          accessibilityLabel="Close"
        />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 10 }]}>
          <View style={s.headerRow}>
            <Text style={s.title}>{editing ? (inFavorite ? 'Edit food' : 'Edit entry') : `Add to ${dayLabel.toLowerCase()}`}</Text>
            <Pressable onPress={onClose} hitSlop={12}>
              <Text style={s.link}>Cancel</Text>
            </Pressable>
          </View>

          {!inFavorite && (
            <View style={s.meals}>
              {MEALS.map((m) => (
                <Pressable key={m.key} onPress={() => setMeal(m.key)} style={[s.meal, meal === m.key && s.mealActive]}>
                  <Text style={[s.mealText, meal === m.key && s.mealTextActive]}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
          )}

          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520, flexShrink: 1 }}>
            <Text style={s.label}>{inFavorite ? 'Food' : 'What did you eat?'}</Text>
            <TextInput
              style={s.input}
              value={name}
              onChangeText={onChangeName}
              placeholder="e.g. 2 eggs, brussels sprouts, 150g rice"
              placeholderTextColor={t.muted}
              autoFocus={!editing}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => (valid && useList ? submit() : amountRef.current?.focus())}
            />

            {food && keepTyped && entryName !== '' && (
              <Text style={s.matched}>✓ Saving as “{entryName}” with your values</Text>
            )}
            {food && !keepTyped && (
              <View style={s.matchedRow}>
                <Text style={[s.matched, { flexShrink: 1 }]}>
                  ✓ {food.name} <Text style={s.matchedSource}>· {SOURCE_LABEL[food.source]}</Text>
                </Text>
                {food.source === 'mine' && (
                  <Pressable onPress={() => confirmForget(food)} hitSlop={8}>
                    <Text style={s.forget}>Forget</Text>
                  </Pressable>
                )}
              </View>
            )}
            {custom && query !== '' && (
              <View style={s.matchedRow}>
                <Text style={[s.matched, { flexShrink: 1 }]}>＋ New food: “{capitalize(query)}”</Text>
                <Pressable
                  onPress={() => {
                    setCustom(false);
                    setManual(false);
                    setShowSuggestions(true);
                  }}
                  hitSlop={8}
                >
                  <Text style={s.forget}>Undo</Text>
                </Pressable>
              </View>
            )}
            {guessed && suggestions.length > 0 && <Text style={s.hint}>Not right? Pick another below.</Text>}

            {suggestions.length > 0 && <View style={s.suggestions}>{suggestions.map(foodRow)}</View>}

            {showSuggestions && !custom && query.length >= 2 && (!food || guessed) && (
              <Pressable onPress={addNew} style={s.onlineBtn} hitSlop={6}>
                <Text style={s.link}>＋ Add “{capitalize(query)}” as a new food</Text>
              </Pressable>
            )}

            {showSuggestions && query.length >= 3 && !onlineForQuery && (
              <Pressable onPress={runOnline} style={s.onlineBtn} hitSlop={6}>
                <Text style={s.link}>🔎 Search online for “{query}”</Text>
              </Pressable>
            )}
            {onlineForQuery?.status === 'loading' && <ActivityIndicator style={{ marginTop: 12 }} color={t.accent} />}
            {onlineForQuery?.status === 'error' && <Text style={s.error}>{onlineForQuery.message}</Text>}
            {onlineForQuery?.status === 'done' && showSuggestions && (
              <>
                <Text style={s.label}>Online results (USDA)</Text>
                {onlineForQuery.results.length === 0 ? (
                  <Text style={s.hint}>Nothing found online.</Text>
                ) : (
                  <View style={s.suggestions}>{onlineForQuery.results.map(foodRow)}</View>
                )}
              </>
            )}

            <Text style={s.label}>How much?</Text>
            <View style={s.row}>
              <TextInput
                ref={amountRef}
                style={[s.input, s.amountInput]}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                selectTextOnFocus
                returnKeyType="done"
                onSubmitEditing={() => (useList ? submit() : kcalRef.current?.focus())}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {unitChoices.map((u) => (
                  <Pressable key={u} onPress={() => setUnit(u)} style={[s.chip, effUnit === u && s.chipActive]}>
                    <Text style={[s.chipText, effUnit === u && s.chipTextActive]}>{u}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>

            {useList ? (
              <View style={s.perRow}>
                <Text style={s.perText}>
                  ≈ {fmt(round1(listUnits[effUnit]))} kcal per {perLabel(effUnit)}
                </Text>
                <Pressable onPress={startAdjust} hitSlop={10}>
                  <Text style={s.link}>Adjust values</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={s.labelRow}>
                  <Text style={s.label}>Per {perLabel(effUnit)}</Text>
                  {food && (
                    <Pressable onPress={() => setManual(false)} hitSlop={10}>
                      <Text style={[s.link, { fontSize: 14 }]}>Use list values</Text>
                    </Pressable>
                  )}
                </View>
                <View style={s.nutrients}>
                  {(
                    [
                      ['Calories', 'kcal', kcalText, setKcalText, kcalRef, carbsRef],
                      ['Net carbs', 'g', carbsText, setCarbsText, carbsRef, proteinRef],
                      ['Protein', 'g', proteinText, setProteinText, proteinRef, sodiumRef],
                      ['Sodium', 'mg', sodiumText, setSodiumText, sodiumRef, null],
                    ] as const
                  ).map(([label, unitLabel, value, setValue, ref, next]) => {
                    const bad = value.trim() !== '' && !(parseNumber(value) >= 0);
                    return (
                      <View key={label} style={s.nutrient}>
                        <Text style={s.nutrientLabel} numberOfLines={1}>
                          {label}
                        </Text>
                        <TextInput
                          ref={ref}
                          style={[s.input, s.nutrientInput, bad && { borderColor: t.danger }]}
                          value={value}
                          onChangeText={setValue}
                          keyboardType="decimal-pad"
                          placeholder={unitLabel}
                          placeholderTextColor={t.muted}
                          selectTextOnFocus
                          returnKeyType={next ? 'next' : 'done'}
                          submitBehavior={next ? 'submit' : 'blurAndSubmit'}
                          onSubmitEditing={() => (next ? next.current?.focus() : submit())}
                        />
                      </View>
                    );
                  })}
                </View>
                {!food && query !== '' && (
                  <Text style={s.hint}>
                    {custom
                      ? 'Enter the values from the label (leave any you don’t know blank). They’ll be remembered.'
                      : 'Not found. Try “Search online”, or enter the values once and they’ll be remembered.'}
                  </Text>
                )}
              </>
            )}

            {(effUnit === 'serving' || (useList && !('serving' in food.units) && baseOzKcal)) && (
              <>
                <View style={[s.row, { marginTop: 10 }]}>
                  <Text style={s.perText}>1 serving =</Text>
                  <TextInput
                    style={[s.input, s.ozInput, ozBad && { borderColor: t.danger }]}
                    value={ozText}
                    onChangeText={setOzEdit}
                    keyboardType="decimal-pad"
                    placeholder="?"
                    placeholderTextColor={t.muted}
                    selectTextOnFocus
                    returnKeyType="done"
                  />
                  <Text style={s.perText}>oz</Text>
                </View>
                {ozChanged && (
                  <Text style={s.hint}>
                    {useList && baseOzKcal
                      ? `Calories per serving updated; saved to your foods.`
                      : `Saved with this food, so you can also log it in oz.`}
                  </Text>
                )}
              </>
            )}

            <View style={s.totalRow}>
              <Text style={s.totalLabel}>Total</Text>
              <Text style={s.totalValue}>
                {total === null ? '—' : `${useList ? '≈ ' : ''}${total} kcal`}
                {totalCarbs !== undefined && <Text style={s.totalCarbs}>{`  ${fmtCarbs(totalCarbs)}g net carbs`}</Text>}
                {totalProtein !== undefined && <Text style={s.totalCarbs}>{`  ${totalProtein}g protein`}</Text>}
                {totalSodium !== undefined && <Text style={s.totalCarbs}>{`  ${totalSodium}mg sodium`}</Text>}
              </Text>
            </View>
          </ScrollView>

          <Pressable
            onPress={submit}
            disabled={!valid}
            style={({ pressed }) => [s.primary, !valid && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}
          >
            <Text style={s.primaryText}>{editing ? 'Save changes' : 'Add'}</Text>
          </Pressable>

          {editing && (
            <Pressable onPress={confirmDelete} style={s.deleteBtn} hitSlop={8}>
              <Text style={s.deleteText}>{inFavorite ? 'Remove from favorite' : 'Delete entry'}</Text>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
    sheet: {
      flexShrink: 1,
      backgroundColor: t.card,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingHorizontal: 16,
      paddingTop: 12,
    },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    title: { fontSize: 17, fontWeight: '700', color: t.text },
    link: { fontSize: 15, color: t.accent, fontWeight: '600' },
    meals: { flexDirection: 'row', backgroundColor: t.chip, borderRadius: 12, padding: 3, marginTop: 4 },
    meal: { flex: 1, paddingVertical: 6, alignItems: 'center', borderRadius: 10 },
    mealActive: { backgroundColor: t.accent },
    mealText: { color: t.muted, fontSize: 13, fontWeight: '600' },
    mealTextActive: { color: t.accentText },
    label: { fontSize: 13, color: t.muted, marginTop: 10, marginBottom: 4, fontWeight: '500' },
    labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
    input: {
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 16,
      color: t.text,
      backgroundColor: t.bg,
    },
    matched: { color: t.accent, fontSize: 14, fontWeight: '600', marginTop: 6 },
    matchedSource: { color: t.muted, fontWeight: '400', fontSize: 13 },
    matchedRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
    forget: { color: t.danger, fontSize: 13, fontWeight: '600' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    amountInput: { width: 68, textAlign: 'center' },
    ozInput: { width: 70, paddingVertical: 5, textAlign: 'center' },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: t.chip,
      marginRight: 6,
    },
    chipActive: { backgroundColor: t.accent },
    chipText: { color: t.text, fontSize: 14 },
    chipTextActive: { color: t.accentText, fontWeight: '600' },
    suggestions: {
      marginTop: 6,
      borderWidth: 1,
      borderColor: t.border,
      borderRadius: 12,
      overflow: 'hidden',
    },
    suggestion: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.border,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
    },
    suggestionName: { color: t.text, fontSize: 14, flexShrink: 1 },
    suggestionMeta: { color: t.muted, fontSize: 12, textAlign: 'right' },
    onlineBtn: { marginTop: 8, paddingVertical: 2 },
    error: { color: t.danger, fontSize: 14, marginTop: 10 },
    perRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 10,
    },
    perText: { color: t.muted, fontSize: 14, flexShrink: 1 },
    hint: { color: t.muted, fontSize: 13, marginTop: 6, lineHeight: 18 },
    nutrients: { flexDirection: 'row', gap: 6 },
    nutrient: { flex: 1 },
    nutrientLabel: { fontSize: 12, color: t.muted, marginBottom: 3 },
    nutrientInput: { paddingHorizontal: 8, textAlign: 'center' },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      marginTop: 10,
      marginBottom: 2,
    },
    totalLabel: { fontSize: 15, color: t.muted },
    totalValue: { fontSize: 20, fontWeight: '700', color: t.text, fontVariant: ['tabular-nums'] },
    totalCarbs: { fontSize: 15, fontWeight: '600', color: t.muted },
    primary: {
      backgroundColor: t.accent,
      borderRadius: 12,
      paddingVertical: 11,
      alignItems: 'center',
      marginTop: 8,
    },
    primaryText: { color: t.accentText, fontSize: 16, fontWeight: '700' },
    deleteBtn: { alignItems: 'center', paddingVertical: 10 },
    deleteText: { color: t.danger, fontSize: 15, fontWeight: '600' },
  });
