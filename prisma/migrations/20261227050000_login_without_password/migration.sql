-- Login needs only the phone number and the ID number (decided on 2026-12-27).
-- Users, sessions, login attempts, locks and audit entries stay.

DROP TABLE "activation_codes";

ALTER TABLE "users" DROP COLUMN "password_hash";

ALTER TABLE "login_attempts" DROP COLUMN "attempt_type";

-- For the limit of failures for one ID number
CREATE INDEX "login_attempts_id_number_hmac_attempted_at_idx" ON "login_attempts"("id_number_hmac", "attempted_at");
