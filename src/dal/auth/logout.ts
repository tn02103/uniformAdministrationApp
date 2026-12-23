import { getIronSession } from "@/lib/ironSession";
import { cookies } from "next/headers";
import { AuthConfig } from "./config";
import { prisma } from "@/lib/db";
import { revokedTokenData } from "./tokens/revocation";


export const logout = async () => {
    try {
        const session = await getIronSession();
        const { deviceId, sessionId } = session;
        const userId = session.user?.id;
        await session.destroy();

        const cookieList = await cookies();
        cookieList.delete({ name: AuthConfig.refreshTokenCookie, path: '/api/auth/refresh' });

        if (!userId) {
            return;
        }
        // Only the current session and the current user's tokens on this device are affected.
        // The device itself stays known, so the next login on this browser reuses it.
        if (sessionId) {
            await prisma.session.updateMany({
                where: { id: sessionId, userId, valid: true },
                data: { valid: false },
            });
        }
        if (deviceId) {
            await prisma.refreshToken.updateMany({
                where: {
                    deviceId,
                    userId,
                    status: "active",
                },
                data: revokedTokenData("LOGOUT"),
            });
        }
    } catch (error) {
        console.error("Error logging out:", error);
    }
};
