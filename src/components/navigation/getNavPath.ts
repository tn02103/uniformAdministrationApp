/** Path of a sidebar link in the app. The href can start with a slash or not. */
export const getNavPath = (locale: string, href: string) => `/${locale}/app/${href.replace(/^\/+/, "")}`;
