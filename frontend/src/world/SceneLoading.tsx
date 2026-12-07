export function SceneLoading({ cover }: { cover?: string }) {
  return (
    <div className="asset-loading">
      {cover && <img src={cover} alt="" decoding="async" />}
      <p role="status">
        {cover ? "场景预览 · 正在加载可交互 3D…" : "正在加载可交互 3D…"}
      </p>
    </div>
  );
}
