import { genericSAValidator } from "@/actions/validations";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma, DbTransactionClient } from "@/lib/db";
import { CadetStatus } from "@/prisma/client";
import { AnonymizeCadetInput, anonymizeCadetSchema } from "@/zod/cadet";

/** Value written to firstname and lastname of an anonymized cadet. Also used by migration 20260420000000_cadet_resign_process. */
export const ANONYMIZED_CADET_NAME = "xxxx";

// Removes all personal data of a RESIGNED cadet and marks it as DELETED.
// All relations (uniformIssued, materialIssued, inspections, deficiencies, resignationProcess) are kept.
// Runs inside the given transaction client, otherwise inside its own transaction.
export const __unsecuredAnonymizeCadet = async (
    cadetId: string,
    organisationId: string,
    client?: DbTransactionClient,
) => {
    const anonymize = async (tx: DbTransactionClient) => {
        const result = await tx.cadet.updateMany({
            // the status condition guards against concurrent or repeated anonymization
            where: { id: cadetId, organisationId, status: CadetStatus.RESIGNED, deletedAt: null },
            data: {
                firstname: ANONYMIZED_CADET_NAME,
                lastname: ANONYMIZED_CADET_NAME,
                comment: "",
                status: CadetStatus.DELETED,
                deletedAt: new Date(),
            },
        });
        if (result.count !== 1) {
            throw new Error("Cadet is not RESIGNED");
        }

        // free text about the cadet written when the resignation process was started
        await tx.resignationProcess.updateMany({
            where: { cadetId, organisationId },
            data: { inspectorComment: null },
        });
    };

    return client ? anonymize(client) : prisma.$transaction(anonymize);
};

/**
 * Anonymizes a cadet manually: firstname/lastname are replaced, the comment and the
 * resignation process comment are cleared, status is set to DELETED and deletedAt to now.
 * Historical relations (issued uniforms/materials, inspections, deficiencies) are kept.
 * This can not be undone.
 * @param data - cadetId of the cadet to anonymize.
 * @throws {Error} When the cadet is not RESIGNED.
 */
export const anonymizeCadet = (data: AnonymizeCadetInput) =>
    genericSAValidator(
        AuthRole.materialManager,
        data,
        anonymizeCadetSchema,
        { cadetId: data.cadetId }
    ).then(([{ organisationId }, { cadetId }]) =>
        __unsecuredAnonymizeCadet(cadetId, organisationId)
    );
