import { prisma, DbTransactionClient } from "@/lib/db";
import { CadetMaterialMap } from "@/types/globalCadetTypes";
import { dbCadetMaterialArgs } from "@/types/globalMaterialTypes";
import { isToday } from "date-fns";

export class CadetMaterialDBHandler {
    getMaterialMap = (fk_cadet: string, organisationId: string, client?: DbTransactionClient) =>
        (client ?? prisma).material.findMany({
            select: {
                ...dbCadetMaterialArgs.select,
                issuedEntries: {
                    ...dbCadetMaterialArgs.select.issuedEntries,
                    where: {
                        fk_cadet,
                        dateReturned: null,
                    },
                },
                materialGroup: {
                    select: {
                        id: true,
                        description: true,
                    },
                },
            },
            where: {
                recdelete: null,
                materialGroup: { organisationId },
                issuedEntries: {
                    some: {
                        fk_cadet,
                        dateReturned: null,
                    },
                },
            },
            orderBy: { sortOrder: "asc" },
        }).then((data) => data.reduce(
            (map: CadetMaterialMap, item) => {
                if (!map[item.materialGroup.id]) {
                    map[item.materialGroup.id] = [];
                }
                map[item.materialGroup.id].push({
                    ...item,
                    groupId: item.materialGroup.id,
                    groupName: item.materialGroup.description,
                    issued: item.issuedEntries[0].quantity,
                });
                return map;
            }, {})
        );

    getMaterialIssued = async (fk_cadet: string, fk_material: string, client?: DbTransactionClient) =>
        (client ?? prisma).materialIssued.findFirstOrThrow({
            where: {
                fk_cadet,
                fk_material,
                dateReturned: null
            },
        });

    issueMaterial = async (fk_material: string, fk_cadet: string, quantity: number, client?: DbTransactionClient) =>
        (client ?? prisma).materialIssued.create({
            data: {
                fk_cadet,
                fk_material,
                quantity
            }
        });

    returnMaterial = async (issuedEntryId: string, dateIssued: Date, client?: DbTransactionClient) => {
        if (isToday(dateIssued)) {
            // delete entry
            return (client ?? prisma).materialIssued.delete({
                where: { id: issuedEntryId }
            });
        } else {
            // mark as returned
            return (client ?? prisma).materialIssued.update({
                where: {
                    id: issuedEntryId,
                },
                data: {
                    dateReturned: new Date(),
                }
            });
        }
    }
}
