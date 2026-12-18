/**
 * Replacement for `@/lib/locales/config` in email tests: translates with the real locale files,
 * so tests can check that every key exists and that emails render in German and English.
 *
 * Usage:
 *   vi.mock("@/lib/locales/config", async () => (await import("<path>/vitest/helpers/emailTestI18n")).emailTestI18n);
 *   setEmailTestLocale("en");
 */
import de from "../../public/locales/de";
import en from "../../public/locales/en";

export type EmailTestLocale = "de" | "en";

const dictionaries = { de, en } as const;
let currentLocale: EmailTestLocale = "de";

export const setEmailTestLocale = (locale: EmailTestLocale) => {
    currentLocale = locale;
};

/** Translates a full key (e.g. "emails.passwordReset.subject") in the given locale. Throws if the key is missing. */
export const translate = (locale: EmailTestLocale, key: string, params?: Record<string, unknown>): string => {
    const value = key.split(".").reduce<unknown>(
        (node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined),
        dictionaries[locale],
    );
    if (typeof value !== "string") {
        throw new Error(`Missing translation "${key}" for locale "${locale}"`);
    }
    return value.replace(/\{(\w+)\}/g, (match, name) => (params && name in params ? String(params[name]) : match));
};

export const emailTestI18n = {
    locales: ["en", "de"],
    getCurrentLocale: async () => currentLocale,
    getScopedI18n: async (scope: string) => (key: string, params?: Record<string, unknown>) => translate(currentLocale, `${scope}.${key}`, params),
    getI18n: async () => (key: string, params?: Record<string, unknown>) => translate(currentLocale, key, params),
    getStaticParams: async () => [],
};
