-- #761: usernames and emails are login identifiers. The login looks them up trimmed and lowercased,
-- so they have to be stored that way and be unique per organisation.
--
-- Fails with a list of the affected users if two users of one organisation would end up with the same username or
-- email (deactivated and deleted users count too). Nothing is changed in that case. To resolve:
--   1. change the username / email of the listed users by hand
--   2. prisma migrate resolve --rolled-back 20261228000000_unique_login_identifiers
--   3. prisma migrate deploy
DO $$
DECLARE
    report TEXT;
BEGIN
    WITH identifiers AS (
        SELECT "id", "organisation_id", "active", "rec_delete", 'email' AS "field", "email" AS "stored", lower(btrim("email")) AS "normalised"
        FROM "authentication"."user"
        UNION ALL
        SELECT "id", "organisation_id", "active", "rec_delete", 'username', "username", lower(btrim("username"))
        FROM "authentication"."user"
    ), duplicates AS (
        SELECT
            "organisation_id", "field", "normalised",
            string_agg(
                format('    user %s: "%s" (%s)', "id", "stored",
                    CASE WHEN "rec_delete" IS NOT NULL THEN 'deleted' WHEN "active" THEN 'active' ELSE 'inactive' END),
                E'\n' ORDER BY "id"
            ) AS "users"
        FROM identifiers
        GROUP BY "organisation_id", "field", "normalised"
        HAVING count(*) > 1
    )
    SELECT string_agg(
        format(E'  organisation "%s" (%s), %s "%s":\n%s', o."acronym", o."id", d."field", d."normalised", d."users"),
        E'\n' ORDER BY o."acronym", d."field", d."normalised"
    )
    INTO report
    FROM duplicates d
    JOIN "authentication"."organisation" o ON o."id" = d."organisation_id";

    IF report IS NOT NULL THEN
        RAISE EXCEPTION USING MESSAGE =
            E'Duplicate login identifiers (compared trimmed and lowercased). Change them by hand, then run the migration again:\n' || report;
    END IF;
END $$;

UPDATE "authentication"."user"
SET "email" = lower(btrim("email")), "username" = lower(btrim("username"))
WHERE "email" <> lower(btrim("email")) OR "username" <> lower(btrim("username"));

-- CreateIndex
CREATE UNIQUE INDEX "user_email_organisation_id_key" ON "authentication"."user"("email", "organisation_id");
