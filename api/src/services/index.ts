import type { AppConfig } from '../config.js';
import type { Repositories } from '../repositories/repository.js';
import type { CartParserAdapter } from './cart-parser/cart-parser-adapter.js';
import { CartImportService } from './cart-import-service.js';
import { FridgeScanService } from './fridge-scan-service.js';
import { IngredientService } from './ingredient-service.js';
import { RecipeService } from './recipe-service.js';
import type { VisionAdapter } from './vision/vision-adapter.js';

export interface Services {
  ingredients: IngredientService;
  recipes: RecipeService;
  fridgeScans: FridgeScanService;
  cartImports: CartImportService;
}

export interface CreateServicesOptions {
  config: AppConfig;
  repos: Repositories;
  visionAdapter: VisionAdapter;
  cartParser: CartParserAdapter;
}

export function createServices(options: CreateServicesOptions): Services {
  const ingredients = new IngredientService(options.repos, options.config);
  const recipes = new RecipeService(options.repos, ingredients);
  const fridgeScans = new FridgeScanService(options.repos, options.visionAdapter, ingredients);
  const cartImports = new CartImportService(options.repos, options.cartParser, ingredients);
  return { ingredients, recipes, fridgeScans, cartImports };
}
