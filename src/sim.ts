import {
  DEFAULT_GARMENT_BY_CATEGORY,
  GARMENTS,
  brandPositioning,
  defaultDesign,
  designDemandMultiplier,
  isGarmentId,
  materialCost,
  maxProductionBatch,
  normalizeDesign,
  productionMinutes,
  recommendedRetailPrice,
  returnRate,
  runwayLookScore,
  validDesign,
  validHex,
  type GarmentDesign,
  type GarmentId,
} from './fashion.ts';

export const TYPES = {
  Casual: { cost: 22, price: 62, demand: 15, color: '#a6c2a2' },
  Streetwear: { cost: 32, price: 95, demand: 12, color: '#df8a68' },
  Formal: { cost: 46, price: 145, demand: 9, color: '#46717a' },
  Couture: { cost: 78, price: 230, demand: 6, color: '#bb82a1' },
} as const;

export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const TRENDS = ['Casual', 'Streetwear', 'Formal', 'Couture'] as const;

export type Category = keyof typeof TYPES;
export type Quality = 1 | 2 | 3;
export type Season = (typeof SEASONS)[number];
export type Trend = (typeof TRENDS)[number];

export interface Product {
  id: number;
  name: string;
  category: Category;
  quality: Quality;
  color: string;
  price: number;
  stock: number;
  sold: number;
  design: GarmentDesign;
}

export interface DailyReport {
  day: number;
  revenue: number;
  expenses: number;
  sold: number;
  returns: number;
  cash: number;
}

export interface GameState {
  version: 2;
  day: number;
  cash: number;
  fame: number;
  store: number;
  staff: number;
  campaign: number;
  runwayDay: number;
  buzz: number;
  products: Product[];
  totalRevenue: number;
  totalSold: number;
  history: DailyReport[];
  nextId: number;
  log: string[];
}

export type GameAction =
  | {
      type: 'design';
      name: string;
      category?: Category;
      quality: Quality;
      color?: string;
      design?: Partial<GarmentDesign>;
    }
  | { type: 'redesign'; id: number; design: Partial<GarmentDesign>; quality?: Quality }
  | { type: 'duplicate'; id: number }
  | { type: 'launch'; name: string; quality: Quality; design: Partial<GarmentDesign>; quantity: number }
  | { type: 'produce'; id: number; quantity: number }
  | { type: 'price'; id: number; price: number }
  | { type: 'hire' }
  | { type: 'campaign' }
  | { type: 'runway' }
  | { type: 'expand' }
  | { type: 'day' };

export type ActionResult =
  | { ok: true; state: GameState }
  | { ok: false; error: string };

export function money(value: number): string {
  return '$' + Math.round(value).toLocaleString('en-US');
}

export function newGame(): GameState {
  return {
    version: 2,
    day: 1,
    cash: 8000,
    fame: 8,
    store: 1,
    staff: 2,
    campaign: 0,
    runwayDay: 0,
    buzz: 0,
    products: [],
    totalRevenue: 0,
    totalSold: 0,
    history: [],
    nextId: 1,
    log: ['Welcome to Praha Atelier! Design your first collection, produce stock, then open for business.'],
  };
}

export function season(state: Pick<GameState, 'day'>): Season {
  return SEASONS[Math.floor((state.day - 1) / 14) % SEASONS.length];
}

