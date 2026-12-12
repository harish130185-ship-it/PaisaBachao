import React from 'react';
import {
  BookOpen,
  Car,
  Clapperboard,
  CreditCard,
  Fuel,
  HeartPulse,
  Home,
  Pill,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';

export function getCategoryIcon(category: string): React.ComponentType<{ className?: string }> {
  switch (category.toLowerCase()) {
    case 'grocery':
      return ShoppingBasket;
    case 'food':
      return Utensils;
    case 'petrol':
      return Fuel;
    case 'travel':
      return Car;
    case 'shopping':
      return ShoppingBag;
    case 'electricity':
      return Zap;
    case 'mobile':
      return Smartphone;
    case 'medicine':
      return Pill;
    case 'health':
      return HeartPulse;
    case 'education':
      return BookOpen;
    case 'rent':
      return Home;
    case 'entertainment':
      return Clapperboard;
    case 'emi':
      return CreditCard;
    default:
      return Wallet;
  }
}

export function getCategoryAccentClass(category: string): string {
  switch (category.toLowerCase()) {
    case 'grocery':
      return 'bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'food':
      return 'bg-amber-50 text-[#B45309] dark:bg-amber-950/50 dark:text-amber-300';
    case 'petrol':
    case 'travel':
      return 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/50 dark:text-blue-300';
    case 'medicine':
    case 'health':
      return 'bg-rose-50 text-[#C2413B] dark:bg-rose-950/50 dark:text-rose-300';
    case 'electricity':
    case 'mobile':
      return 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200';
  }
}
