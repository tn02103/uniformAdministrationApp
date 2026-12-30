import { genericSANoDataValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { DeficiencyType, deficiencyTypeArgs } from "@/types/deficiencyTypes";

export const getUniformDefTypes = async (): Promise<DeficiencyType[]> => genericSANoDataValidator(
    AuthRole.inspector,
).then(([{ organisationId }]) => prisma.deficiencyType.findMany({
    where: {
        dependent: 'uniform',
        organisationId,
        disabledDate: null,
    },
    ...deficiencyTypeArgs
}));

export const getDeficiencyTypeList = async (): Promise<DeficiencyType[]> => genericSANoDataValidator(AuthRole.inspector)
    .then(([{ organisationId }]) => __usecuredGetDeficiencyTypeList(organisationId));

export const __usecuredGetDeficiencyTypeList = async (organisationId: string): Promise<DeficiencyType[]> => prisma.deficiencyType.findMany({
    where: {
        organisationId,
        disabledDate: null,
    },
    ...deficiencyTypeArgs,
    orderBy: {
        "name": "asc"
    },
});