export function trend(state: Pick<GameState, 'day'>): Trend {
  return TRENDS[Math.floor((state.day - 1) / 7) % TRENDS.length];
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const fail = (error: string): ActionResult => ({ ok: false, error });

function note(state: GameState, message: string): void {
  state.log.unshift(message);
  state.log = state.log.slice(0, 12);
}

function resolveDesign(
  base: GarmentDesign | undefined,
  actionDesign: Partial<GarmentDesign> | undefined,
  category?: Category,
  color?: string,
  fallbackGarment?: GarmentId,
): GarmentDesign | null {
  if (actionDesign && actionDesign.garment !== undefined && !isGarmentId(actionDesign.garment)) return null;
  if (category && !Object.hasOwn(TYPES, category) && !fallbackGarment && !actionDesign?.garment) return null;
  const categoryGarment = category && Object.hasOwn(TYPES, category) ? DEFAULT_GARMENT_BY_CATEGORY[category] : undefined;
  const garment = actionDesign?.garment ?? fallbackGarment ?? categoryGarment ?? base?.garment;
  if (!garment || !isGarmentId(garment)) return null;
  const startingPoint = base && base.garment === garment ? base : defaultDesign(garment);
  const merged: Partial<GarmentDesign> = { ...startingPoint, ...(actionDesign ?? {}) };
  if (color !== undefined) {
    if (!validHex(color)) return null;
    merged.color = color;
  }
  return normalizeDesign(merged, startingPoint);
}

function validProductName(name: unknown): string {
  return String(name || '').trim().slice(0, 32);
}

export function apply(state: GameState, action: GameAction): ActionResult {
  const next = structuredClone(state);
  const product = next.products.find((item) => item.id === ('id' in action ? action.id : -1));
  const pay = (cost: number): boolean => {
    if (next.cash < cost) return false;
    next.cash -= cost;
    return true;
  };

  switch (action.type) {
    case 'design': {
      const name = validProductName(action.name);
      if (!name || next.products.length >= 24) {
        return fail('Choose a collection name and category (maximum 24 collections).');
      }
      if (![1, 2, 3].includes(action.quality)) return fail('Invalid fabric quality.');
      const design = resolveDesign(undefined, action.design, action.category, action.color);
      if (!design) return fail('Choose a valid garment, fabric, pattern and colour.');
      const category: Category = GARMENTS[design.garment].category;
      const type = TYPES[category];
      const fee = 180 * action.quality;
      if (!pay(fee)) return fail('Not enough cash to create a collection.');
      next.products.push({
        id: next.nextId++,
        name,
        category,
        quality: action.quality,
        color: design.color,
        price: recommendedRetailPrice(design, action.quality, type.price),
        stock: 0,
        sold: 0,
        design,
      });
      note(next, 'Designed ' + name + ' for ' + money(fee) + '.');
      break;
    }
    case 'redesign': {
      if (!product) return fail('Collection not found.');
      const design = resolveDesign(product.design, action.design, undefined, undefined, product.design.garment);
      if (!design) return fail('Choose a valid garment, fabric, pattern and colour.');
      const quality = action.quality ?? product.quality;
      if (![1, 2, 3].includes(quality)) return fail('Invalid fabric quality.');
      const fee = Math.round(90 * quality);
      if (!pay(fee)) return fail('Not enough cash to update this design.');
      product.design = design;
      product.quality = quality;
      product.category = GARMENTS[design.garment].category;
      product.color = design.color;
      note(next, 'Updated ' + product.name + ' design for ' + money(fee) + '.');
      break;
    }
    case 'duplicate': {
      if (!product) return fail('Collection not found.');
      if (next.products.length >= 24) return fail('Maximum 24 collections reached.');
      const fee = 120 * product.quality;
      if (!pay(fee)) return fail('Not enough cash to duplicate this design.');
      const copyName = (product.name.slice(0, 27) + ' Copy').slice(0, 32);
      const copy: Product = {
        ...structuredClone(product),
        id: next.nextId++,
        name: copyName,
        stock: 0,
        sold: 0,
      };
      next.products.push(copy);
      note(next, 'Duplicated ' + product.name + ' as ' + copyName + '.');
      break;
    }
    case 'launch': {
      const name = validProductName(action.name);
      if (!name) return fail('Name your collection before launching it.');
      if (next.products.length >= 24) return fail('Maximum 24 collections reached.');
      if (![1, 2, 3].includes(action.quality)) return fail('Invalid fabric quality.');
      const design = resolveDesign(undefined, action.design);
      if (!design) return fail('Choose a valid garment, fabric, pattern and colour.');
      const quantity = action.quantity;
      const batchLimit = Math.min(200, maxProductionBatch(design, next.staff));
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > batchLimit) {
        return fail('This atelier can produce 1–' + batchLimit + ' units of this design per batch. Hire staff or simplify the garment to raise capacity.');
      }
      const category: Category = GARMENTS[design.garment].category;
      const type = TYPES[category];
      const fee = 180 * action.quality;
      const candidate: Product = {
        id: next.nextId,
        name,
        category,
        quality: action.quality,
        color: design.color,
        price: recommendedRetailPrice(design, action.quality, type.price),
        stock: 0,
        sold: 0,
        design,
      };
      const productionCost = quantity * unitCost(candidate);
      if (next.cash < fee + productionCost) return fail('Not enough cash to launch this collection with ' + quantity + ' units.');
      next.cash -= fee + productionCost;
      candidate.stock = quantity;
      next.products.push(candidate);
      next.nextId++;
      note(next, 'Launched ' + name + ' with ' + quantity + ' units for ' + money(fee + productionCost) + '.');
      break;
    }
    case 'produce': {
      const { quantity } = action;
      if (!product) return fail('Collection not found.');
      const batchLimit = Math.min(200, maxProductionBatch(product.design, next.staff));
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > batchLimit || product.stock + quantity > 500) {
        return fail('Choose 1–' + batchLimit + ' units, up to 500 in stock. Complex designs need more staff to produce a large batch.');
      }
      const cost = quantity * unitCost(product);
      if (!pay(cost)) return fail('Not enough cash for production.');
      product.stock += quantity;
      const hours = Math.round((quantity * productionMinutes(product.design) / 60) * 10) / 10;
      note(next, 'Produced ' + quantity + ' × ' + product.name + ' for ' + money(cost) + ' (' + hours + ' labour hours).');
      break;
    }
    case 'price':
      if (!product || !Number.isInteger(action.price) || action.price < 1 || action.price > 1500) {
        return fail('Choose a price between $1 and $1,500.');
      }
      product.price = action.price;
      break;
    case 'hire':
      if (next.staff >= 16) return fail('Maximum team size reached.');
      if (!pay(350)) return fail('Not enough cash to hire.');
      next.staff++;
      note(next, 'Hired a new team member.');
      break;
    case 'campaign':
      if (next.campaign > 0) return fail('A campaign is already active.');
      if (!pay(650)) return fail('Not enough cash for marketing.');
      next.campaign = 5;
      note(next, 'Social campaign launched for 5 days.');
      break;
    case 'runway': {
      const stocked = next.products.filter((item) => item.stock > 0);
      if (stocked.length < 2) {
        return fail('You need two stocked collections for a runway show.');
      }
      if (next.runwayDay && next.day - next.runwayDay < 7) return fail('Runway shows have a 7-day cooldown.');
      if (!pay(1200)) return fail('Not enough cash for the runway show.');
      next.runwayDay = next.day;
      const lookScores = stocked.map((item) => runwayLookScore(item.design, item.quality));
      const averageScore = lookScores.reduce((total, score) => total + score, 0) / lookScores.length;
      const variety = new Set(stocked.map((item) => item.design.garment)).size;
      const showScore = Math.round(clamp(averageScore + variety * 1.5, 0, 100));
      const fameGain = 15 + Math.round(Math.max(0, showScore - 62) * 0.12);
      const buzzGain = Math.min(40, Math.round(10 + showScore * 0.18));
      next.fame = clamp(next.fame + fameGain, 0, 100);
      next.buzz = clamp(next.buzz + buzzGain, 0, 100);
      note(next, 'Runway show scored ' + showScore + '/100: +' + fameGain + ' reputation and +' + buzzGain + ' customer interest.');
      break;
    }
    case 'expand':
      if (next.store >= 5) return fail('Your flagship network is fully expanded.');
      if (next.fame < next.store * 12) return fail('Earn ' + next.store * 12 + ' reputation first.');
      if (!pay(next.store * 3500)) return fail('Not enough cash to expand.');
      next.store++;
      note(next, 'Expanded to ' + next.store + ' boutiques.');
      break;
    case 'day': {
      let revenue = 0;
      let sold = 0;
      let returns = 0;
      let remaining = next.staff * 13 + next.store * 12;
      const expenses = 70 * next.store + 35 * next.staff;
      for (const item of next.products) {
        const type = TYPES[item.category];
        const target = type.price * (1 + (item.quality - 1) * 0.25);
        const fit = clamp(target / item.price, 0.05, 1.6);
        const appeal = designDemandMultiplier(item.design, item.quality);
        const brand = brandPositioning(item.design, item.quality);
        const brandReach = 1 + brand.tier * (next.fame / 100) * 0.07 + (next.store - 1) * brand.tier * 0.01;
        const buzzReach = 1 + next.buzz * 0.004;
        const demand =
          type.demand *
          next.store *
          (1 + next.fame / 100) *
          (next.campaign ? 1.45 : 1) *
          (trend(next) === item.category ? 1.4 : 1) *
          fit *
          fit *
          (0.8 + 0.15 * item.quality) *
          appeal *
          brandReach *
          buzzReach;
        const count = Math.min(item.stock, Math.floor(demand), remaining);
        remaining -= count;
        const rate = returnRate(item.design, item.quality);
        const returned = Math.min(count, Math.floor(count * rate));
        const kept = count - returned;
        item.stock = item.stock - count + returned;
        item.sold += kept;
        sold += kept;
        returns += returned;
        revenue += kept * item.price;
      }
      next.cash += revenue - expenses;
      next.totalRevenue += revenue;
      next.totalSold += sold;
      if (sold > 0) next.fame = clamp(next.fame + Math.min(3, Math.max(1, Math.floor(sold / 12))), 0, 100);
      if (next.campaign) next.campaign--;
      if (next.buzz > 0) next.buzz = Math.max(0, next.buzz - 2);
      next.history.push({ day: next.day, revenue, expenses, sold, returns, cash: next.cash });
      next.history = next.history.slice(-30);
      note(
        next,
        'Day ' + next.day + ': ' + sold + ' garments sold' +
        (returns ? ', ' + returns + ' returned' : '') +
        ' · ' + money(revenue) + ' revenue · ' + money(revenue - expenses) + ' operating cash flow.',
      );
      next.day++;
      break;
    }
  }

  return { ok: true, state: next };
}

