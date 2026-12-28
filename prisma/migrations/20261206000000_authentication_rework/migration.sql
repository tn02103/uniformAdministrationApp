
-- DropForeignKey
ALTER TABLE "authentication"."refresh_token" RENAME CONSTRAINT "refresh_token_fk_user_fkey" TO "refresh_token_user_id_fkey";

-- DropForeignKey
ALTER TABLE "authentication"."user" RENAME CONSTRAINT "user_fk_assosiation_fkey" TO "user_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."assosiation_configuration" RENAME CONSTRAINT "assosiation_configuration_assosiationId_fkey" TO "organisation_configuration_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."cadet" RENAME CONSTRAINT "cadet_fk_assosiation_fkey" TO "cadet_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."material_group" RENAME CONSTRAINT "material_group_fk_assosiation_fkey" TO "material_group_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."storage_unit" RENAME CONSTRAINT "storage_unit_assosiationId_fkey" TO "storage_unit_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."uniform_size" RENAME CONSTRAINT "uniform_size_fk_assosiation_fkey" TO "uniform_size_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."uniform_sizelist" RENAME CONSTRAINT "uniform_sizelist_fk_assosiation_fkey" TO "uniform_sizelist_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "base"."uniform_type" RENAME CONSTRAINT "uniform_type_fk_assosiation_fkey" TO "uniform_type_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "inspection"."deficiency_type" RENAME CONSTRAINT "deficiency_type_fk_assosiation_fkey" TO "deficiency_type_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "inspection"."inspection" RENAME CONSTRAINT "inspection_fk_assosiation_fkey" TO "inspection_organisation_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."redirect" RENAME CONSTRAINT "redirect_assosiationId_fkey" TO "redirect_organisation_id_fkey";

-- AlterTable
ALTER TABLE "base"."cadet" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "base"."material_group" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "base"."storage_unit" RENAME COLUMN "assosiationId" TO "organisation_id";

-- AlterTable
ALTER TABLE "base"."uniform_size" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "base"."uniform_sizelist" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "base"."uniform_type" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "inspection"."deficiency_type" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "inspection"."inspection" RENAME COLUMN "fk_assosiation" TO "organisation_id";

-- AlterTable
ALTER TABLE "public"."redirect" RENAME COLUMN "assosiationId" TO "organisation_id";

-- Resignation process tables (added in version 2.9): rename fk_assosiation -> organisation_id
ALTER TABLE "base"."resignation_process_template" RENAME CONSTRAINT "resignation_process_template_fk_assosiation_fkey" TO "resignation_process_template_organisation_id_fkey";
ALTER TABLE "base"."resignation_process" RENAME CONSTRAINT "resignation_process_fk_assosiation_fkey" TO "resignation_process_organisation_id_fkey";

ALTER TABLE "base"."resignation_process_template" RENAME COLUMN "fk_assosiation" TO "organisation_id";
ALTER TABLE "base"."resignation_process" RENAME COLUMN "fk_assosiation" TO "organisation_id";
ALTER TABLE "base"."resignation_checklist_template" RENAME COLUMN "fk_assosiation" TO "organisation_id";

ALTER INDEX "base"."resignation_process_template_fk_assosiation_idx" RENAME TO "resignation_process_template_organisation_id_idx";
ALTER INDEX "base"."resignation_process_fk_assosiation_idx" RENAME TO "resignation_process_organisation_id_idx";
ALTER INDEX "base"."resignation_checklist_template_fk_assosiation_idx" RENAME TO "resignation_checklist_template_organisation_id_idx";

-- AlterTable
ALTER TABLE "authentication"."assosiation" RENAME TO "organisation";

-- RenameIndex
ALTER INDEX "authentication"."assosiation_name_key" RENAME TO "organisation_name_key";

-- RenameIndex
ALTER INDEX "authentication"."refresh_token_fk_user_idx" RENAME TO "refresh_token_user_id_idx";

-- RenameIndex
ALTER INDEX "authentication"."user_fk_assosiation_idx" RENAME TO "user_organisation_id_idx";

