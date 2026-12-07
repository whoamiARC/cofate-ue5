import { unrealSceneImage } from "./unrealPreviews";

export type AssetCategory = "campus" | "office" | "city" | "home";
type CatalogEntry = {
  id: string;
  name: string;
  category: AssetCategory;
  model: string;
  thumbnail: string;
  license: string;
  approximate: boolean;
};
export type CatalogScene = CatalogEntry & {
  navigation: string;
  capacity: number;
  defaultResidents?: number;
  size: [number, number];
  description: string;
  plan: string;
};
export type CatalogCharacter = CatalogEntry & {
  outfit?: string;
  presentation: "male" | "female";
  role: string;
  identity: string;
  appearance: number;
  personality: string;
  goal: string;
  background: string;
  initial_memory: string[];
  voice: string;
};
export type AssetRegistry = {
  version: 1;
  scenes: CatalogScene[];
  characters: CatalogCharacter[];
};
let pending: Promise<AssetRegistry> | undefined;

/** Load the versioned asset manifest shared by the library and compiler. */
export function loadAssetRegistry(): Promise<AssetRegistry> {
  pending ??= fetch("/assets/v6/registry.json?v=empty-valley", { cache: "no-cache" })
    .then(async (response) => {
      if (!response.ok) throw new Error("读取三维资源清单失败");
      const registry = (await response.json()) as AssetRegistry;
      if (
        registry.version !== 1 ||
        !Array.isArray(registry.scenes) ||
        !Array.isArray(registry.characters)
      ) {
        throw new Error("三维资源清单版本不兼容");
      }
      return {
        ...registry,
        scenes: registry.scenes.map((scene) => ({
          ...scene,
          thumbnail: unrealSceneImage(scene.id) ?? scene.thumbnail,
        })),
      };
    })
    .catch((error) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
