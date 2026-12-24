import { getIPAddress, userAgentFamilyChanged } from "./request";
import { getMockUserAgent } from '../__testHelpers__/mockData';

describe('userAgentFamilyChanged', () => {
    const stored = JSON.stringify(getMockUserAgent());

    it('returns false for the same browser and OS', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent())).toBe(false);
    });
    it('ignores browser and OS version updates', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({
            browser: { name: 'Chrome', version: '121', major: '121' },
            os: { name: 'Windows', version: '11' },
        }))).toBe(false);
    });
    it('ignores device type, model, vendor, engine and CPU', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({
            device: { type: 'mobile', vendor: 'Samsung', model: 'K' },
            engine: { name: 'Other', version: '1' },
            cpu: { architecture: 'arm64' },
            ua: 'something else',
        }))).toBe(false);
    });
    it('returns true when the browser name changes', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({ browser: { name: 'Firefox', version: '120', major: '120' } }))).toBe(true);
    });
    it('returns true when the OS name changes', () => {
        expect(userAgentFamilyChanged(stored, getMockUserAgent({ os: { name: 'Linux', version: '6' } }))).toBe(true);
    });
    it('returns true when the stored user agent cannot be parsed', () => {
        expect(userAgentFamilyChanged('not json', getMockUserAgent())).toBe(true);
    });
    it('returns true when no user agent is stored', () => {
        expect(userAgentFamilyChanged(null, getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged(undefined, getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged('null', getMockUserAgent())).toBe(true);
    });
    it('returns true when the browser or OS name is missing on either side', () => {
        const noBrowser = getMockUserAgent({ browser: { name: undefined } });
        const noOS = getMockUserAgent({ os: { name: undefined } });
        expect(userAgentFamilyChanged(stored, noBrowser)).toBe(true);
        expect(userAgentFamilyChanged(stored, noOS)).toBe(true);
        expect(userAgentFamilyChanged(JSON.stringify(noBrowser), getMockUserAgent())).toBe(true);
        expect(userAgentFamilyChanged(JSON.stringify(noOS), getMockUserAgent())).toBe(true);
    });
    it('returns true when both sides have no browser and OS name (unknown clients never match)', () => {
        const unknown = getMockUserAgent({ browser: { name: undefined }, os: { name: undefined } });
        expect(userAgentFamilyChanged(JSON.stringify(unknown), unknown)).toBe(true);
    });
});

describe('getIPAddress', () => {
    it('should return true-client-ip header when present', () => {
        const mockHeaders = {
            get: vi.fn((header: string) => {
                if (header === 'true-client-ip') return '203.0.113.1';
                if (header === 'x-forwarded-for') return '198.51.100.1';
                return null;
            })
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('203.0.113.1');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
    });

    it('should fall back to x-forwarded-for when true-client-ip is not present', () => {
        const mockHeaders = {
            get: vi.fn((header: string) => {
                if (header === 'x-forwarded-for') return '198.51.100.1';
                return null;
            })
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('198.51.100.1');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
        expect(mockHeaders.get).toHaveBeenCalledWith('x-forwarded-for');
    });

    it('should return "Unknown IP" when neither header is present', () => {
        const mockHeaders = {
            get: vi.fn(() => null)
        } as any;

        const result = getIPAddress(mockHeaders);
        expect(result).toBe('Unknown IP');
        expect(mockHeaders.get).toHaveBeenCalledWith('true-client-ip');
        expect(mockHeaders.get).toHaveBeenCalledWith('x-forwarded-for');
    });
});
