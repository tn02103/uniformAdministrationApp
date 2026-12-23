"use client"

import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { mutate } from "swr";
import { userLogout } from "@/dal/auth";
import { AuthConfig } from "@/dal/auth/config";
import { announceLoginSuccess, announceLogout, getLastSuccess, refreshTokens, runWithRefreshStopped, subscribeAuthChannel } from "./refreshTokens";

interface AuthState {
    lastAccessTokenRefresh: {
        lastSuccess: string | null;
        lastTry: string | null;
        state: "initial" | "success" | "failed";
    };
    isAuthenticated: boolean;
    isRefreshing: boolean;
}

interface AuthContextValue extends AuthState {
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
    const params: { locale: string, acronym?: string } = useParams();

    // Auth functionality is only needed on /[locale]/[acronym]/... and /[locale]/login
    const pathParts = pathname.split('/').filter(Boolean);
    const isLoginRoute = pathParts.length >= 2 && pathParts[1] === 'login';
    const isProtectedRoute = params.acronym !== undefined;
    const isAuthRoute = isLoginRoute || isProtectedRoute;

    const [authState, setAuthState] = useState<AuthState>(() => ({
        lastAccessTokenRefresh: {
            lastSuccess: null,
            lastTry: null,
            state: "initial"
        },
        isAuthenticated: isProtectedRoute, // Assume authenticated if on protected route
        isRefreshing: false
    }));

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
                case 'TOKEN_REFRESHED':
                    setAuthState(prev => ({
                        ...prev,
                        lastAccessTokenRefresh: { lastSuccess: message.data.lastSuccess, lastTry: message.data.lastSuccess, state: "success" },
                        isRefreshing: false,
                    }));
                    break;
                case 'LOGIN_SUCCESS':
                    setAuthState(prev => ({
                        ...prev,
                        isAuthenticated: true,
                        lastAccessTokenRefresh: { lastSuccess: message.data.lastSuccess, lastTry: message.data.lastSuccess, state: "success" },
                    }));
                    if (isLoginRoute) {
                        navigationRef.current.router.push(message.data.redirectUrl);
                    }
                    break;
                case 'LOGOUT':
                    setAuthState(prev => ({ ...prev, isAuthenticated: false }));
                    mutate(() => true, null);
                    if (isProtectedRoute) {
                        goToLogin();
                    }
                    break;
            }
        });
    }, [isAuthRoute, isLoginRoute, isProtectedRoute, goToLogin]);

    // ##### REFRESH #####
    const refreshToken = useCallback(async () => {
        setAuthState(prev => ({ ...prev, isRefreshing: true }));
        const outcome = await refreshTokens();
        const now = new Date().toISOString();
        setAuthState(prev => {
            switch (outcome) {
                case "refreshed":
                    return { ...prev, isRefreshing: false, lastAccessTokenRefresh: { lastSuccess: now, lastTry: now, state: "success" } };
                case "stopped":
                    // a logout is running: it updates the state itself
                    return { ...prev, isRefreshing: false };
                case "skipped":
                    return { ...prev, isRefreshing: false, lastAccessTokenRefresh: { ...prev.lastAccessTokenRefresh, lastSuccess: getLastSuccess() } };
                case "loggedOut":
                    return {
                        ...prev,
                        isRefreshing: false,
                        isAuthenticated: false,
                        lastAccessTokenRefresh: { ...prev.lastAccessTokenRefresh, lastTry: now, state: "failed" },
                    };
            }
        });
        if (outcome === "loggedOut") {
            goToLogin();
        }
    }, [goToLogin]);

    // Triggers only on protected routes: interval tick and tab active again
    useEffect(() => {
        if (!isProtectedRoute || !authState.isAuthenticated) return;

        const trigger = () => { void refreshToken(); };
        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") trigger();
        };
        const interval = setInterval(trigger, AuthConfig.accessToken.keepAliveCheckInterval * 1000);
        document.addEventListener("visibilitychange", onVisibilityChange);
        window.addEventListener("pageshow", trigger);
        window.addEventListener("online", trigger);

        return () => {
            clearInterval(interval);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("pageshow", trigger);
            window.removeEventListener("online", trigger);
        };
    }, [isProtectedRoute, authState.isAuthenticated, refreshToken]);

    // stops the refresh in every tab and runs inside the refresh lock: a refresh that is still running cannot
    // set the cookies again or broadcast TOKEN_REFRESHED after LOGOUT (#494)
    const logout = useCallback(async () => {
        await runWithRefreshStopped(async () => {
            await userLogout();
            setAuthState(prev => ({ ...prev, isAuthenticated: false }));
            announceLogout();
            mutate(() => true, null);
            goToLogin();
        }).catch((error) => {
            console.error('Logout failed:', error);
        });
    }, [goToLogin]);

    const onLoginSuccess = useCallback(() => {
        const redirectUrl = `/${navigationRef.current.locale}/app/cadet`;
        announceLoginSuccess(redirectUrl);
        const now = getLastSuccess() ?? new Date().toISOString();
        setAuthState(prev => ({
            ...prev,
            isAuthenticated: true,
            lastAccessTokenRefresh: { lastSuccess: now, lastTry: now, state: "success" },
        }));
        navigationRef.current.router.push(redirectUrl);
    }, []);

    // Don't render context on non-auth routes
    if (!isAuthRoute) {
        return <>{children}</>;
    }

    const contextValue: AuthContextValue = {
        ...authState,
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
