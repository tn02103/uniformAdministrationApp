"use server"

import { ExceptionType } from "@/errors/CustomException";
import SaveDataException from "@/errors/SaveDataException";
import { SAErrorResponse } from "@/errors/ServerActionExceptions";
import { AuthRole } from "@/lib/AuthRoles";
import { Entity } from "@/lib/EntityEnum";
import { prisma } from "@/lib/db";
import { descriptionValidationPattern, nameValidationPattern, uuidValidationPattern } from "@/lib/validations";
import { UniformSizelist } from "@/types/globalUniformTypes";
import { revalidatePath } from "next/cache";
import UniformSizeDBHandler from "../dbHandlers/UniformSizeDBHandler";
import { genericSAValidatorV2 } from "../validations";

const dbHandler = new UniformSizeDBHandler();
export const getUniformSizelists = async () => genericSAValidatorV2(
    AuthRole.user, true, {}
).then(({ organisationId }) => dbHandler.getSizelistList(organisationId));


export const createUniformSizelist = async (name: string): Promise<UniformSizelist> => genericSAValidatorV2(
    AuthRole.materialManager,
    descriptionValidationPattern.test(name),
    {}
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const list = await dbHandler.getSizelistList(organisationId, client);

    if (list.find(l => l.name === name)) {
        throw new SaveDataException('Could not create Sizelist because name allready in use');
    }

    return dbHandler.createSizelist(name, organisationId, client);
}));

export const getAllUniformSizesList = async () => genericSAValidatorV2(
    AuthRole.materialManager,
    true,
    {}
).then(({ organisationId }) => dbHandler.getAllUniformSizesByOrganisation(organisationId));

export const renameSizelist = async (sizelistId: string, name: string) => genericSAValidatorV2(
    AuthRole.materialManager,
    descriptionValidationPattern.test(name) && uuidValidationPattern.test(sizelistId),
    { uniformSizelistId: sizelistId }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const lists = await dbHandler.getSizelistList(organisationId, client);
    if (lists.find(sl => sl.id !== sizelistId && sl.name === name)) {
        throw new SaveDataException('Could not rename Sizelist because name is allready in use');
    }

    await dbHandler.renameSizelist(sizelistId, name, client);

    return dbHandler.getSizelistList(organisationId, client);
}));

export const saveSizelistSizes = async (sizelistId: string, sizeIds: string[]) => genericSAValidatorV2(
    AuthRole.materialManager,
    uuidValidationPattern.test(sizelistId) && sizeIds.every(id => uuidValidationPattern.test(id)),
    {
        uniformSizelistId: sizelistId,
        uniformSizeId: sizeIds,
    }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    await client.uniformSizelist.update({
        where: { id: sizelistId },
        data: {
            uniformSizes: { set: [] }
        }
    });
    await client.uniformSizelist.update({
        where: { id: sizelistId },
        data: {
            uniformSizes: { connect: sizeIds.map(id => ({ id })) }
        }
    });
    return dbHandler.getSizelistList(organisationId, client);
}));

export const deleteSizelist = async (sizelistId: string): Promise<UniformSizelist[] | SAErrorResponse> => genericSAValidatorV2(
    AuthRole.materialManager,
    uuidValidationPattern.test(sizelistId),
    { uniformSizelistId: sizelistId }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const type = await dbHandler.getTypeUsingSizelist(sizelistId, organisationId, client);
    if (type) return {
        error: {
            exceptionType: ExceptionType.InUseException,
            data: {
                entity: Entity.UniformType,
                id: type.id,
                name: type.name
            }
        }
    };

    const generation = await dbHandler.getGenerationUsingSizelist(sizelistId, organisationId, client);
    if (generation)
        return {
            error: {
                exceptionType: ExceptionType.InUseException,
                data: {
                    entity: Entity.UniformGeneration,
                    id: generation.id,
                    name: generation.name
                }
            }
        };

    await dbHandler.deleteSizelist(sizelistId, client);
    return dbHandler.getSizelistList(organisationId);
}));

export const createSize = async (name: string) => genericSAValidatorV2(
    AuthRole.materialManager,
    (nameValidationPattern.test(name)),
    {}
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const sizes = await dbHandler.getAllUniformSizesByOrganisation(organisationId, client);
    if (sizes.find(s => s.name === name)) {
        throw new SaveDataException('Could not create Size. Size allready exists');
    }

    await dbHandler.createSize(name, sizes.length + 1, organisationId, client);
    revalidatePath(`/[locale]/${organisationId}/admin/uniform/sizes`, 'page');
    return true;
}));

export const moveSize = async (sizeId: string, up: boolean) => genericSAValidatorV2(
    AuthRole.materialManager,
    (uuidValidationPattern.test(sizeId) && (typeof up === "boolean")),
    { uniformSizeId: sizeId }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const size = await dbHandler.getUniformsize(sizeId, client);

    const newSortOrder = up ? (size.sortOrder - 1) : (size.sortOrder + 1);

    if ((await dbHandler.moveMultipleSizes(organisationId, newSortOrder, newSortOrder, !up, client)) !== 1) {
        throw new SaveDataException('Could not move second size');
    }

    await dbHandler.setSortorder(sizeId, newSortOrder, client);
    revalidatePath(`/[locale]/${organisationId}/admin/uniform/sizes`, 'page');
    return true;
}));

export const setSizeSortorder = async (sizeId: string, sortOrder: number) => genericSAValidatorV2(
    AuthRole.materialManager,
    (uuidValidationPattern.test(sizeId) && Number.isInteger(sortOrder)),
    { uniformSizeId: sizeId }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const [size, sizeList] = await Promise.all([
        dbHandler.getUniformsize(sizeId, client),
        dbHandler.getAllUniformSizesByOrganisation(organisationId, client),
    ]);

    if (sortOrder > sizeList.length) {
        sortOrder = sizeList.length;
    } else if (sortOrder < 1) {
        sortOrder = 1;
    }

    if (sortOrder === size.sortOrder) return;

    const up = sortOrder < size.sortOrder;
    const min = up ? sortOrder : (size.sortOrder + 1);
    const max = up ? (size.sortOrder - 1) : sortOrder;

    const movedSizes = await dbHandler.moveMultipleSizes(organisationId, min, max, !up, client);
    if (movedSizes !== (max - min + 1)) {
        throw new SaveDataException('Could move all sizes');
    }

    await dbHandler.setSortorder(sizeId, sortOrder, client);
    revalidatePath(`/[locale]/${organisationId}/admin/uniform/sizes`, 'page');
    return true;
}));

export const deleteSize = async (sizeId: string) => genericSAValidatorV2(
    AuthRole.materialManager,
    uuidValidationPattern.test(sizeId),
    { uniformSizeId: sizeId }
).then(({ organisationId }) => prisma.$transaction(async (client) => {
    const size = await dbHandler.getUniformsize(sizeId, client);

    await dbHandler.deleteSize(sizeId, client);
    await dbHandler.moveMultipleSizes(organisationId, size.sortOrder, -1, true, client);
    revalidatePath(`/[locale]/${organisationId}/admin/uniform/sizes`, 'page');
    return true;
}));
