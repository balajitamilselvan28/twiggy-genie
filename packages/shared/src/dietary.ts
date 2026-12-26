import type { DietType, DishVegType } from './types.js';

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  nuts: 'tree_nut',
  nut: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  ghee: 'dairy',
  paneer: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

const DIET_ALIASES: Record<string, DietType> = {
  veg: 'veg',
  vegetarian: 'veg',
  nonveg: 'nonveg',
  'non-veg': 'nonveg',
  'non veg': 'nonveg',
  nonvegetarian: 'nonveg',
  jain: 'jain',
  eggetarian: 'eggetarian',
  egg: 'eggetarian',
  eggitarian: 'eggetarian',
};

/** Prohibited ingredients under our conservative Jain policy (root veggies, onion/garlic, meat/egg). */
export const JAIN_PROHIBITED_TERMS = [
  'onion',
  'garlic',
  'shallot',
  'leek',
  'chive',
  'scallion',
  'potato',
  'aloo',
  'ginger',
  'adrak',
  'carrot',
  'gajar',
  'radish',
  'mooli',
  'beetroot',
  'beet',
  'turnip',
  'sweet potato',
  'yam',
  'mushroom',
  'egg',
  'chicken',
  'mutton',
  'lamb',
  'beef',
  'pork',
  'fish',
  'prawn',
  'shrimp',
  'crab',
  'lobster',
  'meat',
  'seafood',
] as const;

const MEAT_FISH_NAME_TERMS = [
  'chicken',
  'mutton',
  'lamb',
  'beef',
  'pork',
  'fish',
  'prawn',
  'shrimp',
  'crab',
  'lobster',
  'keema',
  'meat',
];

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ');
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(inputs: string[]): string[] {
  const seen = new Set<string>();
  for (const item of inputs) {
    if (!item || !item.trim()) continue;
    seen.add(normalizeAllergen(item));
  }
  return Array.from(seen).sort();
}

export function normalizeDiet(input: string): DietType {
  const cleaned = input.trim().toLowerCase();
  const mapped = DIET_ALIASES[cleaned];
  if (!mapped) {
    throw new Error(`Unsupported diet preference: "${input}". Allowed: veg, nonveg, jain, eggetarian.`);
  }
  return mapped;
}

export interface DishSafetyInput {
  name: string;
  vegType: DishVegType | string;
  jainFriendly: boolean;
  allergens: string[];
  allergensKnown: boolean;
  ingredientsKnown: boolean;
  ingredients?: string[];
  isAvailable?: boolean;
}

export interface UserSafetyProfile {
  diet: DietType;
  allergens: string[];
}

export interface SafetyEvaluation {
  allowed: boolean;
  dietCompatible: boolean;
  allergenSafe: boolean;
  violations: Array<{ code: string; message: string }>;
  notices: string[];
}

function containsTerm(haystack: string, terms: readonly string[]): string | null {
  const lower = haystack.toLowerCase();
  for (const term of terms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(lower)) {
      return term;
    }
  }
  return null;
}

/**
 * Centralized, conservative dietary & allergen guardrail evaluation.
 * Enforced in backend code on cart mutations, preview_order, and place_order.
 */