-- RenameIndex
ALTER INDEX "authentication"."user_username_fk_assosiation_key" RENAME TO "user_username_organisation_id_key";

-- RenameIndex
ALTER INDEX "base"."cadet_fk_assosiation_idx" RENAME TO "cadet_organisation_id_idx";

-- RenameIndex
ALTER INDEX "base"."material_group_fk_assosiation_idx" RENAME TO "material_group_organisation_id_idx";

-- RenameIndex
ALTER INDEX "base"."storage_unit_name_assosiationId_key" RENAME TO "storage_unit_name_organisation_id_key";

-- RenameIndex
ALTER INDEX "base"."uniform_size_fk_assosiation_idx" RENAME TO "uniform_size_organisation_id_idx";

-- RenameIndex
ALTER INDEX "base"."uniform_size_name_fk_assosiation_key" RENAME TO "uniform_size_name_organisation_id_key";

-- RenameIndex
ALTER INDEX "base"."uniform_sizelist_fk_assosiation_idx" RENAME TO "uniform_sizelist_organisation_id_idx";

-- RenameIndex
ALTER INDEX "base"."uniform_sizelist_name_fk_assosiation_key" RENAME TO "uniform_sizelist_name_organisation_id_key";

-- RenameIndex
ALTER INDEX "base"."uniform_type_fk_assosiation_idx" RENAME TO "uniform_type_organisation_id_idx";

-- RenameIndex
ALTER INDEX "inspection"."deficiency_type_name_fk_assosiation_key" RENAME TO "deficiency_type_name_organisation_id_key";

-- RenameIndex
ALTER INDEX "inspection"."inspection_date_fk_assosiation_key" RENAME TO "inspection_date_organisation_id_key";

-- RenameIndex
ALTER INDEX "inspection"."inspection_fk_assosiation_idx" RENAME TO "inspection_organisation_id_idx";

-- AlterTable
ALTER TABLE "authentication"."organisation" RENAME CONSTRAINT "assosiation_pkey" TO "organisation_pkey";

-- AlterTable
ALTER TABLE "base"."assosiation_configuration" RENAME CONSTRAINT "assosiation_configuration_pkey" TO "organisation_configuration_pkey";

-- CreateEnum
CREATE TYPE "authentication"."RefreshTokenStatus" AS ENUM ('active', 'rotated', 'replaced', 'revoked');

-- CreateEnum
CREATE TYPE "authentication"."RefreshTokenRevokedReason" AS ENUM ('LOGOUT', 'LOGOUT_OTHER_DEVICES', 'ADMIN_LOGOUT_ALL', 'PASSWORD_CHANGE', 'PASSWORD_RESET', 'NEW_LOGIN', 'REUSE_SUSPECTED', 'REUSE_DETECTED', 'FAMILY_REVOKED', 'CLIENT_FAMILY_CHANGED', 'USER_LOCKED', 'USER_DEACTIVATED', 'SESSION_EXPIRED');

-- CreateEnum
CREATE TYPE "authentication"."MFAType" AS ENUM ('totp', 'email');

-- CreateEnum
CREATE TYPE "authentication"."OrganisationConfiguration_2FARule" AS ENUM ('optional', 'administrators', 'required');

-- AlterTable
ALTER TABLE "authentication"."organisation" 
ALTER COLUMN "acronym" SET DATA TYPE VARCHAR(6);

-- AlterTable
ALTER TABLE "base"."assosiation_configuration" RENAME TO "organisation_configuration";
ALTER TABLE "base"."organisation_configuration" RENAME COLUMN "assosiationId" TO "organisation_id";
ALTER TABLE "base"."organisation_configuration" 
ADD COLUMN     "two_factor_auth_rule" "authentication"."OrganisationConfiguration_2FARule" NOT NULL DEFAULT 'optional';
ALTER TABLE "base"."organisation_configuration" SET SCHEMA "authentication";

