import type { UserAgent } from "../shared/request";

// default mock data
export const getMockUserAgent = (overwrite: Partial<UserAgent> = {}): UserAgent => {
    return {
        browser: { name: 'Chrome', version: '120', major: '120', ...overwrite.browser },
        device: { type: 'desktop' as const, vendor: undefined, model: undefined, ...overwrite.device },
        os: { name: 'Windows', version: '10', ...overwrite.os },
        engine: { name: 'Blink', version: '120', ...overwrite.engine },
        cpu: { architecture: 'amd64', ...overwrite.cpu },
        ua: overwrite.ua ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0',
        isBot: overwrite.isBot !== undefined ? overwrite.isBot : false,
    }
}

// Pre-built UserAgent variants for tests that need specific browser/device combinations
export const mockUserAgentVariants = {
    chromeDesktop: getMockUserAgent(),
    firefoxMobile: getMockUserAgent({
        browser: { name: 'Firefox', version: '115', major: '115' },
        device: { type: 'mobile' as const, vendor: undefined, model: undefined },
        os: { name: 'Android', version: '13' },
        engine: { name: 'Gecko', version: '115' },
        cpu: { architecture: 'arm' },
        ua: 'Mozilla/5.0 (Android 13) Gecko/115.0 Firefox/115.0',
    }),
    safariDesktop: getMockUserAgent({
        browser: { name: 'Safari', version: '16', major: '16' },
        device: { type: 'desktop' as const, vendor: 'Apple', model: undefined },
        os: { name: 'macOS', version: '13' },
        engine: { name: 'WebKit', version: '16' },
        cpu: { architecture: 'amd64' },
        ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0) Safari/16.0',
    }),
    edgeDesktop: getMockUserAgent({
        browser: { name: 'Edge', version: '120', major: '120' },
        device: { type: 'desktop' as const, vendor: undefined, model: undefined },
        os: { name: 'Windows', version: '11' },
        engine: { name: 'Blink', version: '120' },
        cpu: { architecture: 'amd64' },
        ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/120.0',
    }),
};

export const authMockData = {
    deviceId: 'device-id-123',
    /** plaintext device secret (43 chars base64url) and its sha256 hex hash */
    deviceSecret: 'dGVzdC1kZXZpY2Utc2VjcmV0LWZvci11bml0LXRlc3R',
    deviceSecretHash: '0b732daa4decb75ee7d955bbedb08a2e1bb93f03c8231008c1f9105932bcc263',
    organisationId: 'org-id-123',
    sessionId: 'session-id-123',
    userId: 'user-id-123',
    refreshToken: 'refresh-token-xyz',
    refreshTokenId: 'token-id-123',
    userAgent: getMockUserAgent(),
    userAgentJsonString: JSON.stringify(getMockUserAgent()),
    ipAddress: '192.168.1.1',
}

export const getHeaderGetMockImplementation = (overwrites?: HeaderOverwrites) => {
    return (name: string) => {
        switch (name) {
            case "true-client-ip":
            case "x-forwarded-for":
                return (overwrites?.ipAddress !== undefined) ? overwrites.ipAddress : authMockData.ipAddress;
            case "user-agent":
                return (overwrites?.ua !== undefined) ? overwrites.ua : authMockData.userAgent.ua;
            default:
                return null;
        }
    };
}

type HeaderOverwrites = {
    ipAddress?: string | null;
    ua?: string | null;
}
