export type ProductCategory = 'Casual' | 'Streetwear' | 'Formal' | 'Couture';

export const GARMENT_IDS = [
  't-shirt',
  'polo-shirt',
  'formal-shirt',
  'jeans',
  'trousers',
  'shorts',
  'hoodie',
  'jacket',
  'blazer',
  'suit',
  'coat',
  'dress',
  'skirt',
  'saree',
  'kurta',
  'lehenga',
  'wedding',
  'sportswear',
] as const;

export type GarmentId = (typeof GARMENT_IDS)[number];

export interface GarmentDefinition {
  id: GarmentId;
  label: string;
  category: ProductCategory;
  description: string;
  costFactor: number;
  priceFactor: number;
  demandFactor: number;
  complexity: number;
  minutes: number;
  yardage: number;
  perceivedQuality: number;
  returnRisk: number;
  demographic: string;
  defaultSleeve: SleeveId;
  defaultNeckline: NecklineId;
  defaultCollar: CollarId;
  defaultLength: number;
  silhouette: string;
  palette: string;
}

export const GARMENTS: Record<GarmentId, GarmentDefinition> = {
  't-shirt': {
    id: 't-shirt', label: 'T-Shirt', category: 'Casual', description: 'Soft crew-neck tee with a relaxed everyday drape.',
    costFactor: 1, priceFactor: 1, demandFactor: 1, complexity: 1.1, minutes: 32, yardage: 1.35,
    perceivedQuality: 1.0, returnRisk: 0, demographic: 'Everyday shoppers', defaultSleeve: 'short',
    defaultNeckline: 'crew', defaultCollar: 'none', defaultLength: 1, silhouette: 'Straight tee silhouette',
    palette: '#9fb8ae',
  },
  'polo-shirt': {
    id: 'polo-shirt', label: 'Polo Shirt', category: 'Casual', description: 'Collared knit polo with a three-button placket.',
    costFactor: 1.18, priceFactor: 1.22, demandFactor: 1.04, complexity: 1.5, minutes: 46, yardage: 1.55,
    perceivedQuality: 1.08, returnRisk: 0.012, demographic: 'Smart-casual professionals', defaultSleeve: 'short',
    defaultNeckline: 'collared', defaultCollar: 'classic', defaultLength: 1, silhouette: 'Ribbed collar and buttoned placket',
    palette: '#7c9a8f',
  },
  'formal-shirt': {
    id: 'formal-shirt', label: 'Formal Shirt', category: 'Formal', description: 'Crisp structured shirt with a pressed collar and cuffs.',
    costFactor: 1, priceFactor: 1, demandFactor: 1, complexity: 1.7, minutes: 58, yardage: 2.0,
    perceivedQuality: 1.1, returnRisk: 0, demographic: 'Business professionals', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'classic', defaultLength: 1, silhouette: 'Tailored shirt with collar stand',
    palette: '#d7e0e2',
  },
  jeans: {
    id: 'jeans', label: 'Jeans', category: 'Casual', description: 'Five-pocket denim trousers with belt loops and topstitching.',
    costFactor: 1.32, priceFactor: 1.3, demandFactor: 1.06, complexity: 2.0, minutes: 72, yardage: 1.7,
    perceivedQuality: 1.05, returnRisk: 0.025, demographic: 'Denim-led casual buyers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'crew', defaultCollar: 'none', defaultLength: 1, silhouette: 'Straight-leg denim with five pockets',
    palette: '#58718c',
  },
  trousers: {
    id: 'trousers', label: 'Trousers', category: 'Formal', description: 'Pressed crease trousers with a clean waistband.',
    costFactor: 1.14, priceFactor: 1.16, demandFactor: 1.02, complexity: 1.8, minutes: 66, yardage: 1.8,
    perceivedQuality: 1.06, returnRisk: 0.015, demographic: 'Office and occasion wearers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'crew', defaultCollar: 'none', defaultLength: 1, silhouette: 'Tapered tailored leg with pressed crease',
    palette: '#777b80',
  },
  shorts: {
    id: 'shorts', label: 'Shorts', category: 'Casual', description: 'Above-knee casual shorts with a comfortable waistband.',
    costFactor: 0.86, priceFactor: 0.88, demandFactor: 0.96, complexity: 1.2, minutes: 38, yardage: 1.1,
    perceivedQuality: 0.94, returnRisk: 0.01, demographic: 'Warm-weather casual buyers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'crew', defaultCollar: 'none', defaultLength: 1, silhouette: 'Above-knee short leg with turned cuff',
    palette: '#b4a58d',
  },
  hoodie: {
    id: 'hoodie', label: 'Hoodie', category: 'Streetwear', description: 'Oversized pullover with a structured hood and kangaroo pocket.',
    costFactor: 1, priceFactor: 1, demandFactor: 1, complexity: 1.8, minutes: 68, yardage: 2.25,
    perceivedQuality: 1.08, returnRisk: 0, demographic: 'Streetwear and campus buyers', defaultSleeve: 'long',
    defaultNeckline: 'crew', defaultCollar: 'hood', defaultLength: 0.95, silhouette: 'Volume hoodie with hood and pouch pocket',
    palette: '#c48e6e',
  },
  jacket: {
    id: 'jacket', label: 'Jacket', category: 'Streetwear', description: 'Cropped utility jacket with a front zip and stand collar.',
    costFactor: 1.48, priceFactor: 1.5, demandFactor: 1.05, complexity: 2.3, minutes: 96, yardage: 2.3,
    perceivedQuality: 1.16, returnRisk: 0.02, demographic: 'Urban outerwear buyers', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'mandarin', defaultLength: 0.86, silhouette: 'Cropped zip jacket with utility pockets',
    palette: '#52615e',
  },
  blazer: {
    id: 'blazer', label: 'Blazer', category: 'Formal', description: 'Structured blazer with peak lapels and a defined shoulder.',
    costFactor: 1.72, priceFactor: 1.78, demandFactor: 1.08, complexity: 2.7, minutes: 122, yardage: 2.65,
    perceivedQuality: 1.24, returnRisk: 0.02, demographic: 'Elevated workwear buyers', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'lapel', defaultLength: 1, silhouette: 'Structured lapel blazer with vented back',
    palette: '#4e6474',
  },
  suit: {
    id: 'suit', label: 'Suit', category: 'Formal', description: 'Coordinated tailored jacket and trousers in a matching cloth.',
    costFactor: 2.35, priceFactor: 2.4, demandFactor: 1.12, complexity: 3.6, minutes: 188, yardage: 4.2,
    perceivedQuality: 1.36, returnRisk: 0.025, demographic: 'Formal occasion and executive buyers', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'lapel', defaultLength: 1, silhouette: 'Two-piece tailored suit with lapels and pressed trousers',
    palette: '#3f4a56',
  },
  coat: {
    id: 'coat', label: 'Coat', category: 'Couture', description: 'Full-length tailored coat with a sweeping collar and belt.',
    costFactor: 2.05, priceFactor: 2.1, demandFactor: 1.04, complexity: 3.0, minutes: 165, yardage: 3.7,
    perceivedQuality: 1.34, returnRisk: 0.02, demographic: 'Luxury outerwear buyers', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'shawl', defaultLength: 1, silhouette: 'Longline wrap coat with belt and sweeping hem',
    palette: '#8d705c',
  },
  dress: {
    id: 'dress', label: 'Dress', category: 'Couture', description: 'Sculpted bodice flowing into a flared occasion skirt.',
    costFactor: 1, priceFactor: 1, demandFactor: 1, complexity: 2.2, minutes: 98, yardage: 2.8,
    perceivedQuality: 1.15, returnRisk: 0, demographic: 'Occasion and evening buyers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'v-neck', defaultCollar: 'none', defaultLength: 1, silhouette: 'Fitted bodice with flared skirt',
    palette: '#b98595',
  },
  skirt: {
    id: 'skirt', label: 'Skirt', category: 'Couture', description: 'Defined waistband with a gentle circular flare.',
    costFactor: 0.88, priceFactor: 0.92, demandFactor: 0.98, complexity: 1.4, minutes: 52, yardage: 1.7,
    perceivedQuality: 1.04, returnRisk: 0.015, demographic: 'Contemporary separates buyers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'crew', defaultCollar: 'none', defaultLength: 1, silhouette: 'Flared midi skirt with waistband',
    palette: '#b58a9e',
  },
  saree: {
    id: 'saree', label: 'Saree', category: 'Couture', description: 'Pleated drape with a fitted blouse and shoulder pallu.',
    costFactor: 1.5, priceFactor: 1.62, demandFactor: 1.08, complexity: 3.1, minutes: 158, yardage: 5.2,
    perceivedQuality: 1.32, returnRisk: 0.02, demographic: 'Festive and bridal-party buyers', defaultSleeve: 'short',
    defaultNeckline: 'scoop', defaultCollar: 'none', defaultLength: 1, silhouette: 'Pleated skirt drape with diagonal shoulder pallu',
    palette: '#b14f68',
  },
  kurta: {
    id: 'kurta', label: 'Kurta', category: 'Casual', description: 'Long straight tunic with side slits and a mandarin collar.',
    costFactor: 1.24, priceFactor: 1.28, demandFactor: 1.03, complexity: 1.9, minutes: 74, yardage: 2.4,
    perceivedQuality: 1.12, returnRisk: 0.015, demographic: 'Festive and relaxed-luxury buyers', defaultSleeve: 'long',
    defaultNeckline: 'collared', defaultCollar: 'mandarin', defaultLength: 1, silhouette: 'Long straight tunic with side slits',
    palette: '#b68b5c',
  },
  lehenga: {
    id: 'lehenga', label: 'Lehenga', category: 'Couture', description: 'Cropped choli, gathered flare skirt and draped dupatta.',
    costFactor: 2.25, priceFactor: 2.35, demandFactor: 1.14, complexity: 3.7, minutes: 205, yardage: 5.8,
    perceivedQuality: 1.42, returnRisk: 0.025, demographic: 'Wedding and festive couture buyers', defaultSleeve: 'cap',
    defaultNeckline: 'sweetheart', defaultCollar: 'none', defaultLength: 1, silhouette: 'Gathered floor-length lehenga with choli and dupatta',
    palette: '#a8445c',
  },
  wedding: {
    id: 'wedding', label: 'Wedding Outfit', category: 'Couture', description: 'Ceremonial layered ensemble with train, veil and hand-worked trim.',
    costFactor: 2.65, priceFactor: 2.75, demandFactor: 1.18, complexity: 4.2, minutes: 245, yardage: 6.4,
    perceivedQuality: 1.52, returnRisk: 0.025, demographic: 'Bridal and ceremonial couture buyers', defaultSleeve: 'long',
    defaultNeckline: 'off-shoulder', defaultCollar: 'none', defaultLength: 1, silhouette: 'Ceremonial layered silhouette with train and veil',
    palette: '#c7a36a',
  },
  sportswear: {
    id: 'sportswear', label: 'Sportswear', category: 'Streetwear', description: 'Performance crop top with matching fitted shorts and side stripes.',
    costFactor: 0.9, priceFactor: 1.02, demandFactor: 1.02, complexity: 1.6, minutes: 54, yardage: 1.45,
    perceivedQuality: 1.02, returnRisk: 0.015, demographic: 'Active lifestyle buyers', defaultSleeve: 'sleeveless',
    defaultNeckline: 'scoop', defaultCollar: 'none', defaultLength: 1, silhouette: 'Cropped performance top with fitted shorts',
    palette: '#547b78',
  },
};

