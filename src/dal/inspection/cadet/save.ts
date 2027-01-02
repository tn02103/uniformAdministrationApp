import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { IronSessionUser } from "@/lib/ironSession";
import { CadetInspectionFormSchema, getCadetInspectionFormSchema } from "@/zod/deficiency";
import { v4 as uuid } from "uuid";
import { __usecuredGetDeficiencyTypeList } from "../deficiency/type/get";
import { calculateUniformResults } from "../_uniformState";
import { unsecuredGetActiveInspection } from "./get";

const getSchema = async ({ assosiation }: IronSessionUser) => {
    const deficiencyTypeList = await __usecuredGetDeficiencyTypeList(assosiation);
    return getCadetInspectionFormSchema(deficiencyTypeList);
}

export const saveCadetInspection = async (props: CadetInspectionFormSchema) => genericSAValidator(
    AuthRole.inspector,
    props,
    getSchema,
    { cadetId: props.cadetId }
).then(async ([{ assosiation, username }, { oldDeficiencyList, newDeficiencyList, cadetId }]) => {
    // Check if Inspection is active
    const inspection = await unsecuredGetActiveInspection(cadetId, assosiation);
    if (!inspection) {
        throw new Error("Could not save CadetInspection since no inspection is active");
    }

    await prisma.$transaction(async (client) => {
        // Closing the inspection waits for this lock. Without it, a member saved at the same moment would miss in the saved result
        const running = await client.$queryRaw<{ id: string }[]>`
            SELECT id FROM inspection.inspection
             WHERE id = ${inspection.id} AND fk_assosiation = ${assosiation} AND time_end IS NULL
               FOR SHARE`;
        if (running.length === 0) {
            throw new Error("Could not save CadetInspection since the inspection was closed");
        }

        // Calculated again when the inspection is closed. Until then it is shown in the personnel list
        const uniformResult = (await calculateUniformResults(assosiation, [cadetId], inspection.date, client)).get(cadetId);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const dbPromises: Promise<any>[] = [];
        // DEREGISTRATIONS
        dbPromises.push(
            client.deregistration.deleteMany({
                where: {
                    fk_cadet: cadetId,
                    fk_inspection: inspection.id,
                },
            })
        );

        // INSERT | UPDATE cadet_inspection
        dbPromises.push(
            client.cadetInspection.upsert({
                where: {
                    fk_inspection_fk_cadet: {
                        fk_inspection: inspection.id,
                        fk_cadet: cadetId,
                    }
                },
                update: {
                    ...uniformResult,
                    inspector: username,
                },
                create: {
                    fk_cadet: cadetId,
                    fk_inspection: inspection.id,
                    ...uniformResult,
                    inspector: username,
                },
            })
        );

        // RESOLVING OLD DEFICIENCIES
        if (oldDeficiencyList) {
            // -- resolving & unresolving deficiencies
            const resolvedOldDefIds = oldDeficiencyList.filter(d => d.resolved).map(d => d.id);
            if (resolvedOldDefIds.length > 0) {
                dbPromises.push(
                    client.deficiency.updateMany({
                        where: {
                            id: { in: resolvedOldDefIds },
                            type: { fk_assosiation: assosiation },
                            dateResolved: null,
                        },
                        data: {
                            dateResolved: new Date(),
                            userResolved: username,
                            fk_inspection_resolved: inspection.id,
                        },
                    })
                );
            }
            const unresolvedOldDefIds = oldDeficiencyList.filter(d => !d.resolved).map(d => d.id);
            if (unresolvedOldDefIds.length > 0) {
                dbPromises.push(
                    client.deficiency.updateMany({
                        where: {
                            id: { in: unresolvedOldDefIds },
                            type: { fk_assosiation: assosiation },
                            dateResolved: { not: null },
                        },
                        data: {
                            dateResolved: null,
                            userResolved: null,
                            fk_inspection_resolved: null,
                        },
                    })
                );
            }
        }

        // UPDATE AND CREATE NEW DEFICIENCIES
        await Promise.all(newDeficiencyList.map(async (def) => {
            // -- get data
            const type = await prisma.deficiencyType.findUniqueOrThrow({
                where: {
                    id: def.typeId,
                    AND: {
                        fk_assosiation: assosiation,
                    }
                }
            });
            // -- prepare data
            if (type.dependent === "uniform" || type.relation === "uniform") {
                if (!def.uniformId) throw Error("Could not save new Deficiency fk_uniform is missing");
                const uniform = await prisma.uniform.findUniqueOrThrow({
                    where: {
                        id: def.uniformId,
                        type: { fk_assosiation: assosiation }
                    },
                    include: {
                        type: true
                    }
                });

                def.description = `${uniform.type.name}-${uniform.number}`;
            }

            const materialId = def.materialId;
            if (type.relation === "material") {
                if (!materialId) throw Error("Could not save new Deficiency fk_material is missing");

                const material = await prisma.material.findUniqueOrThrow({
                    where: {
                        id: materialId,
                        AND: { materialGroup: { fk_assosiation: assosiation } },
                    },
                    include: { materialGroup: true }
                });
                def.description = `${material.materialGroup.description}-${material.typename}`;
            }

            if (!def.description) throw new Error("Could not save Deficiency description is missing");

            // -- compute FK values
            const fk_cadet = type.dependent === "cadet" ? cadetId : undefined;
            const fk_uniform = (type.dependent === "uniform" || type.relation === "uniform") ? def.uniformId ?? undefined : undefined;
            const fk_material = type.relation === "material" ? materialId ?? undefined : undefined;

            // -- save data
            const dbDeficiency = await client.deficiency.upsert({
                where: {
                    id: def.id ?? uuid(),
                    AND: { type: { fk_assosiation: assosiation } }
                },
                create: {
                    fk_deficiencyType: def.typeId,
                    description: def.description,
                    comment: def.comment,
                    userCreated: username,
                    userUpdated: username,
                    fk_inspection_created: inspection.id,
                    fk_cadet,
                    fk_uniform,
                    fk_material,
                },
                update: {
                    description: def.description,
                    comment: def.comment,
                    userUpdated: username,
                    dateUpdated: new Date(),
                    fk_cadet,
                    fk_uniform,
                    fk_material,
                }
            });

            // -- remove from list
            if (inspection.deficiencyCreated) {
                inspection.deficiencyCreated = inspection.deficiencyCreated.filter(d => d.id !== dbDeficiency.id);
            }
        }));

        // DELETE deficiencies not removed from list
        if (inspection.deficiencyCreated.length > 0) {
            dbPromises.push(
                client.deficiency.deleteMany({
                    where: {
                        id: {
                            in: inspection.deficiencyCreated.map(d => d.id!)
                        },
                        type: { fk_assosiation: assosiation }
                    },
                })
            );
        }

        await Promise.all(dbPromises);
    });
});
