"use server";

import { getAnonymizationConfig } from "./getAnonymizationConfig";
import { updateAnonymizationConfig } from "./updateAnonymizationConfig";
import { getResignationProcessConfig } from "./config/resignationProcess";

export const getOrganisationAnonymizationConfig = getAnonymizationConfig;
export const updateOrganisationAnonymizationConfig = updateAnonymizationConfig;
export { getResignationProcessConfig };
