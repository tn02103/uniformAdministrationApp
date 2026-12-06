"use server"

import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";

export const getPersonnelNameList = async () => genericSANoDataValidator(AuthRole.user)
    .then(([{ organisationId }]) => prisma.cadet.findMany({
        select: { id: true, firstname: true, lastname: true },
        where: {
            organisationId,
            status: 'ACTIVE'
        },
        orderBy: [
            { lastname: "asc" },
            { firstname: "asc" },
        ]
    }));