export const FABRIC_IDS = [
  'cotton',
  'silk',
  'denim',
  'wool',
  'leather',
  'linen',
  'polyester',
  'velvet',
  'satin',
  'chiffon',
  'georgette',
  'knit',
  'lace',
] as const;

export type FabricId = (typeof FABRIC_IDS)[number];

export interface FabricDefinition {
  id: FabricId;
  label: string;
  description: string;
  weight: number;
  roughness: number;
  sheen: number;
  durability: number;
  comfort: number;
  flexibility: number;
  costFactor: number;
  priceFactor: number;
  perceivedQuality: number;
  demandFactor: number;
  returnRisk: number;
  drape: number;
  texture: 'cotton' | 'silk' | 'denim' | 'wool' | 'leather' | 'linen' | 'polyester' | 'velvet' | 'satin' | 'chiffon' | 'georgette' | 'knit' | 'lace';
  colors: readonly string[];
}

export const FABRICS: Record<FabricId, FabricDefinition> = {
  cotton: {
    id: 'cotton', label: 'Cotton', description: 'Breathable fine-gauge staple with a soft matte finish.',
    weight: 155, roughness: 0.82, sheen: 0.08, durability: 3, comfort: 5, flexibility: 4,
    costFactor: 1, priceFactor: 1, perceivedQuality: 1, demandFactor: 1, returnRisk: 0, drape: 0.45,
    texture: 'cotton', colors: ['#f4f0e7', '#9fb8ae', '#c58f7a', '#586f8a'],
  },
  silk: {
    id: 'silk', label: 'Silk', description: 'Lustrous mulberry silk with fluid drape and cool hand feel.',
    weight: 95, roughness: 0.24, sheen: 0.85, durability: 3, comfort: 5, flexibility: 5,
    costFactor: 2.15, priceFactor: 2.35, perceivedQuality: 1.52, demandFactor: 1.12, returnRisk: 0.01, drape: 0.95,
    texture: 'silk', colors: ['#c45168', '#3f7283', '#e6c89c', '#7b4b88'],
  },
  denim: {
    id: 'denim', label: 'Denim', description: 'Dense indigo twill with diagonal rib and rugged structure.',
    weight: 370, roughness: 0.9, sheen: 0.04, durability: 5, comfort: 3, flexibility: 2,
    costFactor: 1.35, priceFactor: 1.45, perceivedQuality: 1.16, demandFactor: 1.04, returnRisk: 0.012, drape: 0.28,
    texture: 'denim', colors: ['#426181', '#27394f', '#8095ae', '#31343b'],
  },
  wool: {
    id: 'wool', label: 'Wool', description: 'Warm worsted wool with tailored recovery and brushed depth.',
    weight: 285, roughness: 0.88, sheen: 0.12, durability: 4, comfort: 3, flexibility: 3,
    costFactor: 1.85, priceFactor: 2.0, perceivedQuality: 1.4, demandFactor: 1.06, returnRisk: 0.012, drape: 0.38,
    texture: 'wool', colors: ['#5b5f66', '#7a6254', '#3e4c5a', '#a5917c'],
  },
  leather: {
    id: 'leather', label: 'Leather', description: 'Supple grained hide with a protective satin gloss.',
    weight: 420, roughness: 0.36, sheen: 0.35, durability: 5, comfort: 2, flexibility: 2,
    costFactor: 2.3, priceFactor: 2.5, perceivedQuality: 1.48, demandFactor: 1.08, returnRisk: 0.02, drape: 0.22,
    texture: 'leather', colors: ['#3a3230', '#704b39', '#1f252a', '#9a6b4e'],
  },
  linen: {
    id: 'linen', label: 'Linen', description: 'Airy slub linen that softens with wear and presses with texture.',
    weight: 175, roughness: 0.86, sheen: 0.06, durability: 3, comfort: 5, flexibility: 3,
    costFactor: 1.45, priceFactor: 1.55, perceivedQuality: 1.26, demandFactor: 1.05, returnRisk: 0.008, drape: 0.62,
    texture: 'linen', colors: ['#e7dcc6', '#a8b39a', '#bd927a', '#7d92a0'],
  },
  polyester: {
    id: 'polyester', label: 'Polyester', description: 'Resilient synthetic with easy care and crisp colour hold.',
    weight: 135, roughness: 0.58, sheen: 0.3, durability: 4, comfort: 2, flexibility: 4,
    costFactor: 0.78, priceFactor: 0.84, perceivedQuality: 0.86, demandFactor: 0.95, returnRisk: 0.015, drape: 0.52,
    texture: 'polyester', colors: ['#566e80', '#c26c69', '#e4b457', '#6f8a72'],
  },
  velvet: {
    id: 'velvet', label: 'Velvet', description: 'Deep pile velvet with directional light and plush sheen.',
    weight: 260, roughness: 0.68, sheen: 0.95, durability: 3, comfort: 3, flexibility: 3,
    costFactor: 2.05, priceFactor: 2.2, perceivedQuality: 1.46, demandFactor: 1.1, returnRisk: 0.016, drape: 0.72,
    texture: 'velvet', colors: ['#4e2948', '#1e4b4f', '#7b1f2d', '#2d355f'],
  },
  satin: {
    id: 'satin', label: 'Satin', description: 'High-shine satin weave with a sculptural liquid lustre.',
    weight: 115, roughness: 0.18, sheen: 0.9, durability: 2, comfort: 4, flexibility: 5,
    costFactor: 1.7, priceFactor: 1.9, perceivedQuality: 1.38, demandFactor: 1.08, returnRisk: 0.015, drape: 0.9,
    texture: 'satin', colors: ['#d59a76', '#b27a8d', '#466d7d', '#ead9b0'],
  },
  chiffon: {
    id: 'chiffon', label: 'Chiffon', description: 'Weightless sheer cloth engineered for floating layers.',
    weight: 55, roughness: 0.42, sheen: 0.38, durability: 2, comfort: 5, flexibility: 5,
    costFactor: 1.5, priceFactor: 1.62, perceivedQuality: 1.28, demandFactor: 1.04, returnRisk: 0.022, drape: 1,
    texture: 'chiffon', colors: ['#e3b8c1', '#b7cfd2', '#f1d9ad', '#aaa0c8'],
  },
  georgette: {
    id: 'georgette', label: 'Georgette', description: 'Fine crepe weave with a gentle pebbled texture and matte drape.',
    weight: 75, roughness: 0.54, sheen: 0.22, durability: 2, comfort: 4, flexibility: 5,
    costFactor: 1.65, priceFactor: 1.75, perceivedQuality: 1.3, demandFactor: 1.05, returnRisk: 0.018, drape: 0.94,
    texture: 'georgette', colors: ['#a7425d', '#597a74', '#d29461', '#6e5b94'],
  },
  knit: {
    id: 'knit', label: 'Knitted Fabric', description: 'Stretch rib knit with cosy loft and elastic recovery.',
    weight: 240, roughness: 0.9, sheen: 0.1, durability: 3, comfort: 5, flexibility: 5,
    costFactor: 1.3, priceFactor: 1.38, perceivedQuality: 1.18, demandFactor: 1.02, returnRisk: 0.014, drape: 0.58,
    texture: 'knit', colors: ['#d7c4b1', '#7b8b9d', '#ad5d51', '#4f6a5e'],
  },
  lace: {
    id: 'lace', label: 'Lace', description: 'Openwork corded lace with floral motifs and airy edges.',
    weight: 85, roughness: 0.62, sheen: 0.28, durability: 2, comfort: 4, flexibility: 4,
    costFactor: 2.4, priceFactor: 2.55, perceivedQuality: 1.5, demandFactor: 1.1, returnRisk: 0.026, drape: 0.82,
    texture: 'lace', colors: ['#f3ece8', '#d7aeb9', '#b54662', '#26303d'],
  },
};