export function evaluateDishSafety(dish: DishSafetyInput, profile: UserSafetyProfile): SafetyEvaluation {
  const violations: Array<{ code: string; message: string }> = [];
  const notices: string[] = [];

  if (dish.isAvailable === false) {
    violations.push({
      code: 'DISH_UNAVAILABLE',
      message: `"${dish.name}" is currently unavailable.`,
    });
  }

  const vegType = String(dish.vegType || '').toLowerCase();
  const userDiet = profile.diet;
  const normalizedUserAllergens = normalizeAllergens(profile.allergens);
  const normalizedDishAllergens = normalizeAllergens(dish.allergens || []);
  const combinedIngredientText = [dish.name, ...(dish.ingredients || [])].join(' ');

  let dietCompatible = true;
  let allergenSafe = true;

  // 1. Validate veg_type itself is known
  if (!['veg', 'egg', 'nonveg'].includes(vegType)) {
    dietCompatible = false;
    violations.push({
      code: 'UNKNOWN_DIET_STATUS',
      message: `"${dish.name}" has unknown dietary classification and cannot be verified safe.`,
    });
  } else {
    // 2. Diet compatibility rules
    if (userDiet === 'veg') {
      if (vegType !== 'veg') {
        dietCompatible = false;
        violations.push({
          code: 'DIET_VIOLATION_VEG',
          message: `"${dish.name}" is ${vegType}, which violates your vegetarian preference.`,
        });
      } else {
        const meatHit = containsTerm(combinedIngredientText, MEAT_FISH_NAME_TERMS);
        if (meatHit) {
          dietCompatible = false;
          violations.push({
            code: 'DIET_VIOLATION_VEG',
            message: `"${dish.name}" references prohibited non-vegetarian ingredient "${meatHit}".`,
          });
        }
      }
    } else if (userDiet === 'eggetarian') {
      if (vegType === 'nonveg') {
        dietCompatible = false;
        violations.push({
          code: 'DIET_VIOLATION_EGGETARIAN',
          message: `"${dish.name}" contains meat/fish and violates your eggetarian preference.`,
        });
      } else {
        const meatHit = containsTerm(combinedIngredientText, MEAT_FISH_NAME_TERMS);
        if (meatHit) {
          dietCompatible = false;
          violations.push({
            code: 'DIET_VIOLATION_EGGETARIAN',
            message: `"${dish.name}" references non-vegetarian ingredient "${meatHit}".`,
          });
        }
      }
    } else if (userDiet === 'jain') {
      if (vegType !== 'veg') {
        dietCompatible = false;
        violations.push({
          code: 'DIET_VIOLATION_JAIN',
          message: `"${dish.name}" is ${vegType} and is not Jain-compatible.`,
        });
      } else if (!dish.jainFriendly) {
        dietCompatible = false;
        violations.push({
          code: 'DIET_VIOLATION_JAIN',
          message: `"${dish.name}" is not marked Jain-friendly.`,
        });
      } else {
        const jainHit = containsTerm(combinedIngredientText, JAIN_PROHIBITED_TERMS);
        if (jainHit) {
          dietCompatible = false;
          violations.push({
            code: 'DIET_VIOLATION_JAIN_INGREDIENT',
            message: `"${dish.name}" contains Jain-prohibited ingredient/term "${jainHit}".`,
          });
        } else if (!dish.ingredientsKnown) {
          notices.push(
            'Full ingredient list is not supplied in the dataset; Jain compatibility relies on the restaurant flag (no onion/garlic/root-veg variant).',
          );
        }
      }
    }
  }

  // 3. Conservative allergen rules: unknown allergen metadata MUST NOT be assumed safe!
  if (normalizedUserAllergens.length > 0) {
    if (!dish.allergensKnown) {
      allergenSafe = false;
      violations.push({
        code: 'ALLERGEN_INFO_UNKNOWN',
        message: `Allergen information for "${dish.name}" is missing or unknown; cannot guarantee safety for: ${normalizedUserAllergens.join(', ')}.`,
      });
    } else {
      const matched = normalizedUserAllergens.filter((a) => normalizedDishAllergens.includes(a));
      if (matched.length > 0) {
        allergenSafe = false;
        violations.push({
          code: 'ALLERGEN_CONFLICT',
          message: `"${dish.name}" contains declared allergen(s): ${matched.join(', ')}.`,
        });
      }
      // Extra defense-in-depth check on dish name for obvious allergens
      if (normalizedUserAllergens.includes('egg') && containsTerm(dish.name, ['egg', 'omelette'])) {
        if (!violations.some((v) => v.code === 'ALLERGEN_CONFLICT')) {
          allergenSafe = false;
          violations.push({
            code: 'ALLERGEN_CONFLICT',
            message: `"${dish.name}" likely contains egg based on dish name.`,
          });
        }
      }
      if (
        normalizedUserAllergens.includes('shellfish') &&
        containsTerm(dish.name, ['prawn', 'prawns', 'shrimp', 'crab', 'lobster'])
      ) {
        if (!violations.some((v) => v.code === 'ALLERGEN_CONFLICT')) {
          allergenSafe = false;
          violations.push({
            code: 'ALLERGEN_CONFLICT',
            message: `"${dish.name}" likely contains shellfish based on dish name.`,
          });
        }
      }
      if (normalizedUserAllergens.includes('peanut') && containsTerm(dish.name, ['peanut', 'peanuts', 'groundnut'])) {
        if (!violations.some((v) => v.code === 'ALLERGEN_CONFLICT')) {
          allergenSafe = false;
          violations.push({
            code: 'ALLERGEN_CONFLICT',
            message: `"${dish.name}" likely contains peanut based on dish name.`,
          });
        }
      }
    }
  }

  return {
    allowed: violations.length === 0,
    dietCompatible,
    allergenSafe,
    violations,
    notices,
  };
}
