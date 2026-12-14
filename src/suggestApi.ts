import type { MenuFile } from './menuFiles';
import type { Meal } from './storage';
import { unitBasis, UNITS } from './storage';

/**
 * Asks Claude (https://platform.claude.com) for foods that fit what's left of the day.
 * Uses fetch because Anthropic's SDK doesn't support React Native. The user's own API key is
 * sent only to api.anthropic.com.
 */
const URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-opus-5-5';
const TIMEOUT_MS = 90_000;
/** Menus take longer to send and read. */
const MENU_TIMEOUT_MS = 180_000;

export type SuggestInput = {
  /** Local time, e.g. "8:40 PM". */
  time: string;
  meal: Meal;
  eaten: { kcal: number; carbs: number; protein: number; sodium: number };
  goals: { kcal: number; carbs: number; protein?: number; sodium?: number };
  /** Names of what was logged today, and of foods eaten lately (a hint of what they like). */
  today: string[];
  recent: string[];
  /** Standing notes from Settings: allergies, dislikes, diet. */
  notes: string;
  /** What they typed this time, e.g. "something salty". */
  request: string;
  /** Photos or PDFs of a menu to choose from; empty for general ideas. */
  menu: MenuFile[];
};

export type Suggestion = {
  name: string;
  amount: number;
  unit: string;
  kcal: number;
  carbs: number;
  protein: number;
  sodium: number;
  reason: string;
};

export class SuggestError extends Error {}

/** What's left of each goal; negative when it's already over, undefined when no goal is set. */
export function remaining({ eaten, goals }: Pick<SuggestInput, 'eaten' | 'goals'>) {
  const left = (goal: number | undefined, used: number) =>
    goal === undefined ? undefined : Math.round((goal - used) * 10) / 10;
  return {
    kcal: goals.kcal - eaten.kcal,
    carbs: Math.round((goals.carbs - eaten.carbs) * 10) / 10,
    protein: left(goals.protein, eaten.protein),
    sodium: left(goals.sodium, eaten.sodium),
  };
}

/** Limits a suggestion would break, worked out here rather than trusting the AI's arithmetic. */
export function brokenLimits(s: Suggestion, left: ReturnType<typeof remaining>): string[] {
  const over: string[] = [];
  if (s.kcal > left.kcal) over.push('calories');
  if (s.carbs > left.carbs) over.push('net carbs');
  if (left.sodium !== undefined && s.sodium > left.sodium) over.push('sodium');
  return over;
}

const SYSTEM = `You suggest foods inside a calorie-counting app. The person has already eaten part of their day's allowance and wants to know what they can still eat.

Suggest 5 varied, ordinary foods or simple combinations that need little or no cooking, best fit first. Each must be one realistic portion that fits within every remaining limit (calories, net carbs, sodium) on its own. Net carbs are total carbs minus fiber. Protein is a target to reach, not a limit, so when there is still protein to go, favor foods that supply it.

If a limit is nearly used up or already exceeded, suggest the foods that add the least to it, and say so plainly in the reason.

The person's standing notes may include allergies: never suggest anything that conflicts with them. Follow their request for this time too. Recent foods hint at their tastes; don't just repeat them.

If a menu is attached, they are choosing from it: suggest only dishes that are on it, using the menu's own names. Use nutrition values printed on the menu when there are any, otherwise estimate for a typical restaurant portion, which is often large and salty. Small changes (no bun, dressing on the side) or a partial portion (0.5 serving) are fine when they make a dish fit; put a change in the name and explain it in the reason. If fewer than 5 dishes are good choices, suggest fewer. If nothing fits, give the closest choices and say so in the reason. If the attached files aren't a readable menu, return no suggestions and say what's wrong in "problem"; otherwise leave "problem" empty.

Give typical nutrition values for the whole portion. Keep each name short, without the amount in it, and each reason to one short sentence.`;

