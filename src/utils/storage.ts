import { createSampleData } from '../data/seedData';
import type { AppData } from '../types/finance';
import { validateImportedBackup } from './calculations';

export const STORAGE_KEY = 'taraz_finance_focus_v1';

export function loadAppData(): AppData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const sample = createSampleData();
      saveAppData(sample);
      return sample;
    }
    const parsed = JSON.parse(raw);
    const checked = validateImportedBackup(parsed);
    if (checked.valid && checked.data) {
      return checked.data;
    }
  } catch {
    // Corrupted or unavailable localStorage falls back safely to initial sample data
  }
  return createSampleData();
}

export function saveAppData(data: AppData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private mode failures
  }
}
