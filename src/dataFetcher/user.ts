import { adminGetMfaApps } from "@/dal/auth";
import { getUserList } from "@/dal/user";
import { User } from "@/types/userTypes";
import useSWR from "swr";

export function useUserList(fallbackData?: User[]) {
    const { data, mutate } = useSWR(
        'user.list',
        getUserList,
        { fallbackData }
    );
    return { userList: data, mutate };
}

/**
 * SWR hook that fetches the MFA configuration of another user (admins only).
 *
 * @param userId - The user to load; must not be the admin's own user.
 * @returns `{ mfa, error, mutate }` - effective MFA state, default method and TOTP apps (`undefined` while
 *   loading), the error of the last load and a mutate function.
 */
export function useUserMfaApps(userId: string) {
    const { data, error, mutate } = useSWR(
        `user.${userId}.mfa`,
        () => adminGetMfaApps({ userId }),
    );
    return { mfa: data, error, mutate };
}