export const PATTERN_IDS = [
  'solid', 'stripes', 'checks', 'polka', 'floral', 'paisley',
  'geometric', 'abstract', 'camouflage', 'traditional',
] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

export interface PatternDefinition {
  id: PatternId;
  label: string;
  description: string;
  appeal: number;
  costFactor: number;
}

export const PATTERNS: Record<PatternId, PatternDefinition> = {
  solid: { id: 'solid', label: 'Solid', description: 'Pure colour with no repeat.', appeal: 1, costFactor: 1 },
  stripes: { id: 'stripes', label: 'Stripes', description: 'Rhythmic linear bands.', appeal: 1.04, costFactor: 1.02 },
  checks: { id: 'checks', label: 'Checks', description: 'Woven gingham and tartan grid.', appeal: 1.05, costFactor: 1.03 },
  polka: { id: 'polka', label: 'Polka Dots', description: 'Playful scattered dots.', appeal: 1.03, costFactor: 1.02 },
  floral: { id: 'floral', label: 'Floral', description: 'Botanical blossoms in repeat.', appeal: 1.09, costFactor: 1.05 },
  paisley: { id: 'paisley', label: 'Paisley', description: 'Curved teardrop ornamental repeat.', appeal: 1.08, costFactor: 1.05 },
  geometric: { id: 'geometric', label: 'Geometric', description: 'Bold architectural motifs.', appeal: 1.07, costFactor: 1.04 },
  abstract: { id: 'abstract', label: 'Abstract', description: 'Painterly modernist strokes.', appeal: 1.1, costFactor: 1.05 },
  camouflage: { id: 'camouflage', label: 'Camouflage', description: 'Layered organic patches.', appeal: 1.04, costFactor: 1.03 },
  traditional: { id: 'traditional', label: 'Indian Traditional', description: 'Bandhani, jaali and booti inspired motifs.', appeal: 1.12, costFactor: 1.08 },
};

