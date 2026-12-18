"use server";

import { getAnonymizationConfig } from "./getAnonymizationConfig";
import { updateAnonymizationConfig } from "./updateAnonymizationConfig";
import { getResignationProcessConfig } from "./config/resignationProcess";
import { getMfaConfig } from "./mfaConfig/get";
import { updateMfaConfig } from "./mfaConfig/update";

export const getOrganisationAnonymizationConfig = getAnonymizationConfig;
export const updateOrganisationAnonymizationConfig = updateAnonymizationConfig;
export { getResignationProcessConfig };
export const getOrganisationMfaConfig = getMfaConfig;
export const updateOrganisationMfaConfig = updateMfaConfig;
