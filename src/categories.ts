/**
 * The subcategories developers can select in gizlet.toml and Explore shows as tag filters.
 * Each also recognises aliases from older releases that used tags.
 */
import type { Locale } from "./i18n";
import type { Category, Kind } from "./schema";

export interface Genre {
  id: string;
  /** Where it sits: a category of apps, or services. */
  under: Category | "service";
  tags: readonly string[];
  names: Record<Locale, string>;
}

const g = (id: string, under: Genre["under"], tags: string[], en: string, zhCN: string, zhTW: string, ja: string): Genre => ({
  id,
  under,
  tags: [id, ...tags],
  names: { en, "zh-CN": zhCN, "zh-TW": zhTW, ja },
});

export const LEARNING = g("learning", "app", ["education", "language", "math", "science"], "Learning", "学习", "學習", "学習");
export const EMULATOR = g("emulator", "game", ["emulators", "emulation", "retroarch", "libretro"], "Emulators", "模拟器", "模擬器", "エミュレーター");
/**
 * Home screens a profile can start in place of Gizlet OS's own (docs/gizlet-toml.md#permissions).
 * Stored as an app subcategory, but shown as a shelf of its own beside apps and services: Explore's
 * Launchers category and the handheld's Launchers platform card. A launcher on the native platform
 * is not also listed under Native.
 */
export const LAUNCHER = g("launcher", "app", ["launchers", "home-screen"], "Launchers", "启动器", "啟動器", "ランチャー");
/** The permissions that make an app selectable as a profile's home screen on Gizlet OS. */
export const LAUNCHER_PERMISSIONS = ["apps.read", "apps.launch"] as const;
/**
 * Handheld Store installers for ported games and console ROMs (docs/gizlet-toml.md#subcategories).
 * Stored as an app subcategory, but shown only on the handheld Store's Installers shelf: excluded
 * from runtime platforms, ordinary Apps/Games shelves, and Web Explore.
 */
export const INSTALLER = g("installer", "app", ["installers"], "Installers", "安装器", "安裝器", "インストーラー");

export const GENRES: readonly Genre[] = [
  g("action", "game", ["fighting", "beat-em-up", "hack-and-slash"], "Action", "动作", "動作", "アクション"),
  g("adventure", "game", ["story", "exploration", "narrative"], "Adventure", "冒险", "冒險", "アドベンチャー"),
  g("arcade", "game", ["retro", "classic", "highscore"], "Arcade & retro", "街机与复古", "街機與復古", "アーケード・レトロ"),
  g("puzzle", "game", ["logic", "match-3", "word"], "Puzzle", "益智", "益智", "パズル"),
  g("platformer", "game", ["platform", "jump"], "Platformer", "平台跳跃", "平台跳躍", "プラットフォーマー"),
  g("rpg", "game", ["role-playing", "roguelike", "roguelite", "dungeon"], "RPG & roguelike", "角色扮演与肉鸽", "角色扮演與肉鴿", "RPG・ローグライク"),
  g("racing", "game", ["driving", "cars", "kart"], "Racing", "竞速", "競速", "レース"),
  g("shooter", "game", ["shmup", "shoot-em-up", "fps", "bullet-hell"], "Shooter", "射击", "射擊", "シューティング"),
  g("strategy", "game", ["tactics", "tower-defense", "card", "board"], "Strategy & cards", "策略与卡牌", "策略與卡牌", "ストラテジー・カード"),
  g("sports", "game", ["football", "soccer", "golf", "tennis"], "Sports", "体育", "體育", "スポーツ"),
  g("simulation", "game", ["sim", "management", "farming", "sandbox"], "Simulation", "模拟经营", "模擬經營", "シミュレーション"),
  g("casual", "game", ["party", "relaxing", "idle", "kids"], "Casual & family", "休闲与亲子", "休閒與親子", "カジュアル・ファミリー"),
  EMULATOR,
  g("media", "app", ["music", "video", "audio", "player", "podcast", "photo"], "Music & media", "音乐与影音", "音樂與影音", "音楽・メディア"),
  g("reading", "app", ["books", "ebook", "comics", "manga", "news", "rss"], "Reading", "阅读", "閱讀", "読書"),
  g("productivity", "app", ["notes", "calendar", "todo", "office"], "Productivity", "效率", "效率", "仕事効率化"),
  LEARNING,
  g("utility", "app", ["utilities", "tool", "tools", "files", "system", "settings"], "Utilities", "实用工具", "實用工具", "ユーティリティ"),
  g("developer", "app", ["development", "programming", "terminal", "code", "shell"], "Developer tools", "开发者工具", "開發者工具", "開発ツール"),
  LAUNCHER,
  INSTALLER,
  g("network", "service", ["vpn", "networking", "proxy", "dns", "remote"], "Network & remote", "网络与远程", "網路與遠端", "ネットワーク・リモート"),
  g("sync", "service", ["backup", "cloud", "saves", "syncing"], "Sync & backup", "同步与备份", "同步與備份", "同期・バックアップ"),
  g("server", "service", ["web", "http", "media-server", "streaming"], "Servers", "服务器", "伺服器", "サーバー"),
];

export const findGenre = (id: string | undefined) => id === "education" ? LEARNING : GENRES.find((x) => x.id === id);

export const canonicalCategory = (category: string) => category === "learning" ? "app" : category;

/** Where a genre is in Explore: its kind and, for apps, its category. */
export const genrePlace = (x: Genre): { kind: Kind; category?: Category } => (x.under === "service" ? { kind: "service" } : { kind: "app", category: x.under });

/** Whether tags put a gizlet in a genre. */
export const inGenre = (x: Genre, tags: readonly string[]) => tags.some((t) => x.tags.includes(t));

export function subcategoryIds(under: string, tags: readonly string[]): string[] {
  if (under === "learning") return subcategoryIds("app", [...tags, LEARNING.id]);
  return GENRES.filter((genre) => genre.under === under && inGenre(genre, tags)).map((genre) => genre.id);
}
