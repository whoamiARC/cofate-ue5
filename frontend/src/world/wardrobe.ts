import templateLooks from "./templateLooks.json";
import templatePortraits from "./templatePortraits.json";
import { unrealCharacterImage } from "./unrealPreviews";

export const outfits = {
  blazer: "现代 · 西装与衬衫",
  hoodie: "现代 · 连帽卫衣",
  field: "现代 · 工装马甲",
  cardigan: "现代 · 针织开衫",
  apron: "现代 · 帆布围裙",
  scholar: "古风 · 交领长衫",
  rider: "古风 · 束袖行装",
} as const;
export type Outfit = keyof typeof outfits;
export type Wearer = {
  outfit?: string;
  outfit_color?: string | null;
  identity?: string;
  name?: string;
  model?: string;
  appearance?: number;
  visual_appearance?: number;
  wardrobe_variant?: number;
};
type Look = {
  appearance: number;
  outfit: string;
  cloth: string;
  pants: string;
  accent: string;
};
function templateId(a: Wearer) {
  return a.model
    ?.split("/")
    .at(-1)
    ?.replace(/\.glb$/, "");
}
export function preset(a: Wearer) {
  const id = templateId(a);
  return id ? (templateLooks as Record<string, Look>)[id] : undefined;
}
export function outfitFor(a: Wearer): Outfit {
  if (a.outfit && Object.hasOwn(outfits, a.outfit)) return a.outfit as Outfit;
  const role = [a.identity, a.name, a.model].join(" ");
  if (/侠|武师|镖|骑士|将军|侍卫/.test(role)) return "rider";
  if (/古代|古风|书生|翰林|琴师|道士|秀才/.test(role)) return "scholar";
  if (/厨|咖啡|工坊|园艺|园林|chef|gardener|barista/.test(role)) return "apron";
  const original = preset(a);
  const variant =
    a.wardrobe_variant ?? Number(a.name?.match(/(\d+)$/)?.[1] || 1) - 1;
  if (variant > 0) {
    const alternatives = (
      ["blazer", "hoodie", "field", "cardigan", "apron"] as const
    ).filter((cut) => cut !== original?.outfit);
    return alternatives[(variant - 1) % alternatives.length];
  }
  if (original) return original.outfit as Outfit;
  if (/财务|会计|教师|学者|finance|accountant|teacher/.test(role))
    return "cardigan";
  if (/创始|总监|founder/.test(role)) return "blazer";
  if (/工程|研发|维修|调度|调研|engineering|technical/.test(role))
    return "field";
  if (/产品|product/.test(role)) return "hoodie";
  if (/学生|实习|开发|student|developer/.test(role))
    return (
      (["hoodie", "field", "cardigan", "blazer"] as const)[a.appearance ?? 0] ||
      "hoodie"
    );
  return (
    (["hoodie", "blazer", "field", "hoodie"] as const)[a.appearance ?? 0] ||
    "field"
  );
}

export function costumeImage(
  a: Wearer,
  view: "portrait" | "look" = "portrait",
) {
  const original = preset(a);
  const appearance = a.visual_appearance ?? a.appearance ?? original?.appearance ?? 0;
  const outfit = outfitFor(a);
  const id = templateId(a);
  if (view === "portrait" && id && original?.appearance === appearance) {
    const portrait = (templatePortraits as Record<string, string>)[id];
    if (portrait) return portrait;
  }
  const rendered = unrealCharacterImage(appearance, outfit, view);
  if (rendered) return rendered;
  if (
    original &&
    outfit === original.outfit &&
    !/\d$/.test(a.name || "")
  ) {
    return a.model!.replace(
      /\.glb$/,
      view === "look" ? ".png" : "-portrait.png",
    );
  }
  return (
    "/assets/wardrobe/" +
    view +
    "-" +
    appearance +
    "-" +
    outfit +
    ".webp"
  );
}