-- AlterTable
DELETE FROM "authentication"."refresh_token";
ALTER TABLE "authentication"."refresh_token"
RENAME COLUMN "fk_user" TO "user_id";
ALTER TABLE "authentication"."refresh_token" DROP CONSTRAINT "refresh_token_pkey",
ADD COLUMN     "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "issuer_ip_address" VARCHAR(45) NOT NULL,
ADD COLUMN     "used_at" TIMESTAMP(3),
ADD COLUMN     "number_of_uses" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "used_ip_address" VARCHAR(45),
ADD COLUMN     "used_user_agent" TEXT,
ADD COLUMN     "session_id" CHAR(36) NOT NULL,
ADD COLUMN     "status" "authentication"."RefreshTokenStatus" NOT NULL DEFAULT 'active',
ADD COLUMN     "tokenFamilyId" CHAR(36) NOT NULL,
ADD COLUMN     "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "rotatedFromTokenId" CHAR(36),
ADD COLUMN     "rotation_key_hash" CHAR(64),
ADD COLUMN     "rotation_attempt" INTEGER,
ADD COLUMN     "revoked_at" TIMESTAMP(3),
ADD COLUMN     "revoked_reason" "authentication"."RefreshTokenRevokedReason",
ALTER COLUMN "end_of_live" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "token" SET DATA TYPE CHAR(64),
ADD CONSTRAINT "refresh_token_pkey" PRIMARY KEY ("id");

-- AlterTable
ALTER TABLE "authentication"."user"
RENAME COLUMN "fk_assosiation" TO "organisation_id";
ALTER TABLE "authentication"."user"
ALTER COLUMN "username" SET DATA TYPE VARCHAR(30),
ALTER COLUMN "name" SET DATA TYPE VARCHAR(100),
ALTER COLUMN "password" SET DATA TYPE VARCHAR(100);

ALTER TABLE "authentication"."user" 
ADD COLUMN     "change_password_on_login" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "email" VARCHAR(100),
ADD COLUMN     "last_login_at" TIMESTAMP(3),
ADD COLUMN     "rec_delete" TIMESTAMP(3),
ADD COLUMN     "rec_delete_user" VARCHAR(36),
ADD COLUMN     "default_2fa_method" VARCHAR(36),
ADD COLUMN     "two_fa_enabled" BOOLEAN NOT NULL DEFAULT false;

-- #761: username and email are login identifiers. The login looks them up trimmed and lowercased, so they have to be
-- stored that way. Fails with a list of the affected users if two users of one organisation would end up with the same
-- username (deactivated users count too). The whole migration is rolled back in that case. To resolve:
--   1. change the username of the listed users by hand
--   2. prisma migrate resolve --rolled-back 20261206000000_authentication_rework
--   3. prisma migrate deploy
DO $$
DECLARE
    report TEXT;
BEGIN
    WITH duplicates AS (
        SELECT
            "organisation_id", lower(btrim("username")) AS "normalised",
            string_agg(
                format('    user %s: "%s" (%s)', "id", "username", CASE WHEN "active" THEN 'active' ELSE 'inactive' END),
                E'\n' ORDER BY "id"
            ) AS "users"
        FROM "authentication"."user"
        GROUP BY "organisation_id", lower(btrim("username"))
        HAVING count(*) > 1
    )
    SELECT string_agg(
        format(E'  organisation "%s" (%s), username "%s":\n%s', o."acronym", o."id", d."normalised", d."users"),
        E'\n' ORDER BY o."acronym", d."normalised"
    )
    INTO report
    FROM duplicates d
    JOIN "authentication"."organisation" o ON o."id" = d."organisation_id";

    IF report IS NOT NULL THEN
        RAISE EXCEPTION USING MESSAGE =
            E'Duplicate usernames (compared trimmed and lowercased). Change them by hand, then run the migration again:\n' || report;
    END IF;
END $$;

UPDATE "authentication"."user" SET "username" = lower(btrim("username")), "email" = lower(btrim("username"));

ALTER TABLE "authentication"."user" ALTER COLUMN "email" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "user_email_organisation_id_key" ON "authentication"."user"("email", "organisation_id");