export const NECKLINE_IDS = ['crew', 'v-neck', 'scoop', 'boat', 'collared', 'off-shoulder', 'halter', 'sweetheart'] as const;
export type NecklineId = (typeof NECKLINE_IDS)[number];
export const SLEEVE_IDS = ['sleeveless', 'cap', 'short', 'elbow', 'three-quarter', 'long'] as const;
export type SleeveId = (typeof SLEEVE_IDS)[number];
export const COLLAR_IDS = ['none', 'classic', 'mandarin', 'lapel', 'shawl', 'hood', 'turtleneck'] as const;
export type CollarId = (typeof COLLAR_IDS)[number];
export const FIT_IDS = ['slim', 'tailored', 'relaxed'] as const;
export type FitId = (typeof FIT_IDS)[number];
export const PLACEMENT_IDS = ['all', 'chest', 'back', 'sleeves', 'hem'] as const;
export type PlacementId = (typeof PLACEMENT_IDS)[number];

export const NECKLINES: Record<NecklineId, string> = {
  crew: 'Crew', 'v-neck': 'V-Neck', scoop: 'Scoop', boat: 'Boat', collared: 'Shirt Collar',
  'off-shoulder': 'Off-Shoulder', halter: 'Halter', sweetheart: 'Sweetheart',
};
export const SLEEVES: Record<SleeveId, string> = {
  sleeveless: 'Sleeveless', cap: 'Cap Sleeve', short: 'Short Sleeve', elbow: 'Elbow Sleeve',
  'three-quarter': 'Three-Quarter Sleeve', long: 'Long Sleeve',
};
export const COLLARS: Record<CollarId, string> = {
  none: 'No Collar', classic: 'Classic', mandarin: 'Mandarin', lapel: 'Lapel',
  shawl: 'Shawl', hood: 'Hood', turtleneck: 'Turtleneck',
};
export const FITS: Record<FitId, string> = { slim: 'Slim', tailored: 'Tailored', relaxed: 'Relaxed' };
export const PLACEMENTS: Record<PlacementId, string> = {
  all: 'All-over', chest: 'Chest', back: 'Back', sleeves: 'Sleeves', hem: 'Hem',
};

