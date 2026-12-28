"use server";
import { getIronSession } from "@/auth";

export const logout = async () => {
    const session = await getIronSession();
    session.destroy();
}