-- CreateTable
CREATE TABLE "authentication"."device" (
    "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(50) NOT NULL,
    "description" VARCHAR(100),
    "user_id" CHAR(36) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3) NOT NULL,
    "last_ip_address" VARCHAR(45) NOT NULL,
    "last_mfa_login_at" TIMESTAMP(3),
    "last_used_mfa_type" "authentication"."MFAType",
    "valid" BOOLEAN NOT NULL DEFAULT true,
    "user_agent" TEXT NOT NULL,
    "secret_hash" CHAR(64) NOT NULL,

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authentication"."audit_log" (
    "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
    "organisation_id" CHAR(36),
    "user_id" CHAR(36),
    "device_id" CHAR(36),
    "action" VARCHAR(50) NOT NULL,
    "state" VARCHAR(50) NOT NULL,
    "entity" VARCHAR(50) NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" TEXT,
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,
    "security_level" SMALLINT NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);



-- CreateTable
CREATE TABLE "authentication"."login_challenge" (
    "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
    "user_id" CHAR(36) NOT NULL,
    "organisation_id" CHAR(36) NOT NULL,
    "methods" TEXT[],
    "secret_hash" CHAR(64) NOT NULL,
    "code_hash" CHAR(64),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "resend_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "burned_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(45) NOT NULL,
    "user_agent" TEXT NOT NULL,

    CONSTRAINT "login_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authentication"."Session" (
    "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
    "device_id" CHAR(36) NOT NULL,
    "user_id" CHAR(36) NOT NULL,
    "valid" BOOLEAN NOT NULL DEFAULT true,
    "mfa_used" BOOLEAN NOT NULL DEFAULT false,
    "absolute_eol" TIMESTAMP(3) NOT NULL,
    "last_used_at" TIMESTAMP(3) NOT NULL,
    "last_login_at" TIMESTAMP(3) NOT NULL,
    "last_ip_address" VARCHAR(45) NOT NULL,
    "user_agent" TEXT NOT NULL,
    "elevated_session_till" TIMESTAMP(0),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "authentication"."TwoFactorApp" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid(),
    "secret" TEXT NOT NULL,
    "app_name" VARCHAR(20) NOT NULL,
    "user_id" CHAR(36) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verified_at" TIMESTAMP(3),
    "last_used_step" INTEGER,
    "last_used_at" TIMESTAMP(3),

    CONSTRAINT "TwoFactorApp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_log_organisation_id_idx" ON "authentication"."audit_log"("organisation_id");

-- CreateIndex
CREATE INDEX "audit_log_user_id_idx" ON "authentication"."audit_log"("user_id");

-- CreateIndex
CREATE INDEX "device_user_id_idx" ON "authentication"."device"("user_id");

-- AddForeignKey
ALTER TABLE "authentication"."device" ADD CONSTRAINT "device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "authentication"."user"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "authentication"."audit_log" ADD CONSTRAINT "audit_log_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "authentication"."organisation"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "authentication"."audit_log" ADD CONSTRAINT "audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "authentication"."user"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "authentication"."audit_log" ADD CONSTRAINT "audit_log_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "authentication"."device"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- Rebuild view: after renaming base.cadet.fk_assosiation → organisation_id (see above),
-- PostgreSQL automatically updates the view's internal column reference, making the old
-- ALTER VIEW ... RENAME COLUMN approach fail. Explicitly DROP and recreate instead.
DROP VIEW IF EXISTS base.v_cadet_generaloverview;
CREATE OR REPLACE VIEW base.v_cadet_generaloverview AS
 SELECT c.id,
    c.organisation_id,
    c.firstname,
    c.lastname,
    ci.fk_inspection,
    ci.uniform_complete AS "uniformComplete",
    i.date AS "lastInspection",
    count(vdbc.id) AS "activeDeficiencyCount"
   FROM base.cadet c
     LEFT JOIN inspection.cadet_inspection ci ON c.id = ci.fk_cadet AND ci.fk_inspection = (( SELECT ii.id
           FROM inspection.inspection ii
             JOIN inspection.cadet_inspection ici ON ii.id = ici.fk_inspection
          WHERE ici.fk_cadet = c.id
          ORDER BY ii.date DESC
         LIMIT 1))
     LEFT JOIN inspection.inspection i ON i.id = ci.fk_inspection
     LEFT JOIN inspection.v_deficiency_by_cadet vdbc ON vdbc.fk_cadet = c.id AND vdbc."dateResolved" IS NULL
  WHERE c.status = 'ACTIVE'
  GROUP BY c.id, ci.fk_inspection, ci.uniform_complete, i.date;

ALTER TABLE base.v_cadet_generaloverview OWNER TO CURRENT_USER;

/*
-- AlterTable
ALTER TABLE "base"."material" ALTER COLUMN "recdelete" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "base"."material_group" ALTER COLUMN "recdelete" SET DATA TYPE TIMESTAMP(0);

-- AlterTable
ALTER TABLE "base"."material_issued" ALTER COLUMN "date_issued" SET DATA TYPE TIMESTAMP(0),
ALTER COLUMN "date_returned" SET DATA TYPE TIMESTAMP(0);

-- AlterTable
ALTER TABLE "base"."uniform" ALTER COLUMN "recdelete" SET DATA TYPE TIMESTAMP(0);

-- AlterTable
ALTER TABLE "base"."uniform_generation" ALTER COLUMN "recdelete" SET DATA TYPE TIMESTAMP(0);

-- AlterTable
ALTER TABLE "base"."uniform_type" ALTER COLUMN "recdelete" SET DATA TYPE TIMESTAMP(0);
*/
-- CreateIndex
CREATE UNIQUE INDEX "refresh_token_token_key" ON "authentication"."refresh_token"("token");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_token_rotatedFromTokenId_key" ON "authentication"."refresh_token"("rotatedFromTokenId");

-- CreateIndex
CREATE INDEX "refresh_token_tokenFamilyId_idx" ON "authentication"."refresh_token"("tokenFamilyId");

-- AddForeignKey
ALTER TABLE "authentication"."refresh_token" ADD CONSTRAINT "refresh_token_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "authentication"."device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authentication"."refresh_token" ADD CONSTRAINT "refresh_token_rotatedFromTokenId_fkey" FOREIGN KEY ("rotatedFromTokenId") REFERENCES "authentication"."refresh_token"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authentication"."refresh_token" ADD CONSTRAINT "refresh_token_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "authentication"."Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authentication"."Session" ADD CONSTRAINT "Session_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "authentication"."device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Session_user_id_idx" ON "authentication"."Session"("user_id");

-- AddForeignKey
ALTER TABLE "authentication"."Session" ADD CONSTRAINT "Session_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "authentication"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE UNIQUE INDEX "TwoFactorApp_app_name_user_id_key" ON "authentication"."TwoFactorApp"("app_name", "user_id");

-- AddForeignKey
ALTER TABLE "authentication"."TwoFactorApp" ADD CONSTRAINT "TwoFactorApp_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "authentication"."user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "login_challenge_user_id_idx" ON "authentication"."login_challenge"("user_id");

-- AddForeignKey
ALTER TABLE "authentication"."login_challenge" ADD CONSTRAINT "login_challenge_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "authentication"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "authentication"."login_challenge" ADD CONSTRAINT "login_challenge_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "authentication"."organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE authentication.password_reset_token (
    "id" CHAR(36) NOT NULL DEFAULT gen_random_uuid(),
    "token_hash" CHAR(64) NOT NULL,
    "user_id" CHAR(36) NOT NULL,
    "organisation_id" CHAR(36) NOT NULL,
    "end_of_live" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(45) NOT NULL,

    CONSTRAINT "password_reset_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_token_token_hash_key" ON authentication.password_reset_token("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_token_user_id_idx" ON authentication.password_reset_token("user_id");

-- AddForeignKey
ALTER TABLE authentication.password_reset_token ADD CONSTRAINT "password_reset_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES authentication."user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE authentication.password_reset_token ADD CONSTRAINT "password_reset_token_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES authentication."organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
