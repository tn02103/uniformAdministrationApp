import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";

/**
 * Thin client for the Mailpit REST API (https://mailpit.axllent.org/docs/api-v1/).
 *
 * All tests share one Mailpit inbox and run in parallel. So a test never clears the inbox:
 * it gives the recipient a unique address (`assignUniqueEmail`) and filters by it.
 */

export type MailpitAddress = { Name: string; Address: string };

/** Summary of a message, as returned by the search endpoint. */
export type MailpitMessage = {
    ID: string;
    From: MailpitAddress;
    To: MailpitAddress[];
    Subject: string;
    Created: string;
    Snippet: string;
};

export type MailpitAttachment = {
    PartID: string;
    FileName: string;
    ContentType: string;
    Size: number;
};

/** Full message, including its HTML and plain-text body. */
export type MailpitMessageDetail = {
    ID: string;
    From: MailpitAddress;
    To: MailpitAddress[];
    Subject: string;
    Date: string;
    HTML: string;
    Text: string;
    Attachments: MailpitAttachment[];
};

export type WaitForMessageOptions = {
    to: string;
    /** Only messages whose subject contains this text. */
    subject?: string;
    /** Milliseconds to wait for the message. Default 15 seconds. */
    timeout?: number;
};

export class MailpitClient {
    constructor(private readonly baseUrl = process.env.MAILPIT_URL ?? "http://localhost:8025") { }

    /** Searches messages, newest first. Query syntax: https://mailpit.axllent.org/docs/usage/search-filters/ */
    async search(query: string): Promise<MailpitMessage[]> {
        const result = await this.get<{ messages: MailpitMessage[] }>(`/api/v1/search?query=${encodeURIComponent(query)}`);
        return result.messages;
    }

    async getMessage(id: string): Promise<MailpitMessageDetail> {
        return this.get<MailpitMessageDetail>(`/api/v1/message/${encodeURIComponent(id)}`);
    }

    /**
     * Waits until a message to the given address arrives and returns the newest one.
     * Needed because the app sends many emails without waiting for them.
     */
    async waitForMessage({ to, subject, timeout = 15_000 }: WaitForMessageOptions): Promise<MailpitMessageDetail> {
        const query = [`to:"${to}"`, subject && `subject:"${subject}"`].filter(Boolean).join(" ");
        const end = Date.now() + timeout;
        while (true) {
            const [latest] = await this.search(query);
            if (latest) {
                return this.getMessage(latest.ID);
            }
            if (Date.now() > end) {
                throw new Error(`Mailpit: no message for query '${query}' within ${timeout}ms`);
            }
            await new Promise(resolve => setTimeout(resolve, 250));
        }
    }

    private async get<T>(path: string): Promise<T> {
        let response: Response;
        try {
            response = await fetch(`${this.baseUrl}${path}`);
        } catch (error) {
            throw new Error(`Mailpit is not reachable at ${this.baseUrl}. Is it running? See README → E2E tests with emails.`, { cause: error });
        }
        if (!response.ok) {
            throw new Error(`Mailpit request ${path} failed with status ${response.status}: ${await response.text()}`);
        }
        return response.json() as Promise<T>;
    }
}

/** Returns the first link in the email's HTML whose URL matches the pattern. */
export function extractLink(message: MailpitMessageDetail, pattern: RegExp): string {
    const links = [...message.HTML.matchAll(/href="([^"]+)"/g)]
        .map(match => match[1].replaceAll("&amp;", "&"));
    const link = links.find(href => pattern.test(href));
    if (!link) {
        throw new Error(`No link matching ${pattern} in email '${message.Subject}'. Links: ${links.join(", ")}`);
    }
    return link;
}

/** Returns the verification code of an email that shows it in an `EmailCodeBox`. */
export function extractCode(message: MailpitMessageDetail): string {
    const code = message.HTML.match(/data-testid="email-code"[^>]*>([^<]+)</)?.[1]?.trim();
    if (!code) {
        throw new Error(`No verification code in email '${message.Subject}'`);
    }
    return code;
}

/**
 * Gives the user an email address no other test uses, so the test can find its emails in the shared inbox.
 * `staticData.cleanup.user()` restores the original address.
 */
export async function assignUniqueEmail(userId: string): Promise<string> {
    const email = `${randomUUID()}@mail.test`;
    await prisma.user.update({ where: { id: userId }, data: { email } });
    return email;
}