export function unitCost(
  product: Pick<Product, 'category' | 'quality'> & { design?: GarmentDesign },
): number {
  if (product.design) return materialCost(product.design, product.quality, TYPES[product.category].cost);
  return Math.round(TYPES[product.category].cost * (1 + (product.quality - 1) * 0.45));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInteger(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TYPES, value);
}

function isQuality(value: unknown): value is Quality {
  return value === 1 || value === 2 || value === 3;
}

function validProduct(value: unknown): value is Product {
  if (!isRecord(value)) return false;
  const design = value.design;
  if (!validDesign(design)) return false;
  return (
    isInteger(value.id, 1) &&
    typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 32 &&
    isCategory(value.category) &&
    GARMENTS[design.garment].category === value.category &&
    isQuality(value.quality) &&
    typeof value.color === 'string' && validHex(value.color) && value.color === design.color &&
    isInteger(value.price, 1, 1500) &&
    isInteger(value.stock, 0, 500) &&
    isInteger(value.sold, 0)
  );
}

function validDailyReport(value: unknown, currentDay: number): value is DailyReport {
  if (!isRecord(value)) return false;
  return (
    isInteger(value.day, 1, currentDay) &&
    isNumber(value.revenue) && value.revenue >= 0 &&
    isNumber(value.expenses) && value.expenses >= 0 &&
    isInteger(value.sold, 0) &&
    isInteger(value.returns, 0) &&
    isNumber(value.cash)
  );
}

