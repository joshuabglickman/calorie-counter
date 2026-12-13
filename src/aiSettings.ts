import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

/**
 * The user's Claude API key and food notes. Kept apart from the app's data so the key never
 * ends up in an exported backup.
 */
const KEY = 'caloriecounter:ai';

export type AiSettings = { apiKey: string; notes: string };

export function useAiSettings() {
  const [ai, setAi] = useState<AiSettings>({ apiKey: '', notes: '' });
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<AiSettings>;
        setAi({ apiKey: saved.apiKey ?? '', notes: saved.notes ?? '' });
      })
      .catch(() => {});
  }, []);
  const saveAi = (next: AiSettings) => {
    setAi(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };
  return { ai, saveAi };
}