export interface GarmentDesign {
  garment: GarmentId;
  fabric: FabricId;
  color: string;
  pattern: PatternId;
  patternColor: string;
  patternAccent: string;
  patternScale: number;
  patternRotation: number;
  patternSpacing: number;
  patternPlacement: PlacementId;
  neckline: NecklineId;
  sleeve: SleeveId;
  garmentLength: number;
  collar: CollarId;
  fit: FitId;
  thickness: number;
  buttons: boolean;
  zipper: boolean;
  pockets: number;
  embroidery: number;
  belt: boolean;
  logo: string;
  logoPlacement: PlacementId;
  logoColor: string;
}

export interface DesignSummary {
  fabricUnits: number;
  manufacturingComplexity: number;
  productionMinutes: number;
  materialCost: number;
  qualityScore: number;
  demandMultiplier: number;
  targetDemographic: string;
  recommendedPrice: number;
  profitMargin: number;
  returnRate: number;
  brandPositioning: string;
  brandTier: number;
  runwayAppeal: number;
  costBreakdown: {
    fabric: number;
    labor: number;
    detailing: number;
    pattern: number;
  };
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export const DEFAULT_GARMENT_BY_CATEGORY: Record<ProductCategory, GarmentId> = {
  Casual: 't-shirt',
  Streetwear: 'hoodie',
  Formal: 'formal-shirt',
  Couture: 'dress',
};

export function defaultDesign(
  categoryOrGarment: ProductCategory | GarmentId = 'Casual',
  color?: string,
): GarmentDesign {
  const garment = isGarmentId(categoryOrGarment)
    ? categoryOrGarment
    : DEFAULT_GARMENT_BY_CATEGORY[categoryOrGarment] ?? 't-shirt';
  const definition = GARMENTS[garment];
  const safeColor = validHex(color) ? color : definition.palette;
  return {
    garment,
    fabric: 'cotton',
    color: safeColor,
    pattern: 'solid',
    patternColor: '#f4efe6',
    patternAccent: '#4f3b35',
    patternScale: 1,
    patternRotation: 0,
    patternSpacing: 1,
    patternPlacement: 'all',
    neckline: definition.defaultNeckline,
    sleeve: definition.defaultSleeve,
    garmentLength: definition.defaultLength,
    collar: definition.defaultCollar,
    fit: 'tailored',
    thickness: 1,
    buttons: false,
    zipper: false,
    pockets: 0,
    embroidery: 0,
    belt: false,
    logo: '',
    logoPlacement: 'chest',
    logoColor: '#f8f1df',
  };
}

export function normalizeDesign(
  input: Partial<GarmentDesign> | undefined,
  base: GarmentDesign = defaultDesign(input?.garment && isGarmentId(input.garment) ? input.garment : 't-shirt'),
): GarmentDesign {
  const garment = input && isGarmentId(input.garment) ? input.garment : base.garment;
  const definition = GARMENTS[garment];
  const fallback = { ...defaultDesign(garment), ...base, garment };
  return {
    garment,
    fabric: input && isFabricId(input.fabric) ? input.fabric : isFabricId(fallback.fabric) ? fallback.fabric : 'cotton',
    color: validHex(input?.color) ? input!.color! : validHex(fallback.color) ? fallback.color : definition.palette,
    pattern: input && isPatternId(input.pattern) ? input.pattern : fallback.pattern,
    patternColor: validHex(input?.patternColor) ? input!.patternColor! : fallback.patternColor,
    patternAccent: validHex(input?.patternAccent) ? input!.patternAccent! : fallback.patternAccent,
    patternScale: clampNumber(input?.patternScale, 0.25, 3, fallback.patternScale),
    patternRotation: clampNumber(input?.patternRotation, 0, 360, fallback.patternRotation),
    patternSpacing: clampNumber(input?.patternSpacing, 0.5, 3, fallback.patternSpacing),
    patternPlacement: input && isPlacementId(input.patternPlacement) ? input.patternPlacement : fallback.patternPlacement,
    neckline: input && isNecklineId(input.neckline) ? input.neckline : fallback.neckline,
    sleeve: input && isSleeveId(input.sleeve) ? input.sleeve : fallback.sleeve,
    garmentLength: clampNumber(input?.garmentLength, 0.55, 1.3, fallback.garmentLength),
    collar: input && isCollarId(input.collar) ? input.collar : fallback.collar,
    fit: input && isFitId(input.fit) ? input.fit : fallback.fit,
    thickness: clampNumber(input?.thickness, 0.5, 2, fallback.thickness),
    buttons: typeof input?.buttons === 'boolean' ? input.buttons : fallback.buttons,
    zipper: typeof input?.zipper === 'boolean' ? input.zipper : fallback.zipper,
    pockets: Math.round(clampNumber(input?.pockets, 0, 3, fallback.pockets)),
    embroidery: Math.round(clampNumber(input?.embroidery, 0, 100, fallback.embroidery)),
    belt: typeof input?.belt === 'boolean' ? input.belt : fallback.belt,
    logo: safeLogo(input?.logo ?? fallback.logo),
    logoPlacement: input && isPlacementId(input.logoPlacement) ? input.logoPlacement : fallback.logoPlacement,
    logoColor: validHex(input?.logoColor) ? input!.logoColor! : fallback.logoColor,
  };
}

export function validDesign(value: unknown): value is GarmentDesign {
  if (!isRecord(value)) return false;
  return (
    isGarmentId(value.garment) &&
    isFabricId(value.fabric) &&
    validHex(value.color) &&
    isPatternId(value.pattern) &&
    validHex(value.patternColor) &&
    validHex(value.patternAccent) &&
    isFiniteRange(value.patternScale, 0.25, 3) &&
    isFiniteRange(value.patternRotation, 0, 360) &&
    isFiniteRange(value.patternSpacing, 0.5, 3) &&
    isPlacementId(value.patternPlacement) &&
    isNecklineId(value.neckline) &&
    isSleeveId(value.sleeve) &&
    isFiniteRange(value.garmentLength, 0.55, 1.3) &&
    isCollarId(value.collar) &&
    isFitId(value.fit) &&
    isFiniteRange(value.thickness, 0.5, 2) &&
    typeof value.buttons === 'boolean' &&
    typeof value.zipper === 'boolean' &&
    Number.isInteger(value.pockets) && (value.pockets as number) >= 0 && (value.pockets as number) <= 3 &&
    Number.isInteger(value.embroidery) && (value.embroidery as number) >= 0 && (value.embroidery as number) <= 100 &&
    typeof value.belt === 'boolean' &&
    typeof value.logo === 'string' && value.logo.length <= 12 &&
    isPlacementId(value.logoPlacement) &&
    validHex(value.logoColor)
  );
}

export function fabricYardage(design: GarmentDesign): number {
  const garment = GARMENTS[design.garment];
  const lengthFactor = clamp(1 + (design.garmentLength - garment.defaultLength) * 0.75, 0.6, 1.45);
  const thicknessFactor = 1 + (design.thickness - 1) * 0.04;
  return Math.round(garment.yardage * lengthFactor * thicknessFactor * 100) / 100;
}

export function productionMinutes(design: GarmentDesign): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const sleeveMinutes: Record<SleeveId, number> = {
    sleeveless: 0, cap: 8, short: 14, elbow: 22, 'three-quarter': 28, long: 38,
  };
  const collarMinutes: Record<CollarId, number> = {
    none: 0, classic: 16, mandarin: 12, lapel: 26, shawl: 30, hood: 28, turtleneck: 18,
  };
  const extra =
    (sleeveMinutes[design.sleeve] - sleeveMinutes[garment.defaultSleeve]) +
    (collarMinutes[design.collar] - collarMinutes[garment.defaultCollar]) +
    design.pockets * 10 +
    design.embroidery * 0.55 +
    (design.buttons ? 7 : 0) +
    (design.zipper ? 6 : 0) +
    (design.belt ? 9 : 0) +
    (design.pattern === 'solid' ? 0 : 8) +
    (design.logo ? 5 : 0);
  return Math.round(garment.minutes * (1 + (fabric.weight - 150) / 1200) + extra);
}

