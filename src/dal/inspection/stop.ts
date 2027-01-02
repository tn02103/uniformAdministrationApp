"use server";

import { genericSAValidator } from "@/actions/validations";
import SaveDataException from "@/errors/SaveDataException";
import { AuthRole } from "@/lib/AuthRoles";
import { prisma } from "@/lib/db";
import { sendInspectionReviewMail } from "@/lib/email/inspectionReview";
import { z } from "zod";
import { DBQuery } from "./_dbQuerys";
import { __unsecuredSaveInspectionResult } from "./_result";
import dayjs from "@/lib/dayjs";

const dbHandler = new DBQuery();
const stopInspectionPropShema = z.object({
    time: z.string(),
    id: z.string().uuid(),
});
type stopInspectionPropShema = z.infer<typeof stopInspectionPropShema>;
export const stopInspection = async (props: stopInspectionPropShema) => genericSAValidator(
    AuthRole.materialManager,
    props,
    stopInspectionPropShema,
    { inspectionId: props.id }
).then(async ([user, data]) => prisma.$transaction(async (client) => {
    const inspection = await client.inspection.findUniqueOrThrow({
        where: { id: data.id, fk_assosiation: user.assosiation },
    });
    if (!inspection.timeStart) {
        throw new SaveDataException('Could not finish inspection: Inspection has not jet been started')
    }
    if (inspection.timeEnd) {
        throw new SaveDataException('Could not finish inspection: Inspection already finished');
    }

    const startTime = dayjs(inspection.timeStart, "HH:mm");
    const endTime = dayjs(data.time, "HH:mm");
    const endTimeParts = data.time.split(':');
    if (endTimeParts.length !== 2 
        || isNaN(Number(endTimeParts[0])) || Number(endTimeParts[0]) < 0 || Number(endTimeParts[0]) > 23
        || isNaN(Number(endTimeParts[1])) || Number(endTimeParts[1]) < 0 || Number(endTimeParts[1]) > 59) {
        throw new SaveDataException('Could not finish inspection: Endtime is not a valid time');
    }
    if (!startTime.isBefore(endTime)) {
        throw new SaveDataException('Could not finish inspection: Endtime is before starttime of inspection');
    }

    // update Inspection
    await client.inspection.update({
        where: { id: data.id, fk_assosiation: user.assosiation },
        data: { timeEnd: data.time }
    });
    // has to run after the update: it locks the inspection, so members saved at the same moment are included
    await __unsecuredSaveInspectionResult(user.assosiation, data.id, client);

    // send Mails
    const config = await client.assosiationConfiguration.findUnique({
        where: { assosiationId: user.assosiation }
    });
    if (!config || !config.inspectionReportEmails) {
        return;
    }

    // compute inspection review for email
    const inspreview = await dbHandler.getInspectionReviewData(user.assosiation, data.id, client);
    await sendInspectionReviewMail(config.inspectionReportEmails, inspreview);
    // saving the results of 500 members takes 1-2 s, and the mail is sent in the transaction too. The default is 5 s
}, { timeout: 15000 }));
