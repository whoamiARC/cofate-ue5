const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const padded = (length) => Math.ceil(length / 4) * 4;

function split(bytes) {
  const end = 20 + bytes.readUInt32LE(12);
  return {
    doc: JSON.parse(bytes.subarray(20, end)),
    bin: bytes.subarray(end + 8),
  };
}

// Reuse the project’s previously licensed Poly Haven wood and plaster
// directly from the dorm model. Embed the images in every GLB that needs them.
export function roomSurfaces(dormitory) {
  const { doc, bin } = split(dormitory);
  return doc.images.map((image) => {
    const view = doc.bufferViews[image.bufferView];
    return {
      ...image,
      bytes: bin.subarray(view.byteOffset, view.byteOffset + view.byteLength),
    };
  });
}

export function applyRoomSurfaces(glb, width, depth, sources, extra = []) {
  const { doc, bin } = split(glb),
    appended = [];
  let offset = bin.length;
  for (const [name, source, scale, channel = "color", tint] of [
    ["textured-floor", sources[0], [width / 2, depth / 2]],
    ["plaster", sources[1], [3.5, 1.35]],
    ...extra,
  ]) {
    const material = doc.materials.find((m) => m.name === name);
    if (!material) continue;
    const view = doc.bufferViews.length;
    doc.bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: source.bytes.length,
    });
    doc.images ??= [];
    doc.textures ??= [];
    const image = doc.images.length,
      index = doc.textures.length;
    doc.images.push({
      mimeType: source.mimeType,
      name: source.name,
      bufferView: view,
    });
    doc.textures.push({ source: image });
    material.pbrMetallicRoughness ??= {};
    const texture = {
      index,
      extensions: { KHR_texture_transform: { scale } },
    };
    if (channel === "normal") material.normalTexture = texture;
    else material.pbrMetallicRoughness.baseColorTexture = texture;
    if (tint) material.pbrMetallicRoughness.baseColorFactor = tint;
    const padding = Buffer.alloc(
      padded(source.bytes.length) - source.bytes.length,
    );
    appended.push(source.bytes, padding);
    offset += source.bytes.length + padding.length;
  }
  if (!appended.length) return glb;
  doc.extensionsUsed = [
    ...new Set([...(doc.extensionsUsed || []), "KHR_texture_transform"]),
  ];
  doc.buffers[0].byteLength = offset;
  const json = Buffer.from(JSON.stringify(doc));
  const jsonChunk = Buffer.alloc(padded(json.length), 0x20);
  json.copy(jsonChunk);
  const head = Buffer.alloc(20),
    binaryHead = Buffer.alloc(8);
  head.write("glTF");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(
    head.length + jsonChunk.length + binaryHead.length + offset,
    8,
  );
  head.writeUInt32LE(jsonChunk.length, 12);
  head.writeUInt32LE(JSON_CHUNK, 16);
  binaryHead.writeUInt32LE(offset);
  binaryHead.writeUInt32LE(BIN_CHUNK, 4);
  return Buffer.concat([head, jsonChunk, binaryHead, bin, ...appended]);
}