export function manufacturingComplexity(design: GarmentDesign): number {
  const garment = GARMENTS[design.garment];
  const base =
    garment.complexity +
    (design.pockets * 0.12) +
    (design.embroidery / 100) * 0.9 +
    (design.buttons ? 0.12 : 0) +
    (design.zipper ? 0.1 : 0) +
    (design.belt ? 0.14 : 0) +
    (design.collar === 'none' ? 0 : 0.16) +
    (design.fabric === 'lace' || design.fabric === 'leather' ? 0.35 : 0);
  return Math.round(clamp(base, 1, 5) * 10) / 10;
}

export function materialCost(design: GarmentDesign, quality: 1 | 2 | 3, categoryBaseCost: number): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const lengthFactor = clamp(1 + (design.garmentLength - garment.defaultLength) * 0.75, 0.6, 1.45);
  const thicknessFactor = 1 + (design.thickness - 1) * 0.04;
  const detailing =
    design.embroidery / 100 * 0.34 +
    design.pockets * 0.025 +
    (design.buttons ? 0.018 : 0) +
    (design.zipper ? 0.02 : 0) +
    (design.belt ? 0.03 : 0) +
    (design.logo ? 0.012 : 0);
  const pattern = PATTERNS[design.pattern].costFactor;
  const fabricCost = categoryBaseCost * garment.costFactor * fabric.costFactor * lengthFactor * thicknessFactor * pattern;
  return Math.round(fabricCost * (1 + detailing) * (1 + (quality - 1) * 0.45));
}

