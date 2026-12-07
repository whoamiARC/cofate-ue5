import images from "./unrealPreviews.json";

const previews: Record<string, string> = images;
const rigs = [0, 4, 2, 5, 4, 5, 2, 5];

export function unrealSceneImage(scene?: string) {
  return scene ? previews["scene-" + scene] : undefined;
}

export function unrealCharacterImage(appearance: number, outfit: string, view: "portrait" | "look") {
  return previews[`${view}-${appearance}-${outfit}`] ?? previews[`${view}-${rigs[appearance] ?? rigs[0]}-${outfit}`];
}
