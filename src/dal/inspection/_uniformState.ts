import { InspectionUniformState, Prisma } from "@/prisma/client";
import { getInspectionDay } from "./_day";

export type UniformResult = {
    uniformState: InspectionUniformState;
    missingItems: number;
    reserveItems: number;
};

/**
 * Uniform of the members as of the end of the inspection day, calculated from the issued items.
 * A member misses items if any type has fewer issued than `issuedDefault`, types with 0 never count.
 * The generation's reserve flag counts too. Same rules as `getUniformCountByType`.
 */
export const calculateUniformResults = async (
    fk_assosiation: string,
    cadetIds: string[],
    date: string,
    client: Prisma.TransactionClient,
): Promise<Map<string, UniformResult>> => {
    const day = getInspectionDay(date);
    const notDeleted = { OR: [{ recdelete: null }, { recdelete: { gte: day.end } }] };
    const issuedUntilThen = { fk_cadet: { in: cadetIds }, cadet: { fk_assosiation }, dateIssued: { lte: day.date } };

    const types = await client.uniformType.findMany({
        where: { fk_assosiation, ...notDeleted },
        select: { id: true, issuedDefault: true, usingGenerations: true },
    });
    const issuedList = await client.uniformIssued.findMany({
        where: {
            ...issuedUntilThen,
            OR: [{ dateReturned: null }, { dateReturned: { gt: day.date } }],
            uniform: notDeleted,
        },
        select: {
            fk_cadet: true,
            uniform: { select: { fk_uniformType: true, isReserve: true, generation: { select: { isReserve: true } } } },
        },
    });
    const everIssued = await client.uniformIssued.groupBy({ by: ['fk_cadet'], where: issuedUntilThen });
    const hadItems = new Set(everIssued.map(entry => entry.fk_cadet));
    const itemsByCadet = Map.groupBy(issuedList, entry => entry.fk_cadet);

    return new Map(cadetIds.map(cadetId => {
        let itemCount = 0, missingItems = 0, reserveItems = 0;
        for (const type of types) {
            const items = (itemsByCadet.get(cadetId) ?? []).filter(({ uniform }) => uniform.fk_uniformType === type.id);
            itemCount += items.length;
            missingItems += Math.max(type.issuedDefault - items.length, 0);
            reserveItems += items.filter(({ uniform }) =>
                uniform.isReserve || (type.usingGenerations && uniform.generation?.isReserve)).length;
        }
        // without any item now or before, nothing was returned
        const returned = itemCount === 0 && hadItems.has(cadetId);
        const uniformState = returned ? 'returned' : missingItems > 0 ? 'incomplete' : 'complete';
        return [cadetId, { uniformState, missingItems, reserveItems }];
    }));
};