export function recommendedRetailPrice(design: GarmentDesign, quality: 1 | 2 | 3, categoryBasePrice: number): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const detailing =
    1 +
    design.embroidery / 270 +
    design.pockets * 0.018 +
    (design.buttons ? 0.01 : 0) +
    (design.zipper ? 0.012 : 0) +
    (design.belt ? 0.02 : 0) +
    (design.pattern === 'solid' ? 0 : 0.035) +
    (design.logo ? 0.02 : 0) +
    (design.thickness - 1) * 0.02;
  const value =
    categoryBasePrice *
    (1 + (quality - 1) * 0.25) *
    garment.priceFactor *
    fabric.priceFactor *
    PATTERNS[design.pattern].costFactor *
    detailing;
  return Math.max(1, Math.round(value));
}

export function brandPositioning(design: GarmentDesign, quality: 1 | 2 | 3): { label: string; tier: number } {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const score =
    (quality - 1) * 1.35 +
    (fabric.perceivedQuality - 1) * 2.2 +
    (garment.perceivedQuality - 1) * 1.8 +
    design.embroidery / 100 * 1.1 +
    (design.logo ? 0.35 : 0) +
    Math.max(0, garment.complexity - 1.2) * 0.25 +
    (design.pattern === 'solid' ? 0 : 0.2);
  if (score >= 4.1) return { label: 'Avant-Garde', tier: 3 };
  if (score >= 2.6) return { label: 'Elevated', tier: 2 };
  if (score >= 1.15) return { label: 'Contemporary', tier: 1 };
  return { label: 'Everyday', tier: 0 };
}

export function targetDemographic(design: GarmentDesign): string {
  return GARMENTS[design.garment].demographic;
}

export function designDemandMultiplier(design: GarmentDesign, quality: 1 | 2 | 3): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const pattern = PATTERNS[design.pattern];
  const fitFactor = design.fit === 'tailored' ? 1 : design.fit === 'slim' ? 0.94 : 0.97;
  const necklineFactor = design.neckline === 'off-shoulder' || design.neckline === 'sweetheart' ? 1.03 : design.neckline === 'crew' ? 1 : 0.99;
  const lengthDelta = Math.abs(design.garmentLength - garment.defaultLength);
  const lengthFactor = 1 - clamp(lengthDelta * 0.06, 0, 0.08);
  const baseAppeal =
    garment.demandFactor *
    fabric.demandFactor *
    pattern.appeal *
    fitFactor *
    necklineFactor *
    lengthFactor;
  const embellishment = 1 + design.embroidery / 100 * 0.16 + design.pockets * 0.012 + (design.logo ? 0.025 : 0) + (design.belt ? 0.015 : 0);
  return clamp(baseAppeal * embellishment, 0.35, 2.4);
}

