import {
  Briefcase,
  CalendarClock,
  Car,
  Film,
  Home,
  Laptop,
  Plane,
  Receipt,
  ShieldCheck,
  Sparkles,
  Tag,
  Utensils,
} from 'lucide-react';
import type { CategoryId, SavingsIconId } from '../../types/finance';

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: CategoryId;
  className?: string;
}) {
  switch (category) {
    case 'food':
      return <Utensils className={className} />;
    case 'transport':
      return <Car className={className} />;
    case 'housing':
      return <Home className={className} />;
    case 'entertainment':
      return <Film className={className} />;
    case 'bills':
      return <Receipt className={className} />;
    case 'installment':
      return <CalendarClock className={className} />;
    case 'salary':
      return <Briefcase className={className} />;
    case 'freelance':
      return <Laptop className={className} />;
    case 'other':
    default:
      return <Tag className={className} />;
  }
}

export function SavingsIcon({
  icon,
  className = 'w-5 h-5',
}: {
  icon: SavingsIconId;
  className?: string;
}) {
  switch (icon) {
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'plane':
      return <Plane className={className} />;
    case 'laptop':
      return <Laptop className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'car':
      return <Car className={className} />;
    case 'sparkles':
    default:
      return <Sparkles className={className} />;
  }
}
