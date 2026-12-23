"use server";

import { getDeviceAccountFromCookies } from "@/dal/auth/deviceCookie";
import { getValidSessionUser } from "@/dal/auth/session/getValidSessionUser";
import { prisma } from "@/lib/db";
import { getI18n, getScopedI18n } from "@/lib/locales/config";
import { Metadata } from "next";
import { setStaticParamsLocale } from "next-international/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LoginForm from "./loginForm";
import styles from "./Page.module.css";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getScopedI18n('pageTitles')
    return {
        title: t('login'),
    }
}

const LoginPage = async ({ params }: { params: Promise<{ locale: string }> }) => {
    const { locale } = await params;
    setStaticParamsLocale(locale);

    // Only a session backed by the DB counts as logged in. A stale cookie would otherwise
    // be sent to /app, whose layout sends it back here (redirect loop).
    if (await getValidSessionUser()) {
        return redirect(`/${locale}/app/`);
    }

    const [t, organisations, cookieList] = await Promise.all([
        getI18n(),
        prisma.organisation.findMany(),
        cookies()
    ]);

    const { accountCookie } = getDeviceAccountFromCookies({ cookieList });
    const accountOrganisationId = accountCookie?.lastUsed?.organisationId;
    const lastUsedOrganisationId = (accountOrganisationId && organisations.find(o => o.id === accountOrganisationId))
        ? accountOrganisationId : undefined;
    const tryRefreshToken = !!(lastUsedOrganisationId && await prisma.refreshToken.findFirst({
        where: {
            deviceId: accountCookie?.lastUsed.deviceId,
            userId: accountCookie?.lastUsed.userId,
            status: "active",
            endOfLife: { gt: new Date() }
        }
    }));

    return (
        <div className={styles.loginCard}>
            <div className={"bg-body-secondary p-3 rounded "}>
                <h2>{t('login.header')}</h2>
                <LoginForm
                    organisations={organisations}
                    lastUsedOrganisationId={lastUsedOrganisationId}
                    tryRefreshToken={tryRefreshToken}
                />
            </div>
        </div>
    );
}

export default LoginPage;