export function returnRate(design: GarmentDesign, quality: 1 | 2 | 3): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const fitPenalty = design.fit === 'slim' ? 0.025 : design.fit === 'relaxed' ? 0.012 : 0.006;
  const qualityDiscount = quality === 3 ? 0.012 : quality === 2 ? 0.006 : 0;
  const fragile = fabric.flexibility <= 2 ? 0.012 : 0;
  const rate = garment.returnRisk + fabric.returnRisk + fitPenalty + fragile - qualityDiscount;
  return clamp(Math.round(rate * 1000) / 1000, 0.004, 0.32);
}

export function summarizeDesign(
  design: GarmentDesign,
  quality: 1 | 2 | 3,
  categoryBaseCost: number,
  categoryBasePrice: number,
): DesignSummary {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const cost = materialCost(design, quality, categoryBaseCost);
  const price = recommendedRetailPrice(design, quality, categoryBasePrice);
  const minutes = productionMinutes(design);
  const complexity = manufacturingComplexity(design);
  const apparelCost = cost * 0.68;
  const labor = cost * 0.2;
  const detailing = cost * clamp(design.embroidery / 340 + design.pockets * 0.02, 0, 0.16);
  const patternCost = Math.max(0, cost - apparelCost - labor - detailing);
  const qualityScore = clamp(
    38 + quality * 14 + (fabric.perceivedQuality - 1) * 26 + (garment.perceivedQuality - 1) * 18 +
    design.embroidery * 0.12 + (design.fit === 'tailored' ? 5 : 0),
    20, 99,
  );
  const brand = brandPositioning(design, quality);
  const appeal = clamp(
    designDemandMultiplier(design, quality) * (0.82 + (fabric.drape + fabric.comfort / 5 + fabric.perceivedQuality) / 6) +
    design.embroidery / 500,
    0.25, 2.8,
  );
  return {
    fabricUnits: fabricYardage(design),
    manufacturingComplexity: complexity,
    productionMinutes: minutes,
    materialCost: cost,
    qualityScore: Math.round(qualityScore),
    demandMultiplier: Math.round(designDemandMultiplier(design, quality) * 100) / 100,
    targetDemographic: garment.demographic,
    recommendedPrice: price,
    profitMargin: Math.round(((price - cost) / Math.max(price, 1)) * 100),
    returnRate: returnRate(design, quality),
    brandPositioning: brand.label,
    brandTier: brand.tier,
    runwayAppeal: Math.round(appeal * 22 + complexity * 6 + design.embroidery * 0.08),
    costBreakdown: {
      fabric: Math.round(apparelCost),
      labor: Math.round(labor),
      detailing: Math.round(detailing),
      pattern: Math.round(patternCost),
    },
  };
}

export function runwayLookScore(design: GarmentDesign, quality: 1 | 2 | 3): number {
  const garment = GARMENTS[design.garment];
  const fabric = FABRICS[design.fabric];
  const summary = summarizeDesign(design, quality, garment.costFactor * 30, garment.priceFactor * 90);
  const averageQuality = (summary.qualityScore + fabric.perceivedQuality * 35 + garment.perceivedQuality * 22) / 3;
  return clamp(
    summary.runwayAppeal * 0.55 +
    averageQuality * 0.4 +
    (design.embroidery / 100) * 14 +
    (design.pattern === 'solid' ? 0 : 6) +
    (design.logo ? 4 : 0),
    10, 100,
  );
}

export function maxProductionBatch(design: GarmentDesign, staff: number): number {
  const minutes = productionMinutes(design);
  const capacity = Math.max(4, Math.floor((staff * 8 * 60) / minutes));
  return Math.min(200, capacity);
}

export function designSignature(design: GarmentDesign): string {
  return [
    design.garment, design.fabric, design.color, design.pattern, design.patternColor,
    design.patternAccent, design.patternScale, design.patternRotation, design.patternSpacing,
    design.patternPlacement, design.neckline, design.sleeve, design.garmentLength, design.collar,
    design.fit, design.thickness, design.buttons, design.zipper, design.pockets,
    design.embroidery, design.belt, design.logo, design.logoPlacement, design.logoColor,
  ].join('|');
}

export function validHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function safeLogo(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 12).trim() : '';
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value * 100) / 100, min, max) : fallback;
}

function isFiniteRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isGarmentId(value: unknown): value is GarmentId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GARMENTS, value);
}
export function isFabricId(value: unknown): value is FabricId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FABRICS, value);
}
export function isPatternId(value: unknown): value is PatternId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PATTERNS, value);
}
export function isNecklineId(value: unknown): value is NecklineId {
  return typeof value === 'string' && (NECKLINE_IDS as readonly string[]).includes(value);
}
export function isSleeveId(value: unknown): value is SleeveId {
  return typeof value === 'string' && (SLEEVE_IDS as readonly string[]).includes(value);
}
export function isCollarId(value: unknown): value is CollarId {
  return typeof value === 'string' && (COLLAR_IDS as readonly string[]).includes(value);
}
export function isFitId(value: unknown): value is FitId {
  return typeof value === 'string' && (FIT_IDS as readonly string[]).includes(value);
}
export function isPlacementId(value: unknown): value is PlacementId {
  return typeof value === 'string' && (PLACEMENT_IDS as readonly string[]).includes(value);
}
