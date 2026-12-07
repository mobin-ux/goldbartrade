-- 027_kyc_check_detail.sql — admin slice C: the separate automatic checks behind a KYC request
-- (AdminKyc review panel, UI-52). Forward-only.
--
-- Level 1 asks two questions of the identity adapter: does the mobile belong to this national ID,
-- and do the name and birth date match the civil registry. check_result keeps only the combined
-- outcome; check_detail keeps each answer, e.g. {"mobile":"match","registry":"unknown"}, so a
-- reviewer sees which one failed. Older rows stay NULL.

ALTER TABLE kyc_requests ADD COLUMN check_detail jsonb;

ALTER TABLE kyc_requests ADD CONSTRAINT kyc_requests_check_detail_object
  CHECK (check_detail IS NULL OR jsonb_typeof(check_detail) = 'object');
