import type { Category, PaymentApp, PaymentSource, Settings } from '../domain';

export const SETTINGS_ID = 'app-settings';

const SEED_TIME = '2026-01-01T00:00:00.000Z';

export const DEFAULT_PAYMENT_APPS: PaymentApp[] = [
  { id: 'app-phonepe', name: 'PhonePe', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'app-gpay', name: 'Google Pay', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'app-kotak-upi', name: 'Kotak UPI', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'app-card-swipe', name: 'Card swipe', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'app-online', name: 'Online checkout', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'app-cash', name: 'Cash', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
];

export const DEFAULT_PAYMENT_SOURCES: PaymentSource[] = [
  {
    id: 'src-cash',
    name: 'Cash wallet',
    type: 'cash',
    archived: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
];

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-groceries', name: 'Groceries', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-food', name: 'Food & Dining', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-travel', name: 'Travel', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-bills', name: 'Bills & Utilities', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-shopping', name: 'Shopping', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-rent', name: 'Rent', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-entertainment', name: 'Entertainment', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-health', name: 'Health', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
  { id: 'cat-other', name: 'Other', archived: false, createdAt: SEED_TIME, updatedAt: SEED_TIME },
];

export const DEFAULT_SETTINGS: Settings = {
  monthlyBudgetPaise: null,
  flatmateName: 'Flatmate',
  theme: 'system',
};

export const STARTER_MERCHANTS: readonly string[] = [
  'Zepto',
  'BigBasket',
  'Flipkart',
  'Blinkit',
  'Amazon',
  'Swiggy',
  'Zomato',
  'DMart',
  'Uber',
  'Ola',
];
