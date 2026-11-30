/**
 * The site's languages: English, Simplified Chinese, Traditional Chinese and Japanese.
 *
 * A page's language comes from `?lang=` (which also sets the `lang` cookie), else the cookie,
 * else Accept-Language, else English. The pages' strings are in public/static/app/i18n/, shared
 * with the browser, which renders the same views (public/static/app/views); account mail is here.
 */
import en from "../public/static/app/i18n/en.js";
import ja from "../public/static/app/i18n/ja.js";
import zhCN from "../public/static/app/i18n/zh-CN.js";
import zhTW from "../public/static/app/i18n/zh-TW.js";
import { DEFAULT_LOCALE as DEFAULT, LOCALE_NAMES as NAMES, LOCALES as ALL, matchLocale as match } from "../public/static/app/locales.js";

export { localized } from "../public/static/app/text.js";

export type Locale = "en" | "zh-CN" | "zh-TW" | "ja";
export const LOCALES = ALL as readonly Locale[];
export const DEFAULT_LOCALE = DEFAULT as Locale;

/** Each language's name in itself, for the language switcher. */
export const LOCALE_NAMES = NAMES as Record<Locale, string>;

/** Map any language tag onto a supported locale, or null. */
export const matchLocale = (tag: string | null | undefined): Locale | null => match(tag) as Locale | null;

/** The best supported locale from an Accept-Language header. */
export function negotiate(header: string | null | undefined): Locale {
  const prefs = (header ?? "")
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/.exec(p)?.[1]).find(Boolean);
      return { tag: tag!, q: q === undefined ? 1 : Number(q), i };
    })
    .filter((p) => p.tag && p.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const p of prefs) {
    const l = matchLocale(p.tag);
    if (l) return l;
  }
  return DEFAULT_LOCALE;
}

/** The `lang` cookie's locale, if it names one. */
export const cookieLocale = (cookie: string | null | undefined): Locale | null => matchLocale(/(?:^|[;,]\s*)lang=([^;,\s]+)/.exec(cookie ?? "")?.[1]);

/** A request's language without `?lang=`: the `lang` cookie, then Accept-Language. */
export const requestLocale = (headers: Headers | undefined): Locale => cookieLocale(headers?.get("cookie")) ?? negotiate(headers?.get("accept-language"));

export type Messages = typeof en;
export const MESSAGES: Record<Locale, Messages> = { en, "zh-CN": zhCN, "zh-TW": zhTW, ja };

/** Account mail (src/auth.ts), in the language of the request that caused it. */
const enMail = {
  verifySubject: "Confirm your email for Gizlet",
  verifyText: (url: string) => `Open this link to confirm your email and finish creating your Gizlet account:\n\n${url}\n\nThe link works for 24 hours. If you did not sign up for Gizlet, ignore this email.`,
  existingSubject: "You already have a Gizlet account",
  existingText: (url: string) => `Someone tried to create a Gizlet account with this email, but you already have one. Sign in here:\n\n${url}\n\nIf it was not you, ignore this email; your account has not changed.`,
  resetSubject: "Reset your Gizlet password",
  resetText: (url: string) => `Open this link to choose a new password:\n\n${url}\n\nIf you did not ask for this, ignore this email.`,
  changeSubject: "Confirm your new email for Gizlet",
  changeText: (url: string) => `Open this link to make this address your Gizlet account's email:\n\n${url}\n\nThe link works for 24 hours. If you did not ask for this, ignore this email; your account has not changed.`,
};

export const MAIL: Record<Locale, typeof enMail> = {
  en: enMail,
  "zh-CN": {
    verifySubject: "确认你的 Gizlet 邮箱",
    verifyText: (url) => `打开下面的链接，确认邮箱并完成 Gizlet 账号注册：\n\n${url}\n\n链接 24 小时内有效。如果你没有注册 Gizlet，请忽略这封邮件。`,
    existingSubject: "你已经有 Gizlet 账号了",
    existingText: (url) => `有人尝试用这个邮箱注册 Gizlet，但你已经有账号了。在这里登录：\n\n${url}\n\n如果不是你本人操作，请忽略这封邮件，你的账号没有任何变化。`,
    resetSubject: "重置你的 Gizlet 密码",
    resetText: (url) => `打开下面的链接设置新密码：\n\n${url}\n\n如果你没有申请重置密码，请忽略这封邮件。`,
    changeSubject: "确认你的 Gizlet 新邮箱",
    changeText: (url) => `打开下面的链接，把这个地址设为你的 Gizlet 账号邮箱：\n\n${url}\n\n链接 24 小时内有效。如果不是你本人操作，请忽略这封邮件，你的账号没有任何变化。`,
  },
  "zh-TW": {
    verifySubject: "確認你的 Gizlet 電子郵件",
    verifyText: (url) => `開啟下面的連結，確認電子郵件並完成 Gizlet 帳號註冊：\n\n${url}\n\n連結 24 小時內有效。如果你沒有註冊 Gizlet，請忽略這封郵件。`,
    existingSubject: "你已經有 Gizlet 帳號了",
    existingText: (url) => `有人嘗試用這個電子郵件註冊 Gizlet，但你已經有帳號了。在這裡登入：\n\n${url}\n\n如果不是你本人操作，請忽略這封郵件，你的帳號沒有任何變化。`,
    resetSubject: "重設你的 Gizlet 密碼",
    resetText: (url) => `開啟下面的連結設定新密碼：\n\n${url}\n\n如果你沒有申請重設密碼，請忽略這封郵件。`,
    changeSubject: "確認你的 Gizlet 新電子郵件",
    changeText: (url) => `開啟下面的連結，把這個地址設為你的 Gizlet 帳號電子郵件：\n\n${url}\n\n連結 24 小時內有效。如果不是你本人操作，請忽略這封郵件，你的帳號沒有任何變化。`,
  },
  ja: {
    verifySubject: "Gizlet のメールアドレスを確認してください",
    verifyText: (url) => `次のリンクを開いてメールアドレスを確認し、Gizlet アカウントの作成を完了してください：\n\n${url}\n\nリンクの有効期限は 24 時間です。Gizlet に登録した覚えがない場合は、このメールを無視してください。`,
    existingSubject: "Gizlet アカウントはすでにあります",
    existingText: (url) => `このメールアドレスで Gizlet アカウントを作成しようとしましたが、すでにアカウントがあります。こちらからログインしてください：\n\n${url}\n\n心当たりがない場合は、このメールを無視してください。アカウントは変更されていません。`,
    resetSubject: "Gizlet のパスワードを再設定",
    resetText: (url) => `次のリンクを開いて新しいパスワードを設定してください：\n\n${url}\n\n心当たりがない場合は、このメールを無視してください。`,
    changeSubject: "Gizlet の新しいメールアドレスを確認してください",
    changeText: (url) => `次のリンクを開くと、このアドレスが Gizlet アカウントのメールアドレスになります：\n\n${url}\n\nリンクの有効期限は 24 時間です。心当たりがない場合は、このメールを無視してください。アカウントは変更されていません。`,
  },
};