const SCHEMA = {
  type: 'object',
  properties: {
    problem: { type: 'string', description: 'Why there are no suggestions; empty when there are some' },
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          amount: { type: 'number', description: 'How many of the unit, e.g. 2 for "2 slices"' },
          unit: { type: 'string', enum: UNITS },
          kcal: { type: 'number', description: 'Calories in the whole portion' },
          net_carbs_g: { type: 'number' },
          protein_g: { type: 'number' },
          sodium_mg: { type: 'number' },
          reason: { type: 'string' },
        },
        required: ['name', 'amount', 'unit', 'kcal', 'net_carbs_g', 'protein_g', 'sodium_mg', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['problem', 'suggestions'],
  additionalProperties: false,
};

export function buildRequest(input: SuggestInput) {
  const left = remaining(input);
  const line = (label: string, unit: string, used: number, goal: number | undefined, rest: number | undefined) =>
    goal === undefined
      ? `- ${label}: ${Math.round(used)} ${unit} so far, no goal set`
      : `- ${label}: ${rest} ${unit} left (${Math.round(used * 10) / 10} of ${goal})`;
  const prompt = [
    `It's ${input.time}; the next thing they eat will be logged as ${input.meal}.`,
    'Remaining today:',
    line('Calories', 'kcal', input.eaten.kcal, input.goals.kcal, left.kcal),
    line('Net carbs', 'g', input.eaten.carbs, input.goals.carbs, left.carbs),
    line('Sodium', 'mg', input.eaten.sodium, input.goals.sodium, left.sodium),
    line('Protein target', 'g', input.eaten.protein, input.goals.protein, left.protein),
    `Eaten today: ${input.today.join('; ') || 'nothing logged'}`,
    `Recent foods: ${input.recent.join('; ') || 'none'}`,
    `Standing notes: ${input.notes.trim() || 'none'}`,
    `Request this time: ${input.request.trim() || 'none'}`,
    ...(input.menu.length ? ['The attached files are the menu to choose from.'] : []),
  ].join('\n');
  return {
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          ...input.menu.map((f) => ({
            type: f.mediaType === 'application/pdf' ? 'document' : 'image',
            source: { type: 'base64', media_type: f.mediaType, data: f.base64 },
          })),
          { type: 'text', text: prompt },
        ],
      },
    ],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    // If a safety check wrongly declines, let another Claude model answer instead.
    fallbacks: 'default',
  };
}

type ApiResponse = {
  stop_reason?: string;
  content?: { type: string; text?: string }[];
  error?: { message?: string };
};

/** Reads the suggestions out of a response, dropping any with unusable numbers. */
export function parseResponse(json: ApiResponse): Suggestion[] {
  if (json.stop_reason === 'refusal') throw new SuggestError('Claude declined that request. Try wording it differently.');
  const text = (json.content ?? []).map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join('');
  let items: unknown;
  let problem: unknown;
  try {
    ({ suggestions: items, problem } = JSON.parse(text));
  } catch {
    throw new SuggestError('The answer could not be read. Please try again.');
  }
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const out: Suggestion[] = [];
  for (const i of Array.isArray(items) ? (items as Record<string, unknown>[]) : []) {
    if (typeof i?.name !== 'string' || !i.name.trim() || typeof i.unit !== 'string' || !UNITS.includes(i.unit)) continue;
    if (!num(i.amount) || i.amount === 0) continue;
    if (!num(i.kcal) || !num(i.net_carbs_g) || !num(i.protein_g) || !num(i.sodium_mg)) continue;
    out.push({
      name: i.name.trim(),
      amount: i.amount,
      unit: i.unit,
      kcal: Math.round(i.kcal),
      carbs: Math.round(i.net_carbs_g * 10) / 10,
      protein: Math.round(i.protein_g),
      sodium: Math.round(i.sodium_mg),
      reason: typeof i.reason === 'string' ? i.reason : '',
    });
  }
  if (out.length === 0)
    throw new SuggestError(
      typeof problem === 'string' && problem.trim() ? problem.trim() : 'No suggestions came back. Please try again.',
    );
  return out;
}

function httpError(status: number, message: string | undefined): SuggestError {
  if (status === 401) return new SuggestError('Claude didn’t accept your API key. It may have expired. Use the link below to get a new one.');
  if (status === 429) return new SuggestError('Too many requests, or your spending limit was reached. Try again later.');
  if (status >= 500) return new SuggestError('Claude is busy right now. Try again in a minute.');
  // Such as being out of credit: the API's own message says what to do.
  return new SuggestError(message ?? `Request failed (${status}).`);
}

/** Throws SuggestError with a message to show. Aborting the signal cancels the request. */
export async function suggestFoods(input: SuggestInput, apiKey: string, signal: AbortSignal): Promise<Suggestion[]> {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal.addEventListener('abort', abort);
  const timer = setTimeout(abort, input.menu.length ? MENU_TIMEOUT_MS : TIMEOUT_MS);
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify(buildRequest(input)),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as ApiResponse;
    if (!res.ok) throw httpError(res.status, json.error?.message);
    return parseResponse(json);
  } catch (e) {
    if (e instanceof SuggestError) throw e;
    throw new SuggestError(ctrl.signal.aborted ? 'That took too long. Please try again.' : 'No internet connection.');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

/** Calories per 1 unit (per 100 for g/ml), as entries store them. */
export function kcalPerUnit(s: Suggestion): number {
  return Math.round(((s.kcal * unitBasis(s.unit)) / s.amount) * 100) / 100;
}
