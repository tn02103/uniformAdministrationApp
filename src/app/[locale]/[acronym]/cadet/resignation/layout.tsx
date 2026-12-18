import { AuthRole } from "@/lib/AuthRoles";
import { getIronSession } from "@/lib/ironSession";
import { ReactNode } from "react";

/**
 * Restricts the management of resignation processes and resigned members to material managers.
 * Starting a resignation from the cadet detail page is still possible for inspectors.
 */
export default async function Layout({ children }: { children: ReactNode }) {
    const { user } = await getIronSession();
    if (!user || user.role < AuthRole.materialManager) {
        // TODO rewrite to 403 Page
        return (
            <div data-testid="div_403Page">
                403 Not Authorized
            </div>
        );
    }

    return children;
}
