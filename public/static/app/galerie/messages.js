// Read at mount time. A language change replaces the Explore view in place.
const messages = {
  en: {
    platforms: "Game platforms", gallery: "3D gallery", list: "List", showList: "Show platform list",
    night: "Switch to night lighting", day: "Switch to daylight",
    previous: "Previous platform", next: "Next platform", inspect: "Inspect model",
    keys: "Use the left and right arrow keys to switch platforms and Enter to inspect a model.",
    rotate: "Drag to rotate · Scroll to zoom", touch: "Drag to rotate · Double-tap to reset",
    close: "Close model", flip: "Flip over", reset: "Reset view", choose: "View gizlets",
    count: { one: "{n} gizlet", other: "{n} gizlets" },
  },
  "zh-CN": {
    platforms: "游戏平台", gallery: "3D 展台", list: "列表", showList: "切回平台列表",
    night: "切换至夜间展台", day: "切换至日间展台",
    previous: "上一个平台", next: "下一个平台", inspect: "旋转查看模型",
    keys: "左右键切换平台，回车查看模型",
    rotate: "拖动旋转 · 滚轮缩放", touch: "拖动旋转 · 双击复位",
    close: "关闭模型", flip: "翻面", reset: "复位", choose: "查看作品",
    count: { one: "{n} 个作品", other: "{n} 个作品" },
  },
  "zh-TW": {
    platforms: "遊戲平台", gallery: "3D 展台", list: "列表", showList: "切回平台列表",
    night: "切換至夜間展台", day: "切換至日間展台",
    previous: "上一個平台", next: "下一個平台", inspect: "旋轉查看模型",
    keys: "左右方向鍵切換平台，按 Enter 查看模型",
    rotate: "拖曳旋轉 · 滾輪縮放", touch: "拖曳旋轉 · 點兩下重設",
    close: "關閉模型", flip: "翻面", reset: "重設視角", choose: "查看作品",
    count: { one: "{n} 個作品", other: "{n} 個作品" },
  },
  ja: {
    platforms: "ゲーム機種", gallery: "3D 展示", list: "一覧", showList: "機種一覧に戻る",
    night: "夜の照明に切り替える", day: "昼の照明に切り替える",
    previous: "前の機種", next: "次の機種", inspect: "モデルを回転して見る",
    keys: "左右の矢印キーで機種を切り替え、Enter キーでモデルを表示します。",
    rotate: "ドラッグで回転 · スクロールで拡大・縮小", touch: "ドラッグで回転 · ダブルタップでリセット",
    close: "モデルを閉じる", flip: "裏返す", reset: "視点をリセット", choose: "作品を見る",
    count: { one: "{n} 件の作品", other: "{n} 件の作品" },
  },
};

export default messages;
