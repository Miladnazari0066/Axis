import type { CategoryId, TransactionType } from '../types/finance';

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  color: string;
  types: TransactionType[];
}

export const CATEGORIES: CategoryMeta[] = [
  { id: 'food', label: 'خوراک', color: '#F59E0B', types: ['expense'] },
  { id: 'transport', label: 'حمل‌ونقل', color: '#38BDF8', types: ['expense'] },
  { id: 'housing', label: 'مسکن', color: '#8B5CF6', types: ['expense'] },
  { id: 'entertainment', label: 'تفریح', color: '#EC4899', types: ['expense'] },
  { id: 'bills', label: 'قبوض', color: '#FB7185', types: ['expense'] },
  { id: 'installment', label: 'اقساط', color: '#F97316', types: ['expense'] },
  { id: 'salary', label: 'حقوق', color: '#22C55E', types: ['income'] },
  { id: 'freelance', label: 'فریلنس', color: '#14B8A6', types: ['income'] },
  { id: 'other', label: 'سایر', color: '#94A3B8', types: ['expense', 'income'] },
];

export const CATEGORY_MAP: Record<CategoryId, CategoryMeta> = CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<CategoryId, CategoryMeta>
);

export function getCategoriesForType(type: TransactionType): CategoryMeta[] {
  return CATEGORIES.filter((cat) => cat.types.includes(type));
}