export function validSave(value: unknown): value is GameState {
  if (!isRecord(value) || value.version !== 2 || !isInteger(value.day, 1)) return false;
  const currentDay = value.day;
  if (
    !isNumber(value.cash) ||
    !isNumber(value.fame) || value.fame < 0 || value.fame > 100 ||
    !isInteger(value.store, 1, 5) ||
    !isInteger(value.staff, 2, 16) ||
    !isInteger(value.campaign, 0, 5) ||
    !isInteger(value.runwayDay, 0, currentDay) ||
    !isInteger(value.buzz, 0, 100) ||
    !isInteger(value.totalRevenue, 0) ||
    !isInteger(value.totalSold, 0) ||
    !isInteger(value.nextId, 1) ||
    !Array.isArray(value.products) || value.products.length > 24 ||
    !Array.isArray(value.history) || value.history.length > 30 ||
    !Array.isArray(value.log) || value.log.length > 12 || !value.log.every((entry) => typeof entry === 'string')
  ) return false;

  const products: unknown[] = value.products;
  if (!products.every(validProduct)) return false;
  const ids = products.map((product) => product.id);
  if (new Set(ids).size !== ids.length || value.nextId <= Math.max(0, ...ids)) return false;

  const history: unknown[] = value.history;
  if (!history.every((entry) => validDailyReport(entry, currentDay))) return false;
  return history.every((entry, index) => index === 0 || history[index - 1].day < entry.day);
}

/**
 * Normalizes version-1 and version-2 saves written by earlier builds.
 * Existing collections receive a shared garment design that reproduces their
 * original category, colour, price and production cost without losing progress.
 */
export function normalizeSave(value: unknown): GameState | null {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2)) return null;
  const candidate: Record<string, unknown> = { ...value, version: 2 };
  if (candidate.buzz === undefined) candidate.buzz = 0;
  if (Array.isArray(candidate.products)) {
    candidate.products = candidate.products.map((entry) => {
      if (!isRecord(entry) || entry.design !== undefined) return entry;
      if (!isCategory(entry.category)) return entry;
      const color = validHex(entry.color) ? entry.color : undefined;
      return { ...entry, design: defaultDesign(entry.category, color) };
    });
  }
  if (Array.isArray(candidate.history)) {
    candidate.history = candidate.history.map((entry) =>
      isRecord(entry) && entry.returns === undefined ? { ...entry, returns: 0 } : entry,
    );
  }
  return validSave(candidate) ? candidate : null;
}

export function migrateSave(value: unknown): GameState | null {
  if (!isRecord(value) || value.version !== 1) return null;
  return normalizeSave(value);
}
