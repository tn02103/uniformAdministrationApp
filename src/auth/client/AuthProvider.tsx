"use client"

import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { mutate } from "swr";
import { userLogout } from "@/dal/auth";
import { useI18n } from "@/lib/locales/client";
import { AuthClientConfig } from "./clientConfig";
import { announceLoginSuccess, announceLogout, refreshTokens, runWithRefreshStopped, subscribeAuthChannel } from "./refreshTokens";

interface AuthContextValue {
    isAuthenticated: boolean;
    refreshToken: () => Promise<void>;
    logout: () => Promise<void>;
    onLoginSuccess: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Keeps the access token of the protected routes alive and syncs login / logout between tabs.
 * The refresh itself (Web Locks, idempotency key, retries) is `refreshTokens()` (#494); it runs on an interval
 * and when the tab becomes active again (visibilitychange, pageshow from the back/forward cache, online).
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const pathname = usePathname();
    const router = useRouter();
    const t = useI18n();
    const params: { locale: string, acronym?: string } = useParams();

    // Auth functionality is only needed on /[locale]/[acronym]/... and /[locale]/login
    const pathParts = pathname.split('/').filter(Boolean);
    const isLoginRoute = pathParts.length >= 2 && pathParts[1] === 'login';
    const isProtectedRoute = params.acronym !== undefined;
    const isAuthRoute = isLoginRoute || isProtectedRoute;

    // Assume authenticated on a protected route: the server rendered it
    const [isAuthenticated, setIsAuthenticated] = useState(isProtectedRoute);

    // the latest router and locale: callbacks and effects stay stable when their identity changes
    const navigationRef = useRef({ router, locale: params.locale });
    useEffect(() => {
        navigationRef.current = { router, locale: params.locale };
    }, [router, params.locale]);
    const goToLogin = useCallback(() => {
        navigationRef.current.router.push(`/${navigationRef.current.locale}/login`);
    }, []);

    // ##### CROSS-TAB SYNC #####
    useEffect(() => {
        if (!isAuthRoute) return;

        return subscribeAuthChannel((message) => {
            switch (message.type) {
                case 'LOGIN_SUCCESS':
                    setIsAuthenticated(true);
                    if (isLoginRoute) {
                        navigationRef.current.router.push(message.data.redirectUrl);
                    }
                    break;
                case 'LOGOUT':
                    setIsAuthenticated(false);
                    mutate(() => true, null);
                    if (isProtectedRoute) {
                        goToLogin();
                    }
                    break;
            }
        });
    }, [isAuthRoute, isLoginRoute, isProtectedRoute, goToLogin]);

    // ##### REFRESH #####
    // "refreshed" / "skipped": nothing to do; "stopped": a logout is running and updates the state itself
    const refreshToken = useCallback(async () => {
        const outcome = await refreshTokens();
        if (outcome === "loggedOut") {
            setIsAuthenticated(false);
            goToLogin();
        }
    }, [goToLogin]);

    // Triggers only on protected routes: interval tick and tab active again
    useEffect(() => {
        if (!isProtectedRoute || !isAuthenticated) return;

        const trigger = () => { void refreshToken(); };
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") trigger();
        };
        const interval = setInterval(trigger, AuthClientConfig.accessToken.keepAliveCheckInterval * 1000);
        document.addEventListener("visibilitychange", onVisibilityChange);
        window.addEventListener("pageshow", trigger);
        window.addEventListener("online", trigger);

        return () => {
            clearInterval(interval);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("pageshow", trigger);
            window.removeEventListener("online", trigger);
        };
    }, [isProtectedRoute, isAuthenticated, refreshToken]);

    // stops the refresh in every tab and runs inside the refresh lock: a refresh that is still running cannot
    // set the cookies again or broadcast TOKEN_REFRESHED after LOGOUT (#494)
    const logout = useCallback(async () => {
        await runWithRefreshStopped(async () => {
            await userLogout();
            setIsAuthenticated(false);
            announceLogout();
            mutate(() => true, null);
            goToLogin();
        }).catch((error) => {
            console.error('Logout failed:', error);
            toast.error(t('sidebar.logoutFailed'));
        });
    }, [goToLogin, t]);

    const onLoginSuccess = useCallback(() => {
        const redirectUrl = `/${navigationRef.current.locale}/app/cadet`;
        announceLoginSuccess(redirectUrl);
        setIsAuthenticated(true);
        navigationRef.current.router.push(redirectUrl);
    }, []);

    // Don't render context on non-auth routes
    if (!isAuthRoute) {
        return <>{children}</>;
    }

    const contextValue: AuthContextValue = {
        isAuthenticated,
        refreshToken,
        logout,
        onLoginSuccess
    };

    return (
        <AuthContext.Provider value={contextValue}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider on an auth route');
    }
    return context;
};
