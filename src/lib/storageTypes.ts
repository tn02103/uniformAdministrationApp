/**
 * localStorage key under which the {@link AuthItem} is stored.
 * Must not change: existing browsers would lose their stored login data (device id, last association).
 */
export const LOCAL_AUTH_KEY = "local_auth_key";

export type AuthItem = {
    organisationId: string;
    authToken?: string;
    lastLogin?: Date;
    deviceId: string;
}
